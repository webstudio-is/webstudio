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
  $allSelectedInstanceSelectors,
  selectInstance,
  selectInstances,
  $selectedModeIds,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $pages,
  $projectSettings,
  $props,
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
  const props = $props.get();
  const pages = $pages.get();
  const instances = $instances.get();
  const selected = $allSelectedInstanceSelectors.get();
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
    $instances.set(instances);
    selectInstances(selected);
    $projectSettings.set(settings);
    $props.set(props);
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

const openSharedLocalStyles = () => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  pages.pages.set("about", {
    ...pages.pages.get(pages.homePageId)!,
    id: "about",
    name: "About",
    path: "/about",
    rootInstanceId: "about-body",
  });
  pages.pageTemplates = new Map([
    [
      "template",
      {
        ...pages.pages.get(pages.homePageId)!,
        id: "template",
        name: "Article",
        rootInstanceId: "template-body",
      },
    ],
  ]);
  const sources = new Map($styleSources.get());
  const styles = new Map($styles.get());
  for (const [styleSourceId, property] of [
    ["earlier", "--gap-0"],
    ["later", "--space"],
    ["orphan", "--lost"],
  ] as const) {
    sources.set(styleSourceId, { id: styleSourceId, type: "local" });
    const decl: StyleDecl = {
      ...gapDeclarations(1)[0],
      styleSourceId,
      property,
    };
    styles.set(getStyleDeclKey(decl), decl);
  }
  const selections = new Map($styleSourceSelections.get());
  selections.set("link", {
    instanceId: "link",
    values: ["a", "earlier", "later"],
  });
  selections.set("unused", { instanceId: "unused", values: ["a"] });
  selections.set("orphan", { instanceId: "orphan", values: ["orphan"] });
  act(() => {
    $isStyleManagerOpen.set(false);
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [],
        variableGroups: [],
        modes: [],
        siteModeIds: [],
      },
    });
    $pages.set(pages);
    $instances.set(
      new Map(
        (
          [
            ["body", "Body", ["slot", "unused"]],
            ["about-body", "Body", ["slot"]],
            ["template-body", "Body", ["slot"]],
            ["slot", "Slot", ["fragment"]],
            ["fragment", "Fragment", ["link"]],
            ["link", "Link", []],
            ["unused", "Image", []],
            ["orphan", "Text", []],
          ] satisfies [string, string, string[]][]
        ).map(([id, component, children]) => [
          id,
          {
            id,
            type: "instance",
            component,
            children: children.map((value) => ({ type: "id", value })),
          },
        ])
      )
    );
    selectInstance(["link", "fragment", "slot", "body"]);
    $styleSources.set(sources);
    $styles.set(styles);
    $styleSourceSelections.set(selections);
  });
  act(() => $isStyleManagerOpen.set(true));
  return { styles, selections, sources };
};

test("local styles follow the selected element across shared paths without editing tokens or root", async () => {
  const { styles, selections, sources } = openSharedLocalStyles();
  const buttons = (name: string) =>
    page
      .getByRole("button", { name, exact: true })
      .elements() as HTMLButtonElement[];
  expect(buttons("Home")).toHaveLength(1);
  expect(
    buttons("Home")[0].compareDocumentPosition(buttons("B")[0]) &
      Node.DOCUMENT_POSITION_PRECEDING
  ).toBeTruthy();
  expect(buttons("About")).toHaveLength(1);
  expect(buttons("Article")).toHaveLength(1);
  expect(buttons("Slot")).toHaveLength(1);
  act(() => buttons("About")[0].click());
  act(() => buttons("Article")[0].click());
  expect(buttons("Slot")).toHaveLength(3);
  expect(buttons("Fragment")).toHaveLength(0);
  expect(buttons("Image")).toHaveLength(0);
  expect(buttons("Text")).toHaveLength(0);
  const links = buttons("Link");
  expect(links).toHaveLength(3);
  expect(links[0].getAttribute("aria-selected")).toBe("true");
  expect(checkbox("--space")).not.toBeNull();
  expect(checkbox("--accent")).toBeNull();
  act(() => links[1].click());
  expect(links[1].getAttribute("aria-selected")).toBe("true");
  expect($styles.get()).toBe(styles);
  const input = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Value for --gap-0"]'
    )!;
  await act(async () => userEvent.fill(input(), "23"));
  await act(async () => userEvent.keyboard("{Enter}"));
  const key = getStyleDeclKey({
    ...gapDeclarations(1)[0],
    styleSourceId: "earlier",
  });
  const expected = new Map(styles);
  expected.set(key, {
    ...styles.get(key)!,
    value: { type: "unit", unit: "px", value: 23 },
  });
  expect($styles.get()).toEqual(expected);
  act(() => links[0].click());
  expect(input().value).toBe("23");
  await act(async () => userEvent.fill(input(), ""));
  await act(async () => userEvent.keyboard("{Backspace}"));
  expected.delete(key);
  expect($styles.get()).toEqual(expected);
  expect($styleSourceSelections.get()).toBe(selections);
  expect($styleSources.get()).toBe(sources);
});

test("resetting the final local declaration keeps the next edit on the element", async () => {
  const rootStyles = $styles.get();
  openSharedLocalStyles();
  act(() => checkbox("--gap-0").click());
  act(() => checkbox("--space").click());
  const click = (name: string) =>
    act(async () => page.getByRole("button", { name, exact: true }).click());
  await click("Reset value");
  expect(checkbox("--accent")).toBeNull();
  expect(
    page
      .getByRole("button", { name: "Link" })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  await click("Create");
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  await act(async () =>
    userEvent.fill(
      page.getByLabelText("New property name").element(),
      "display"
    )
  );
  await act(async () =>
    userEvent.fill(page.getByLabelText("New property value").element(), "block")
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  const edited = [...$styles.get().values()].filter(
    (decl) => decl.property === "display"
  );
  expect(edited.map((decl) => decl.styleSourceId)).toEqual(["local", "later"]);
  for (const [key, decl] of rootStyles) {
    expect($styles.get().get(key)).toEqual(decl);
  }
});

test("a local group belongs to its declaration source and survives unrelated resets", async () => {
  openSharedLocalStyles();
  act(() => checkbox("--gap-0").click());
  await act(async () =>
    page.getByRole("button", { name: "Group", exact: true }).click()
  );
  await act(async () =>
    userEvent.fill(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="New group"]'
      )!,
      "Spacing"
    )
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  const groups = () => $projectSettings.get()?.styleManager?.variableGroups;
  expect.soft(groups()?.[0]?.styleSourceId).toBe("earlier");
  act(() => checkbox("--space").click());
  await act(async () =>
    page.getByRole("button", { name: "Reset value", exact: true }).click()
  );
  expect(groups()?.[0]?.variables).toEqual(["--gap-0"]);
  expect(
    page
      .getByRole("group", { name: "Spacing" })
      .element()
      .contains(checkbox("--gap-0"))
  ).toBe(true);
});

test("local groups only accept moves and new declarations on their source", async () => {
  openSharedLocalStyles();
  const settings = $projectSettings.get()!;
  const variableGroups = [
    {
      id: "spacing",
      name: "Spacing",
      styleSourceId: "earlier",
      variables: ["--gap-0"],
    },
    { id: "layout", name: "Layout", styleSourceId: "later", variables: [] },
  ];
  act(() =>
    $projectSettings.set({
      ...settings,
      styleManager: { ...settings.styleManager!, variableGroups },
    })
  );
  const grip = checkbox("--gap-0").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await act(async () =>
    userEvent.dragAndDrop(grip, button("Layout").element())
  );
  expect($projectSettings.get()?.styleManager?.variableGroups).toEqual(
    variableGroups
  );
  act(() => checkbox("--gap-0").click());
  act(() => checkbox("--space").click());
  expect((button("Group").element() as HTMLButtonElement).disabled).toBe(true);
  await act(async () => button("Move").click());
  expect(
    page
      .getByRole("menuitem")
      .elements()
      .map((item) => item.textContent)
  ).toEqual(["Ungroup"]);
  await act(async () => userEvent.keyboard("{Escape}"));
  await act(async () => button("Create Spacing").click());
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  await act(async () =>
    userEvent.fill(
      page.getByLabelText("New property name").element(),
      "display"
    )
  );
  await act(async () =>
    userEvent.fill(page.getByLabelText("New property value").element(), "grid")
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    $projectSettings.get()?.styleManager?.variableGroups[0].variables
  ).toEqual(["--gap-0", "display"]);
  expect(
    [...$styles.get().values()]
      .filter((decl) => decl.property === "display")
      .map((decl) => decl.styleSourceId)
  ).toEqual(["local", "earlier"]);
});

const showsColor = (property: string, color: string) =>
  Array.from(checkbox(property).parentElement!.querySelectorAll("span")).some(
    (span) => getComputedStyle(span).backgroundColor === color
  );

test("local variable previews use the shared occurrence's attached token and ancestors", () => {
  const { styles, selections } = openSharedLocalStyles();
  const next = new Map(styles);
  const declarations: StyleDecl[] = [
    {
      styleSourceId: "earlier",
      breakpointId: "base",
      property: "--preview",
      value: { type: "var", value: "tone" },
    },
    {
      styleSourceId: "a",
      breakpointId: "base",
      property: "--tone",
      value: { type: "var", value: "accent" },
    },
    {
      styleSourceId: "b",
      breakpointId: "base",
      property: "--accent",
      value: { type: "unparsed", value: "#0000ff" },
    },
  ];
  for (const decl of declarations) {
    next.set(getStyleDeclKey(decl), decl);
  }
  act(() => {
    $styles.set(next);
    $styleSourceSelections.set(
      new Map(selections).set("about-body", {
        instanceId: "about-body",
        values: ["b"],
      })
    );
  });
  expect(showsColor("--preview", "rgb(255, 0, 0)")).toBe(true);
  act(() =>
    (
      page.getByRole("button", { name: "About" }).element() as HTMLElement
    ).click()
  );
  act(() =>
    (
      page.getByRole("button", { name: "Link" }).elements()[1] as HTMLElement
    ).click()
  );
  expect(showsColor("--preview", "rgb(0, 0, 255)")).toBe(true);
});

test("local references preview the winning section mode while editing the base value", () => {
  const { styles } = openSharedLocalStyles();
  const settings = $projectSettings.get()!;
  const accent: StyleDecl = {
    styleSourceId: "later",
    breakpointId: "base",
    property: "--accent",
    value: { type: "unparsed", value: "#ff0000" },
  };
  const declarations: StyleDecl[] = [
    accent,
    {
      ...accent,
      modes: ["dark"],
      value: { type: "unparsed", value: "#0000ff" },
    },
    {
      ...accent,
      property: "--direct",
      value: { type: "var", value: "accent" },
    },
    {
      ...accent,
      property: "--nested",
      value: { type: "var", value: "direct" },
    },
  ];
  const next = new Map(styles);
  for (const decl of declarations) {
    next.set(getStyleDeclKey(decl), decl);
  }
  act(() => {
    $projectSettings.set({
      ...settings,
      styleManager: {
        ...settings.styleManager!,
        modes: [{ id: "dark", name: "Theme", value: "dark" }],
      },
    });
    $props.set(
      new Map($props.get()).set("theme", {
        id: "theme",
        instanceId: "body",
        type: "string",
        name: "data-theme",
        value: "dark",
      })
    );
    $styles.set(next);
  });
  expect(showsColor("--accent", "rgb(255, 0, 0)")).toBe(true);
  expect.soft(showsColor("--direct", "rgb(0, 0, 255)")).toBe(true);
  expect(showsColor("--nested", "rgb(0, 0, 255)")).toBe(true);
});

test("switching targets discards an invalid intermediate value for a shared property", async () => {
  const { styles } = openSharedLocalStyles();
  const input = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Value for --gap-0"]'
    )!;
  await act(async () => userEvent.fill(input(), "invalid-dimension"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(input().value).toBe("invalid-dimension");
  await act(async () =>
    page.getByRole("button", { name: ":root", exact: true }).click()
  );
  expect(input().value).toBe("0");
  expect($styles.get()).toEqual(styles);
});

test("hidden declarations show stored values and a mixed hidden layer list cannot be overwritten", async () => {
  const display: StyleDecl = {
    styleSourceId: "local",
    breakpointId: "base",
    property: "display",
    value: { type: "keyword", value: "grid", hidden: true },
  };
  const durations: StyleDecl = {
    styleSourceId: "local",
    breakpointId: "base",
    property: "animationDuration",
    value: {
      type: "layers",
      value: [
        { type: "unit", value: 1, unit: "s", hidden: true },
        { type: "unit", value: 2, unit: "s" },
      ],
    },
  };
  act(() =>
    $styles.set(
      new Map([display, durations].map((decl) => [getStyleDeclKey(decl), decl]))
    )
  );
  const input = (property: string) =>
    document.querySelector<HTMLInputElement>(
      `input[aria-label="Value for ${property}"]`
    )!;
  expect.soft(input("animation-duration").value).toBe("1s, 2s");
  expect.soft(input("animation-duration").readOnly).toBe(true);
  expect.soft(input("display").value).toBe("grid");
  await act(async () => userEvent.fill(input("display"), "block"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(input("display").value).toBe("block");
  expect($styles.get().get(getStyleDeclKey(display))?.value).toEqual({
    type: "keyword",
    value: "block",
    hidden: true,
  });
  expect($styles.get().get(getStyleDeclKey(durations))).toEqual(durations);
});

test("bulk tools appear only during selection and empty declaration categories stay hidden", () => {
  expect(page.getByText("Select all", { exact: true }).elements()).toHaveLength(
    0
  );
  act(() => checkbox("Select token A").click());
  expect(checkbox("Select all tokens").getAttribute("aria-checked")).toBe(
    "mixed"
  );
  act(() =>
    (
      page
        .getByRole("button", { name: "A", exact: true })
        .element() as HTMLElement
    ).click()
  );
  expect(
    page.getByRole("button", { name: "Variables", exact: true }).elements()
  ).toHaveLength(0);
  expect(
    page.getByRole("button", { name: "Properties", exact: true }).elements()
  ).toHaveLength(0);
});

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
    page.getByRole("textbox", { name: "State", exact: true }).fill(":hover")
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
    const state = page.getByRole("textbox", { name: "State", exact: true });
    const field = state.element() as HTMLInputElement;
    const value = () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Value for --gap-0"]'
      )!.value;
    await act(async () => state.fill(":checked"));
    await act(async () => userEvent.keyboard(key));
    expect.soft(field.value).toBe(":checked");
    expect(value()).toBe("11");
    await act(async () => state.fill(""));
    await act(async () => userEvent.keyboard(key));
    expect(field.value).toBe("");
    expect(field.placeholder).toBe("Default");
    expect(value()).toBe("0");
    act(() => field.focus());
    await act(async () => userEvent.keyboard("{ArrowDown}"));
    await act(async () => page.getByRole("option", { name: ":hover" }).click());
    await act(async () => state.click());
    await act(async () => userEvent.keyboard("{Tab}"));
    expect(field.value).toBe(":hover");
  }
);

test("untyped colors display a swatch without a persistent suggestion", () => {
  const accentRow = checkbox("--accent").parentElement!;
  expect(showsColor("--accent", "rgb(255, 0, 0)")).toBe(true);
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
    expect(checkbox(master)).toBeNull();
    expect(checkbox(first).getAttribute("aria-checked")).toBe("false");
  }
});

test("arrow keys move between tokens without changing the editing target", async () => {
  const token = (name: string) =>
    page.getByRole("button", { name, exact: true }).element() as HTMLElement;
  act(() => token("A").click());
  act(() => token("A").focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement).toBe(token("B"));
  expect(token("A").getAttribute("aria-selected")).toBe("true");
});

test("the selected token stays visible just once when scrolling past duplicate names", async () => {
  const sources = new Map($styleSources.get());
  sources.set("other", { type: "token", id: "other", name: "A" });
  for (let index = 0; index < 40; index++) {
    const id = `extra-${index}`;
    sources.set(id, { type: "token", id, name: id });
  }
  act(() => {
    $styleSources.set(sources);
  });
  const list = page.getByRole("list", { name: "All tokens" });
  const [first, second] = list
    .element()
    .querySelectorAll<HTMLButtonElement>("[data-list-item]");
  expect.soft(first.textContent).not.toBe(second.textContent);
  act(() => second.click());
  expect(second.getAttribute("aria-selected")).toBe("true");
  expect(
    page.getByText(second.textContent!, { exact: true }).elements()
  ).toHaveLength(1);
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
  await expect.poll(() => label.elements().some(isVisible)).toBe(true);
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
  act(() =>
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [{ id: "cards", name: "Cards", tokenIds: ["a"] }],
        variableGroups: [],
        modes: [],
        siteModeIds: [],
      },
    })
  );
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
  expect(page.getByText("Ungrouped", { exact: true }).elements()).toHaveLength(
    0
  );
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
  act(() => checkbox("display").click());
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
  expect(all()).toBeNull();
  act(() => checkbox("display").click());
  await toggleSection("Variables", false);
  expect(checkbox("--accent").getAttribute("aria-checked")).toBe("false");
  expect(all().getAttribute("aria-checked")).toBe("mixed");
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await toggleSection("Variables", true);
  expect(checkbox("--accent")).toBeNull();
  await act(async () => userEvent.fill(search, "accent"));
  expect(all()).toBeNull();
  act(() => checkbox("--accent").click());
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

test("tree keyboard navigation moves from collections through tokens", async () => {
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
  const collection = page
    .getByRole("button", { name: /^Cards/ })
    .element() as HTMLElement;
  act(() => collection.focus());
  await act(async () => userEvent.keyboard("{ArrowRight}"));
  expect(checkbox("Select token A")).not.toBeNull();
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement?.textContent).toBe("A");
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement?.textContent).toBe("B");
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
  act(() => checkbox("Select token B").click());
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
  const grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!;
  const layout = page
    .getByRole("group", { name: "Layout", exact: true })
    .element();
  const pane = layout.parentElement!;
  await act(async () =>
    userEvent.dragAndDrop(grip, pane, {
      targetPosition: {
        x: 40,
        y:
          layout.getBoundingClientRect().bottom -
          pane.getBoundingClientRect().top +
          10,
      },
    })
  );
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
