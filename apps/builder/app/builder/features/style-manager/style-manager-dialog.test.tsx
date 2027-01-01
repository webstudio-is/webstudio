import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { page, userEvent } from "@vitest/browser/context";
import { beforeAll, beforeEach, expect, test } from "vitest";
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
} from "~/shared/nano-states";
import {
  $breakpoints,
  $projectSettings,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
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
  // Vitest's 414px default leaves only 86px beside the Builder sidebar.
  await page.viewport(1200, 820);
});

beforeEach(async () => {
  const breakpointId = $selectedBreakpointId.get();
  $selectedBreakpointId.set("base");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const breakpoints = $breakpoints.get();
  const sources = $styleSources.get();
  const selections = $styleSourceSelections.get();
  const styles = $styles.get();
  const settings = $projectSettings.get();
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
    $projectSettings.set(settings);
    $styleSources.set(sources);
    $styleSourceSelections.set(selections);
    $breakpoints.set(breakpoints);
    $selectedBreakpointId.set(breakpointId);
  };
});

const checkbox = (label: string) =>
  document.querySelector<HTMLButtonElement>(
    `[role="dialog"] [role="checkbox"][aria-label="${label}"]`
  )!;

test("long sections stay in order and each list reveals all checkboxes during selection", async () => {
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
  const last = variables[variables.length - 1];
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
  const accentRow = checkbox("--accent").parentElement!;
  expect(
    Array.from(accentRow.querySelectorAll("span")).some(
      (span) => getComputedStyle(span).backgroundColor === "rgb(255, 0, 0)"
    )
  ).toBe(true);
  expect(accentRow.textContent).not.toContain("Suggested:");
  for (const [first, other, master] of [
    ["Select token A", "Select token B", "Select all tokens"],
    ["--gap-0", "--gap-1", "Select all"],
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

test("canceling a draft in a search result preserves the collapsed group", async () => {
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
        ],
        modes: [],
        siteModeIds: [],
      },
    });
  });
  const click = (name: string) =>
    act(async () => page.getByRole("button", { name, exact: true }).click());
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await act(async () => page.getByText("Brand", { exact: true }).click());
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
  await act(async () => page.getByText("Brand", { exact: true }).click());
  expect(checkbox("--accent")).not.toBeNull();
});
