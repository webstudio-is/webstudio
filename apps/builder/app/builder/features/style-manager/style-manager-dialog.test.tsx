import { createEmptyStyleManagerSettings } from "@webstudio-is/sdk";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { page, userEvent } from "@vitest/browser/context";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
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
  $selectedPageId,
  $allSelectedInstanceSelectors,
  selectInstance,
  selectInstances,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $pages,
  $styleManager,
  $props,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { setStyleSourceLocked } from "~/builder/shared/style-source-actions";
import { getSetting, setSetting } from "~/builder/shared/client-settings";
import { BreakpointsContainer } from "../breakpoints/breakpoints-container";
import { sections as styleSections } from "~/builder/features/style-panel/sections";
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
  const preferences = getSetting("styleManager");
  setSetting("styleManager", { ...preferences, tab: "globalRoot" });
  const breakpointId = $selectedBreakpointId.get();
  const pageId = $selectedPageId.get();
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
  const settings = $styleManager.get();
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
        <StyleManagerDialog styleSections={styleSections} />
      </TooltipProvider>
    )
  );
  return () => {
    act(() => root.unmount());
    container.remove();
    setSetting("styleManager", preferences);
    $isStyleManagerOpen.set(false);
    $styles.set(styles);
    $pages.set(pages);
    $instances.set(instances);
    $selectedPageId.set(pageId);
    selectInstances(selected);
    $styleManager.set(settings);
    $props.set(props);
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

const tab = (name: string) => page.getByRole("tab", { name, exact: true });
const selectTab = (name: string) =>
  act(() => (tab(name).element() as HTMLElement).focus());

const openSharedLocalStyles = (expand = true) => {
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
    $styleManager.set({
      collections: [],
      groups: [],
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
  if (expand) {
    selectTab("Local styles");
  }
  return { styles, selections, sources };
};

test("search scope control is centered within the search field", () => {
  const search = page.getByPlaceholder("Search...").element();
  const field = search.parentElement!;
  const button = field.querySelector<HTMLButtonElement>(
    "button[aria-haspopup=menu]"
  )!;
  expect(button.querySelector("svg")).not.toBeNull();
  const fieldRect = field.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  expect(buttonRect.top + buttonRect.height / 2).toBeCloseTo(
    fieldRect.top + fieldRect.height / 2,
    0
  );
});

test("opening Style Manager focuses the shared search above both panes", async () => {
  expect(page.getByPlaceholder("Search...").elements()).toHaveLength(1);
  const search = page.getByPlaceholder("Search...");
  const divider = page.getByRole("separator", { name: "Style manager" });
  expect(search.element().getBoundingClientRect().bottom).toBeLessThan(
    divider.element().getBoundingClientRect().top
  );
  expect(document.activeElement).toBe(search.element());
  await act(async () => userEvent.keyboard("styles"));
  expect((search.element() as HTMLInputElement).value).toBe("styles");
});

test("the canvas stays interactive while Style Manager is open", async () => {
  const canvas = document.querySelector<HTMLElement>("[data-dialog-boundary]")!;
  expect(document.elementFromPoint(10, 100)).toBe(canvas);
  canvas.tabIndex = -1;
  await act(async () => {
    await userEvent.click(canvas, { position: { x: 10, y: 60 } });
    await new Promise(requestAnimationFrame);
  });
  expect(document.activeElement).toBe(canvas);
  expect($isStyleManagerOpen.get()).toBe(true);
});

test("Show instance opens the chosen shared token occurrence on its own page", async () => {
  openSharedLocalStyles(false);
  selectTab("Tokens");
  await act(async () =>
    page.getByRole("button", { name: "Settings A" }).click()
  );
  const action = page.getByRole("menuitem", { name: "Show instance" });
  await act(async () => action.click());
  const destination = page.getByRole("menuitem", {
    name: "About / Body / Slot / Link",
  });
  await act(async () => destination.click());
  expect($selectedPageId.get()).toBe("about");
  expect($allSelectedInstanceSelectors.get()).toEqual([
    ["link", "fragment", "slot", "about-body"],
  ]);
  expect(page.getByRole("dialog").elements()).toHaveLength(0);
});

test("Show instance disables unused tokens and opens a locked token’s only use directly", async () => {
  const { sources, selections } = openSharedLocalStyles(false);
  selectTab("Tokens");
  const settings = page.getByRole("button", { name: "Settings B" });
  await act(async () => settings.click());
  const action = page.getByRole("menuitem", { name: "Show instance" });
  expect(action.element().getAttribute("aria-disabled")).toBe("true");
  await act(async () => userEvent.keyboard("{Escape}"));
  act(() => {
    $styleSources.set(
      new Map(sources).set("b", {
        id: "b",
        name: "B",
        type: "token",
        locked: true,
      })
    );
    $styleSourceSelections.set(
      new Map(selections).set("about-body", {
        instanceId: "about-body",
        values: ["b"],
      })
    );
  });
  await act(async () => settings.click());
  await act(async () => action.click());
  expect($selectedPageId.get()).toBe("about");
  expect($allSelectedInstanceSelectors.get()).toEqual([["about-body"]]);
  expect($isStyleManagerOpen.get()).toBe(false);
});

test.each([false, true])(
  "Show instance waits for a Collection row and respects a later selection (%s)",
  async (changeSelection) => {
    openSharedLocalStyles(false);
    selectTab("Tokens");
    const instances = new Map($instances.get());
    instances.set("about-body", {
      ...instances.get("about-body")!,
      children: [{ type: "id", value: "list" }],
    });
    instances.set("list", {
      id: "list",
      type: "instance",
      component: "ws:collection",
      children: [{ type: "id", value: "item" }],
    });
    instances.set("item", {
      id: "item",
      type: "instance",
      component: "Box",
      children: [],
    });
    act(() => {
      $instances.set(instances);
      $styleSourceSelections.set(
        new Map($styleSourceSelections.get()).set("item", {
          instanceId: "item",
          values: ["b"],
        })
      );
    });
    await act(async () =>
      page.getByRole("button", { name: "Settings B" }).click()
    );
    await act(async () =>
      page.getByRole("menuitem", { name: "Show instance" }).click()
    );
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["item", "list", "about-body"],
    ]);
    if (changeSelection) {
      act(() => selectInstance(["about-body"]));
    }
    act(() => {
      $props.set(
        new Map($props.get()).set("data", {
          id: "data",
          instanceId: "list",
          type: "json",
          name: "data",
          value: { first: "One", second: "Two" },
        })
      );
    });
    await expect
      .poll(() => $allSelectedInstanceSelectors.get())
      .toEqual([
        changeSelection
          ? ["about-body"]
          : ["item", "list[first]", "list", "about-body"],
      ]);
  }
);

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

test("tabs isolate sources, follow the keyboard and reopen with the last tab and search focus", async () => {
  openSharedLocalStyles(false);
  const sidebar = page.getByRole("complementary");
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  expect(
    sidebar
      .getByRole("tab")
      .elements()
      .map((item) => item.textContent)
  ).toEqual(["Global root", "Local styles", "Tokens"]);
  expect(tab("Global root").element().getAttribute("aria-selected")).toBe(
    "true"
  );
  expect(row("Global root").elements()).toHaveLength(0);
  expect(row("Link").elements()).toHaveLength(0);
  expect(row("A").elements()).toHaveLength(0);
  expect(checkbox("--accent")).not.toBeNull();
  selectTab("Global root");
  await act(async () => userEvent.keyboard("{ArrowRight}"));
  await expect
    .poll(() => document.activeElement)
    .toBe(tab("Local styles").element());
  expect(row("Link").element().getAttribute("aria-selected")).toBe("true");
  expect(checkbox("--space")).not.toBeNull();
  expect(row("A").elements()).toHaveLength(0);
  await act(async () => tab("Tokens").click());
  expect(row("Link").elements()).toHaveLength(0);
  await act(async () => row("B").click());
  selectTab("Global root");
  expect(checkbox("--accent")).not.toBeNull();
  selectTab("Tokens");
  expect(row("B").element().getAttribute("aria-selected")).toBe("true");
  act(() => $isStyleManagerOpen.set(false));
  await act(async () => $isStyleManagerOpen.set(true));
  expect(tab("Tokens").element().getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(
    page.getByPlaceholder("Search...").element()
  );
});

test("renaming the initial token keeps it selected and removing it selects another token", () => {
  selectTab("Tokens");
  const sources = new Map($styleSources.get());
  act(() =>
    $styleSources.set(
      new Map(sources).set("a", { type: "token", id: "a", name: "Z" })
    )
  );
  const selected = () =>
    page
      .getByRole("complementary")
      .element()
      .querySelector('[data-list-item][aria-selected="true"]')?.textContent;
  expect(selected()).toBe("Z");
  sources.delete("a");
  act(() => $styleSources.set(sources));
  expect(selected()).toBe("B");
});

test("empty local and token tabs cannot edit root declarations", () => {
  act(() =>
    $styleSources.set(new Map([["local", { type: "local", id: "local" }]]))
  );
  for (const name of ["Local styles", "Tokens"]) {
    selectTab(name);
    expect(checkbox("--accent")).toBeNull();
    expect(emptyCreate.elements()).toHaveLength(0);
  }
  expect(
    page.getByRole("button", { name: "New token" }).elements()
  ).toHaveLength(1);
});

test("search combines all tabs and clearing it follows the selected result", async () => {
  const { styles } = openSharedLocalStyles();
  const decl = { ...gapDeclarations(1)[0], styleSourceId: "b" };
  act(() => $styles.set(new Map(styles).set(getStyleDeclKey(decl), decl)));
  const search = page.getByPlaceholder("Search...");
  await act(async () => search.fill("--gap"));
  expect(page.getByRole("tab").elements()).toHaveLength(0);
  for (const name of ["Global root", "B", "Home / Body / Slot / Link"]) {
    expect(sourceResult(name).elements()).toHaveLength(1);
  }
  await act(async () => search.fill(""));
  expect(tab("Local styles").element().getAttribute("aria-selected")).toBe(
    "true"
  );
  await act(async () => search.fill("--gap"));
  await act(async () =>
    page.getByRole("button", { name: "B", exact: true }).click()
  );
  await act(async () => search.fill(""));
  expect(tab("Tokens").element().getAttribute("aria-selected")).toBe("true");
  expect(
    page
      .getByRole("button", { name: "B", exact: true })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  expect(checkbox("--gap-0")).not.toBeNull();
  expect(checkbox("--accent")).toBeNull();
});

test("Option-click, Option+arrows and Option+Space expand local branches recursively", async () => {
  openSharedLocalStyles();
  const sidebar = page.getByRole("complementary");
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  const home = row("Home");
  const about = row("About");
  const disclosure = (state: "Expand" | "Collapse") =>
    home
      .element()
      .parentElement!.querySelector<HTMLButtonElement>(
        `button[aria-label="${state}"]`
      )!;
  await act(async () =>
    userEvent.click(disclosure("Collapse"), { modifiers: ["Alt"] })
  );
  await act(async () => home.click());
  expect(row("Body").element().getAttribute("aria-expanded")).toBe("false");
  expect(row("Link").elements()).toHaveLength(0);
  await act(async () => home.click());
  await act(async () =>
    userEvent.click(disclosure("Expand"), { modifiers: ["Alt"] })
  );
  expect(row("Link").elements()).toHaveLength(1);
  expect(about.element().getAttribute("aria-expanded")).toBe("false");
  act(() => (home.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}"));
  expect(document.activeElement).toBe(home.element());
  await act(async () => userEvent.keyboard("{ArrowRight}"));
  expect(row("Body").element().getAttribute("aria-expanded")).toBe("false");
  await act(async () => userEvent.keyboard("{Alt>} {/Alt}"));
  await act(async () => userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}"));
  expect(row("Link").elements()).toHaveLength(1);
  expect(document.activeElement).toBe(home.element());
  const search = page.getByPlaceholder("Search...");
  await act(async () => userEvent.keyboard("{Alt>} {/Alt}"));
  await act(async () => search.fill("link"));
  expect(row("Link").elements()).toHaveLength(3);
  await act(async () => search.fill(""));
  expect(row("Link").elements()).toHaveLength(0);
});

test("the Local styles tab expands or collapses every page only with Option", async () => {
  openSharedLocalStyles();
  const sidebar = page.getByRole("complementary");
  const section = tab("Local styles");
  const pages = () =>
    ["Home", "About", "Article"].map((name) =>
      sidebar
        .getByRole("button", { name, exact: true })
        .element()
        .getAttribute("aria-expanded")
    );
  const links = () =>
    sidebar.getByRole("button", { name: "Link", exact: true }).elements();
  await act(async () => section.click({ modifiers: ["Alt"] }));
  await act(async () => section.click());
  expect(pages()).toEqual(["false", "false", "false"]);
  await act(async () => section.click());
  await act(async () => section.click({ modifiers: ["Alt"] }));
  expect(pages()).toEqual(["true", "true", "true"]);
  expect(links()).toHaveLength(3);
  act(() => (section.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}"));
  expect(links()).toHaveLength(0);
  await act(async () => userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}"));
  expect(links()).toHaveLength(3);
  await act(async () => userEvent.keyboard("{Alt>} {/Alt}"));
  await act(async () => section.click());
  expect(pages()).toEqual(["false", "false", "false"]);
});

test("Clear styles clears only the local row across shared paths in one undo step", async () => {
  const { styles, selections } = openSharedLocalStyles();
  const attached = new Map(selections)
    .set("slot", { instanceId: "slot", values: ["a", "earlier", "later"] })
    .set("link", { instanceId: "link", values: ["orphan"] });
  const hover: StyleDecl = {
    ...gapDeclarations(1)[0],
    styleSourceId: "earlier",
    state: ":hover",
  };
  const original = new Map(styles).set(getStyleDeclKey(hover), hover);
  act(() => {
    $styleSourceSelections.set(attached);
    $styles.set(original);
  });
  const menu = (name: string) =>
    page.getByRole("button", { name: `More actions ${name}`, exact: true });
  expect(menu("Body").elements()).toHaveLength(0);
  await act(async () => menu("Slot").click());
  await act(async () =>
    page.getByRole("menuitem", { name: "Clear styles" }).click()
  );
  expect($styles.get()).toEqual(
    new Map(
      [...original].filter(
        ([, decl]) => !["earlier", "later"].includes(decl.styleSourceId)
      )
    )
  );
  expect($styleSourceSelections.get()).toEqual(attached);
  expect(menu("Slot").elements()).toHaveLength(0);
  expect(menu("Link").elements()).toHaveLength(1);
  act(() => serverSyncStore.undo());
  expect($styles.get()).toEqual(original);
});

test("local styles follow the selected element across shared paths without editing tokens or root", async () => {
  const { styles, selections, sources } = openSharedLocalStyles();
  const buttons = (name: string) =>
    page
      .getByRole("button", { name, exact: true })
      .elements() as HTMLButtonElement[];
  expect(buttons("Home")).toHaveLength(1);
  expect(buttons("B")).toHaveLength(0);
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
      .getByRole("button", { name: "Link", exact: true })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  await click("Create");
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
  const spacing = () =>
    $styleManager.get().groups.find((group) => group.name === "Spacing");
  expect.soft(spacing()?.styleSourceId).toBe("earlier");
  act(() => checkbox("--space").click());
  await act(async () =>
    page.getByRole("button", { name: "Reset value", exact: true }).click()
  );
  expect(spacing()?.properties).toEqual(["--gap-0"]);
  expect(
    page
      .getByRole("group", { name: "Spacing" })
      .element()
      .contains(checkbox("--gap-0"))
  ).toBe(true);
});

test("local groups only accept moves and new declarations on their source", async () => {
  openSharedLocalStyles();
  const settings = $styleManager.get();
  const groups = [
    {
      id: "spacing",
      name: "Spacing",
      styleSourceId: "earlier",
      properties: ["--gap-0"],
    },
    { id: "layout", name: "Layout", styleSourceId: "later", properties: [] },
  ];
  act(() => $styleManager.set({ ...settings, groups }));
  const grip = checkbox("--gap-0").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await act(async () =>
    userEvent.dragAndDrop(grip, button("Layout").element())
  );
  expect($styleManager.get().groups).toEqual(groups);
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
  expect($styleManager.get().groups[0].properties).toEqual([
    "--gap-0",
    "display",
  ]);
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
      page
        .getByRole("button", { name: "Link", exact: true })
        .elements()[1] as HTMLElement
    ).click()
  );
  expect(showsColor("--preview", "rgb(0, 0, 255)")).toBe(true);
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
  await act(async () => tab("Global root").click());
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
  const search = page.getByPlaceholder("Search...");
  await toggleSearchScopes("All", "Values");
  await act(async () => search.fill("1s"));
  expect.soft(input("animation-duration")?.value).toBe("1s, 2s");
  expect(input("display")).toBeNull();
  await act(async () => search.fill("grid"));
  expect.soft(input("display")?.value).toBe("grid");
  expect(input("animation-duration")).toBeNull();
  await act(async () => search.fill(""));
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
  selectTab("Tokens");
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

test("offscreen declaration rows reserve their height and render when keyboard focus reaches them", async () => {
  const declarations = gapDeclarations(350);
  act(() =>
    $styles.set(
      new Map(declarations.map((decl) => [getStyleDeclKey(decl), decl]))
    )
  );
  act(() => $isStyleManagerOpen.set(false));
  act(() => $isStyleManagerOpen.set(true));
  const rows = document.querySelectorAll<HTMLElement>("[data-property]");
  const first = rows[0];
  const last = rows[349];
  const lastControl = checkbox("--gap-349");
  const isRendered = () =>
    lastControl.checkVisibility({ contentVisibilityAuto: true });
  const pane = last.closest("[data-declaration-pane]")!;
  const height = first.getBoundingClientRect().height;
  const scrollHeight = pane.scrollHeight;
  expect(rows).toHaveLength(350);
  expect(first.querySelector("input")).not.toBeNull();
  expect(last.querySelector("input")).toBeNull();
  expect(getComputedStyle(last).contentVisibility).toBe("auto");
  await expect.poll(isRendered).toBe(false);
  expect(last.getBoundingClientRect().height).toBe(height);
  const middle = rows[175];
  expect(middle.querySelector("input")).toBeNull();
  const waitForScroll = async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  };
  await act(async () => {
    middle.scrollIntoView({ block: "center" });
    await waitForScroll();
  });
  expect(middle.querySelector("input")).not.toBeNull();
  expect(last.querySelector("input")).toBeNull();
  await act(async () => {
    rows[348].focus();
    await userEvent.keyboard("{ArrowDown}");
    await waitForScroll();
  });
  expect(document.activeElement).toBe(last);
  await expect.poll(isRendered).toBe(true);
  await expect.poll(() => last.querySelector("input")).not.toBeNull();
  expect(last.getBoundingClientRect().height).toBe(height);
  expect(pane.scrollHeight).toBe(scrollHeight);
  expect(pane.scrollTop).toBeGreaterThan(0);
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

test("value fields size to their content and stay aligned within the pane", async () => {
  const styles = new Map($styles.get());
  const shadow = "0px 2px 5px 0px rgb(0 0 0 / 0.2)";
  for (const [property, cssProperty, css] of [
    ["outlineOffset", "outline-offset", "1px"],
    [
      "backgroundImage",
      "background-image",
      "radial-gradient(ellipse at 75% 40%, red, transparent)",
    ],
    ["boxShadow", "box-shadow", shadow + ", " + shadow],
    ["textShadow", "text-shadow", Array(10).fill("2px 3px 4px red").join(", ")],
  ] as const) {
    const declaration: StyleDecl = {
      styleSourceId: "local",
      breakpointId: "base",
      property,
      value: parseCssValue(cssProperty, css),
    };
    styles.set(getStyleDeclKey(declaration), declaration);
  }
  act(() => $styles.set(styles));
  const field = (name: string) =>
    document.querySelector<HTMLInputElement>(
      `input[aria-label="Value for ${name}"]`
    )!;
  const number = field("outline-offset");
  expect(number.value).toBe("1");
  expect(number.parentElement!.getBoundingClientRect().width).toBeLessThan(80);
  const x = number.getBoundingClientRect().left;
  for (const property of ["background-image", "box-shadow", "text-shadow"]) {
    const input = field(property);
    const row = input.closest("[data-property]")!;
    expect(input.getBoundingClientRect().left).toBe(x);
    expect(input.clientWidth).toBeGreaterThan(192);
    expect(row.scrollWidth).toBe(row.clientWidth);
    if (property !== "text-shadow") {
      await userEvent.hover(input);
      expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth + 1);
    }
  }
  const dialog = page.getByRole("dialog").element() as HTMLElement;
  dialog.style.width = "640px";
  for (const property of ["background-image", "box-shadow", "text-shadow"]) {
    const input = field(property);
    const row = input.closest("[data-property]")!;
    expect(input.getBoundingClientRect().left).toBe(
      number.getBoundingClientRect().left
    );
    expect(row.scrollWidth).toBe(row.clientWidth);
  }
});

test("declaration menus follow each name and keep short and long values aligned", async () => {
  const name =
    "--an-extra-long-color-variable-that-does-not-fit-in-the-name-column";
  const declaration: StyleDecl = { ...gapDeclarations(1)[0], property: name };
  act(() =>
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
    )
  );
  const row = document.querySelector<HTMLElement>(`[data-property="${name}"]`)!;
  const label = page.getByText(name, { exact: true }).element();
  const trigger = page.getByRole("button", { name: `More actions ${name}` });
  const button = trigger.element();
  const input = row.querySelector<HTMLInputElement>(
    `input[aria-label="Value for ${name}"]`
  )!;
  const short = document.querySelector<HTMLInputElement>(
    'input[aria-label="Value for --gap-0"]'
  )!;
  expect(
    label.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    button.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
    button.getBoundingClientRect().left
  );
  const shortMenu = page.getByRole("button", { name: "More actions --gap-0" });
  expect(shortMenu.element().getBoundingClientRect().right).toBe(
    button.getBoundingClientRect().right
  );
  const x = input.getBoundingClientRect().left;
  expect(x).toBe(short.getBoundingClientRect().left);
  await act(async () => trigger.hover());
  expect(input.getBoundingClientRect().left).toBe(x);
  act(() => (button as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(page.getByRole("menu").elements().length).toBeGreaterThan(0);
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(document.activeElement).toBe(button);
  await act(async () => userEvent.keyboard("{Tab}"));
  expect(document.activeElement).toBe(input);
});

test("selection skips unchanged CSS editors while conditions and value edits update them", () => {
  let reads = 0;
  const base: StyleDecl = {
    ...gapDeclarations(1)[0],
    styleSourceId: "a",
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
  act(() => {
    $styles.set(
      new Map([base, mobile].map((decl) => [getStyleDeclKey(decl), decl]))
    );
  });
  const value = () =>
    Number.parseFloat(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Value for --gap-0"]'
      )!.value
    );
  selectTab("Tokens");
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
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(mobile), {
        ...mobile,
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
  selectTab("Tokens");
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

test.each([
  ["duration", "250ms", { type: "unit", value: 250, unit: "ms" }],
  ["cubicBezier", "ease-in", { type: "keyword", value: "ease-in" }],
  ["strokeStyle", "dashed", { type: "keyword", value: "dashed" }],
  ["number", "2", { type: "unit", value: 2, unit: "number" }],
] as const)(
  "commits a single %s variable value",
  async (type, text, expected) => {
    const declaration: StyleDecl = {
      ...gapDeclarations(1)[0],
      type,
      value: { type: "unparsed", value: "" },
    };
    const key = getStyleDeclKey(declaration);
    act(() => $styles.set(new Map([[key, declaration]])));
    const input = page.getByLabelText("Value for --gap-0", { exact: true });
    await act(async () => input.fill(text));
    expect($styles.get().get(key)).toEqual(declaration);
    await act(async () => userEvent.keyboard("{Enter}"));
    expect($styles.get().get(key)?.value).toEqual(expected);
  }
);

test("untyped colors display a swatch without a persistent suggestion", () => {
  const accentRow = checkbox("--accent").parentElement!;
  expect(showsColor("--accent", "rgb(255, 0, 0)")).toBe(true);
  expect(accentRow.textContent).not.toContain("Suggested:");
});

test.each(["tokens", "declarations"] as const)(
  "Cancel leaves only the %s batch, keeping filters, the active token, and project data",
  async (kind) => {
    const declaration = { ...gapDeclarations(1)[0], styleSourceId: "a" };
    act(() =>
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
      )
    );
    const styles = $styles.get();
    const sources = $styleSources.get();
    const token = page.getByRole("button", { name: "A", exact: true });
    const search = page.getByPlaceholder("Search...");
    selectTab("Tokens");
    await act(async () => search.fill("--gap"));
    act(() => checkbox("Select token A").click());
    const gap = sourceResult("A")
      .getByRole("checkbox", { name: "--gap-0", exact: true })
      .element() as HTMLButtonElement;
    act(() => gap.click());
    const isToken = kind === "tokens";
    const masterName = isToken ? "Select all tokens" : "Select all";
    const header = checkbox(masterName).closest("label")!.parentElement!;
    const cancel = page
      .elementLocator(header)
      .getByRole("button", { name: "Cancel", exact: true })
      .element();
    expect(Array.from(header.querySelectorAll("button")).at(-1)).toBe(cancel);
    act(() => (cancel as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(checkbox(masterName)).toBeNull();
    const deselected = isToken ? checkbox("Select token A") : gap;
    expect(deselected.getAttribute("aria-checked")).toBe("false");
    expect(document.activeElement).toBe(deselected);
    expect(
      (isToken ? gap : checkbox("Select token A")).getAttribute("aria-checked")
    ).toBe("true");
    expect(token.element().getAttribute("aria-selected")).toBe("true");
    expect((search.element() as HTMLInputElement).value).toBe("--gap");
    expect($styles.get()).toBe(styles);
    expect($styleSources.get()).toBe(sources);
  }
);

test("group checkboxes select matching rows and preserve other groups", async () => {
  const variables = () => checkbox("Select all Variables");
  const checked = (name: string) => checkbox(name).getAttribute("aria-checked");
  expect(variables()).not.toBeNull();
  expect(variables().getBoundingClientRect().left).toBe(
    checkbox("--accent").getBoundingClientRect().left
  );
  act(() => checkbox("display").click());
  act(() => checkbox("--accent").click());
  expect(checked("Select all Variables")).toBe("mixed");
  const batchLeft = checkbox("Select all").getBoundingClientRect().left;
  expect(variables().getBoundingClientRect().left).toBe(batchLeft);
  expect(checkbox("display").getBoundingClientRect().left).toBe(batchLeft);
  await act(async () => userEvent.click(variables()));
  expect(checked("--gap-0")).toBe("true");
  expect(checked("Select all")).toBe("true");
  await act(async () => userEvent.click(variables()));
  expect(checked("--accent")).toBe("false");
  expect(checked("display")).toBe("true");
  const title = page.getByRole("button", { name: "Variables", exact: true });
  await act(async () => title.click());
  expect(checkbox("--accent")).toBeNull();
  act(() => variables().focus());
  await act(async () => userEvent.keyboard(" "));
  expect(checked("--accent")).toBe("true");
  const search = page.getByLabelText("Search...", { exact: true });
  await act(async () => search.fill("accent"));
  await act(async () => userEvent.click(variables()));
  expect(checked("--accent")).toBe("true");
  expect(checkbox("--gap-0")).toBeNull();
  expect(checked("Select all")).toBe("true");
  setDeclarationGroups();
  await act(async () => search.fill(""));
  expect(checkbox("Select all Layout")).toBeNull();
});

test("each list reveals all checkboxes and tracks partial selection", () => {
  for (const [name, first, other, master] of [
    ["Tokens", "Select token A", "Select token B", "Select all tokens"],
    ["Global root", "--gap-0", "--accent", "Select all"],
  ]) {
    selectTab(name);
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

test("selected token tree row fills the sidebar with its checkbox inside and its menu at the edge", async () => {
  selectTab("Tokens");
  const list = page
    .getByRole("list", { name: "Tokens", exact: true })
    .element();
  const token = page.getByRole("button", { name: "A", exact: true }).element();
  act(() => (token as HTMLElement).click());
  act(() => setStyleSourceLocked("a", true));
  const row = token.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  const sidebar = page
    .getByRole("complementary")
    .element()
    .getBoundingClientRect();
  const select = checkbox("Select token A").getBoundingClientRect();
  expect(row.left).toBe(bounds.left);
  expect(row.right).toBe(bounds.right);
  expect(row.left).toBe(sidebar.left);
  expect(row.right).toBe(sidebar.right);
  const settings = page.getByRole("button", { name: "Settings A" }).element();
  expect(row.right - settings.getBoundingClientRect().right).toBe(16);
  expect(select.left).toBeGreaterThanOrEqual(row.left);
  expect(select.right).toBeLessThanOrEqual(row.right);
  act(() => (token as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{ArrowRight}"));
  expect(document.activeElement).toBe(settings);
  const lock = token
    .querySelector('[aria-label="Locked"]')!
    .getBoundingClientRect();
  expect(lock.right).toBeLessThan(
    settings.getBoundingClientRect().left -
      Number.parseFloat(getComputedStyle(settings).outlineWidth)
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    page.getByRole("menuitem", { name: "Rename" }).elements()
  ).toHaveLength(1);
});

test("arrow keys move between tokens without changing the editing target", async () => {
  selectTab("Tokens");
  const token = (name: string) =>
    page.getByRole("button", { name, exact: true }).element() as HTMLElement;
  act(() => token("A").click());
  act(() => token("A").focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement).toBe(token("B"));
  expect(token("A").getAttribute("aria-selected")).toBe("true");
});

test("scrolling past a selected token with a duplicate name preserves just its tree row", async () => {
  selectTab("Tokens");
  const sources = new Map($styleSources.get());
  sources.set("other", { type: "token", id: "other", name: "A" });
  for (let index = 0; index < 40; index++) {
    const id = `extra-${index}`;
    sources.set(id, { type: "token", id, name: id });
  }
  act(() => {
    $styleSources.set(sources);
  });
  const list = page.getByRole("list", { name: "Tokens", exact: true });
  const [first, second] = list
    .element()
    .querySelectorAll<HTMLButtonElement>("[data-list-item]");
  const covered = checkbox("Select token extra-1");
  act(() => covered.click());
  covered
    .closest('[role="listitem"]')!
    .scrollIntoView({ block: "start", behavior: "instant" });
  const box = covered.getBoundingClientRect();
  const header = page
    .getByRole("button", { name: "Tokens", exact: true })
    .element();
  expect(
    header.contains(
      document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    )
  ).toBe(true);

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
  expect(label.elements()).toHaveLength(1);
  expect(label.elements().some(isVisible)).toBe(false);
  expect($styleSources.get()).toBe(sources);
});

test("opening a long sidebar and selecting a token in a collection preserves the scroll position", async () => {
  selectTab("Tokens");
  act(() => {
    $isStyleManagerOpen.set(false);
    const sources = new Map($styleSources.get());
    for (let index = 0; index < 60; index++) {
      const id = `extra-${index}`;
      sources.set(id, { id, name: id, type: "token" });
    }
    sources.set("last", { id: "last", name: "Zebra", type: "token" });
    $styleSources.set(sources);
    $styleManager.set({
      collections: [{ id: "cards", name: "Cards", tokenIds: ["last"] }],
      groups: [],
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

test("search hides unrelated declarations and restores the collapsed selection when cleared", async () => {
  selectTab("Tokens");
  const declaration = {
    ...gapDeclarations(1)[0],
    styleSourceId: "a",
    property: "--only-a" as const,
  };
  act(() =>
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
    )
  );
  const sidebar = page.getByRole("complementary");
  const token = sidebar.getByRole("button", { name: "A", exact: true });
  const search = page.getByPlaceholder("Search...");
  await act(async () => token.click());
  const toggle = (expanded: boolean) =>
    sidebar.getByRole("button", { name: "Tokens", exact: true, expanded });
  await act(async () => toggle(true).click());
  expect(token.elements()).toHaveLength(0);
  expect(checkbox("--only-a")).not.toBeNull();
  await act(async () => search.fill("B"));
  expect(token.elements()).toHaveLength(0);
  expect(
    sidebar.getByRole("button", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
  expect(checkbox("--only-a")).toBeNull();
  expect(
    page.getByRole("region", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
  await act(async () => search.fill(""));
  expect(checkbox("--only-a")).not.toBeNull();
  expect(token.elements()).toHaveLength(0);
  await act(async () => toggle(false).click());
  expect(token.element().getAttribute("aria-selected")).toBe("true");
});

const sourceResult = (name: string) =>
  page.getByRole("region", { name, exact: true });

test("project search groups matches once per source and keeps bulk reset within its source", async () => {
  const declaration = { ...gapDeclarations(1)[0], styleSourceId: "a" };
  const initial = $styles.get();
  act(() => {
    $styles.set(
      new Map(initial).set(getStyleDeclKey(declaration), declaration)
    );
    $styleManager.set({
      groups: [],
      collections: [{ id: "cards", name: "Cards", tokenIds: ["a"] }],
    });
  });
  const search = page.getByPlaceholder("Search...");
  await act(async () => search.fill("--gap"));
  const root = sourceResult("Global root");
  const token = sourceResult("A");
  expect(token.elements()).toHaveLength(1);
  for (const result of [root, token]) {
    expect(
      result.element().querySelector('input[aria-label="Value for --gap-0"]')
    ).not.toBeNull();
  }
  expect(checkbox("--accent")).toBeNull();
  const select = (name: string) =>
    sourceResult(name).getByRole("checkbox", { name: "--gap-0", exact: true });
  await act(async () => select("Global root").click());
  await act(async () => select("A").click());
  expect(select("Global root").element().getAttribute("aria-checked")).toBe(
    "false"
  );
  expect(checkbox("Select all").getAttribute("aria-checked")).toBe("true");
  await act(async () =>
    page.getByRole("button", { name: "Reset value", exact: true }).click()
  );
  expect($styles.get()).toEqual(initial);
  expect(token.elements()).toHaveLength(0);
  expect(checkbox("Select all")).toBeNull();
  expect((search.element() as HTMLInputElement).value).toBe("--gap");
});

test("project search keeps duplicate token names distinct and navigates to a result from the keyboard", async () => {
  const sources = new Map($styleSources.get());
  const styles = new Map($styles.get());
  for (const id of ["a", "b"]) {
    sources.set(id, { id, type: "token", name: "Card" });
    for (const decl of gapDeclarations(35)) {
      const owned = { ...decl, styleSourceId: id };
      styles.set(getStyleDeclKey(owned), owned);
    }
  }
  act(() => {
    $styleSources.set(sources);
    $styles.set(styles);
  });
  const search = page.getByPlaceholder("Search...");
  await act(async () => search.fill("Card"));
  const first = sourceResult("Card · a");
  const second = sourceResult("Card · b");
  expect(
    first.getByRole("checkbox", { name: "--gap-34" }).elements()
  ).toHaveLength(1);
  expect(second.element().querySelector("input")).toBeNull();
  const target = page
    .getByRole("complementary")
    .getByRole("button", { name: "Card · b", exact: true })
    .element() as HTMLElement;
  act(() => target.focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  await expect
    .poll(() => second.element().querySelector("input"))
    .not.toBeNull();
  expect(second.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    search.element().getBoundingClientRect().bottom
  );
  expect((search.element() as HTMLInputElement).value).toBe("Card");
  expect(first.elements()).toHaveLength(1);
  await act(async () => search.fill(""));
  expect(
    page
      .getByRole("button", { name: "Card · b", exact: true })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  expect(checkbox("--accent")).toBeNull();
});

test("project search edits the matching local occurrence and condition without editing root", async () => {
  const { styles } = openSharedLocalStyles(false);
  const search = page.getByPlaceholder("Search...");
  await act(async () => search.fill("--gap"));
  const result = sourceResult("About / Body / Slot / Link");
  expect(sourceResult("Home / Body / Slot / Link").elements()).toHaveLength(1);
  expect(result.elements()).toHaveLength(1);
  expect(sourceResult("Article / Body / Slot / Link").elements()).toHaveLength(
    1
  );
  act(() => $selectedBreakpointId.set("mobile"));
  await act(async () => page.getByRole("textbox", { name: "State" }).click());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  await act(async () => page.getByRole("option", { name: ":hover" }).click());
  const input = result
    .element()
    .querySelector<HTMLInputElement>('input[aria-label="Value for --gap-0"]')!;
  await act(async () => userEvent.fill(input, "32"));
  await act(async () => userEvent.keyboard("{Enter}"));
  const override = {
    property: "--gap-0",
    styleSourceId: "earlier",
    breakpointId: "mobile",
    state: ":hover",
    value: { type: "unit", value: 32, unit: "px" },
  } as const;
  expect($styles.get()).toEqual(
    new Map(styles).set(getStyleDeclKey(override), override)
  );
  await act(async () => search.fill(""));
  expect(checkbox("--space")).not.toBeNull();
  expect(checkbox("--accent")).toBeNull();
});

test("project search keeps new declarations with the matching token and preserves its filter", async () => {
  const search = page.getByPlaceholder("Search...");
  await toggleSearchScopes("All", "Tokens");
  await act(async () => search.fill("A"));
  const token = sourceResult("A");
  const create = token
    .getByRole("button", { name: "Create", exact: true })
    .element() as HTMLButtonElement;
  act(() => create.click());
  expect(token.getByLabelText("New property name").element()).toBe(
    document.activeElement
  );
  await act(async () => userEvent.keyboard("width{Tab}16{Enter}"));
  expect(
    $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "a",
        breakpointId: "base",
        property: "width",
      })
    )?.value
  ).toEqual({ type: "unit", value: 16, unit: "px" });
  expect((search.element() as HTMLInputElement).value).toBe("A");
  expect(
    token.getByRole("checkbox", { name: "width" }).elements()
  ).toHaveLength(1);
  expect(scopeButton.element().textContent).toBe("Tokens");
});

test("All searches declarations in the active breakpoint and skips group labels", async () => {
  setDeclarationGroups();
  const mobile: StyleDecl = {
    styleSourceId: "local",
    breakpointId: "mobile",
    property: "display",
    value: { type: "keyword", value: "flex" },
  };
  act(() =>
    $styles.set(new Map($styles.get()).set(getStyleDeclKey(mobile), mobile))
  );
  const sidebar = page.getByRole("complementary");
  const search = page.getByPlaceholder("Search...");
  const root = sidebar.getByRole("button", {
    name: "Global root",
    exact: true,
  });
  await act(async () => search.fill("Brand"));
  expect(root.elements()).toHaveLength(0);
  await act(async () => search.fill("flex"));
  expect(root.elements()).toHaveLength(0);
  act(() => {
    $selectedBreakpointId.set("mobile");
  });
  expect(root.elements()).toHaveLength(1);
  expect(checkbox("display")).not.toBeNull();
  expect(checkbox("--accent")).toBeNull();
});

const scopeButton = page.getByRole("search").getByRole("button").first();
const scopeOption = (name: string) =>
  page.getByRole("menuitemcheckbox", { name, exact: true });

const toggleSearchScopes = async (...names: string[]) => {
  await act(async () => scopeButton.click());
  for (const name of names) {
    await act(async () => scopeOption(name).click());
  }
  await act(async () => userEvent.keyboard("{Escape}"));
};

test("changing scopes before typing keeps both bulk selections", async () => {
  const declaration: StyleDecl = {
    styleSourceId: "a",
    breakpointId: "base",
    property: "display",
    value: { type: "keyword", value: "grid" },
  };
  act(() =>
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
    )
  );
  selectTab("Tokens");
  act(() => checkbox("Select token A").click());
  act(() => checkbox("display").click());
  await toggleSearchScopes("All", "Values");
  expect(checkbox("Select token A").getAttribute("aria-checked")).toBe("true");
  expect(checkbox("display").getAttribute("aria-checked")).toBe("true");
  await act(async () => page.getByPlaceholder("Search...").fill("grid"));
  expect(checkbox("Select all tokens")).toBeNull();
  expect(checkbox("Select all")).toBeNull();
});

test("All toggles every scope and the menu keeps partial selections", async () => {
  const search = page.getByPlaceholder("Search...");
  const trigger = scopeButton.element();
  await act(async () => search.fill("grid"));
  const checked = () =>
    page
      .getByRole("menuitemcheckbox", { checked: true })
      .elements()
      .map((item) => item.textContent);
  await act(async () => scopeButton.click());
  const all = [
    "All",
    "Tokens",
    "Local styles",
    "Properties",
    "Variables",
    "Values",
  ];
  expect(checked()).toEqual(all);
  await act(async () => scopeOption("All").click());
  expect(checked()).toEqual([]);
  expect(trigger.textContent).toBe("None");
  expect(checkbox("display")).toBeNull();
  await act(async () => scopeOption("Tokens").click());
  await act(async () => scopeOption("Values").click());
  expect(checkbox("display")).not.toBeNull();
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(trigger.textContent).toBe("Custom (2)");
  expect(document.activeElement).toBe(trigger);
  await act(async () => scopeButton.click());
  expect(checked()).toEqual(["Tokens", "Values"]);
  await act(async () => scopeOption("Variables").click());
  expect(trigger.textContent).toBe("Custom (3)");
  await act(async () => scopeOption("All").click());
  expect(checked()).toEqual(all);
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(trigger.textContent).toBe("All");
  expect((search.element() as HTMLInputElement).value).toBe("grid");
});

test("search scopes distinguish variable definitions, references, properties and values", async () => {
  const styles = new Map($styles.get());
  const declarations: StyleDecl[] = [
    {
      styleSourceId: "a",
      breakpointId: "base",
      property: "color",
      value: { type: "var", value: "accent" },
    },
    {
      styleSourceId: "a",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "grid" },
    },
  ];
  for (const declaration of declarations) {
    styles.set(getStyleDeclKey(declaration), declaration);
  }
  act(() => $styles.set(styles));
  const sidebar = page.getByRole("complementary");
  const search = page.getByPlaceholder("Search...");
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  await act(async () => search.fill("accent"));
  expect(row("Global root").elements()).toHaveLength(1);
  expect(row("A").elements()).toHaveLength(1);
  await toggleSearchScopes("All", "Variables");
  expect(scopeButton.element().textContent).toBe("Variables");
  expect(row("Global root").elements()).toHaveLength(1);
  expect(row("A").elements()).toHaveLength(0);
  await toggleSearchScopes("Values");
  expect(row("Global root").elements()).toHaveLength(1);
  expect(row("A").elements()).toHaveLength(1);
  await toggleSearchScopes("Variables");
  expect(row("Global root").elements()).toHaveLength(0);
  await act(async () => row("A").click());
  expect((search.element() as HTMLInputElement).value).toBe("accent");
  expect(checkbox("color")).not.toBeNull();
  expect(checkbox("display")).toBeNull();
  await act(async () => search.fill("grid"));
  expect(checkbox("display")).not.toBeNull();
  expect(checkbox("color")).toBeNull();
  await toggleSearchScopes("Values", "Properties");
  expect(row("A").elements()).toHaveLength(0);
  await act(async () => search.fill("display"));
  expect(row("A").elements()).toHaveLength(1);
  expect(checkbox("display")).not.toBeNull();
  expect(checkbox("color")).toBeNull();
  await toggleSearchScopes("Properties", "Tokens");
  await act(async () => search.fill("A"));
  expect(row("Global root").elements()).toHaveLength(0);
  expect(row("A").elements()).toHaveLength(1);
  expect(checkbox("color")).not.toBeNull();
  expect(checkbox("display")).not.toBeNull();
});

test("local search shows matching paths and finds declarations on shared instances", async () => {
  openSharedLocalStyles(false);
  const sidebar = page.getByRole("complementary");
  const search = page.getByPlaceholder("Search...");
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  await act(async () => search.fill("a"));
  await toggleSearchScopes("All", "Local styles");
  expect(row("About").elements()).toHaveLength(1);
  expect(row("A").elements()).toHaveLength(0);
  await toggleSearchScopes("All");
  await act(async () => search.fill("--space"));
  expect(row("Link").elements()).toHaveLength(3);
  expect(row("A").elements()).toHaveLength(0);
  await act(async () => row("Link").first().click());
  expect(checkbox("--space")).not.toBeNull();
  expect(checkbox("--gap-0")).toBeNull();
  await act(async () => search.fill("--lost"));
  expect(sidebar.getByText("No results").elements()).toHaveLength(1);
});

test("matching a collection keeps its tokens editable alongside value matches", async () => {
  const declaration = { ...gapDeclarations(1)[0], styleSourceId: "a" };
  act(() => {
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
    );
    $styleManager.set({
      groups: [],
      collections: [{ id: "layout", name: "Grid", tokenIds: ["a", "b"] }],
    });
  });
  const sidebar = page.getByRole("complementary");
  await act(async () => page.getByPlaceholder("Search...").fill("grid"));
  expect(checkbox("display")).not.toBeNull();
  await act(async () =>
    sidebar.getByRole("button", { name: "A", exact: true }).click()
  );
  expect(checkbox("--gap-0")).not.toBeNull();
  await act(async () =>
    sidebar.getByRole("button", { name: "B", exact: true }).click()
  );
  expect(emptyCreate.elements()).toHaveLength(1);
});

test("search preserves collection and instance paths and restores collapsed branches", async () => {
  openSharedLocalStyles();
  act(() =>
    $styleManager.set({
      groups: [],
      collections: [
        { id: "cards", name: "Cards", tokenIds: ["b"] },
        { id: "empty", name: "Empty cards", tokenIds: [] },
      ],
    })
  );
  const sidebar = page.getByRole("complementary");
  const search = page.getByPlaceholder("Search...");
  const find = (query: string) => act(async () => search.fill(query));
  const row = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  const cards = sidebar.getByRole("list", { name: "Cards" });
  const tokens = sidebar.getByRole("list", { name: "Tokens", exact: true });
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
  expect(row("Body").elements()).toHaveLength(0);
  expect(row("Link").elements()).toHaveLength(0);
  expect(row("Home").elements()).toHaveLength(0);
  act(() => {
    const instances = new Map($instances.get());
    for (const id of ["body", "about-body", "template-body"]) {
      instances.set(id, { ...instances.get(id)!, label: "Outer container" });
    }
    instances.set("slot", {
      ...instances.get("slot")!,
      label: "Inner container",
    });
    $instances.set(instances);
  });
  await find("container");
  expect(row("Outer container").elements()).toHaveLength(3);
  expect(row("Inner container").elements()).toHaveLength(3);
  expect(row("Link").elements()).toHaveLength(0);
  await find("GLOBAL ROOT");
  expect(row("Global root").elements()).toHaveLength(1);
  expect(row("Link").elements()).toHaveLength(0);
  await find("missing");
  expect(sidebar.getByText("No results").elements()).toHaveLength(1);
  expect(sidebar.getByText("Local styles").elements()).toHaveLength(0);
  await find("");
  expect(row("About").element().getAttribute("aria-expanded")).toBe("false");
  expect(row("Link").elements()).toHaveLength(1);
  selectTab("Tokens");
  expect(cards.elements()).toHaveLength(0);
  expect(
    tokens.getByRole("button", { name: "B", exact: true }).elements()
  ).toHaveLength(1);
  await act(async () =>
    sidebar.getByRole("button", { name: /^Empty cards/ }).click()
  );
  const message = document.createRange();
  message.selectNodeContents(sidebar.getByText("No tokens yet.").element());
  const text = message.getBoundingClientRect();
  const panel = sidebar.element().getBoundingClientRect();
  expect(
    Math.abs(text.left + text.right - panel.left - panel.right)
  ).toBeLessThan(3);
});

const setBrandCollection = () =>
  act(() =>
    $styleManager.set({
      collections: [{ id: "brand", name: "Brand", tokenIds: ["a"] }],
      groups: [],
    })
  );

test("duplicate collections share tokens and have independent names and membership", async () => {
  selectTab("Tokens");
  setBrandCollection();
  const sources = $styleSources.get();
  for (const name of ["Brand 2", "Brand 3"]) {
    await act(async () =>
      page
        .getByRole("button", { name: "More actions Brand", exact: true })
        .click()
    );
    const duplicate = page.getByRole("menuitem", { name: "Duplicate" });
    expect(duplicate.elements()).toHaveLength(1);
    await act(async () => duplicate.click());
    const copy = $styleManager.get().collections.at(-1);
    expect(copy).toMatchObject({ name, tokenIds: ["a"] });
    expect(copy?.id).not.toBe("brand");
  }
  expect($styleSources.get()).toBe(sources);
  act(() => serverSyncStore.undo());
  expect($styleManager.get().collections.map(({ name }) => name)).toEqual([
    "Brand",
    "Brand 2",
  ]);
});

test("collection actions precede add and rename or delete only the collection", async () => {
  selectTab("Tokens");
  setBrandCollection();
  const sidebar = page.getByRole("complementary");
  const collection = () => $styleManager.get().collections;
  const openMenu = async (label: string) => {
    const menu = sidebar.getByRole("button", {
      name: `More actions ${label}`,
      exact: true,
    });
    const plus = sidebar.getByRole("button", { name: "New token" }).first();
    expect(menu.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      plus.element().getBoundingClientRect().left
    );
    await act(async () => menu.click());
    expect(
      page
        .getByRole("menuitem")
        .elements()
        .map((item) => item.textContent)
    ).toEqual(["Rename", "Duplicate", "Delete"]);
  };
  const rename = async () => {
    await openMenu("Brand");
    await act(async () =>
      page.getByRole("menuitem", { name: "Rename" }).click()
    );
    const input = sidebar.getByRole("textbox", { name: "Rename", exact: true });
    await expect
      .poll(() => document.activeElement === input.element())
      .toBe(true);
    expect((input.element() as HTMLInputElement).value).toBe("Brand");
    await act(async () => input.fill("  Colors  "));
  };
  await rename();
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(collection()?.[0].name).toBe("Brand");
  await rename();
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(collection()).toEqual([
    { id: "brand", name: "Colors", tokenIds: ["a"] },
  ]);
  expect(
    sidebar
      .getByRole("button", { name: "Colors (1)", expanded: false })
      .elements()
  ).toHaveLength(1);
  await openMenu("Colors");
  await act(async () => page.getByRole("menuitem", { name: "Delete" }).click());
  expect(collection()).toEqual([]);
  expect($styleSources.get().has("a")).toBe(true);
  act(() => serverSyncStore.undo());
  expect(collection()?.[0]).toEqual({
    id: "brand",
    name: "Colors",
    tokenIds: ["a"],
  });
});

test("named collections use the Tokens header and create tokens in that collection", async () => {
  selectTab("Tokens");
  setBrandCollection();
  const sidebar = page.getByRole("complementary");
  const name = sidebar.getByRole("button", {
    name: "Brand (1)",
    exact: true,
    expanded: false,
  });
  const all = sidebar.getByRole("button", {
    name: "Tokens",
    exact: true,
    expanded: true,
  });
  const a = name.element().getBoundingClientRect();
  const b = all.element().getBoundingClientRect();
  expect(a.height).toBe(b.height);
  expect(a.left).toBe(b.left);
  await act(async () => name.click({ modifiers: ["Alt"] }));
  const list = sidebar.getByRole("list", { name: "Brand" });
  const token = list.getByRole("button", { name: "A", exact: true });
  const other = sidebar
    .getByRole("list", { name: "Tokens", exact: true })
    .getByRole("button", { name: "A", exact: true });
  expect(token.element().getBoundingClientRect().left).toBe(
    other.element().getBoundingClientRect().left
  );
  const title = sidebar.getByRole("button", {
    name: "Brand (1)",
    expanded: true,
  });
  const header = title.element().parentElement!;
  const add = page
    .elementLocator(header)
    .getByRole("button", { name: "New token" });
  await act(async () => add.click());
  const input = sidebar.getByRole("textbox", { name: "New token" });
  await act(async () => input.fill("Brand color"));
  await act(async () => userEvent.keyboard("{ArrowLeft}"));
  expect(document.activeElement).toBe(input.element());
  expect((input.element() as HTMLInputElement).selectionStart).toBe(
    "Brand color".length - 1
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  const newToken = list.getByRole("button", {
    name: "Brand color",
    exact: true,
  });
  await expect
    .poll(() => document.activeElement === newToken.element())
    .toBe(true);
  const created = [...$styleSources.get().values()].find(
    (token) => token.type === "token" && token.name === "Brand color"
  );
  expect(created).toBeDefined();
  expect($styleManager.get().collections[0].tokenIds).toEqual([
    "a",
    created!.id,
  ]);
  expect(
    sidebar
      .getByRole("list", { name: "Tokens", exact: true })
      .getByRole("button", { name: "Brand color", exact: true })
      .elements()
  ).toHaveLength(1);
  act(() => serverSyncStore.undo());
  expect($styleSources.get().has(created!.id)).toBe(false);
  expect($styleManager.get().collections[0].tokenIds).toEqual(["a"]);
});
test("the Tokens header creates a token even when collapsed", async () => {
  selectTab("Tokens");
  const sidebar = page.getByRole("complementary");
  await act(async () =>
    sidebar.getByRole("button", { name: "Tokens", exact: true }).click()
  );
  const add = sidebar.getByRole("button", { name: "New token" });
  expect(add.element().textContent).toBe("");
  await act(async () => add.click());
  const input = sidebar.getByRole("textbox", { name: "New token" });
  expect(input.element()).toBe(document.activeElement);
  const form = input.element().closest("[data-create]")!;
  const field = input.element().parentElement!.getBoundingClientRect();
  expect(field.right).toBe(
    form.getBoundingClientRect().right -
      Number.parseFloat(getComputedStyle(form).paddingRight)
  );
  await act(async () => input.fill("  Brand  "));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(
    sidebar
      .getByRole("button", { name: "Brand", exact: true })
      .element()
      .getAttribute("aria-selected")
  ).toBe("true");
  expect($styleManager.get().collections ?? []).toHaveLength(0);
});

test("new token commits on blur and discards empty or cancelled names", async () => {
  selectTab("Tokens");
  const sidebar = page.getByRole("complementary");
  const add = sidebar.getByRole("button", { name: "New token" });
  const input = sidebar.getByRole("textbox", { name: "New token" });
  const search = page.getByPlaceholder("Search...");
  await act(async () => add.click());
  await act(async () => input.fill("  Ink  "));
  await act(async () => search.click());
  expect(
    sidebar.getByRole("button", { name: "Ink", exact: true }).elements()
  ).toHaveLength(1);
  expect(search.element()).toBe(document.activeElement);

  for (const [value, key] of [
    ["   ", "{Enter}"],
    ["Draft", "{Escape}"],
    ["  ", "{Tab}"],
  ]) {
    await act(async () => add.click());
    expect((input.element() as HTMLInputElement).value).toBe("");
    await act(async () => input.fill(value));
    await act(async () => userEvent.keyboard(key));
    expect(input.elements()).toHaveLength(0);
  }
  expect(
    Array.from($styleSources.get().values())
      .filter((source) => source.type === "token")
      .map((source) => source.name)
  ).toEqual(["A", "B", "Ink"]);
});

const setConditions = () => {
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
  });
};

const conditionsMenu = () =>
  page.getByRole("button", { name: "Breakpoints with custom conditions" });

test.each(["light", "dark"])(
  "sticky section headers match the %s dialog surface",
  async (scheme) => {
    const root = document.documentElement;
    const previous = root.dataset.colorScheme;
    root.dataset.colorScheme = scheme;
    openSharedLocalStyles();
    setDeclarationGroups();
    await act(async () => tab("Global root").click());
    try {
      const dialog = page.getByRole("dialog").element();
      const surface = getComputedStyle(dialog).backgroundColor;
      const divider = page
        .getByRole("separator", { name: "Style manager" })
        .element();
      await userEvent.hover(divider);
      const { left, right } = divider.getBoundingClientRect();
      for (const name of ["Brand", "Layout", "Tokens"]) {
        if (name === "Tokens") {
          selectTab("Tokens");
        }
        const header = page
          .getByRole("button", { name, exact: true })
          .element().parentElement!;
        expect(getComputedStyle(header).position).toBe("sticky");
        expect(getComputedStyle(header).backgroundColor).toBe(surface);
        const { top, height } = header.getBoundingClientRect();
        // Both edges of the drag target extend beyond the 1px separator.
        for (const x of [left - 1, right + 1]) {
          expect(document.elementFromPoint(x, top + height / 2), name).toBe(
            divider
          );
        }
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

test("the header menu opens and focuses the new collection field", async () => {
  act(() => $styleManager.set(createEmptyStyleManagerSettings()));
  await act(async () =>
    page.getByRole("button", { name: "More actions", exact: true }).click()
  );
  const item = page.getByRole("menuitem", { name: "New collection" });
  expect(item.elements()).toHaveLength(1);
  await act(async () => item.click());
  const field = page.getByRole("textbox", { name: "New collection" });
  await expect
    .poll(() => document.activeElement === field.element())
    .toBe(true);
  await act(async () => field.fill("Brand"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect($styleManager.get().collections[0]?.name).toBe("Brand");
});

test("the breakpoint buttons are centered together and the ellipsis is centered in its button", () => {
  const selector = page
    .getByLabelText("Breakpoints", { exact: true })
    .element();
  const menu = conditionsMenu().element();
  const { left, right } = page
    .getByRole("dialog")
    .element()
    .getBoundingClientRect();
  const button = menu.getBoundingClientRect();
  const icon = menu.querySelector("svg")!.getBoundingClientRect();
  expect(
    Math.abs(icon.left + icon.width / 2 - (button.left + button.width / 2))
  ).toBeLessThan(1);
  expect(
    Math.abs(
      (selector.getBoundingClientRect().left + button.right) / 2 -
        (left + right) / 2
    )
  ).toBeLessThan(1);
});

test("search, viewport widths, conditions, and state share one row in that order", () => {
  setConditions();
  expect(
    page.getByRole("search").element().getBoundingClientRect().width
  ).toBeLessThanOrEqual(224);
  const state = page
    .getByRole("textbox", { name: "State" })
    .element()
    .getBoundingClientRect();
  let right = 0;
  for (const control of [
    page.getByPlaceholder("Search..."),
    page.getByLabelText("Breakpoints", { exact: true }),
    conditionsMenu(),
    page.getByRole("textbox", { name: "State" }),
  ]) {
    const rect = control.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(right);
    right = rect.right;
    expect(rect.bottom).toBeGreaterThan(state.top);
    expect(rect.top).toBeLessThan(state.bottom);
  }
});

test.each([1200, 414])(
  "Escape clears the search before closing the dialog at %i",
  async (width) => {
    try {
      await act(async () => page.viewport(width, 700));
      const search = page.getByPlaceholder("Search...");
      await act(async () => search.fill("--accent"));
      await act(async () => userEvent.keyboard("{Escape}"));
      expect($isStyleManagerOpen.get()).toBe(true);
      expect((search.element() as HTMLInputElement).value).toBe("");
      expect(document.activeElement).toBe(search.element());
      await act(async () => userEvent.keyboard("{Escape}"));
      expect($isStyleManagerOpen.get()).toBe(false);
    } finally {
      await act(async () => page.viewport(1200, 700));
    }
  }
);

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
    const search = page
      .getByPlaceholder("Search...")
      .element()
      .getBoundingClientRect();
    expect(search.bottom).toBeLessThan(trigger.getBoundingClientRect().top);
    expect(
      page.getByRole("search").element().getBoundingClientRect().width
    ).toBeLessThanOrEqual(224);
    expect(search.width).toBeGreaterThan(100);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-description")).toBe("Mobile");
    expect((trigger as HTMLElement).innerText).toBe("Mobile");
    expect(
      page.getByRole("textbox", { name: "State" }).elements()
    ).toHaveLength(1);
    const state = page
      .getByRole("textbox", { name: "State" })
      .element()
      .getBoundingClientRect();
    expect(state.top).toBeLessThan(trigger.getBoundingClientRect().bottom);
    expect(state.right).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().right
    );
  } finally {
    await act(async () => page.viewport(1200, 700));
  }
});

test("the toolbar keeps Base and eight editable breakpoints reachable with a long condition", async () => {
  setConditions();
  const breakpoints = new Map($breakpoints.get());
  for (const width of [1280, 1440, 1920, 2560]) {
    const id = String(width);
    breakpoints.set(id, { id, label: id, minWidth: width });
  }
  const label = "A custom condition with a very long label";
  breakpoints.set("reduce", { ...breakpoints.get("reduce")!, label });
  act(() => {
    $breakpoints.set(breakpoints);
    $selectedBreakpointId.set("reduce");
  });
  const dialog = page.getByRole("dialog").element() as HTMLElement;
  const search = page.getByRole("search").element();
  const state = page.getByRole("textbox", { name: "State" }).element();
  const menu = conditionsMenu().element();
  expect(menu.getAttribute("aria-description")).toBe(label);
  const checkHitTarget = (element: Element) => {
    const bounds = element.getBoundingClientRect();
    expect(
      element.contains(
        document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2
        )
      )
    ).toBe(true);
  };
  for (const width of [730, 800, 920, 930, 1024]) {
    dialog.style.width = `${width}px`;
    checkHitTarget(search);
    checkHitTarget(menu);
    checkHitTarget(state);
    const buttons = page.getByRole("radio").elements();
    expect(buttons).toHaveLength(width >= 930 ? 8 : 0);
    for (const button of buttons) {
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        menu.getBoundingClientRect().left
      );
      checkHitTarget(button);
    }
  }
  dialog.style.width = "730px";
  await act(async () => conditionsMenu().click());
  await act(async () =>
    page.getByRole("menuitemcheckbox", { name: "Mobile" }).click()
  );
  expect((menu as HTMLElement).innerText).toBe("Mobile");
  dialog.style.width = "1024px";
  await act(async () => userEvent.keyboard("{Shift>}{Tab}{/Shift}"));
  for (const [key, name] of [
    ["Home", "2560"],
    ["End", "479"],
  ]) {
    await act(async () => userEvent.keyboard(`{${key}}`));
    const button = page.getByRole("radio", { name, exact: true }).element();
    await expect.poll(() => document.activeElement === button).toBe(true);
    checkHitTarget(button);
  }
});

test.each([642, 800, 920])(
  "the narrow toolbar at %i keeps active conditions and state on one line",
  async (width) => {
    setConditions();
    act(() => $selectedBreakpointId.set("reduce"));
    const dialog = page.getByRole("dialog").element();
    const bounds = dialog.getBoundingClientRect();
    await act(async () =>
      userEvent.dragAndDrop(dialog, dialog, {
        sourcePosition: { x: bounds.width - 6, y: bounds.height - 6 },
        targetPosition: { x: width, y: bounds.height - 6 },
      })
    );
    expect(dialog.getBoundingClientRect().width).toBeLessThan(width + 10);
    expect(conditionsMenu().element().getAttribute("aria-description")).toBe(
      "Motion"
    );
    expect((conditionsMenu().element() as HTMLElement).innerText).toBe(
      "Motion"
    );
    const menu = conditionsMenu().element().getBoundingClientRect();
    const right = dialog.getBoundingClientRect().right;
    for (const control of [
      conditionsMenu(),
      page.getByRole("textbox", { name: "State" }),
    ]) {
      const rect = control.element().getBoundingClientRect();
      expect(rect.right).toBeLessThanOrEqual(right);
      expect(rect.bottom).toBeGreaterThan(menu.top);
      expect(rect.top).toBeLessThan(menu.bottom);
    }
    await act(async () => conditionsMenu().click());
    expect(
      page.getByRole("menuitemcheckbox", { name: "Mobile" }).elements()
    ).toHaveLength(1);
    expect(
      page
        .getByRole("menuitemcheckbox", { name: "Motion" })
        .element()
        .getAttribute("aria-checked")
    ).toBe("true");
  }
);

test("the breakpoint menu separates viewport widths and custom conditions", async () => {
  setConditions();
  await act(async () => conditionsMenu().click());
  const menu = page.getByRole("menu");
  const check = (name: string) => menu.getByRole("menuitemcheckbox", { name });
  const items = menu
    .element()
    .querySelectorAll('[role="menuitemcheckbox"],[role="separator"]');
  const index = (name: string) =>
    Array.from(items).indexOf(check(name).element());
  expect(items[index("Motion") - 1].getAttribute("role")).toBe("separator");
  expect(index("Motion")).toBeGreaterThan(index("Mobile"));
  await act(async () => check("Motion").click());
  expect($selectedBreakpointId.get()).toBe("reduce");
  expect($isStyleManagerOpen.get()).toBe(true);
});

test("the canvas and Style Manager each open a single breakpoint editor", async () => {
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

const emptyCreate = page.getByRole("button", { name: "Create", exact: true });

test("only empty content offers the general creation button", async () => {
  expect(emptyCreate.elements()).toHaveLength(0);
  const search = page.getByLabelText("Search...", { exact: true });
  await act(async () => search.fill("missing"));
  expect(emptyCreate.elements()).toHaveLength(0);
  await act(async () => search.fill(""));
  setDeclarationGroups();
  act(() => $styles.set(new Map()));
  expect(emptyCreate.elements()).toHaveLength(0);
  selectTab("Tokens");
  expect(
    document.querySelector("[data-ungrouped]")!.contains(emptyCreate.element())
  ).toBe(true);
});

const addDeclaration = () =>
  act(async () =>
    page
      .getByRole("button", { name: "Create Variables", exact: true })
      .first()
      .click()
  );

test.each([
  ["--brand-color", "#000"],
  ["width", "20px"],
])(
  "one click opens an empty, focused draft and accepts %s",
  async (property, value) => {
    selectTab("Tokens");
    await act(async () => emptyCreate.click());
    expect(page.getByRole("menu").elements()).toHaveLength(0);
    expect(emptyCreate.elements()).toHaveLength(0);
    const input = page
      .getByPlaceholder("--brand-color")
      .element() as HTMLInputElement;
    expect(input.value).toBe("");
    expect(
      (page.getByPlaceholder("#000").element() as HTMLInputElement).value
    ).toBe("");
    const list = document.querySelector("[data-ungrouped] [role=list]")!;
    const row = list.querySelector("[data-create=declaration]")!;
    expect(row.contains(input)).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(row.querySelector('[aria-label="Create"]')).toBeNull();
    expect(
      page.getByRole("button", { name: "Cancel", exact: true }).elements()
    ).toHaveLength(0);
    const draftValue = row.querySelector("input[name]")!;
    expect(draftValue.getBoundingClientRect().left).toBeGreaterThan(
      input.getBoundingClientRect().right
    );
    await act(async () =>
      userEvent.keyboard(`${property}{Tab}${value}{Enter}`)
    );
    expect(checkbox(property)).not.toBeNull();
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "a",
          breakpointId: "base",
          property: property as StyleDecl["property"],
        })
      )
    ).toBe(true);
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
    await addDeclaration();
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
    await addDeclaration();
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
  await addDeclaration();
  await act(async () => userEvent.keyboard("width{Tab}"));
  const input = page
    .getByRole("textbox", { name: "New property value" })
    .element();
  expect(document.activeElement === input).toBe(true);
  const existingValue =
    checkbox("display").parentElement!.querySelector("input[name]")!;
  expect(input.getBoundingClientRect().left).toBe(
    existingValue.getBoundingClientRect().left
  );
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
    await addDeclaration();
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
  await addDeclaration();
  await act(async () => page.getByLabelText("New property name").fill("--new"));
  const value = page.getByRole("textbox", { name: "New property value" });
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
  await addDeclaration();
  const name = page.getByLabelText("New property name");
  await act(async () => name.fill("width"));
  const value = page.getByRole("textbox", { name: "New property value" });
  await act(async () => value.fill("invalid-width"));
  await act(async () => userEvent.keyboard("{Enter}"));
  await addDeclaration();
  expect((name.element() as HTMLInputElement).value).toBe("");
  expect((value.element() as HTMLInputElement).value).toBe("");
});

test("leaving an unnamed draft discards it and an invalid value is never saved", async () => {
  const name = page.getByLabelText("New property name");
  await addDeclaration();
  await act(async () =>
    page.getByLabelText("Search...", { exact: true }).click()
  );
  expect(name.elements()).toHaveLength(0);
  await addDeclaration();
  await act(async () => userEvent.keyboard("width{Enter}invalid-width{Enter}"));
  expect(checkbox("width")).toBeNull();
  const value = page.getByRole("textbox", { name: "New property value" });
  expect(document.activeElement).toBe(value.element());
  await act(async () => value.fill("28px"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(checkbox("width")).not.toBeNull();
});

test("the add button focuses the new declaration and Escape cancels only the draft", async () => {
  await addDeclaration();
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

test("collapsing a custom group drops its selection, and search reveals its matches", async () => {
  setDeclarationGroups();
  act(() => checkbox("--accent").click());
  await act(async () =>
    page.getByRole("button", { name: "Brand", exact: true }).click()
  );
  expect(checkbox("Select all")).toBeNull();
  expect(checkbox("--accent")).toBeNull();
  const search = page.getByLabelText("Search...", { exact: true });
  await act(async () => search.fill("accent"));
  expect(checkbox("--accent").getAttribute("aria-checked")).toBe("false");
  act(() => checkbox("--accent").click());
  await act(async () => search.fill("nothing-matches"));
  expect(checkbox("Select all")).toBeNull();
  expect(page.getByText("No results", { exact: true }).elements()).toHaveLength(
    1
  );
  await act(async () => search.fill(""));
  expect(checkbox("--accent")).toBeNull();
  expect(checkbox("display").getAttribute("aria-checked")).toBe("false");
});

test("tree keyboard navigation moves from collections through tokens", async () => {
  selectTab("Tokens");
  act(() => {
    $styleManager.set({
      collections: [{ id: "one", name: "Cards", tokenIds: ["a"] }],
      groups: [],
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
  await act(async () => userEvent.keyboard("{ArrowUp}"));
  expect(document.activeElement).toBe(collection);
  await act(async () => userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}"));
  expect(collection.getAttribute("aria-expanded")).toBe("false");
});

test("the property divider resizes all groups and remembers its position", async () => {
  const divider = page.getByRole("separator", { name: "Properties" });
  const position = () => divider.element().getBoundingClientRect().left;
  const valueLeft = (property: string) =>
    checkbox(property)
      .parentElement!.querySelector("input")!
      .getBoundingClientRect().left;
  const initial = position();
  const sidebar = getSetting("styleManager").sidebarWidth;
  const gap = valueLeft("--gap-0");
  const display = valueLeft("display");
  const handle = divider.element();
  const bounds = handle.getBoundingClientRect();
  expect(document.elementFromPoint(initial, bounds.top + 16)).toBe(handle);
  // Synthetic moves need a capture stub and a first move to start scrubbing.
  const capture = vi
    .spyOn(handle, "setPointerCapture")
    .mockImplementation(() => {});
  try {
    for (const [type, movementX] of [
      ["pointerdown", 0],
      ["pointermove", 6],
      ["pointermove", 40],
      ["pointerup", 0],
    ] as const) {
      act(() => {
        handle.dispatchEvent(
          new PointerEvent(type, { pressure: 0.5, movementX, bubbles: true })
        );
      });
    }
    const moved = position() - initial;
    expect(moved).toBeGreaterThan(0);
    expect(valueLeft("--gap-0") - gap).toBeCloseTo(moved, 1);
    expect(valueLeft("display") - display).toBeCloseTo(moved, 1);
    act(() => (divider.element() as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{ArrowRight}"));
    const saved = position();
    expect(saved).toBeGreaterThan(initial + moved);
    expect(getSetting("styleManager").sidebarWidth).toBe(sidebar);
    act(() => $isStyleManagerOpen.set(false));
    act(() => $isStyleManagerOpen.set(true));
    await expect.poll(position).toBeCloseTo(saved, 1);
  } finally {
    capture.mockRestore();
  }
});

test("the sidebar divider saves its width and clamps it when the dialog narrows", async () => {
  const divider = page.getByRole("separator", {
    name: "Style manager",
    exact: true,
  });
  const sidebar = page.getByRole("complementary");
  const width = () => sidebar.element().getBoundingClientRect().width;
  try {
    const initial = width();
    act(() => (divider.element() as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{ArrowRight}"));
    expect(width()).toBeGreaterThan(initial);
    const resized = width();
    expect(getSetting("styleManager").sidebarWidth).toBeCloseTo(resized, 1);
    act(() => $isStyleManagerOpen.set(false));
    act(() => $isStyleManagerOpen.set(true));
    await expect.poll(width).toBeCloseTo(resized, 1);
    await act(async () => page.viewport(414, 700));
    await expect.poll(width).toBeLessThan(resized);
    expect(Math.round(width())).toBe(
      Number(divider.element().getAttribute("aria-valuemax"))
    );
    const endPane = divider
      .element()
      .nextElementSibling!.getBoundingClientRect();
    expect(endPane.width).toBeGreaterThanOrEqual(224);
    act(() => (divider.element() as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{ArrowRight}"));
    expect(getSetting("styleManager").sidebarWidth).toBeCloseTo(resized, 1);
    await act(async () => page.viewport(1200, 700));
    await expect.poll(width).toBeCloseTo(resized, 1);
  } finally {
    await act(async () => page.viewport(1200, 700));
  }
});

test("the sidebar locks, unlocks and clears checked tokens in one undo step per action", async () => {
  selectTab("Tokens");
  const sidebar = page.getByRole("complementary");
  const button = (name: string) =>
    sidebar.getByRole("button", { name, exact: true });
  const selectedStyles = new Map($styles.get());
  for (const id of ["a", "b"]) {
    for (const breakpointId of ["base", "mobile"]) {
      const declaration: StyleDecl = {
        styleSourceId: id,
        breakpointId,
        state: ":hover",
        property: "color",
        value: { type: "keyword", value: "red" },
      };
      selectedStyles.set(getStyleDeclKey(declaration), declaration);
    }
  }
  const sources = $styleSources.get();
  const attachments = new Map($styleSourceSelections.get()).set("body", {
    instanceId: "body",
    values: ["a", "b"],
  });
  const originalStyles = $styles.get();
  act(() => {
    $styles.set(selectedStyles);
    $styleSourceSelections.set(attachments);
    checkbox("Select token A").click();
  });
  act(() => checkbox("Select all tokens").click());
  const lockState = () =>
    Array.from($styleSources.get().values())
      .filter((source) => source.type === "token")
      .map((source) => Boolean(source.locked));
  act(() => (button("Lock").element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(document.activeElement).toBe(checkbox("Select all tokens"));
  expect(lockState()).toEqual([true, true]);
  expect((button("Clear styles").element() as HTMLButtonElement).disabled).toBe(
    true
  );
  act(() => serverSyncStore.undo());
  expect(lockState()).toEqual([false, false]);
  act(() => setStyleSourceLocked("b", true));
  expect(button("Lock").elements()).toHaveLength(1);
  expect((button("Clear styles").element() as HTMLButtonElement).disabled).toBe(
    true
  );
  await act(async () => button("Unlock").click());
  expect(lockState()).toEqual([false, false]);
  await act(async () => button("Clear styles").click());
  const confirmation = page.getByRole("dialog", { name: "Clear styles" });
  expect(confirmation.getByText("2 selected").elements()).toHaveLength(1);
  expect(confirmation.getByText("A, B").elements()).toHaveLength(1);
  expect(confirmation.getByRole("button", { name: "Cancel" }).element()).toBe(
    document.activeElement
  );
  act(() => setStyleSourceLocked("b", true));
  expect(
    (
      confirmation
        .getByRole("button", { name: "Clear styles" })
        .element() as HTMLButtonElement
    ).disabled
  ).toBe(true);
  await act(async () =>
    confirmation.getByRole("button", { name: "Cancel" }).click()
  );
  await expect.poll(() => confirmation.elements().length).toBe(0);
  expect($isStyleManagerOpen.get()).toBe(true);
  expect(document.activeElement).toBe(checkbox("Select all tokens"));
  expect($styles.get()).toEqual(selectedStyles);
  await act(async () => button("Unlock").click());
  await act(async () => button("Clear styles").click());
  await act(async () =>
    confirmation.getByRole("button", { name: "Clear styles" }).click()
  );
  expect($styles.get()).toEqual(originalStyles);
  expect($styleSourceSelections.get()).toEqual(attachments);
  expect($styleSources.get()).toEqual(sources);
  expect((button("Clear styles").element() as HTMLButtonElement).disabled).toBe(
    true
  );
  act(() => serverSyncStore.undo());
  expect($styles.get()).toEqual(selectedStyles);
});

test("collapsed collections exclude hidden tokens from bulk deletion", async () => {
  selectTab("Tokens");
  act(() => {
    $styleManager.set({
      collections: [{ id: "one", name: "Cards", tokenIds: ["a"] }],
      groups: [],
    });
  });
  await act(async () =>
    page.getByRole("button", { name: "Tokens", exact: true }).click()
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

test("default groups use panel order, keep other conditions and undo as one edit", async () => {
  const styles = new Map($styles.get());
  for (const property of [
    "cursor",
    "width",
    "paddingLeft",
    "alignSelf",
    "height",
  ] as const) {
    const declaration: StyleDecl = {
      styleSourceId: "local",
      breakpointId: property === "height" ? "mobile" : "base",
      property,
      value: { type: "keyword", value: "inherit" },
    };
    styles.set(getStyleDeclKey(declaration), declaration);
  }
  act(() => {
    $styleManager.set(createEmptyStyleManagerSettings());
    $styles.set(styles);
  });
  const groups = () =>
    Array.from(
      document.querySelectorAll("[data-group-id]"),
      (el) => el.ariaLabel
    );
  expect(groups()).toEqual([
    "Variables",
    "Layout",
    "Flex child",
    "Space",
    "Size",
    "Advanced",
  ]);
  expect(
    document.querySelectorAll('[data-property="align-self"]')
  ).toHaveLength(1);
  const title = page.getByRole("button", { name: "Size", exact: true });
  act(() => (title.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{F2}"));
  await act(async () =>
    page.getByRole("textbox", { name: "Rename" }).fill("Dimensions")
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  const saved = () => $styleManager.get().groups ?? [];
  expect(
    saved().find((group) => group.name === "Dimensions")?.properties
  ).toEqual(["height", "width"]);
  act(() => serverSyncStore.undo());
  expect(saved()).toEqual([]);
  expect(groups()).toContain("Size");
});

const deleteGroupDialog = page.getByRole("dialog", { name: "Delete group?" });
const confirmGroupDeletion = () =>
  act(async () =>
    deleteGroupDialog
      .getByRole("button", { name: "Delete group", exact: true })
      .click()
  );

test("deleting a group confirms all conditions and only removes declarations owned by the source", async () => {
  const declarations = [
    {
      ...gapDeclarations(1)[0],
      breakpointId: "mobile",
      state: ":hover",
    },
    { ...gapDeclarations(1)[0], styleSourceId: "a" },
  ];
  act(() => {
    const styles = new Map($styles.get());
    for (const decl of declarations) {
      styles.set(getStyleDeclKey(decl), decl);
    }
    $styles.set(styles);
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["a", "local"] },
        ],
      ])
    );
  });
  const before = $styles.get();
  const manager = $styleManager.get();
  const remove = () =>
    act(async () =>
      page
        .getByRole("group", { name: "Variables", exact: true })
        .getByRole("button", { name: "Delete", exact: true })
        .click()
    );
  await remove();
  const cancel = deleteGroupDialog.getByRole("button", { name: "Cancel" });
  expect(document.activeElement).toBe(cancel.element());
  expect(deleteGroupDialog.element().textContent).toContain("3 declarations");
  await act(async () => cancel.click());
  await expect.poll(() => deleteGroupDialog.elements().length).toBe(0);
  expect($styles.get()).toEqual(before);
  expect($styleManager.get()).toEqual(manager);
  await remove();
  await confirmGroupDeletion();
  expect(
    [...$styles.get().values()].map(({ styleSourceId, property }) => [
      styleSourceId,
      property,
    ])
  ).toEqual([
    ["local", "display"],
    ["a", "--gap-0"],
  ]);
  act(() => serverSyncStore.undo());
  expect($styles.get()).toEqual(before);
  expect($styleManager.get()).toEqual(manager);
});

test("default groups follow the panel and stay editable after reopening", async () => {
  act(() => $styleManager.set(createEmptyStyleManagerSettings()));
  const initial = $styleManager.get();
  const names = () =>
    Array.from(
      document.querySelectorAll("[data-group-id]"),
      (el) => el.ariaLabel
    );
  const reopen = () => {
    act(() => $isStyleManagerOpen.set(false));
    act(() => $isStyleManagerOpen.set(true));
  };
  expect(names()).toEqual(["Variables", "Layout"]);
  expect($styleManager.get()).toBe(initial);
  const group = (name: string) =>
    page.getByRole("group", { name, exact: true });
  expect(group("Layout").element().contains(checkbox("display"))).toBe(true);
  const move = page.getByRole("button", { name: "Move Layout" });
  act(() => (move.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{ArrowUp}"));
  reopen();
  expect(names()).toEqual(["Layout", "Variables"]);
  await act(async () =>
    group("Layout")
      .getByRole("button", { name: "Layout", exact: true })
      .dblClick()
  );
  await act(async () =>
    page.getByRole("textbox", { name: "Rename" }).fill("Structure")
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  reopen();
  expect(names()).toEqual(["Structure", "Variables"]);
  for (const name of names()) {
    await act(async () =>
      group(name!).getByRole("button", { name: "Delete" }).click()
    );
    await confirmGroupDeletion();
  }
  reopen();
  expect(names()).toEqual([]);
  expect(emptyCreate.elements()).toHaveLength(1);
  expect(checkbox("display")).toBeNull();
  act(() => serverSyncStore.undo());
  expect(names()).toEqual(["Variables"]);
  expect(checkbox("--accent")).toBeTruthy();
});

const setDeclarationGroups = () =>
  act(() => {
    $styleManager.set({
      collections: [],
      groups: [
        {
          id: "brand",
          name: "Brand",
          styleSourceId: ROOT_INSTANCE_ID,
          properties: ["--accent"],
        },
        {
          id: "layout",
          name: "Layout",
          styleSourceId: ROOT_INSTANCE_ID,
          properties: [],
        },
      ],
    });
  });

test("deleting an empty group preserves every declaration", async () => {
  setDeclarationGroups();
  const before = $styles.get();
  await act(async () =>
    page
      .getByRole("group", { name: "Layout", exact: true })
      .getByRole("button", { name: "Delete", exact: true })
      .click()
  );
  await confirmGroupDeletion();
  expect($styleManager.get().groups.map((group) => group.name)).toEqual([
    "Brand",
  ]);
  expect($styles.get()).toEqual(before);
});

test("the keyboard list moves between declarations and into each row's controls", async () => {
  const first = checkbox("--accent").parentElement!;
  const second = checkbox("--gap-0").parentElement!;
  act(() => first.focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect(document.activeElement).toBe(second);
  await act(async () => userEvent.keyboard("{ArrowUp}"));
  expect(document.activeElement).toBe(first);
  await act(async () => userEvent.keyboard("{ArrowRight}"));
  expect(document.activeElement).toBe(checkbox("--accent"));
});

test.each(["Enter", "blur"])(
  "a duplicate group on %s keeps the name focused and explains the error locally",
  async (submit) => {
    setDeclarationGroups();
    act(() => checkbox("display").click());
    await act(async () =>
      page.getByRole("button", { name: "Group", exact: true }).click()
    );
    const field = page.getByLabelText("New group", { exact: true });
    await act(async () => field.fill("brand"));
    await act(async () =>
      userEvent.keyboard(submit === "Enter" ? "{Enter}" : "{Tab}")
    );
    expect(field.element().getAttribute("aria-invalid")).toBe("true");
    expect(field.element().getAttribute("aria-description")).toContain(
      "group already exists"
    );
    expect(document.activeElement).toBe(field.element());
    expect(page.getByRole("tooltip").element().textContent).toContain(
      "group already exists"
    );
    if (submit === "blur") {
      await act(async () => userEvent.keyboard("{Escape}"));
      expect(field.elements()).toHaveLength(0);
      return;
    }
    await act(async () => field.fill("Brand two"));
    expect(field.element().getAttribute("aria-invalid")).toBe("false");
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(
      page.getByRole("group", { name: "Brand two" }).elements()
    ).toHaveLength(1);
  }
);

test.each(["group", "collection"] as const)(
  "a new %s uses one full-width name field, cancels and saves on blur",
  async (kind) => {
    act(() => $styleManager.set(createEmptyStyleManagerSettings()));
    if (kind === "group") {
      act(() => checkbox("display").click());
    }
    const field = page.getByRole("textbox", { name: `New ${kind}` });
    const open = async () => {
      if (kind === "group") {
        await act(async () =>
          page.getByRole("button", { name: "Group", exact: true }).click()
        );
      } else {
        await act(async () =>
          page
            .getByRole("button", { name: "More actions", exact: true })
            .click()
        );
        await act(async () =>
          page.getByRole("menuitem", { name: "New collection" }).click()
        );
      }
      await expect
        .poll(() => document.activeElement === field.element())
        .toBe(true);
      expect((field.element() as HTMLInputElement).value).toBe("");
    };
    const settings = $styleManager.get();
    for (const [value, key] of [
      ["Draft", "{Escape}"],
      ["  ", "{Enter}"],
      ["  ", "{Tab}"],
    ]) {
      await open();
      await act(async () => field.fill(value));
      await act(async () => userEvent.keyboard(key));
      expect(field.elements()).toHaveLength(0);
      expect($styleManager.get()).toEqual(settings);
    }
    await open();
    const row = field.element().closest("[data-create]")!;
    expect(row.querySelector("button")).toBeNull();
    expect(field.element().parentElement!.getBoundingClientRect().width).toBe(
      row.getBoundingClientRect().width
    );
    await act(async () => field.fill("  Example  "));
    const search = page.getByPlaceholder("Search...");
    await act(async () => search.click());
    expect(document.activeElement).toBe(search.element());
    expect(field.elements()).toHaveLength(0);
    const manager = $styleManager.get();
    const entries = kind === "group" ? manager?.groups : manager?.collections;
    expect(entries?.filter((entry) => entry.name === "Example")).toHaveLength(
      1
    );
  }
);

test("a group draft stays visible through search and clears if the group disappears", async () => {
  setDeclarationGroups();
  await act(async () =>
    page.getByRole("button", { name: "Create Brand" }).first().click()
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
  await confirmGroupDeletion();
  expect(name.elements()).toHaveLength(0);
  expect(page.getByText("No results", { exact: true }).elements()).toHaveLength(
    1
  );
  await act(async () => userEvent.keyboard("{Escape}"));
  expect($isStyleManagerOpen.get()).toBe(true);
  expect(
    (page.getByPlaceholder("Search...").element() as HTMLInputElement).value
  ).toBe("");
  await act(async () => userEvent.keyboard("{Escape}"));
  await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
});

test("only the hovered or focused group reveals its header actions", async () => {
  setDeclarationGroups();
  const group = page.getByRole("group", { name: "Brand" });
  const button = group.getByRole("button", { name: "Create Brand" }).first();
  const actions = button.element().parentElement!;
  const title = group.getByRole("button", { name: "Brand", exact: true });
  const other = page.getByRole("button", { name: "Layout", exact: true });
  await other.hover();
  expect(getComputedStyle(actions).opacity).toBe("0");
  await title.hover();
  expect(getComputedStyle(actions).opacity).toBe("1");
  const move = group.getByRole("button", { name: "Move Brand" });
  const grip = move.element();
  const propertyGrip = group
    .element()
    .querySelector("[data-declaration-handle]")!;
  const centerX = (handle: Element) => {
    const rect = handle.querySelector("svg")!.getBoundingClientRect();
    return rect.left + rect.width / 2;
  };
  expect(centerX(grip)).toBe(centerX(propertyGrip));
  const row = propertyGrip.closest("[data-property]")!;
  const bounds = row.getBoundingClientRect();
  const inset = Number.parseFloat(getComputedStyle(row).paddingInlineStart);
  expect(checkbox("--accent").getBoundingClientRect().left).toBe(
    bounds.left + inset
  );
  expect(centerX(propertyGrip)).toBe(bounds.left + inset / 2);
  expect(
    propertyGrip.getBoundingClientRect().top +
      propertyGrip.getBoundingClientRect().height / 2
  ).toBe(bounds.top + bounds.height / 2);
  expect(grip.getBoundingClientRect().right).toBeLessThanOrEqual(
    checkbox("Select all Brand").getBoundingClientRect().left
  );
  const background = getComputedStyle(grip).backgroundColor;
  await move.hover();
  expect(getComputedStyle(grip).backgroundColor).toBe(background);
  expect(getComputedStyle(grip).color).toBe(
    getComputedStyle(propertyGrip).color
  );
  expect(
    title.element().querySelector("svg")!.getBoundingClientRect().left
  ).toBeGreaterThanOrEqual(grip.getBoundingClientRect().right);
  await other.hover();
  act(() => (title.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Tab}{Shift>}{Tab}{/Shift}"));
  expect(document.activeElement).toBe(title.element());
  expect(getComputedStyle(actions).opacity).toBe("1");
  expect(actions.firstElementChild).toBe(
    group.getByRole("button", { name: "Delete" }).element()
  );
  expect(actions.lastElementChild).toBe(button.element());
  await act(async () => other.click());
  await act(async () => title.click());
  await other.hover();
  expect(getComputedStyle(actions).opacity).toBe("0");
  expect(
    page.getByRole("button", { name: "Create Layout" }).elements()
  ).toHaveLength(1);
});

test("the nonempty group footer adds a focused variable to its list", async () => {
  setDeclarationGroups();
  const group = page.getByRole("group", { name: "Brand" });
  const add = group.getByRole("button", { name: "Create Brand" }).last();
  await act(async () => add.click());
  const name = page.getByLabelText("New property name").element();
  await expect.poll(() => document.activeElement === name).toBe(true);
  const list = group.getByRole("list", { name: "Brand" }).element();
  expect(list.querySelector("[data-create=declaration]")?.contains(name)).toBe(
    true
  );
  await act(async () => userEvent.fill(name, "--font"));
  await act(async () =>
    userEvent.fill(
      page.getByRole("textbox", { name: "New property value" }).element(),
      "1rem / 1.5 system-ui"
    )
  );
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(group.element().contains(checkbox("--font"))).toBe(true);
});

test("an inherited property offers actions only when it can move into a group", async () => {
  act(() =>
    $styleManager.set({
      groups: [],
      collections: [],
      emptyGroupSourceIds: [ROOT_INSTANCE_ID],
    })
  );
  const actions = page.getByRole("button", { name: "More actions display" });
  expect(actions.elements()).toHaveLength(1);
  act(() => {
    $selectedBreakpointId.set("mobile");
  });
  // Multiple loose rows can now be reordered without a named group.
  await act(async () => actions.click());
  expect(
    page.getByRole("menuitem", { name: "Move up" }).elements()
  ).toHaveLength(1);
  await act(async () => userEvent.keyboard("{Escape}"));
  act(() =>
    $styles.set(
      new Map(
        [...$styles.get()].filter(([, decl]) => decl.property === "display")
      )
    )
  );
  expect(actions.elements()).toHaveLength(0);
  setDeclarationGroups();
  await act(async () => actions.click());
  expect(
    page.getByRole("menuitemcheckbox", { name: "Layout" }).elements()
  ).toHaveLength(1);
});

test("declaration search shows only matching rows and their groups", async () => {
  setDeclarationGroups();
  const search = page.getByLabelText("Search...", { exact: true });
  const brand = page.getByRole("group", { name: "Brand" });
  await act(async () => search.fill("accent"));
  expect(brand.element().contains(checkbox("--accent"))).toBe(true);
  expect(checkbox("display")).toBeNull();
  await act(async () => search.fill("grid"));
  expect(brand.elements()).toHaveLength(0);
  expect(checkbox("display")).not.toBeNull();
  await act(async () => search.fill(""));
  expect(brand.element().contains(checkbox("--accent"))).toBe(true);
  expect(checkbox("display")).not.toBeNull();
});

test("dragging a collapsed group moves its contents and preserves its open state", async () => {
  setDeclarationGroups();
  const original = $styleManager.get().groups;
  const styles = $styles.get();
  const title = page.getByRole("button", { name: "Brand", exact: true });
  await act(async () => title.click());
  const layout = page.getByRole("group", { name: "Layout" }).element();
  const handle = document.querySelector<HTMLElement>(
    '[data-group-handle="brand"]'
  );
  expect(handle).not.toBeNull();
  await act(async () =>
    userEvent.dragAndDrop(handle!, layout, {
      targetPosition: { x: 40, y: layout.getBoundingClientRect().height - 2 },
    })
  );
  expect($styleManager.get().groups).toEqual([...original].reverse());
  expect(title.element().getAttribute("aria-expanded")).toBe("false");
  expect($styles.get()).toBe(styles);
  act(() => serverSyncStore.undo());
  const move = page.getByRole("button", { name: "Move Brand" });
  act(() => (move.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{ArrowDown}"));
  expect($styleManager.get().groups).toEqual([...original].reverse());
  await act(async () => userEvent.keyboard("{ArrowUp}"));
  expect($styleManager.get().groups).toEqual(original);
});

test("matching groups can collapse independently during search", async () => {
  setDeclarationGroups();
  const search = page.getByLabelText("Search...", { exact: true });
  await act(async () => search.fill("accent"));
  const title = page.getByRole("button", { name: "Brand", exact: true });
  act(() => (title.element() as HTMLElement).focus());
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(checkbox("--accent")).toBeNull();
  await act(async () => search.fill(""));
  expect(checkbox("--accent")).not.toBeNull();
});

test.each([true, false])(
  "the first property drag starts alphabetical and persists manual order (grouped %s)",
  async (grouped) => {
    setDeclarationGroups();
    const manager = $styleManager.get();
    const previous = getSetting("styleManager").propertySort;
    try {
      act(() =>
        $styleManager.set({
          ...manager,
          groups: grouped
            ? [
                {
                  ...manager.groups[0],
                  properties: ["display", "--gap-0", "--accent"],
                },
              ]
            : [],
          emptyGroupSourceIds: grouped ? [] : [ROOT_INSTANCE_ID],
        })
      );
      const order = () =>
        Array.from(
          document.querySelectorAll<HTMLElement>("[data-property]"),
          (row) => row.dataset.property
        );
      expect(order()).toEqual(["--accent", "--gap-0", "display"]);
      const grip = checkbox(
        "display"
      ).parentElement!.querySelector<HTMLElement>("[data-declaration-handle]")!;
      await act(async () =>
        userEvent.dragAndDrop(grip, checkbox("--gap-0").parentElement!, {
          targetPosition: { x: 40, y: 1 },
        })
      );
      expect(order()).toEqual(["--accent", "display", "--gap-0"]);
      expect(getSetting("styleManager").propertySort).not.toEqual(previous);
      act(() => $isStyleManagerOpen.set(false));
      act(() => $isStyleManagerOpen.set(true));
      expect(order()).toEqual(["--accent", "display", "--gap-0"]);
    } finally {
      window.dispatchEvent(new MouseEvent("click"));
    }
  }
);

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
    $styleManager.get().groups.map((group) => group.properties);
  await move("--accent", "Layout", false);
  expect(members()).toEqual([[], ["--accent"]]);
  expect(title("Layout", true).elements()).toHaveLength(1);
  await move("display", "Layout", true);
  expect(members()).toEqual([[], ["--accent", "display"]]);
  const grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!;
  const accent = checkbox("--accent").parentElement!;
  await act(async () =>
    userEvent.dragAndDrop(grip, accent, { targetPosition: { x: 40, y: 1 } })
  );
  expect(members()).toEqual([[], ["display", "--accent"]]);
  const actions = page.getByRole("button", { name: "More actions display" });
  await expect
    .poll(() => document.activeElement === actions.element())
    .toBe(true);
  await act(async () => userEvent.keyboard("{Enter}"));
  const moveDown = page.getByRole("menuitem", { name: "Move down" });
  expect(moveDown.element().getAttribute("aria-disabled")).not.toBe("true");
  act(() => (moveDown.element() as HTMLElement).focus());
  expect(document.activeElement).toBe(moveDown.element());
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(members()).toEqual([[], ["--accent", "display"]]);
  await act(async () =>
    userEvent.dragAndDrop(
      checkbox("display").parentElement!.querySelector(
        "[data-declaration-handle]"
      )!,
      checkbox("--gap-0")
    )
  );
  expect(members()).toEqual([[], ["--accent"]]);
  act(() => serverSyncStore.undo());
  expect(members()).toEqual([[], ["--accent", "display"]]);
  const layout = page.getByRole("group", { name: "Layout" }).element();
  expect(
    Array.from(
      layout.querySelectorAll<HTMLElement>("[data-property]"),
      (row) => row.dataset.property
    )
  ).toEqual(["--accent", "display"]);
  expect($styles.get()).toBe(styles);
});

test("dragging a search result reveals missing destinations only during the drag", async () => {
  setDeclarationGroups();
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search..."]'
  )!;
  await act(async () => userEvent.fill(search, "display"));
  const brand = page.getByRole("group", { name: "Brand" });
  const properties = () =>
    document.querySelector("[data-ungrouped] [role=list]");
  expect(brand.elements()).toHaveLength(0);
  const dropBelowResult = async () => {
    const grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
      "[data-declaration-handle]"
    )!;
    const section = grip.closest("[data-ungrouped], [role=group]")!;
    const pane = section.closest("[data-declaration-pane]")!;
    // The first missing destination appears just below the only result.
    await act(async () =>
      userEvent.dragAndDrop(grip, pane, {
        targetPosition: {
          x: 40,
          y:
            section.getBoundingClientRect().bottom -
            pane.getBoundingClientRect().top +
            10,
        },
      })
    );
  };
  await dropBelowResult();
  expect(brand.element().contains(checkbox("display"))).toBe(true);
  expect(checkbox("--accent")).toBeNull();
  await dropBelowResult();
  expect(brand.elements()).toHaveLength(0);
  expect(properties()?.contains(checkbox("display"))).toBe(true);
  expect(search.value).toBe("display");
  // The drop removes its target before Chromium can fire the trailing click.
  window.dispatchEvent(new MouseEvent("click"));
});

const pressGrip = (
  grip = checkbox("display").parentElement!.querySelector<HTMLElement>(
    "[data-declaration-handle]"
  )!
) => {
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
  const pointer = pressGrip();
  await act(async () => userEvent.keyboard("{Escape}"));
  await new Promise(requestAnimationFrame);
  expect($isStyleManagerOpen.get()).toBe(true);
  pointer("pointermove");
  pointer("pointerup");
  expect($styleManager.get().groups[1].properties).toEqual([]);
  await act(async () => userEvent.keyboard("{Escape}"));
  await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
});

test("group drop line paints over the section header", () => {
  setDeclarationGroups();
  const pointer = pressGrip(
    document.querySelector<HTMLElement>('[data-group-handle="brand"]')!
  );
  act(() => pointer("pointermove"));
  const layout = page.getByRole("group", { name: "Layout" }).element();
  const indicator = layout.parentElement!.querySelector<HTMLElement>(
    ":scope > [style] > div"
  )!;
  expect(indicator.getBoundingClientRect().height).toBe(2);
  expect(
    Math.abs(
      indicator.getBoundingClientRect().top - layout.getBoundingClientRect().top
    )
  ).toBeLessThanOrEqual(2);
  act(() => pointer("pointerup"));
  window.dispatchEvent(new MouseEvent("click"));
});

test("dropping a removed declaration cannot add stale group membership", () => {
  setDeclarationGroups();
  const pointer = pressGrip();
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
  expect($styleManager.get().groups[1].properties).toEqual([]);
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
    page.getByLabelText("New property name").fill("height")
  );
  await act(async () => userEvent.fill(search, ""));
  const draftName = page
    .getByLabelText("New property name")
    .element() as HTMLInputElement;
  act(() => draftName.focus());
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(checkbox("--accent")).toBeNull();
  await click("Brand");
  expect(checkbox("--accent")).not.toBeNull();
});

test("DTCG import starts with all sets checked and keeps the remaining selection", async () => {
  await act(async () =>
    page.getByRole("button", { name: "More actions", exact: true }).click()
  );
  await act(async () => page.getByRole("menuitem", { name: "Import" }).click());
  const doc = {
    version: "2025.10",
    sets: {
      base: { sources: [{ gap: { $type: "number", $value: 1 } }] },
      extra: { sources: [{ size: { $type: "number", $value: 2 } }] },
    },
    resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/sets/extra" }],
  };
  await act(async () =>
    page.getByRole("textbox", { name: "Import DTCG" }).fill(JSON.stringify(doc))
  );
  const base = page.getByRole("checkbox", { name: "base" });
  const extra = page.getByRole("checkbox", { name: "extra" });
  await expect.element(base).toBeChecked();
  await act(async () => base.click());
  expect(base.element()).not.toBeChecked();
  await expect.element(extra).toBeChecked();
  await act(async () => page.getByText("base", { exact: true }).click());
  await expect.element(base).toBeChecked();
});

const clickName = async (name: string) => {
  await act(async () => page.getByText(name, { exact: true }).click());
  const input = document.activeElement;
  expect(input).toBeInstanceOf(HTMLInputElement);
  expect((input as HTMLInputElement).value).toBe(name);
  return input as HTMLInputElement;
};

test("clicking a property name renames just the active declaration and preserves its group and undo", async () => {
  const width: StyleDecl = {
    ...gapDeclarations(1)[0],
    property: "width",
    type: undefined,
    listed: true,
  };
  const hover = { ...width, state: ":hover" };
  const original = new Map([width, hover].map((d) => [getStyleDeclKey(d), d]));
  act(() => {
    $styles.set(original);
    $styleManager.set({
      ...createEmptyStyleManagerSettings(),
      groups: [
        {
          id: "g",
          styleSourceId: ROOT_INSTANCE_ID,
          name: "Custom",
          properties: ["width"],
        },
      ],
    });
  });
  const input = await clickName("width");
  await act(async () => userEvent.fill(input, "height"));
  await act(async () => userEvent.keyboard("{Enter}"));
  const height = { ...width, property: "height" as const };
  expect($styles.get().get(getStyleDeclKey(height))).toEqual(height);
  expect($styles.get().get(getStyleDeclKey(hover))).toEqual(hover);
  expect($styles.get().has(getStyleDeclKey(width))).toBe(false);
  expect($styleManager.get().groups[0].properties).toContain("height");
  act(() => serverSyncStore.undo());
  expect($styles.get()).toEqual(original);
  expect($styleManager.get().groups[0].properties).toEqual(["width"]);
});

test("clicking a variable name edits references and Escape cancels without closing", async () => {
  const ref: StyleDecl = {
    styleSourceId: "local",
    breakpointId: "base",
    property: "width",
    value: { type: "var", value: "gap-0" },
  };
  act(() => $styles.set(new Map($styles.get()).set(getStyleDeclKey(ref), ref)));
  const input = await clickName("--gap-0");
  await act(async () => userEvent.fill(input, "--spacing"));
  await act(async () => userEvent.keyboard("{Escape}"));
  expect($isStyleManagerOpen.get()).toBe(true);
  expect(checkbox("--gap-0")).not.toBeNull();
  const again = await clickName("--gap-0");
  await act(async () => userEvent.fill(again, "--spacing"));
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(checkbox("--spacing")).not.toBeNull();
  expect($styles.get().get(getStyleDeclKey(ref))?.value).toEqual({
    type: "var",
    value: "spacing",
  });
});

test("clicking a declaration value allows replacing it by typing", async () => {
  const input = document.querySelector<HTMLInputElement>(
    '[data-property="display"] input'
  )!;
  await act(async () => userEvent.click(input));
  expect(document.activeElement).toBe(input);
  await act(async () => userEvent.keyboard("flex{Enter}"));
  expect(
    [...$styles.get().values()].find((d) => d.property === "display")?.value
  ).toEqual({ type: "keyword", value: "flex" });
});

test("inline rename rejects collisions and invalid property names without overwriting styles", async () => {
  const width: StyleDecl = {
    styleSourceId: "local",
    breakpointId: "base",
    property: "width",
    value: { type: "var", value: "gap-0" },
  };
  const height = { ...width, property: "height" as const };
  const styles = new Map([width, height].map((d) => [getStyleDeclKey(d), d]));
  act(() => $styles.set(styles));
  const input = await clickName("width");
  for (const name of ["height", "bad name"]) {
    await act(async () => userEvent.fill(input, name));
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect($styles.get()).toEqual(styles);
  }
});

test("inline rename keeps Alt-click reset", async () => {
  const label = page.getByText("display", { exact: true }).element();
  act(() => {
    label.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, altKey: true })
    );
  });
  expect(checkbox("display")).toBeNull();
});
