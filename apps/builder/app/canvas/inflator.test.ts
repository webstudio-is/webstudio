import { afterEach, describe, test, expect, vi } from "vitest";
import type { Breakpoint, StyleDecl, WsComponentMeta } from "@webstudio-is/sdk";
import type { StyleValue } from "@webstudio-is/css-engine";
import { inflatedAttribute, idAttribute } from "@webstudio-is/react-sdk";
import { __testing__, inflateInstance } from "./inflator";

const {
  getInstanceSize,
  getInflationState,
  buildAncestorSelector,
  extractInstanceIdsFromChanges,
} = __testing__;

const px = (value: number): StyleValue => ({
  type: "unit",
  value,
  unit: "px",
});

const createStyleDecl = (overrides: Partial<StyleDecl> = {}): StyleDecl => ({
  styleSourceId: "ss-1",
  breakpointId: "base",
  property: "color",
  value: { type: "keyword", value: "red" },
  ...overrides,
});

describe("getInstanceSize", () => {
  const baseBreakpoints = new Map<string, Breakpoint>([
    ["base", { id: "base", label: "Base" }],
  ]);

  const callGetInstanceSize = (
    overrides: Partial<Parameters<typeof getInstanceSize>[0]> = {}
  ) =>
    getInstanceSize({
      instanceId: "inst-1",
      tagName: "div",
      metas: new Map(),
      breakpoints: baseBreakpoints,
      selectedBreakpointId: "base",
      stylesByInstanceId: new Map(),
      instances: new Map(),
      ...overrides,
    });

  const noSize = { width: undefined, height: undefined };

  test("returns undefined when no selected breakpoint", () => {
    expect(callGetInstanceSize({ selectedBreakpointId: undefined })).toEqual(
      noSize
    );
  });

  test("returns undefined when instance has no styles or preset", () => {
    expect(callGetInstanceSize()).toEqual(noSize);
  });

  test("reads width and height from preset styles", () => {
    const metas = new Map<string, WsComponentMeta>([
      [
        "Box",
        {
          presetStyle: {
            div: [
              { property: "width", value: px(100) },
              { property: "height", value: px(50) },
            ],
          },
        },
      ],
    ]);
    expect(
      callGetInstanceSize({
        metas,
        instances: new Map([["inst-1", { component: "Box" }]]),
      })
    ).toEqual({ width: 100, height: 50 });
  });

  test("ignores preset styles with a state selector", () => {
    const metas = new Map<string, WsComponentMeta>([
      [
        "Box",
        {
          presetStyle: {
            div: [{ state: ":hover", property: "width", value: px(200) }],
          },
        },
      ],
    ]);
    expect(
      callGetInstanceSize({
        metas,
        instances: new Map([["inst-1", { component: "Box" }]]),
      })
    ).toEqual(noSize);
  });

  test("instance styles override preset styles", () => {
    const metas = new Map<string, WsComponentMeta>([
      [
        "Box",
        {
          presetStyle: {
            div: [{ property: "width", value: px(100) }],
          },
        },
      ],
    ]);
    expect(
      callGetInstanceSize({
        metas,
        instances: new Map([["inst-1", { component: "Box" }]]),
        stylesByInstanceId: new Map([
          ["inst-1", [createStyleDecl({ property: "width", value: px(250) })]],
        ]),
      })
    ).toEqual({ width: 250, height: undefined });
  });

  test("non-unit value (auto) results in undefined", () => {
    expect(
      callGetInstanceSize({
        instances: new Map([["inst-1", { component: "Box" }]]),
        stylesByInstanceId: new Map([
          [
            "inst-1",
            [
              createStyleDecl({
                property: "width",
                value: { type: "keyword", value: "auto" },
              }),
            ],
          ],
        ]),
      })
    ).toEqual(noSize);
  });

  test("cascades breakpoints from smallest to selected", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      ["tablet", { id: "tablet", label: "Tablet", maxWidth: 991 }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 479 }],
    ]);
    expect(
      callGetInstanceSize({
        breakpoints,
        selectedBreakpointId: "tablet",
        instances: new Map([["inst-1", { component: "Box" }]]),
        stylesByInstanceId: new Map([
          [
            "inst-1",
            [
              createStyleDecl({
                breakpointId: "base",
                property: "width",
                value: px(100),
              }),
              createStyleDecl({
                breakpointId: "tablet",
                property: "width",
                value: px(200),
              }),
              createStyleDecl({
                breakpointId: "mobile",
                property: "width",
                value: px(300),
              }),
            ],
          ],
        ]),
      })
    ).toEqual({ width: 200, height: undefined });
  });

  test("stops cascade at selected breakpoint", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      ["tablet", { id: "tablet", label: "Tablet", maxWidth: 991 }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 479 }],
    ]);
    expect(
      callGetInstanceSize({
        breakpoints,
        selectedBreakpointId: "base",
        instances: new Map([["inst-1", { component: "Box" }]]),
        stylesByInstanceId: new Map([
          [
            "inst-1",
            [
              createStyleDecl({
                breakpointId: "mobile",
                property: "width",
                value: px(300),
              }),
            ],
          ],
        ]),
      })
    ).toEqual(noSize);
  });

  test("skips preset when tagName is undefined", () => {
    const metas = new Map<string, WsComponentMeta>([
      [
        "Box",
        {
          presetStyle: {
            div: [{ property: "width", value: px(100) }],
          },
        },
      ],
    ]);
    expect(
      callGetInstanceSize({
        tagName: undefined,
        metas,
        instances: new Map([["inst-1", { component: "Box" }]]),
      })
    ).toEqual(noSize);
  });

  test("ignores instance styles with a state selector", () => {
    expect(
      callGetInstanceSize({
        instances: new Map([["inst-1", { component: "Box" }]]),
        stylesByInstanceId: new Map([
          [
            "inst-1",
            [
              createStyleDecl({
                state: ":hover",
                property: "width",
                value: px(999),
              }),
            ],
          ],
        ]),
      })
    ).toEqual(noSize);
  });
});

describe("getInflationState", () => {
  const call = (overrides: Partial<Parameters<typeof getInflationState>[0]>) =>
    getInflationState({
      offsetWidth: 100,
      offsetHeight: 100,
      explicitWidth: undefined,
      explicitHeight: undefined,
      ...overrides,
    });

  test("no inflation when element has size", () => {
    expect(call({})).toBe("");
  });

  test("inflate width only", () => {
    expect(call({ offsetWidth: 0 })).toBe("w");
  });

  test("inflate height only", () => {
    expect(call({ offsetHeight: 0 })).toBe("h");
  });

  test("skip height inflation", () => {
    expect(call({ offsetHeight: 0, skipHeightInflation: true })).toBe("");
  });

  test("skip height inflation keeps width inflation", () => {
    expect(
      call({
        offsetWidth: 0,
        offsetHeight: 0,
        skipHeightInflation: true,
      })
    ).toBe("w");
  });

  test("inflate both dimensions", () => {
    expect(call({ offsetWidth: 0, offsetHeight: 0 })).toBe("wh");
  });

  test("explicit width prevents inflation", () => {
    expect(call({ offsetWidth: 0, explicitWidth: 100 })).toBe("");
  });

  test("explicit height prevents inflation", () => {
    expect(call({ offsetHeight: 0, explicitHeight: 50 })).toBe("");
  });

  test("both explicit sizes prevent inflation", () => {
    expect(
      call({
        offsetWidth: 0,
        offsetHeight: 0,
        explicitWidth: 100,
        explicitHeight: 50,
      })
    ).toBe("");
  });

  test("partial explicit: inflate only height", () => {
    expect(call({ offsetWidth: 0, offsetHeight: 0, explicitWidth: 100 })).toBe(
      "h"
    );
  });

  test("explicit 0 still prevents inflation", () => {
    expect(
      call({
        offsetWidth: 0,
        offsetHeight: 0,
        explicitWidth: 0,
        explicitHeight: 0,
      })
    ).toBe("");
  });
});

describe("buildAncestorSelector", () => {
  test("returns body when :has() is not supported", () => {
    expect(
      buildAncestorSelector({
        instanceIds: ["id-1", "id-2"],
        hasSelectorSupport: false,
      })
    ).toBe("body");
  });

  test("single instance id", () => {
    expect(
      buildAncestorSelector({ instanceIds: ["id-1"], hasSelectorSupport: true })
    ).toBe('[data-ws-id]:has([data-ws-id="id-1"])');
  });

  test("multiple instance ids", () => {
    expect(
      buildAncestorSelector({
        instanceIds: ["id-1", "id-2"],
        hasSelectorSupport: true,
      })
    ).toBe('[data-ws-id]:has([data-ws-id="id-1"]):has([data-ws-id="id-2"])');
  });

  test("empty array with :has() support", () => {
    expect(
      buildAncestorSelector({ instanceIds: [], hasSelectorSupport: true })
    ).toBe("[data-ws-id]");
  });

  test("empty array without :has() support", () => {
    expect(
      buildAncestorSelector({ instanceIds: [], hasSelectorSupport: false })
    ).toBe("body");
  });
});

describe("extractInstanceIdsFromChanges", () => {
  const sss = (patches: Array<{ value?: { instanceId?: unknown } }>) => ({
    namespace: "styleSourceSelections" as const,
    patches,
  });

  test("empty changes", () => {
    expect(extractInstanceIdsFromChanges([])).toEqual([]);
  });

  test("extracts ids from styleSourceSelections", () => {
    expect(
      extractInstanceIdsFromChanges([
        sss([{ value: { instanceId: "a" } }, { value: { instanceId: "b" } }]),
      ])
    ).toEqual(["a", "b"]);
  });

  test("ignores other namespaces", () => {
    expect(
      extractInstanceIdsFromChanges([
        { namespace: "styles", patches: [{ value: { instanceId: "a" } }] },
      ])
    ).toEqual([]);
  });

  test("skips patches without instanceId or with non-string instanceId", () => {
    expect(
      extractInstanceIdsFromChanges([
        sss([
          { value: {} },
          { value: { instanceId: undefined } },
          { value: { instanceId: 123 } },
          { value: { instanceId: "valid" } },
        ]),
      ])
    ).toEqual(["valid"]);
  });

  test("combines ids across multiple changes", () => {
    expect(
      extractInstanceIdsFromChanges([
        sss([{ value: { instanceId: "a" } }]),
        { namespace: "styles", patches: [{ value: { instanceId: "skip" } }] },
        sss([{ value: { instanceId: "b" } }]),
      ])
    ).toEqual(["a", "b"]);
  });

  test("handles patches without value property", () => {
    expect(
      extractInstanceIdsFromChanges([
        sss([
          {} as { value?: { instanceId?: unknown } },
          { value: { instanceId: "a" } },
        ]),
      ])
    ).toEqual(["a"]);
  });
});

describe("closed and inert panel inflation", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.body.removeAttribute("inert");
    document.querySelector("#ws-inflator")?.remove();
  });

  const mountCollapsibleStyle = () => {
    const style = document.createElement("style");
    style.textContent = `
      .panel {
        display: grid;
        overflow: hidden;
      }
      .panel[data-state="closed"] {
        grid-template-rows: 0fr;
        visibility: hidden;
      }
      .panel[data-state="open"] {
        grid-template-rows: 1fr;
        visibility: visible;
      }
      .panel-inner {
        min-height: 0;
        overflow: hidden;
      }
      @keyframes test-expand-down {
        from {
          grid-template-rows: 0fr;
        }
        to {
          grid-template-rows: 1fr;
        }
      }
      .panel-animating[data-state="open"] {
        animation: test-expand-down 200ms linear;
      }
    `;
    document.body.appendChild(style);
  };

  test("does not inflate closed inert Accordion/Collapsible grid rows or collapsed descendants", () => {
    mountCollapsibleStyle();
    document.body.innerHTML += `
      <div ${idAttribute}="root">
        <div ${idAttribute}="panel" class="panel" data-state="closed" inert="">
          <div ${idAttribute}="inner" class="panel-inner">Collapsed content</div>
        </div>
      </div>
    `;

    inflateInstance("root", true);

    const panel = document.querySelector<HTMLElement>(
      `[${idAttribute}="panel"]`
    )!;
    const inner = document.querySelector<HTMLElement>(
      `[${idAttribute}="inner"]`
    )!;

    expect(panel.style.gridTemplateRows).toBe("");
    expect(panel.hasAttribute("data-ws-grid-inflated")).toBe(false);
    expect(panel.getBoundingClientRect().height).toBe(0);
    expect(inner.hasAttribute(inflatedAttribute)).toBe(false);
  });

  test("does not inflate closed non-inert grid rows or their text-only Box descendants while preserving open empty panel inflation", () => {
    mountCollapsibleStyle();
    document.body.innerHTML += `
      <div ${idAttribute}="root">
        <div ${idAttribute}="closed-panel" class="panel" data-state="closed">
          <div ${idAttribute}="closed-inner" class="panel-inner">Hidden</div>
        </div>
        <div ${idAttribute}="open-empty-panel" class="panel" data-state="open"></div>
      </div>
    `;

    inflateInstance("root", true);

    const closedPanel = document.querySelector<HTMLElement>(
      `[${idAttribute}="closed-panel"]`
    )!;
    const closedInner = document.querySelector<HTMLElement>(
      `[${idAttribute}="closed-inner"]`
    )!;
    const openEmptyPanel = document.querySelector<HTMLElement>(
      `[${idAttribute}="open-empty-panel"]`
    )!;

    expect(closedPanel.style.gridTemplateRows).toBe("");
    expect(closedPanel.getBoundingClientRect().height).toBe(0);
    expect(closedInner.hasAttribute(inflatedAttribute)).toBe(false);
    expect(openEmptyPanel.style.gridTemplateRows).toBe("minmax(75px, 0px)");
    expect(openEmptyPanel.getAttribute(inflatedAttribute)).toBe("h");
  });

  test("clears ancestor grid clamp on selection reveal and avoids re-clamping during expand animation", () => {
    mountCollapsibleStyle();
    document.body.innerHTML += `
      <div ${idAttribute}="root">
        <div ${idAttribute}="panel" class="panel panel-animating" data-state="open" data-ws-grid-inflated="" style="grid-template-rows: minmax(75px, 0px);">
          <div ${idAttribute}="wrapper" class="panel-inner">
            <div ${idAttribute}="inner">
              <div ${idAttribute}="leaf" style="height: 180px;">Tall content</div>
            </div>
          </div>
        </div>
      </div>
    `;

    const panel = document.querySelector<HTMLElement>(
      `[${idAttribute}="panel"]`
    )!;

    // Inflating a deeply nested revealed child must clear the ancestor grid clamp
    // and must not re-clamp while expand-down starts at 0fr.
    inflateInstance("leaf", true);

    expect(panel.style.gridTemplateRows).toBe("");
    expect(panel.hasAttribute("data-ws-grid-inflated")).toBe(false);

    // Once animation is removed (panel at rest), open panel renders at full 180px height.
    panel.classList.remove("panel-animating");
    inflateInstance("leaf", true);
    expect(panel.style.gridTemplateRows).toBe("");
    expect(panel.getBoundingClientRect().height).toBeGreaterThanOrEqual(180);
  });

  test("preserves normal inflation when document.body is marked inert during preview", () => {
    document.body.setAttribute("inert", "true");
    document.body.innerHTML = `
      <div ${idAttribute}="root">
        <div ${idAttribute}="empty-box"></div>
        <div ${idAttribute}="empty-grid" style="display: grid; grid-template-columns: 1fr; grid-template-rows: auto;"></div>
      </div>
    `;

    inflateInstance("root", true);

    const emptyBox = document.querySelector<HTMLElement>(
      `[${idAttribute}="empty-box"]`
    )!;
    const emptyGrid = document.querySelector<HTMLElement>(
      `[${idAttribute}="empty-grid"]`
    )!;

    expect(emptyBox.getAttribute(inflatedAttribute)).toBe("h");
    expect(emptyGrid.style.gridTemplateRows).toBe("minmax(75px, 0px)");
  });

  test("preserves legitimate empty-track grid inflation on normal ancestors when selecting a nested child", () => {
    const style = document.createElement("style");
    style.textContent = `
      .two-row-grid {
        display: grid;
        grid-template-columns: 1fr;
        grid-template-rows: auto auto;
      }
    `;
    document.body.appendChild(style);
    document.body.innerHTML += `
      <div ${idAttribute}="root">
        <div ${idAttribute}="grid" class="two-row-grid">
          <div ${idAttribute}="cell">
            <div ${idAttribute}="child" style="width: 100px; height: 40px;">Cell 1</div>
          </div>
        </div>
      </div>
    `;

    inflateInstance("root", true);
    const grid = document.querySelector<HTMLElement>(
      `[${idAttribute}="grid"]`
    )!;
    expect(grid.style.gridTemplateRows).toBe("40px minmax(75px, 0px)");

    // Selecting a nested child inside row 1 preserves empty row 2 inflation on the ancestor grid.
    inflateInstance("child", true);
    expect(grid.style.gridTemplateRows).toBe("40px minmax(75px, 0px)");
    expect(grid.hasAttribute("data-ws-grid-inflated")).toBe(true);
  });

  test("preserves data-ws-collapsed on an ancestor with absolute children when inflating a nested revealed descendant", () => {
    document.body.innerHTML = `
      <div ${idAttribute}="root">
        <div ${idAttribute}="abs-host">
          <div ${idAttribute}="abs-layer" style="position: absolute;">
            <div ${idAttribute}="inner">
              <div ${idAttribute}="leaf" style="height: 40px;">Revealed content</div>
            </div>
          </div>
        </div>
      </div>
    `;

    inflateInstance("root", true);
    const absHost = document.querySelector<HTMLElement>(
      `[${idAttribute}="abs-host"]`
    )!;
    expect(absHost.getAttribute(inflatedAttribute)).toBe("h");

    // Inflating a deeply nested child inside the absolute subtree must not drop
    // abs-host's collapsed inflation.
    inflateInstance("leaf", true);
    expect(absHost.getAttribute(inflatedAttribute)).toBe("h");

    // Once abs-host gains real flow content, re-evaluation clears data-ws-collapsed.
    const absLayer = document.querySelector<HTMLElement>(
      `[${idAttribute}="abs-layer"]`
    )!;
    absLayer.style.position = "static";
    inflateInstance("leaf", true);
    expect(absHost.hasAttribute(inflatedAttribute)).toBe(false);
  });

  test("does not height-inflate Accordion text-only Box during closed state or expand animation while preserving visible AccordionTrigger descendants", () => {
    mountCollapsibleStyle();
    document.body.innerHTML += `
      <div ${idAttribute}="root">
        <div ${idAttribute}="accordion-item" data-state="closed">
          <h3 ${idAttribute}="accordion-header" data-state="closed" style="display: flex;">
            <button ${idAttribute}="accordion-trigger" data-state="closed" style="display: flex; align-items: center;">
              <span>Is it accessible?</span>
              <div ${idAttribute}="trigger-empty-box" style="width: 16px;"></div>
            </button>
          </h3>
          <div ${idAttribute}="accordion-content" class="panel" data-state="closed">
            <div ${idAttribute}="content-box" class="panel-inner">Yes. It adheres to the WAI-ARIA design pattern.</div>
          </div>
        </div>
      </div>
    `;

    inflateInstance("root", true);

    const triggerEmptyBox = document.querySelector<HTMLElement>(
      `[${idAttribute}="trigger-empty-box"]`
    )!;
    const accordionContent = document.querySelector<HTMLElement>(
      `[${idAttribute}="accordion-content"]`
    )!;
    const contentBox = document.querySelector<HTMLElement>(
      `[${idAttribute}="content-box"]`
    )!;

    // Visible trigger descendant inside a closed AccordionItem must still height-inflate.
    expect(triggerEmptyBox.getAttribute(inflatedAttribute)).toBe("h");
    // Text-only Box inside the closed 0fr grid panel must not height-inflate.
    expect(accordionContent.style.gridTemplateRows).toBe("");
    expect(contentBox.hasAttribute(inflatedAttribute)).toBe(false);

    // Selection reveal opens AccordionContent and starts expand-down from 0fr.
    accordionContent.setAttribute("data-state", "open");
    accordionContent.classList.add("panel-animating");
    inflateInstance("content-box", true);

    expect(accordionContent.style.gridTemplateRows).toBe("");
    expect(accordionContent.hasAttribute("data-ws-grid-inflated")).toBe(false);
    expect(contentBox.hasAttribute(inflatedAttribute)).toBe(false);

    // At rest after animation finishes, content renders at natural text height without inflation.
    accordionContent.classList.remove("panel-animating");
    inflateInstance("content-box", true);
    expect(contentBox.hasAttribute(inflatedAttribute)).toBe(false);
    expect(contentBox.getBoundingClientRect().height).toBeGreaterThan(0);
  });

  test("skips ancestor getAnimations walk for non-collapsed elements", () => {
    document.body.innerHTML = `
      <div ${idAttribute}="root">
        <div ${idAttribute}="parent">
          <div ${idAttribute}="visible-leaf" style="height: 40px;">Visible content</div>
        </div>
      </div>
    `;

    const getAnimationsSpy = vi.spyOn(Element.prototype, "getAnimations");
    try {
      inflateInstance("root", true);
      expect(getAnimationsSpy).not.toHaveBeenCalled();
    } finally {
      getAnimationsSpy.mockRestore();
    }
  });
});
