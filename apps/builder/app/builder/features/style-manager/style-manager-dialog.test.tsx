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
import { BreakpointsContainer } from "../breakpoints/breakpoints-container";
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
  // Fit the dialog and its native resize handle within Chromium’s 720px viewport.
  await page.viewport(1200, 700);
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
  container.dataset.dialogBoundary = "";
  Object.assign(container.style, { position: "fixed", inset: "40px 0 32px" });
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

test("the dialog can be moved and maximized without losing its editing target", async () => {
  const dialog = page.getByRole("dialog").element();
  const bounds = dialog.getBoundingClientRect();
  const title = page.getByText("Style manager", { exact: true });
  await act(async () =>
    userEvent.dragAndDrop(title.element(), dialog, {
      targetPosition: { x: 80, y: 35 },
    })
  );
  expect(dialog.getBoundingClientRect().top).toBeGreaterThan(bounds.top);
  await act(async () => page.getByRole("button", { name: "Expand" }).click());
  expect(dialog.getBoundingClientRect().width).toBeGreaterThan(bounds.width);
  expect(dialog.getBoundingClientRect().height).toBeGreaterThan(bounds.height);
  await act(async () => title.dblClick());
  expect(dialog.getBoundingClientRect().width).toBe(bounds.width);
  expect(dialog.getBoundingClientRect().height).toBe(bounds.height);
  expect(checkbox("--accent")).not.toBeNull();
});

test("restoring after moving and resizing keeps the new dimensions and position", async () => {
  const dialog = page.getByRole("dialog").element();
  const title = page.getByText("Style manager", { exact: true });
  await act(async () =>
    userEvent.dragAndDrop(title.element(), dialog, {
      targetPosition: { x: 80, y: 35 },
    })
  );
  const initial = dialog.getBoundingClientRect();
  await act(async () =>
    userEvent.dragAndDrop(dialog, dialog, {
      sourcePosition: { x: initial.width - 6, y: initial.height - 6 },
      targetPosition: { x: initial.width - 100, y: initial.height - 100 },
    })
  );
  expect(dialog.getBoundingClientRect().width).toBeLessThan(initial.width);
  expect(dialog.getBoundingClientRect().height).toBeLessThan(initial.height);
  const resized = dialog.getBoundingClientRect();
  await act(async () => title.dblClick());
  await act(async () => title.dblClick());
  expect(dialog.getBoundingClientRect().width).toBe(resized.width);
  expect(dialog.getBoundingClientRect().height).toBe(resized.height);
  expect(dialog.getBoundingClientRect().left).toBe(resized.left);
  expect(dialog.getBoundingClientRect().top).toBe(resized.top);
});

test("restoring a native resize near the boundary preserves its size", async () => {
  const dialog = page.getByRole("dialog").element();
  const bounds = dialog.getBoundingClientRect();
  // The browser's corner handle writes inline dimensions.
  Object.assign((dialog as HTMLElement).style, {
    width: "1170px",
    height: "600px",
  });
  const resized = dialog.getBoundingClientRect();
  expect(resized.height).toBeGreaterThan(bounds.height);
  const title = page.getByText("Style manager", { exact: true });
  await act(async () => title.dblClick());
  const expanded = dialog.getBoundingClientRect();
  const boundary = document
    .querySelector("[data-dialog-boundary]")!
    .getBoundingClientRect();
  expect(expanded.height).toBeGreaterThan(resized.height);
  expect(expanded.width).toBeGreaterThan(resized.width);
  expect(expanded.height).toBeLessThan(boundary.height);
  expect(expanded.width).toBeLessThan(boundary.width);
  await act(async () => title.dblClick());
  expect(dialog.getBoundingClientRect().width).toBe(resized.width);
  expect(dialog.getBoundingClientRect().height).toBe(resized.height);
});

test("a hidden Builder boundary falls back to the viewport", async () => {
  act(() => $isStyleManagerOpen.set(false));
  document.querySelector<HTMLElement>("[data-dialog-boundary]")!.hidden = true;
  await act(async () => $isStyleManagerOpen.set(true));
  const dialog = page.getByRole("dialog").element();
  const bounds = dialog.getBoundingClientRect();
  expect(bounds.height).toBeGreaterThan(0);
  await act(async () => page.getByRole("button", { name: "Expand" }).click());
  expect(dialog.getBoundingClientRect().height).toBeGreaterThan(bounds.height);
  try {
    await act(async () => page.viewport(760, 520));
    await expect
      .poll(() => dialog.getBoundingClientRect().right)
      .toBeLessThanOrEqual(window.innerWidth);
    expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      window.innerHeight
    );
    await act(async () =>
      page.getByText("Style manager", { exact: true }).dblClick()
    );
    expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth
    );
    expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      window.innerHeight
    );
  } finally {
    await act(async () => page.viewport(1200, 700));
  }
});

test("global root and pages share keyboard navigation in Local styles", async () => {
  openSharedLocalStyles();
  const lastPage = page
    .getByRole("button", { name: "Article" })
    .element() as HTMLElement;
  act(() => lastPage.focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  const root = page.getByRole("button", { name: "Global root" }).element();
  expect(document.activeElement).toBe(root);
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(root.getAttribute("aria-selected")).toBe("true");
  expect(checkbox("--accent")).not.toBeNull();
  await act(async () => userEvent.keyboard("{ArrowUp}"));
  expect(document.activeElement).toBe(lastPage);
});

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
    userEvent.fill(
      page.getByRole("textbox", { name: "New property value" }).element(),
      "block"
    )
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
  await act(async () => button("Create Spacing").first().click());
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
    userEvent.fill(
      page.getByRole("textbox", { name: "New property value" }).element(),
      "grid"
    )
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
    page.getByRole("button", { name: "Global root", exact: true }).click()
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

test("selected token tree row fills the sidebar with its checkbox inside", () => {
  const list = page.getByRole("list", { name: "All tokens" }).element();
  const token = page.getByRole("button", { name: "A", exact: true }).element();
  act(() => (token as HTMLElement).click());
  const row = token.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  const localRoot = page
    .getByRole("button", { name: "Global root", exact: true })
    .element()
    .getBoundingClientRect();
  const select = checkbox("Select token A").getBoundingClientRect();
  expect(row.left).toBe(bounds.left);
  expect(row.right).toBe(bounds.right);
  expect(row.left).toBe(localRoot.left);
  expect(row.right).toBe(localRoot.right);
  expect(select.left).toBeGreaterThanOrEqual(row.left);
  expect(select.right).toBeLessThanOrEqual(row.right);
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

test("opening a long sidebar and selecting a token in a collection preserves the scroll position", async () => {
  act(() => {
    $isStyleManagerOpen.set(false);
    const sources = new Map($styleSources.get());
    for (let index = 0; index < 60; index++) {
      const id = `extra-${index}`;
      sources.set(id, { id, name: id, type: "token" });
    }
    sources.set("last", { id: "last", name: "Zebra", type: "token" });
    $styleSources.set(sources);
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [{ id: "cards", name: "Cards", tokenIds: ["last"] }],
        variableGroups: [],
        modes: [],
        siteModeIds: [],
      },
    });
  });
  act(() => $isStyleManagerOpen.set(true));
  const collection = page.getByRole("button", { name: /^Cards/ });
  const isVisible = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return element.contains(
      document.elementFromPoint(rect.x + 2, rect.y + rect.height / 2)
    );
  };
  expect.soft(isVisible(collection.element())).toBe(true);
  await act(async () => collection.click());
  const row = page
    .getByRole("list", { name: "Cards" })
    .getByRole("button", { name: "Zebra", exact: true });
  await act(async () => row.click());
  expect(isVisible(row.element())).toBe(true);
  expect(row.element().getAttribute("aria-selected")).toBe("true");
});

test("token search keeps the active token accessible outside search results", async () => {
  const tokenButton = () =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "A")!;
  act(() => tokenButton().click());
  const search = document.querySelector<HTMLInputElement>(
    'aside input[placeholder="Search..."]'
  )!;
  await act(async () => userEvent.fill(search, "B"));
  expect(checkbox("Select token A")).toBeNull();
  expect(tokenButton()).toBeDefined();
  act(() => tokenButton().click());
  expect(search.value).toBe("");
  expect(checkbox("Select token A")).not.toBeNull();
});

test("sidebar search preserves collection and instance paths and restores collapsed branches", async () => {
  openSharedLocalStyles();
  act(() =>
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        modes: [],
        siteModeIds: [],
        variableGroups: [],
        collections: [
          { id: "cards", name: "Cards", tokenIds: ["b"] },
          { id: "empty", name: "Empty cards", tokenIds: [] },
        ],
      },
    })
  );
  const sidebar = page.getByRole("complementary");
  const search = sidebar.getByPlaceholder("Search...");
  const find = (query: string) => act(async () => search.fill(query));
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  const cards = sidebar.getByRole("list", { name: "Cards" });
  const tokens = sidebar.getByRole("list", { name: "All tokens" });
  await find("CaRdS");
  expect(
    sidebar.getByRole("button", { name: /^Empty cards/ }).elements()
  ).toHaveLength(0);
  expect(
    cards.getByRole("button", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
  expect(tokens.elements()).toHaveLength(0);
  expect(row("Global root").elements()).toHaveLength(0);
  await find("b");
  expect(cards.elements()).toHaveLength(1);
  expect(
    tokens.getByRole("button", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
  await find("link");
  expect(row("Link").elements()).toHaveLength(3);
  expect(row("Article").elements()).toHaveLength(1);
  expect(cards.elements()).toHaveLength(0);
  await find("about");
  expect(row("About").elements()).toHaveLength(1);
  expect(row("Link").elements()).toHaveLength(1);
  expect(row("Home").elements()).toHaveLength(0);
  await find("GLOBAL ROOT");
  expect(row("Global root").elements()).toHaveLength(1);
  expect(row("Link").elements()).toHaveLength(0);
  await find("missing");
  expect(sidebar.getByText("No results").elements()).toHaveLength(1);
  expect(sidebar.getByText("Local styles").elements()).toHaveLength(0);
  await find("");
  expect(row("About").element().getAttribute("aria-expanded")).toBe("false");
  expect(row("Link").elements()).toHaveLength(1);
  expect(cards.elements()).toHaveLength(0);
  expect(
    tokens.getByRole("button", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
});

test("the All tokens header creates a token even when collapsed", async () => {
  const sidebar = page.getByRole("complementary");
  await act(async () =>
    sidebar.getByRole("button", { name: "All tokens", exact: true }).click()
  );
  const add = sidebar.getByRole("button", { name: "New token" });
  expect(add.element().textContent).toBe("");
  await act(async () => add.click());
  const input = sidebar.getByRole("textbox", { name: "New token" });
  await act(async () => input.fill("Brand"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    sidebar
      .getByRole("button", { name: "Brand", exact: true })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  expect($projectSettings.get()?.styleManager?.collections ?? []).toHaveLength(
    0
  );
});

const setConditions = (theme = "Theme") => {
  act(() => {
    $breakpoints.set(
      new Map($breakpoints.get())
        .set("reduce", {
          id: "reduce",
          label: "Motion",
          condition: "prefers-reduced-motion:reduce",
        })
        .set("tablet", { id: "tablet", label: "Tablet", maxWidth: 991 })
        .set("landscape", {
          id: "landscape",
          label: "Landscape",
          maxWidth: 767,
        })
    );
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [],
        variableGroups: [],
        modes: [{ id: "dark", name: theme, value: "dark" }],
        siteModeIds: [],
      },
    });
    $selectedModeIds.set(["dark"]);
  });
};

const conditionsMenu = () =>
  page.getByRole("button", { name: "Breakpoints with custom conditions" });

test.each(["light", "dark"])(
  "sticky section headers match the %s dialog surface",
  (scheme) => {
    const root = document.documentElement;
    const previous = root.dataset.colorScheme;
    root.dataset.colorScheme = scheme;
    try {
      const dialog = page.getByRole("dialog").element();
      const surface = getComputedStyle(dialog).backgroundColor;
      for (const name of [
        "All tokens",
        "Local styles",
        "Variables",
        "Properties",
      ]) {
        const header = page
          .getByRole("button", { name, exact: true })
          .element().parentElement!;
        expect(getComputedStyle(header).position).toBe("sticky");
        expect(getComputedStyle(header).backgroundColor).toBe(surface);
      }
    } finally {
      if (previous === undefined) {
        delete root.dataset.colorScheme;
      } else {
        root.dataset.colorScheme = previous;
      }
    }
  }
);

test("declaration search, viewport widths, conditions, state and creation share one row in that order", () => {
  setConditions();
  const state = page
    .getByRole("textbox", { name: "State" })
    .element()
    .getBoundingClientRect();
  const search = page.getByLabelText("Search...").element().parentElement!;
  expect(search.getBoundingClientRect().width).toBe(144);
  let right = 0;
  for (const control of [
    page.getByLabelText("Search..."),
    page.getByLabelText("Breakpoints", { exact: true }),
    conditionsMenu(),
    page.getByRole("textbox", { name: "State" }),
    page.getByRole("button", { name: "Create", exact: true }),
  ]) {
    const rect = control.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(right);
    right = rect.right;
    expect(rect.bottom).toBeGreaterThan(state.top);
    expect(rect.top).toBeLessThan(state.bottom);
  }
});

test("the closed menu identifies the active breakpoint when the viewport shrinks", async () => {
  const dialog = page.getByRole("dialog").element();
  try {
    await act(async () => page.viewport(414, 700));
    await expect
      .poll(() => dialog.getBoundingClientRect().right)
      .toBeLessThanOrEqual(window.innerWidth);
    await act(async () => conditionsMenu().click());
    await act(async () =>
      page.getByRole("menuitemcheckbox", { name: "Mobile" }).click()
    );
    const trigger = conditionsMenu().element();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-description")).toBe("Mobile");
    expect((trigger as HTMLElement).innerText).toBe("Mobile");
    expect(
      page.getByRole("textbox", { name: "State" }).elements()
    ).toHaveLength(1);
    const search = page
      .getByLabelText("Search...")
      .element()
      .getBoundingClientRect();
    const create = page
      .getByRole("button", { name: "Create", exact: true })
      .element()
      .getBoundingClientRect();
    expect(create.top).toBeLessThan(search.bottom);
    expect(create.right).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().right
    );
  } finally {
    await act(async () => page.viewport(1200, 700));
  }
});

test.each([642, 800, 920])(
  "the narrow toolbar at %i keeps search, active conditions, state and Create on one line",
  async (width) => {
    setConditions("Very long color scheme");
    const dialog = page.getByRole("dialog").element();
    const bounds = dialog.getBoundingClientRect();
    const create = page.getByRole("button", { name: "Create", exact: true });
    const buttonWidth = create.element().getBoundingClientRect().width;
    await act(async () =>
      userEvent.dragAndDrop(dialog, dialog, {
        sourcePosition: { x: bounds.width - 6, y: bounds.height - 6 },
        targetPosition: { x: width, y: bounds.height - 6 },
      })
    );
    expect(dialog.getBoundingClientRect().width).toBeLessThan(width + 10);
    expect(conditionsMenu().element().getAttribute("aria-description")).toBe(
      "Base + Very long color scheme:dark"
    );
    expect((conditionsMenu().element() as HTMLElement).innerText).toBe(
      "Base + dark"
    );
    const search = page
      .getByLabelText("Search...")
      .element()
      .getBoundingClientRect();
    expect(create.element().getBoundingClientRect().width).toBe(buttonWidth);
    const right = dialog.getBoundingClientRect().right;
    for (const control of [
      conditionsMenu(),
      page.getByRole("textbox", { name: "State" }),
      page.getByRole("button", { name: "Create", exact: true }),
    ]) {
      const rect = control.element().getBoundingClientRect();
      expect(rect.right).toBeLessThanOrEqual(right);
      expect(rect.bottom).toBeGreaterThan(search.top);
      expect(rect.top).toBeLessThan(search.bottom);
    }
    await act(async () => conditionsMenu().click());
    expect(
      page.getByRole("menuitemcheckbox", { name: "Mobile" }).elements()
    ).toHaveLength(1);
    expect(
      page
        .getByRole("menuitemcheckbox", { name: "dark" })
        .element()
        .getAttribute("aria-checked")
    ).toBe("true");
  }
);

test("the breakpoint menu separates viewport widths, custom conditions and independent modes", async () => {
  setConditions();
  await act(async () => conditionsMenu().click());
  const menu = page.getByRole("menu");
  const check = (name: string) => menu.getByRole("menuitemcheckbox", { name });
  const items = menu
    .element()
    .querySelectorAll('[role="menuitemcheckbox"],[role="separator"]');
  const index = (name: string) =>
    Array.from(items).indexOf(check(name).element());
  for (const name of ["Motion", "dark"]) {
    expect(items[index(name) - 1].getAttribute("role")).toBe("separator");
  }
  expect(index("Motion")).toBeGreaterThan(index("Mobile"));
  expect(index("dark")).toBeGreaterThan(index("Motion"));
  await act(async () => check("Motion").click());
  expect($selectedBreakpointId.get()).toBe("reduce");
  expect($selectedModeIds.get()).toEqual(["dark"]);
  await act(async () => conditionsMenu().click());
  await act(async () => check("dark").click());
  expect($selectedModeIds.get()).toEqual([]);
  expect($selectedBreakpointId.get()).toBe("reduce");
  await act(async () =>
    menu.getByRole("menuitem", { name: "Manage modes" }).click()
  );
  await act(async () => page.getByLabelText("New mode name").fill("Density"));
  await act(async () => page.getByLabelText("New mode value").fill("Compact"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    $projectSettings.get()?.styleManager?.modes.map((mode) => mode.name)
  ).toEqual(["Theme", "Density"]);
  await act(async () => userEvent.keyboard("{Escape}"));
  expect($isStyleManagerOpen.get()).toBe(true);
});

test("the canvas menu keeps element modes separate from Style Manager and the breakpoint editor opens once", async () => {
  openSharedLocalStyles();
  setConditions();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <BreakpointsContainer />
        </TooltipProvider>
      )
    );
    await act(async () =>
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Breakpoints with custom conditions" })
        .click()
    );
    expect(document.querySelectorAll("[role=menu]")).toHaveLength(1);
    expect(page.getByText("Element mode").elements()).toHaveLength(0);
    await act(async () => userEvent.keyboard("{End}"));
    expect(document.activeElement?.textContent).toBe("Edit breakpoints");
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(
      page.getByRole("button", { name: "Add breakpoint" }).elements()
    ).toHaveLength(1);
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect
      .poll(
        () =>
          document.activeElement ===
          page
            .getByRole("dialog")
            .getByRole("button", { name: "Breakpoints with custom conditions" })
            .element()
      )
      .toBe(true);
    act(() => $isStyleManagerOpen.set(false));
    await act(async () => conditionsMenu().click());
    expect(page.getByText("Element mode").elements()).toHaveLength(1);
    const condition = page.getByText("prefers-reduced-motion:reduce").element();
    expect(condition.scrollWidth).toBeLessThanOrEqual(condition.clientWidth);
    await act(async () => userEvent.keyboard("{End}{Enter}"));
    expect(
      page.getByRole("button", { name: "Add breakpoint" }).elements()
    ).toHaveLength(1);
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect
      .poll(() => document.activeElement === conditionsMenu().element())
      .toBe(true);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test.each([
  ["Variables", "New CSS variable", "New CSS variable name"],
  ["Properties", "Add property", "New property name"],
])(
  "adding to collapsed %s appends a focused draft",
  async (section, action, field) => {
    await act(async () =>
      page.getByRole("button", { name: section, exact: true }).click()
    );
    const add = page.getByRole("button", { name: action, exact: true });
    await act(async () => add.click());
    const input = page.getByLabelText(field).element();
    const list = page.getByRole("list", { name: section }).element();
    expect(list.lastElementChild?.contains(input)).toBe(true);
    expect(document.activeElement === input).toBe(true);
    const row = list.lastElementChild!;
    expect(row.querySelector('[aria-label="Create"]')).toBeNull();
    expect(
      page.getByRole("button", { name: "Cancel", exact: true }).elements()
    ).toHaveLength(0);
    const columns = (element: Element) =>
      getComputedStyle(element).gridTemplateColumns;
    expect(columns(row)).toBe(columns(list.firstElementChild!));
    expect(add.element().textContent).toBe("");
  }
);

test.each([
  "click",
  "highlight then click outside",
  "tab",
  "select",
  "select with Tab",
  "cancel",
])(
  "a matching variable suggestion keeps the chosen CSS value on %s",
  async (action) => {
    const variable: StyleDecl = {
      ...gapDeclarations(1)[0],
      property: "--red",
      value: { type: "unparsed", value: "#f00" },
    };
    act(() =>
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(variable), variable)
      )
    );
    await act(async () =>
      page.getByRole("button", { name: "Add property", exact: true }).click()
    );
    await act(async () => userEvent.keyboard("color{Tab}red"));
    const option = page.getByRole("option", { name: "--red" });
    expect(option.elements()).toHaveLength(1);
    if (action === "cancel") {
      await act(async () => userEvent.keyboard("{Escape}"));
      if (page.getByLabelText("New property name").elements().length) {
        await act(async () => userEvent.keyboard("{Escape}"));
      }
      expect(page.getByLabelText("New property name").elements()).toHaveLength(
        0
      );
      expect(checkbox("color")).toBeNull();
      expect($isStyleManagerOpen.get()).toBe(true);
      return;
    }
    if (action === "select") {
      await act(async () => option.click());
    } else if (action === "select with Tab") {
      await act(async () => userEvent.keyboard("{ArrowDown}{Tab}"));
    } else if (action === "tab") {
      await act(async () => userEvent.keyboard("{Tab}"));
    } else {
      if (action === "highlight then click outside") {
        await act(async () => userEvent.keyboard("{ArrowDown}"));
      }
      await act(async () =>
        page.getByLabelText("Search...", { exact: true }).click()
      );
    }
    const value = [...$styles.get().values()].find(
      (item) => item.property === "color"
    )?.value;
    if (action === "select" || action === "select with Tab") {
      expect(value).toEqual({ type: "var", value: "red" });
    } else {
      expect(value).toEqual({ type: "keyword", value: "red" });
    }
  }
);

test.each([
  ["width", "20"],
  ["color", "abc"],
])(
  "CSS normalization with a matching suggestion for %s",
  async (property, raw) => {
    const variable: StyleDecl = {
      ...gapDeclarations(1)[0],
      property: `--space-${raw}`,
      value: { type: "unparsed", value: "1px" },
    };
    act(() =>
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(variable), variable)
      )
    );
    await act(async () =>
      page.getByRole("button", { name: "Add property", exact: true }).click()
    );
    await act(async () => userEvent.keyboard(`${property}{Tab}${raw}`));
    expect(
      page.getByRole("option", { name: variable.property }).elements()
    ).toHaveLength(1);
    await act(async () => userEvent.keyboard("{Tab}"));
    const value = [...$styles.get().values()].find(
      (item) => item.property === property
    )?.value;
    if (property === "width") {
      expect(value).toEqual({ type: "unit", value: 20, unit: "px" });
    } else {
      expect(value?.type).toBe("color");
    }
  }
);

test("the new property value uses the CSS editor and Enter resolves a length", async () => {
  await act(async () =>
    page.getByRole("button", { name: "Add property", exact: true }).click()
  );
  await act(async () => userEvent.keyboard("width{Tab}"));
  const input = page
    .getByRole("textbox", { name: "New property value" })
    .element();
  expect(document.activeElement === input).toBe(true);
  await act(async () => userEvent.fill(input, "20"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    [...$styles.get().values()].find((item) => item.property === "width")?.value
  ).toEqual({ type: "unit", value: 20, unit: "px" });
});

test.each([
  ["border-color", "red green", "tuple"],
  ["stroke", "url(#paint)", "image"],
  ["fill", "url(#paint) red", "tuple"],
])(
  "a new %s declaration accepts its full CSS value",
  async (property, value, type) => {
    await act(async () =>
      page.getByRole("button", { name: "Add property", exact: true }).click()
    );
    await act(async () =>
      page.getByLabelText("New property name").fill(property)
    );
    await act(async () =>
      page.getByRole("textbox", { name: "New property value" }).fill(value)
    );
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(checkbox(property)).not.toBeNull();
    expect(
      [...$styles.get().values()].some((decl) => decl.value.type === type)
    ).toBe(true);
  }
);

test("an empty normalized CSS variable value leaves the draft editable", async () => {
  await act(async () =>
    page.getByRole("button", { name: "New CSS variable", exact: true }).click()
  );
  await act(async () =>
    page.getByLabelText("New CSS variable name").fill("--new")
  );
  const value = page.getByRole("textbox", { name: "New CSS variable value" });
  for (const empty of [" ", ";"]) {
    await act(async () => value.fill(empty));
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(checkbox("--new")).toBeNull();
    expect(value.elements()).toHaveLength(1);
  }
  await act(async () => value.fill("red"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(checkbox("--new")).not.toBeNull();
});

test("starting the next declaration clears the previous invalid value", async () => {
  const add = page.getByRole("button", { name: "Add property", exact: true });
  await act(async () => add.click());
  const name = page.getByLabelText("New property name");
  await act(async () => name.fill("width"));
  const value = page.getByRole("textbox", { name: "New property value" });
  await act(async () => value.fill("invalid-width"));
  await act(async () => userEvent.keyboard("{Enter}"));
  await act(async () => add.click());
  expect((name.element() as HTMLInputElement).value).toBe("");
  expect((value.element() as HTMLInputElement).value).toBe("");
});

test("leaving an unnamed draft discards it and an invalid value is never saved", async () => {
  const add = page.getByRole("button", { name: "Add property", exact: true });
  const name = page.getByLabelText("New property name");
  await act(async () => add.click());
  await act(async () =>
    page.getByLabelText("Search...", { exact: true }).click()
  );
  expect(name.elements()).toHaveLength(0);
  await act(async () => add.click());
  await act(async () => userEvent.keyboard("width{Enter}invalid-width{Enter}"));
  expect(checkbox("width")).toBeNull();
  const value = page.getByRole("textbox", { name: "New property value" });
  expect(document.activeElement).toBe(value.element());
  await act(async () => value.fill("28px"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(checkbox("width")).not.toBeNull();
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
  await act(async () => userEvent.keyboard("{Escape}"));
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
  expect(
    page
      .getByRole("list", { name: "Cards" })
      .element()
      .contains(document.activeElement)
  ).toBe(true);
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
  await act(async () =>
    page.getByRole("button", { name: "All tokens", exact: true }).click()
  );
  const toggle = () =>
    act(async () => page.getByRole("button", { name: /^Cards/ }).click());
  const all = () => checkbox("Select all tokens");
  await toggle();
  act(() => checkbox("Select token A").click());
  expect(all().getAttribute("aria-checked")).toBe("true");
  await toggle();
  expect(all()).toBeNull();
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

test("a group draft stays visible through search and clears if the group disappears", async () => {
  setDeclarationGroups();
  await act(async () =>
    page.getByRole("button", { name: "Create Brand" }).first().click()
  );
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  const name = page.getByLabelText("New property name");
  await act(async () => name.fill("width"));
  await act(async () =>
    page.getByLabelText("Search...").fill("does-not-exist")
  );
  expect((name.element() as HTMLInputElement).value).toBe("width");
  const group = page.getByRole("group", { name: "Brand" });
  await act(async () =>
    group.getByRole("button", { name: "Delete", exact: true }).click()
  );
  expect(name.elements()).toHaveLength(0);
  expect(page.getByText("No results", { exact: true }).elements()).toHaveLength(
    1
  );
  await act(async () => userEvent.keyboard("{Escape}"));
  await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
});

test("only the hovered or focused group reveals its delete action", async () => {
  setDeclarationGroups();
  const group = page.getByRole("group", { name: "Brand" });
  const button = group.getByRole("button", { name: "Delete", exact: true });
  const title = group.getByRole("button", { name: "Brand", exact: true });
  const other = page.getByRole("button", { name: "Layout", exact: true });
  await other.hover();
  expect(getComputedStyle(button.element()).opacity).toBe("0");
  await title.hover();
  expect(getComputedStyle(button.element()).opacity).toBe("1");
  await other.hover();
  act(() => (title.element() as HTMLElement).focus());
  expect(getComputedStyle(button.element()).opacity).toBe("1");
  expect(
    group.getByRole("button", { name: "Create Brand" }).elements()
  ).toHaveLength(2);
});

test("the plus after a group's last row adds a focused variable to that group", async () => {
  setDeclarationGroups();
  const group = page.getByRole("group", { name: "Brand" });
  const add = group.getByRole("button", { name: "Create Brand" }).last();
  expect(add.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    checkbox("--accent").getBoundingClientRect().bottom
  );
  await act(async () => add.click());
  await act(async () =>
    page.getByRole("menuitem", { name: "New CSS variable" }).click()
  );
  const name = page.getByLabelText("New CSS variable name").element();
  await expect.poll(() => document.activeElement === name).toBe(true);
  const list = group.getByRole("list", { name: "Variables" }).element();
  expect(list.lastElementChild?.contains(name)).toBe(true);
  await act(async () => userEvent.fill(name, "font"));
  await act(async () =>
    userEvent.fill(
      page.getByRole("textbox", { name: "New CSS variable value" }).element(),
      "1rem / 1.5 system-ui"
    )
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(group.element().contains(checkbox("--font"))).toBe(true);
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
  await act(async () =>
    page.getByRole("button", { name: "Create Brand" }).first().click()
  );
  await act(async () =>
    page.getByRole("menuitem", { name: "Add property" }).click()
  );
  await act(async () =>
    page.getByLabelText("New property name").fill("height")
  );
  await act(async () => userEvent.fill(search, ""));
  expect(page.getByLabelText("New property name").elements()).toHaveLength(1);
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(checkbox("--accent")).toBeNull();
  await click("Brand");
  expect(checkbox("--accent")).not.toBeNull();
});
