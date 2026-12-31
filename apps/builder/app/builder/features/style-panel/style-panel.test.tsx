import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import { renderData, ws } from "@webstudio-is/template";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  coreMetas,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
} from "@webstudio-is/sdk";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import {
  CollapsibleProvider,
  CollapsibleSectionRoot,
} from "~/builder/shared/collapsible-section";
import { $settings } from "~/builder/shared/client-settings";
import { $isStylePanelGridVisible } from "~/builder/shared/nano-states";
import { clientSettingsStorageKey } from "~/shared/color-scheme";
import {
  $registeredComponentMetas,
  $selectedBreakpointId,
  $selectedInstanceRenderState,
  $selectedInstanceSelector,
  $selectedPageId,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $pages,
  $project,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import { registerContainers } from "~/shared/sync/sync-stores";
import { $keyframesFocusRequest, useParentComputedValue } from "./shared/model";
import { ReadonlyProvider } from "./shared/readonly";
import { Section as AdvancedSection } from "./sections/advanced/advanced";
import { Section as FlexChildSection } from "./sections/flex-child/flex-child";
import { Section as GridChildSection } from "./sections/grid-child/grid-child";
import { Section as KeyframesSection } from "./sections/keyframes/keyframes";
import { Section as ListItemSection } from "./sections/list-item";
import { StylePanel } from "./style-panel";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();
$registeredComponentMetas.set(
  new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
);

let root: Root | undefined;

const resetSettings = () => {
  $settings.set({
    ...$settings.get(),
    stylePanelMode: "default",
  });
  localStorage.removeItem(clientSettingsStorageKey);
};

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  $selectedStyleSources.set(new Map());
  $selectedStyleState.set(undefined);
  $selectedBreakpointId.set("base");
  $selectedInstanceRenderState.set("mounted");
  $keyframesFocusRequest.set(undefined);
  $isStylePanelGridVisible.set(false);
  resetSettings();
  document.body.innerHTML = "";
});

const fadeInKeyframes: Extract<StyleDecl["value"], { type: "keyframes" }> = {
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: { opacity: { type: "unit", unit: "number", value: 0 } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: 1 } },
    },
  ],
};

const setupProject = () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="blockParentId">
        <ws.element ws:tag="div" ws:id="plainDivId" />
        <ws.element ws:tag="ul" ws:id="ulId">
          <ws.element ws:tag="li" ws:id="liId" />
        </ws.element>
        <ws.element ws:tag="ol" ws:id="olId" />
      </ws.element>
      <ws.element ws:tag="div" ws:id="flexParentId">
        <ws.element ws:tag="div" ws:id="flexChildId" />
        <ws.element ws:tag="li" ws:id="flexListItemId" />
      </ws.element>
      <ws.element ws:tag="div" ws:id="inlineFlexParentId">
        <ws.element ws:tag="div" ws:id="inlineFlexChildId" />
      </ws.element>
      <ws.element ws:tag="div" ws:id="gridParentId">
        <ws.element ws:tag="div" ws:id="gridChildId" />
      </ws.element>
      <ws.element ws:tag="div" ws:id="inlineGridParentId">
        <ws.element ws:tag="div" ws:id="inlineGridChildId" />
      </ws.element>
    </ws.element>
  );

  $project.set({ id: "projectId" } as Project);
  $instances.set(data.instances);
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $selectedBreakpointId.set("base");
  $selectedInstanceRenderState.set("mounted");

  const localSourceIds = [
    [ROOT_INSTANCE_ID, "root-local"],
    ["bodyId", "body-local"],
    ["blockParentId", "block-parent-local"],
    ["plainDivId", "plain-div-local"],
    ["ulId", "ul-local"],
    ["liId", "li-local"],
    ["olId", "ol-local"],
    ["flexParentId", "flex-parent-local"],
    ["flexChildId", "flex-child-local"],
    ["flexListItemId", "flex-list-item-local"],
    ["inlineFlexParentId", "inline-flex-parent-local"],
    ["inlineFlexChildId", "inline-flex-child-local"],
    ["gridParentId", "grid-parent-local"],
    ["gridChildId", "grid-child-local"],
    ["inlineGridParentId", "inline-grid-parent-local"],
    ["inlineGridChildId", "inline-grid-child-local"],
  ] as const;

  $styleSources.set(
    new Map(
      localSourceIds.map(([, sourceId]) => [
        sourceId,
        { type: "local", id: sourceId },
      ])
    )
  );
  $styleSourceSelections.set(
    new Map(
      localSourceIds.map(([instanceId, sourceId]) => [
        instanceId,
        { instanceId, values: [sourceId] },
      ])
    )
  );
  $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));

  const initialStyles: StyleDecl[] = [
    {
      styleSourceId: "block-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "block" },
    },
    {
      styleSourceId: "flex-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "flex" },
    },
    {
      styleSourceId: "inline-flex-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "inline-flex" },
    },
    {
      styleSourceId: "grid-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "grid" },
    },
    {
      styleSourceId: "inline-grid-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "inline-grid" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: fadeInKeyframes,
    },
  ];
  $styles.set(
    new Map(initialStyles.map((decl) => [getStyleDeclKey(decl), decl]))
  );
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
};

const renderNode = (node: JSX.Element) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<TooltipProvider>{node}</TooltipProvider>);
  });
  return container;
};

const renderStandaloneSection = (node: JSX.Element) =>
  renderNode(
    <ReadonlyProvider value={false}>
      <CollapsibleProvider>{node}</CollapsibleProvider>
    </ReadonlyProvider>
  );

const getRenderedSectionLabels = (container: HTMLElement): string[] => {
  const labels: string[] = [];
  for (const header of container.querySelectorAll<HTMLElement>(
    "[data-focus-scope-start] + [data-state]"
  )) {
    const label = header.textContent?.trim();
    if (label) {
      labels.push(label);
    }
  }
  return labels;
};

describe("StylePanel section visibility", () => {
  test.each([
    ["Advanced", AdvancedSection, "plainDivId", "blockParentId"],
    ["Select flex container", FlexChildSection, "flexChildId", "flexParentId"],
    ["Select grid container", GridChildSection, "gridChildId", "gridParentId"],
  ] as const)(
    "Tab reaches the %s action without a section toggle",
    async (name, Section, child, parent) => {
      setupProject();
      selectInstance([child, parent, "bodyId"]);
      const container = renderNode(
        <ReadonlyProvider value={false}>
          <CollapsibleProvider collapsible={false}>
            <Section />
          </CollapsibleProvider>
        </ReadonlyProvider>
      );
      await act(async () => userEvent.tab());
      const header = container.querySelector(
        "[data-focus-scope-start] + [data-state]"
      )!;
      expect(header.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toHaveAccessibleName(name);
      await act(async () => userEvent.keyboard("{Enter}"));
      if (Section === AdvancedSection) {
        expect(document.querySelector('[role="menu"]')).not.toBeNull();
      } else {
        expect($selectedInstanceSelector.get()).toEqual([parent, "bodyId"]);
      }
    }
  );

  test("keeps Default sections open and lets Focus sections collapse", () => {
    setupProject();
    selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    const container = renderNode(<StylePanel />);
    const header = () =>
      Array.from(
        container.querySelectorAll<HTMLElement>(
          "[data-focus-scope-start] + [data-state]"
        )
      ).find((element) => element.textContent?.trim() === "Layout")!;

    expect(header().dataset.state).toBe("open");
    expect(header().querySelector("button[aria-expanded]")).toBeNull();
    act(() => header().click());
    expect(header().dataset.state).toBe("open");

    act(() => $settings.set({ ...$settings.get(), stylePanelMode: "focus" }));
    const trigger = header().querySelector<HTMLButtonElement>(
      "button[aria-expanded]"
    );
    expect(trigger).not.toBeNull();
    expect(header().dataset.state).toBe("open");
    act(() => trigger!.click());
    expect(header().dataset.state).toBe("closed");

    act(() => $settings.set({ ...$settings.get(), stylePanelMode: "default" }));
    expect(header().dataset.state).toBe("open");
    expect(header().querySelector("button[aria-expanded]")).toBeNull();
  });

  test("keeps nested sections collapsible when top-level sections are not", () => {
    const container = renderNode(
      <CollapsibleProvider collapsible={false}>
        <CollapsibleSectionRoot label="Outer">
          <CollapsibleSectionRoot label="Inner">
            <span>Nested content</span>
          </CollapsibleSectionRoot>
        </CollapsibleSectionRoot>
      </CollapsibleProvider>
    );
    const headers = Array.from(
      container.querySelectorAll<HTMLElement>(
        "[data-focus-scope-start] + [data-state]"
      )
    );
    const outer = headers.find((element) => element.textContent === "Outer")!;
    const inner = headers.find((element) => element.textContent === "Inner")!;
    expect(outer.querySelector("button[aria-expanded]")).toBeNull();
    const trigger = inner.querySelector<HTMLButtonElement>(
      "button[aria-expanded]"
    );
    expect(trigger).not.toBeNull();
    act(() => trigger!.click());
    expect(inner.dataset.state).toBe("closed");
  });

  test("a section can explicitly disable collapsing", () => {
    const container = renderNode(
      <CollapsibleSectionRoot
        label="Always open"
        collapsible={false}
        isOpen={false}
      >
        <span>Content</span>
      </CollapsibleSectionRoot>
    );
    expect(container.querySelector("button[aria-expanded]")).toBeNull();
    expect(container.textContent).toContain("Content");
  });

  test("shows expected sections for selected instance, parent display, and HTML tag", () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderNode(<StylePanel />);

    // Global Root: shows Keyframes, hides Flex child / Grid child / List item
    expect(getRenderedSectionLabels(container)).toContain("Keyframes");
    expect(getRenderedSectionLabels(container)).toContain("Layout");
    expect(getRenderedSectionLabels(container)).toContain("Advanced");
    expect(getRenderedSectionLabels(container)).not.toContain("Flex child");
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");
    expect(getRenderedSectionLabels(container)).not.toContain("List item");

    // Plain div under block parent: hides all 4 conditional sections
    act(() => {
      selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).toContain("Layout");
    expect(getRenderedSectionLabels(container)).not.toContain("Keyframes");
    expect(getRenderedSectionLabels(container)).not.toContain("Flex child");
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");
    expect(getRenderedSectionLabels(container)).not.toContain("List item");
    expect($isStylePanelGridVisible.get()).toBe(false);

    // Child of flex and inline-flex parents: shows Flex child only
    for (const selector of [
      ["flexChildId", "flexParentId", "bodyId"],
      ["inlineFlexChildId", "inlineFlexParentId", "bodyId"],
    ]) {
      act(() => {
        selectInstance(selector);
      });
      const labels = getRenderedSectionLabels(container);
      expect(labels).toContain("Flex child");
      expect(labels).not.toContain("Grid child");
      expect(labels).not.toContain("List item");
      expect(labels).not.toContain("Keyframes");
    }

    // Child of grid and inline-grid parents: shows Grid child only and activates grid guides
    for (const selector of [
      ["gridChildId", "gridParentId", "bodyId"],
      ["inlineGridChildId", "inlineGridParentId", "bodyId"],
    ]) {
      act(() => {
        selectInstance(selector);
      });
      const labels = getRenderedSectionLabels(container);
      expect(labels).toContain("Grid child");
      expect(labels).not.toContain("Flex child");
      expect(labels).not.toContain("List item");
      expect(labels).not.toContain("Keyframes");
      expect($isStylePanelGridVisible.get()).toBe(true);
    }

    // Leaving grid child hides Grid child and turns grid guides back off
    act(() => {
      selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");
    expect($isStylePanelGridVisible.get()).toBe(false);

    // ul, ol, li show List item
    for (const selector of [
      ["ulId", "blockParentId", "bodyId"],
      ["olId", "blockParentId", "bodyId"],
      ["liId", "ulId", "blockParentId", "bodyId"],
    ]) {
      act(() => {
        selectInstance(selector);
      });
      const labels = getRenderedSectionLabels(container);
      expect(labels).toContain("List item");
      expect(labels).not.toContain("Flex child");
      expect(labels).not.toContain("Grid child");
      expect(labels).not.toContain("Keyframes");
    }

    // Combined: li inside flex parent shows both Flex child and List item
    act(() => {
      selectInstance(["flexListItemId", "flexParentId", "bodyId"]);
    });
    const combinedLabels = getRenderedSectionLabels(container);
    expect(combinedLabels).toContain("Flex child");
    expect(combinedLabels).toContain("List item");
    expect(combinedLabels).not.toContain("Grid child");
    expect(combinedLabels).not.toContain("Keyframes");

    // Dynamic parent display updates toggle Flex child and Grid child reactively
    act(() => {
      selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).not.toContain("Flex child");
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");

    const setBlockParentDisplay = (value: string) => {
      const next = new Map($styles.get());
      const decl: StyleDecl = {
        styleSourceId: "block-parent-local",
        breakpointId: "base",
        property: "display",
        value: { type: "keyword", value },
      };
      next.set(getStyleDeclKey(decl), decl);
      $styles.set(next);
    };

    act(() => {
      setBlockParentDisplay("flex");
    });
    expect(getRenderedSectionLabels(container)).toContain("Flex child");
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");

    act(() => {
      setBlockParentDisplay("grid");
    });
    expect(getRenderedSectionLabels(container)).not.toContain("Flex child");
    expect(getRenderedSectionLabels(container)).toContain("Grid child");
    expect($isStylePanelGridVisible.get()).toBe(true);

    act(() => {
      setBlockParentDisplay("block");
    });
    expect(getRenderedSectionLabels(container)).not.toContain("Flex child");
    expect(getRenderedSectionLabels(container)).not.toContain("Grid child");
    expect($isStylePanelGridVisible.get()).toBe(false);
  });

  test("preserves Advanced mode composition filter and notMounted empty state", () => {
    setupProject();
    $settings.set({
      ...$settings.get(),
      stylePanelMode: "advanced",
    });

    const container = renderNode(<StylePanel />);

    for (const selector of [
      [ROOT_INSTANCE_ID],
      ["gridChildId", "gridParentId", "bodyId"],
      ["flexListItemId", "flexParentId", "bodyId"],
    ]) {
      act(() => {
        selectInstance(selector);
      });
      expect(getRenderedSectionLabels(container)).toEqual(["Advanced"]);
      expect($isStylePanelGridVisible.get()).toBe(false);
    }

    act(() => {
      $selectedInstanceRenderState.set("notMounted");
    });
    expect(container.textContent).toContain("Select an instance on the canvas");
    expect(getRenderedSectionLabels(container)).toEqual([]);
  });

  test("GridChildSection owns its visibility gate and does not mount grid guides side effects when hidden", () => {
    setupProject();
    selectInstance(["plainDivId", "blockParentId", "bodyId"]);

    const container = renderStandaloneSection(<GridChildSection />);
    expect(container.innerHTML).toBe("");
    expect($isStylePanelGridVisible.get()).toBe(false);

    // If another source already enabled grid guides, a hidden GridChildSection neither sets nor clears it
    act(() => {
      $isStylePanelGridVisible.set(true);
    });
    act(() => {
      selectInstance(["flexChildId", "flexParentId", "bodyId"]);
    });
    expect(container.innerHTML).toBe("");
    expect($isStylePanelGridVisible.get()).toBe(true);

    act(() => {
      $isStylePanelGridVisible.set(false);
      selectInstance(["gridChildId", "gridParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).toEqual(["Grid child"]);
    expect($isStylePanelGridVisible.get()).toBe(true);

    act(() => {
      selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    });
    expect(container.innerHTML).toBe("");
    expect($isStylePanelGridVisible.get()).toBe(false);
  });

  test("KeyframesSection owns its visibility gate and does not consume focus requests when hidden", async () => {
    setupProject();
    selectInstance(["plainDivId", "blockParentId", "bodyId"]);
    $keyframesFocusRequest.set({ name: "fadeIn" });

    const container = renderStandaloneSection(<KeyframesSection />);
    expect(container.innerHTML).toBe("");
    expect($keyframesFocusRequest.get()).toEqual({ name: "fadeIn" });
    expect(document.querySelector("[data-floating-panel]")).toBeNull();

    act(() => {
      selectInstance([ROOT_INSTANCE_ID]);
    });
    expect(getRenderedSectionLabels(container)).toEqual(["Keyframes"]);
    expect($keyframesFocusRequest.get()).toBeUndefined();
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
  });

  test("FlexChildSection and ListItemSection own their visibility gates when rendered directly", () => {
    setupProject();
    selectInstance(["plainDivId", "blockParentId", "bodyId"]);

    const container = renderStandaloneSection(
      <>
        <FlexChildSection />
        <ListItemSection />
      </>
    );
    expect(container.innerHTML).toBe("");

    act(() => {
      selectInstance(["flexChildId", "flexParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).toEqual(["Flex child"]);

    act(() => {
      selectInstance(["olId", "blockParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).toEqual(["List item"]);

    act(() => {
      selectInstance(["flexListItemId", "flexParentId", "bodyId"]);
    });
    expect(getRenderedSectionLabels(container)).toEqual([
      "Flex child",
      "List item",
    ]);
  });

  test("shared parent display selector skips rerendering consumers on unrelated style edits and updates when parent display changes", () => {
    setupProject();
    selectInstance(["plainDivId", "blockParentId", "bodyId"]);

    let gridGateRenders = 0;
    let flexGateRenders = 0;
    const GridGateProbe = () => {
      gridGateRenders += 1;
      return <span data-probe="grid">{useParentComputedValue("display")}</span>;
    };
    const FlexGateProbe = () => {
      flexGateRenders += 1;
      return <span data-probe="flex">{useParentComputedValue("display")}</span>;
    };

    const container = renderStandaloneSection(
      <>
        <GridGateProbe />
        <FlexGateProbe />
      </>
    );
    expect(gridGateRenders).toBe(1);
    expect(flexGateRenders).toBe(1);
    expect(container.querySelector('[data-probe="grid"]')?.textContent).toBe(
      "block"
    );

    // Unrelated style edit on the selected child must not rerender parent-display consumers
    const unrelatedColor: StyleDecl = {
      styleSourceId: "block-parent-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    act(() => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey(unrelatedColor),
          unrelatedColor
        )
      );
    });
    expect(gridGateRenders).toBe(1);
    expect(flexGateRenders).toBe(1);

    // Changing the parent's display updates both consumers once
    const parentGridDisplay: StyleDecl = {
      styleSourceId: "block-parent-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "grid" },
    };
    act(() => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey(parentGridDisplay),
          parentGridDisplay
        )
      );
    });
    expect(gridGateRenders).toBe(2);
    expect(flexGateRenders).toBe(2);
    expect(container.querySelector('[data-probe="grid"]')?.textContent).toBe(
      "grid"
    );
    expect(container.querySelector('[data-probe="flex"]')?.textContent).toBe(
      "grid"
    );
  });
});
