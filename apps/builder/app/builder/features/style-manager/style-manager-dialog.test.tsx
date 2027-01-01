import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { page, userEvent } from "@vitest/browser/context";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import { TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  $isStyleManagerOpen,
  $selectedBreakpointId,
  $selectedModeIds,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $pages,
  $projectSettings,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import { registerContainers } from "~/shared/sync/sync-stores";
import { StyleManagerDialog } from "./style-manager-dialog";

const gapDeclarations = (length: number): StyleDecl[] =>
  Array.from({ length }, (_, index) => ({
    styleSourceId: "local",
    breakpointId: "base",
    property: `--gap-${index}` as const,
    value: { type: "unit", unit: "px", value: index },
    type: "dimension",
  }));

beforeAll(async () => {
  registerContainers();
  // Vitest's 414px default leaves only 86px beside the Builder sidebar.
  await page.viewport(1200, 820);
  const reactEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const originalActEnvironment = reactEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    reactEnvironment.IS_REACT_ACT_ENVIRONMENT = originalActEnvironment;
  };
});

beforeEach(async () => {
  const breakpointId = $selectedBreakpointId.get();
  const modeIds = $selectedModeIds.get();
  $selectedBreakpointId.set("base");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const breakpoints = $breakpoints.get();
  const sources = $styleSources.get();
  const selections = $styleSourceSelections.get();
  const styles = $styles.get();
  const settings = $projectSettings.get();
  const pages = $pages.get();
  $pages.set(createDefaultPages({ rootInstanceId: "body" }));
  const declarations = gapDeclarations(1);
  declarations.push({
    styleSourceId: "local",
    breakpointId: "base",
    property: "--accent",
    value: { type: "unparsed", value: "#ff0000" },
  });
  declarations.push({
    styleSourceId: "local",
    breakpointId: "base",
    property: "display",
    value: { type: "keyword", value: "grid" },
  });
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 479 }],
    ])
  );
  $styleSources.set(
    new Map<string, StyleSource>([
      ["local", { type: "local", id: "local" }],
      ["a", { type: "token", id: "a", name: "A" }],
      ["b", { type: "token", id: "b", name: "B" }],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["local"] }],
    ])
  );
  $styles.set(
    new Map(declarations.map((decl) => [getStyleDeclKey(decl), decl]))
  );
  $isStyleManagerOpen.set(true);
  await act(async () =>
    root.render(
      <TooltipProvider>
        <StyleManagerDialog />
      </TooltipProvider>
    )
  );
  return () => {
    act(() => root.unmount());
    container.remove();
    $isStyleManagerOpen.set(false);
    $styles.set(styles);
    $pages.set(pages);
    $projectSettings.set(settings);
    $styleSources.set(sources);
    $styleSourceSelections.set(selections);
    $breakpoints.set(breakpoints);
    $selectedBreakpointId.set(breakpointId);
    $selectedModeIds.set(modeIds);
  };
});

const checkbox = (label: string) =>
  document.querySelector<HTMLButtonElement>(
    `[role="dialog"] [role="checkbox"][aria-label="${label}"]`
  )!;

test("scrolling past a long Variables section reveals the Properties rows", () => {
  act(() => {
    const styles = new Map($styles.get());
    for (const declaration of gapDeclarations(40)) {
      styles.set(getStyleDeclKey(declaration), declaration);
    }
    $styles.set(styles);
  });
  const variables = document.querySelectorAll<HTMLButtonElement>(
    '[role="dialog"] [role="checkbox"][aria-label^="--gap-"]'
  );
  expect(variables.length).toBe(40);
  expect(Array.from(variables, (item) => item.ariaLabel)).toEqual(
    gapDeclarations(40).map(({ property }) => property)
  );
  act(() => variables[0].click());
  const last = variables[variables.length - 1];
  expect(getComputedStyle(last).opacity).toBe("1");
  expect(checkbox("Select all").getAttribute("aria-checked")).toBe("mixed");
  const property = checkbox("display");
  const verifyLayout = () =>
    expect(property.getBoundingClientRect().top).toBeGreaterThan(
      last.getBoundingClientRect().bottom
    );
  verifyLayout();
  const row = property.parentElement!;
  let scroller = row.parentElement;
  while (
    scroller &&
    !["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)
  ) {
    scroller = scroller.parentElement;
  }
  expect(scroller).not.toBeNull();
  const bounds = scroller!.getBoundingClientRect();
  expect(row.getBoundingClientRect().top).toBeGreaterThan(bounds.bottom);
  row.scrollIntoView({ block: "center", behavior: "instant" });
  verifyLayout();
  expect(scroller!.scrollTop).toBeGreaterThan(0);
  const rect = row.getBoundingClientRect();
  expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
  expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
  expect(
    row.contains(
      document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      )
    )
  ).toBe(true);
});

test("selection skips unchanged CSS editors while conditions and value edits update them", () => {
  let reads = 0;
  const base: StyleDecl = {
    ...gapDeclarations(1)[0],
    value: {
      type: "unit",
      unit: "px",
      get value() {
        reads++;
        return 11;
      },
    },
  };
  const mobile: StyleDecl = {
    ...base,
    breakpointId: "mobile",
    value: { type: "unit", unit: "px", value: 22 },
  };
  const compact: StyleDecl = {
    ...mobile,
    modes: ["compact"],
    value: { type: "unit", unit: "px", value: 33 },
  };
  act(() => {
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [],
        variableGroups: [],
        modes: [{ id: "compact", name: "density", value: "compact" }],
        siteModeIds: [],
      },
    });
    $styles.set(
      new Map(
        [base, mobile, compact].map((decl) => [getStyleDeclKey(decl), decl])
      )
    );
  });
  const value = () =>
    Number.parseFloat(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Value for --gap-0"]'
      )!.value
    );
  expect(value()).toBe(11);
  const initialReads = reads;
  expect(initialReads).toBeGreaterThan(0);
  act(() => checkbox("--gap-0").click());
  act(() => checkbox("Select token A").click());
  expect(reads).toBe(initialReads);
  act(() => {
    $selectedBreakpointId.set("mobile");
  });
  expect(value()).toBe(22);
  act(() => {
    $selectedModeIds.set(["compact"]);
  });
  expect(value()).toBe(33);
  act(() => {
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(compact), {
        ...compact,
        value: { type: "unit", unit: "px", value: 44 },
      })
    );
  });
  expect(value()).toBe(44);
});

test("editing and resetting a token state leaves the root and token default intact", async () => {
  const token: StyleDecl = {
    ...gapDeclarations(1)[0],
    styleSourceId: "a",
    value: { type: "unit", unit: "px", value: 12 },
  };
  const original = new Map($styles.get()).set(getStyleDeclKey(token), token);
  act(() => {
    $styles.set(original);
  });
  const input = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Value for --gap-0"]'
    )!;
  expect(input().value).toBe("0");
  await act(async () =>
    page.getByRole("button", { name: "A", exact: true }).click()
  );
  expect(input().value).toBe("12");
  await act(async () =>
    userEvent.fill(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Custom state selector"]'
      )!,
      ":hover"
    )
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  await act(async () => userEvent.fill(input(), "24"));
  await act(async () => userEvent.keyboard("{Enter}"));
  const key = getStyleDeclKey({ ...token, state: ":hover" });
  expect($styles.get().get(key)?.value).toEqual({
    type: "unit",
    unit: "px",
    value: 24,
  });
  await act(async () => userEvent.fill(input(), ""));
  await act(async () => userEvent.keyboard("{Backspace}"));
  expect($styles.get()).toEqual(original);
  expect(input().value).toBe("12");
});

test.each(["{Enter}", "{Tab}"])(
  "custom state shows the editing target and clearing with %s restores default",
  async (key) => {
    const checked: StyleDecl = {
      ...gapDeclarations(1)[0],
      state: ":checked",
      value: { type: "unit", unit: "px", value: 11 },
    };
    act(() => {
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(checked), checked)
      );
    });
    const custom = page.getByRole("textbox", { name: "Custom state selector" });
    const state = page.getByRole("combobox", { name: "State", exact: true });
    const value = () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Value for --gap-0"]'
      )!.value;
    await act(async () => custom.fill(":checked"));
    await act(async () => userEvent.keyboard(key));
    expect.soft(state.element().textContent).toBe(":checked");
    expect(value()).toBe("11");
    await act(async () => custom.fill(""));
    await act(async () => userEvent.keyboard(key));
    expect(state.element().textContent).toBe("Default");
    expect(value()).toBe("0");
    await act(async () => state.click());
    await act(async () => page.getByRole("option", { name: ":hover" }).click());
    await act(async () => custom.click());
    await act(async () => userEvent.keyboard("{Tab}"));
    expect(state.element().textContent).toBe(":hover");
  }
);

test("untyped colors display a swatch without a persistent suggestion", () => {
  const accentRow = checkbox("--accent").parentElement!;
  expect(
    Array.from(accentRow.querySelectorAll("span")).some(
      (span) => getComputedStyle(span).backgroundColor === "rgb(255, 0, 0)"
    )
  ).toBe(true);
  expect(accentRow.textContent).not.toContain("Suggested:");
});

test("each list reveals all checkboxes and tracks partial selection", () => {
  for (const [first, other, master] of [
    ["Select token A", "Select token B", "Select all tokens"],
    ["--gap-0", "--accent", "Select all"],
  ]) {
    act(() => checkbox(first).click());
    expect(checkbox(first).getAttribute("aria-checked")).toBe("true");
    expect(getComputedStyle(checkbox(other)).opacity).toBe("1");
    expect(checkbox(master).getAttribute("aria-checked")).toBe("mixed");
    act(() => checkbox(master).click());
    expect(checkbox(other).getAttribute("aria-checked")).toBe("true");
    expect(checkbox(master).getAttribute("aria-checked")).toBe("true");
    act(() => checkbox(master).click());
    expect(checkbox(master).getAttribute("aria-checked")).toBe("false");
  }
});

test("arrow keys move between tokens without changing the editing target", async () => {
  const token = (name: string) =>
    page.getByRole("button", { name, exact: true }).element() as HTMLElement;
  act(() => token("A").click());
  act(() => token("A").focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement).toBe(token("B"));
  expect(token("A").getAttribute("aria-current")).toBe("true");
});

test("the selected token stays visible when scrolling past duplicate names", () => {
  const sources = new Map($styleSources.get());
  sources.set("other", { type: "token", id: "other", name: "A" });
  for (let index = 0; index < 40; index++) {
    const id = `extra-${index}`;
    sources.set(id, { type: "token", id, name: id });
  }
  act(() => {
    $styleSources.set(sources);
  });
  const list = page.getByRole("list", { name: "Ungrouped" });
  const [first, second] = list
    .element()
    .querySelectorAll<HTMLButtonElement>("[aria-current]");
  expect.soft(first.textContent).not.toBe(second.textContent);
  act(() => second.click());
  expect(second.getAttribute("aria-current")).toBe("true");
  list
    .element()
    .lastElementChild!.scrollIntoView({ block: "end", behavior: "instant" });
  const isVisible = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return element.contains(
      document.elementFromPoint(rect.x + 2, rect.y + rect.height / 2)
    );
  };
  expect(isVisible(second)).toBe(false);
  const label = page.getByText(second.textContent!, { exact: true });
  expect(label.elements().some(isVisible)).toBe(true);
  expect($styleSources.get()).toBe(sources);
});

test("token search keeps the active token accessible outside search results", async () => {
  const tokenButton = () =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "A")!;
  act(() => tokenButton().click());
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="All tokens"]'
  )!;
  await act(async () => userEvent.fill(search, "B"));
  expect(checkbox("Select token A")).toBeNull();
  expect(tokenButton()).toBeDefined();
  act(() => tokenButton().click());
  expect(search.value).toBe("");
  expect(checkbox("Select token A")).not.toBeNull();
});

test("token search hides empty categories and restores them on clearing", async () => {
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="All tokens"]'
  )!;
  const collections = page.getByText("Collections", { exact: true });
  const results = page.getByRole("list", { name: "All tokens" });
  await act(async () => userEvent.fill(search, "A"));
  expect(collections.elements()).toHaveLength(0);
  expect(results.element().contains(checkbox("Select token A"))).toBe(true);
  await act(async () => userEvent.fill(search, "missing"));
  expect(results.elements()).toHaveLength(0);
  await act(async () => userEvent.fill(search, ""));
  expect(collections.elements()).toHaveLength(1);
  expect(checkbox("Select token B")).not.toBeNull();
});

test("the add menu focuses the new declaration and Escape cancels only the draft", async () => {
  await act(async () =>
    page.getByRole("button", { name: "Create", exact: true }).click()
  );
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  const name = document.querySelector<HTMLInputElement>(
    'input[aria-label="New property name"]'
  )!;
  expect(name).not.toBeNull();
  await expect.poll(() => document.activeElement === name).toBe(true);
  await act(async () => userEvent.fill(name, "display"));
  expect(name.getAttribute("aria-invalid")).toBe("true");
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(name.isConnected).toBe(false);
  expect($isStyleManagerOpen.get()).toBe(true);
  await act(async () => userEvent.keyboard("{Escape}"));
  // Dialog defers onOpenChange to the next animation frame. Wait before remounting.
  await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
});
test.each([
  ["--accent", "None"],
  ["--gap-0", "Dimension"],
])(
  "reselecting the displayed type on inherited %s leaves no override",
  async (property, label) => {
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    const styles = $styles.get();
    await act(async () =>
      page
        .getByRole("button", { name: `More actions ${property}`, exact: true })
        .click()
    );
    await act(async () =>
      page.getByRole("menuitem", { name: "Type", exact: true }).click()
    );
    const item = page.getByRole("menuitemcheckbox", {
      name: label,
      exact: true,
    });
    const option = item.element() as HTMLElement;
    expect(option.getAttribute("aria-checked")).toBe("true");
    act(() => option.focus());
    expect(document.activeElement).toBe(option);
    await act(async () => userEvent.keyboard("{Enter}"));
    await expect.poll(() => option.isConnected).toBe(false);
    expect($styles.get()).toBe(styles);
  }
);

test("collapsed sections and search remove hidden declarations from bulk actions", async () => {
  const toggleSection = async (name: string, expanded: boolean) => {
    expect(
      page.getByRole("button", { name, exact: true }).elements()
    ).toHaveLength(1);
    await act(async () =>
      page.getByRole("button", { name, exact: true, expanded }).click()
    );
    expect(
      page
        .getByRole("button", { name, exact: true, expanded: !expanded })
        .elements()
    ).toHaveLength(1);
  };
  const all = () => checkbox("Select all");
  act(() => all().click());
  await toggleSection("Variables", true);
  expect(all().getAttribute("aria-checked")).toBe("true");
  expect(checkbox("display").getAttribute("aria-checked")).toBe("true");
  expect(page.getByText("1 selected", { exact: true }).elements()).toHaveLength(
    1
  );
  await toggleSection("Properties", true);
  expect(all()).toBeNull();
  expect(
    page.getByRole("button", { name: "Reset value" }).elements()
  ).toHaveLength(0);
  await toggleSection("Properties", false);
  expect(all().getAttribute("aria-checked")).toBe("false");
  act(() => all().click());
  await toggleSection("Variables", false);
  expect(checkbox("--accent").getAttribute("aria-checked")).toBe("false");
  expect(all().getAttribute("aria-checked")).toBe("mixed");
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await toggleSection("Variables", true);
  expect(checkbox("--accent")).toBeNull();
  await act(async () => userEvent.fill(search, "accent"));
  expect(all().getAttribute("aria-checked")).toBe("false");
  act(() => all().click());
  expect(checkbox("--accent").getAttribute("aria-checked")).toBe("true");
  await act(async () =>
    page.getByRole("button", { name: "New CSS variable", exact: true }).click()
  );
  await act(async () =>
    page.getByRole("button", { name: "Cancel", exact: true }).click()
  );
  await act(async () => userEvent.fill(search, ""));
  expect(checkbox("--accent")).toBeNull();
  expect(checkbox("display").getAttribute("aria-checked")).toBe("false");
  await act(async () => userEvent.fill(search, "nothing-matches"));
  expect(all()).toBeNull();
  expect(page.getByText("No results", { exact: true }).elements()).toHaveLength(
    1
  );
});

test("collapsed collections exclude hidden tokens from bulk deletion", async () => {
  act(() => {
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [{ id: "one", name: "Cards", tokenIds: ["a"] }],
        variableGroups: [],
        modes: [],
        siteModeIds: [],
      },
    });
  });
  const toggle = () =>
    act(async () => page.getByRole("button", { name: /^Cards/ }).click());
  const all = () => checkbox("Select all tokens");
  act(() => all().click());
  expect(checkbox("Select token B").getAttribute("aria-checked")).toBe("true");
  await toggle();
  expect(checkbox("Select token A").getAttribute("aria-checked")).toBe("false");
  expect(all().getAttribute("aria-checked")).toBe("mixed");
  act(() => all().click());
  await toggle();
  await toggle();
  expect(checkbox("Select token A").getAttribute("aria-checked")).toBe("false");
});

const setDeclarationGroups = () =>
  act(() => {
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [],
        variableGroups: [
          {
            id: "brand",
            name: "Brand",
            styleSourceId: ROOT_INSTANCE_ID,
            variables: ["--accent"],
          },
          {
            id: "layout",
            name: "Layout",
            styleSourceId: ROOT_INSTANCE_ID,
            variables: [],
          },
        ],
        modes: [],
        siteModeIds: [],
      },
    });
  });

test("an inherited property offers actions only when it can move into a group", async () => {
  const actions = page.getByRole("button", { name: "More actions display" });
  expect(actions.elements()).toHaveLength(1);
  act(() => {
    $selectedBreakpointId.set("mobile");
  });
  expect(actions.elements()).toHaveLength(0);
  setDeclarationGroups();
  await act(async () => actions.click());
  expect(
    page.getByRole("menuitemcheckbox", { name: "Layout" }).elements()
  ).toHaveLength(1);
});

test("declaration search shows only categories with matching rows", async () => {
  setDeclarationGroups();
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  const variables = page.getByRole("list", { name: "Variables" });
  const properties = page.getByRole("list", { name: "Properties" });
  const brand = page.getByRole("group", { name: "Brand" });
  await act(async () => userEvent.fill(search, "accent"));
  expect(variables.elements()).toHaveLength(1);
  expect(brand.element().contains(variables.element())).toBe(true);
  expect(properties.elements()).toHaveLength(0);
  await act(async () => userEvent.fill(search, "grid"));
  expect(variables.elements()).toHaveLength(0);
  expect(brand.elements()).toHaveLength(0);
  expect(properties.element().contains(checkbox("display"))).toBe(true);
  await act(async () => userEvent.fill(search, " "));
  expect(variables.elements()).toHaveLength(2);
  expect(properties.elements()).toHaveLength(1);
});

test("dragging from the grip moves declarations into closed groups and back without editing styles", async () => {
  setDeclarationGroups();
  const styles = $styles.get();
  const title = (name: string, expanded: boolean) =>
    page.getByRole("button", { name, exact: true, expanded });
  await act(async () => title("Layout", true).click());
  const move = async (property: string, name: string, expanded: boolean) => {
    const row = checkbox(property).closest<HTMLElement>('[role="listitem"]')!;
    expect(row.draggable).toBe(false);
    const grip = row.querySelector<HTMLElement>("[data-declaration-handle]")!;
    await act(async () =>
      userEvent.dragAndDrop(grip, title(name, expanded).element())
    );
  };
  const members = () =>
    $projectSettings
      .get()
      ?.styleManager?.variableGroups.map((group) => group.variables);
  await move("--accent", "Layout", false);
  expect(members()).toEqual([[], ["--accent"]]);
  expect(title("Layout", true).elements()).toHaveLength(1);
  await move("display", "Layout", true);
  expect(members()).toEqual([[], ["--accent", "display"]]);
  await move("display", "Properties", true);
  expect(members()).toEqual([[], ["--accent"]]);
  expect($styles.get()).toBe(styles);
});

test("dragging a search result reveals missing destinations only during the drag", async () => {
  setDeclarationGroups();
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await act(async () => userEvent.fill(search, "display"));
  const brand = page.getByRole("group", { name: "Brand" });
  const properties = page.getByRole("list", { name: "Properties" });
  expect(brand.elements()).toHaveLength(0);
  const dropBelowResult = async () => {
    const grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
      "[data-declaration-handle]"
    )!;
    const section = grip.closest("[data-ungrouped], [role=group]")!;
    // The first missing destination appears just below the only result.
    await act(async () =>
      userEvent.dragAndDrop(grip, section.parentElement!, {
        targetPosition: {
          x: 40,
          y: section.getBoundingClientRect().height + 10,
        },
      })
    );
  };
  await dropBelowResult();
  expect(brand.element().contains(checkbox("display"))).toBe(true);
  expect(checkbox("--accent")).toBeNull();
  await dropBelowResult();
  expect(brand.elements()).toHaveLength(0);
  expect(properties.element().contains(checkbox("display"))).toBe(true);
  expect(search.value).toBe("display");
});

const pressDisplayGrip = () => {
  const grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!;
  const start = grip.getBoundingClientRect();
  const target = page
    .getByRole("button", { name: "Layout", exact: true })
    .element()
    .getBoundingClientRect();
  grip.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      button: 0,
      bubbles: true,
      clientX: start.left + 2,
      clientY: start.top + 2,
    })
  );
  return (type: "pointermove" | "pointerup") =>
    window.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        clientX: target.left + target.width / 2,
        clientY: target.top + target.height / 2,
      })
    );
};

test("Escape cancels a pressed grip before movement and keeps the dialog open", async () => {
  setDeclarationGroups();
  const pointer = pressDisplayGrip();
  await act(async () => userEvent.keyboard("{Escape}"));
  await new Promise(requestAnimationFrame);
  expect($isStyleManagerOpen.get()).toBe(true);
  pointer("pointermove");
  pointer("pointerup");
  expect(
    $projectSettings.get()?.styleManager?.variableGroups[1].variables
  ).toEqual([]);
  await act(async () => userEvent.keyboard("{Escape}"));
  await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
});

test("dropping a removed declaration cannot add stale group membership", () => {
  setDeclarationGroups();
  const pointer = pressDisplayGrip();
  pointer("pointermove");
  const target = page
    .getByRole("group", { name: "Layout", exact: true })
    .element();
  expect(target.hasAttribute("data-drop-target")).toBe(true);
  act(() => {
    $styles.set(
      new Map(
        [...$styles.get()].filter(([, decl]) => decl.property !== "display")
      )
    );
  });
  expect(checkbox("display")).toBeNull();
  act(() => {
    pointer("pointerup");
  });
  // Complete the pointer sequence so the drag's click guard is released.
  window.dispatchEvent(new MouseEvent("click"));
  expect(target.hasAttribute("data-drop-target")).toBe(false);
  expect(
    $projectSettings.get()?.styleManager?.variableGroups[1].variables
  ).toEqual([]);
});

test("a keyboard move reveals the destination and focuses the moved declaration", async () => {
  setDeclarationGroups();
  await act(async () =>
    page.getByRole("button", { name: "Layout", expanded: true }).click()
  );
  const actions = page.getByRole("button", {
    name: "More actions display",
    exact: true,
  });
  act(() => (actions.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  const item = page.getByRole("menuitemcheckbox", {
    name: "Layout",
    exact: true,
  });
  act(() => (item.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  await expect
    .poll(() => document.activeElement === actions.element())
    .toBe(true);
  expect(
    page
      .getByRole("group", { name: "Layout", exact: true })
      .element()
      .contains(checkbox("display"))
  ).toBe(true);
});

test("canceling a draft in a search result preserves the collapsed group", async () => {
  setDeclarationGroups();
  const click = (name: string) =>
    act(async () => page.getByRole("button", { name, exact: true }).click());
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await click("Brand");
  expect(checkbox("--accent")).toBeNull();
  await act(async () => userEvent.fill(search, "accent"));
  expect(checkbox("--accent")).not.toBeNull();
  await click("Create Brand");
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  await click("Cancel");
  await act(async () => userEvent.fill(search, ""));
  expect(checkbox("--accent")).toBeNull();
  await click("Brand");
  expect(checkbox("--accent")).not.toBeNull();
});
