import { describe, test, expect, vi } from "vitest";
import { atom } from "nanostores";
import type { Instance, StyleDecl } from "@webstudio-is/sdk";
import {
  descendantComponent,
  generateCss,
  getStyleDeclKey,
  getTagStyleId,
  ROOT_INSTANCE_ID,
  rootComponent,
} from "@webstudio-is/sdk";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import {
  createRegularStyleSheet,
  FakeStyleElement,
} from "@webstudio-is/css-engine";

// polyfill CSS.escape for Node environment
import "css.escape";

import { $ephemeralStyles } from "../stores";
import {
  $selectedBreakpointId,
  $selectedStyleState,
  $temporaryTagStyleId,
} from "~/shared/nano-states";
import { $allSelectedInstanceSelectors } from "~/shared/nano-states/instance-selection";
import {
  $breakpoints,
  $instances,
  $styleManager,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import {
  $matchingBreakpoints,
  createComputedStyleDeclStore,
} from "~/builder/features/style-panel/shared/model";
import {
  __testing__,
  manageDesignModeStyles,
  mountStyles,
  subscribeStyles,
} from "./styles";

const {
  getEphemeralProperty,
  getInstanceSelector,
  getPresetStyleSelector,
  getStatePreviewSelector,
  shouldRenderEphemeralTagState,
  computeDescendantSelectors,
  computeInstanceStyles,
  computeEditableCursorRules,
  computeStylesDiff,
  toDeclarationParams,
  toVarValue,
  renderStateStyles,
  subscribeStateStyles,
  subscribeEphemeralStyle,
  simulateConditionBreakpoints,
  shouldRenderInBackgroundTask,
  getReducedMotionMediaRuleOptions,
  userReducedMotionSheet,
  userExplicitReducedMotionSheet,
  tagExplicitReducedMotionSheet,
  tagReducedMotionSheet,
  tagStateSheet,
  tagStateExplicitReducedMotionSheet,
  stateSheet,
  stateReducedMotionSheet,
  stateExplicitReducedMotionSheet,
} = __testing__;

const createTestSheet = () =>
  createRegularStyleSheet({ element: new FakeStyleElement() });

const mockTransformValue = () => undefined;

// Simple passthrough - just return the style value
const mockToStyleValue = (styleDecl: Pick<StyleDecl, "value">) =>
  styleDecl.value;

const createStyleDecl = (overrides: Partial<StyleDecl> = {}): StyleDecl => ({
  styleSourceId: "style-source-1",
  breakpointId: "base",
  property: "color",
  value: { type: "keyword", value: "red" },
  ...overrides,
});

const saveStore = <T>(store: { get(): T; set(value: T): void }) => {
  const previous = store.get();
  return () => store.set(previous);
};

const createStoreRestorer =
  (...restorers: Array<() => void>) =>
  () => {
    for (let index = restorers.length - 1; index >= 0; index -= 1) {
      restorers[index]();
    }
  };

const flushAnimationFrames = async (frames = 2) => {
  for (let index = 0; index < frames; index += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
};

const getSheetCss = (sheetName: string) =>
  document.querySelector(`style[data-webstudio="${sheetName}"]`)?.textContent ??
  "";

const createOpacityKeyframes = (
  from = 0,
  to = 1
): Extract<StyleDecl["value"], { type: "keyframes" }> => ({
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: { opacity: { type: "unit", unit: "number", value: from } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: to } },
    },
  ],
});

const createStylesMap = (decls: readonly StyleDecl[]) =>
  new Map(decls.map((decl) => [getStyleDeclKey(decl), decl]));

describe("renderStateStyles", () => {
  test("clears sheet when instanceStyles is undefined", () => {
    const sheet = createTestSheet();
    sheet.addMediaRule("base");
    const rule = sheet.addNestingRule('[data-ws-id="old"]');
    rule.setDeclaration({
      breakpoint: "base",
      selector: "",
      property: "color",
      value: { type: "keyword", value: "blue" },
    });
    renderStateStyles({
      instanceStyles: undefined,
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toBe("");
  });

  test("preserves Tag-state specificity below instance-state specificity", () => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "button",
        selectedState: ":hover",
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [
          createStyleDecl({
            styleSourceId: getTagStyleId("button"),
            state: ":hover",
          }),
          createStyleDecl({
            styleSourceId: "local",
            state: ":hover",
          }),
        ],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });

    expect(sheet.cssText).toContain(
      ':where([data-ws-id="button"]):is(button, button:hover)'
    );
    expect(sheet.cssText).toContain('[data-ws-id="button"]:is(*, :hover)');
  });

  describe("pseudo-elements keep their selector", () => {
    test("::before styles apply to ::before selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "box",
          selectedState: "::before",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [
            createStyleDecl({
              property: "content",
              value: { type: "keyword", value: '""' },
            }),
          ],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).toContain("::before");
      expect(sheet.cssText).toContain('content: ""');
    });

    test("::after styles apply to ::after selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "box",
          selectedState: "::after",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [
            createStyleDecl({
              property: "content",
              value: { type: "keyword", value: '""' },
            }),
          ],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).toContain("::after");
    });

    test("::placeholder keeps selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "input",
          selectedState: "::placeholder",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [createStyleDecl()],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).toContain("::placeholder");
    });
  });

  describe("pseudo-classes render without state for preview", () => {
    test(":hover styles apply without :hover selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "button",
          selectedState: ":hover",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [
            createStyleDecl({
              property: "backgroundColor",
              value: { type: "keyword", value: "blue" },
            }),
          ],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).not.toContain('[data-ws-id="button"]:hover');
      expect(sheet.cssText).toContain(":is(*, :hover)");
      expect(sheet.cssText).toContain("background-color: blue");
    });

    test(":focus styles apply without :focus selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "input",
          selectedState: ":focus",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [createStyleDecl()],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).not.toContain('[data-ws-id="input"]:focus');
      expect(sheet.cssText).toContain(":is(*, :focus)");
    });

    test(":active styles apply without :active selector", () => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "button",
          selectedState: ":active",
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [createStyleDecl()],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).not.toContain('[data-ws-id="button"]:active');
      expect(sheet.cssText).toContain(":is(*, :active)");
    });
  });

  test.each([" h1", ' h2[a="123"]', " h2:hover", " h2::before"])(
    "descendant tag styles preview on the matching tag: %s",
    (state) => {
      const sheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "box",
          selectedState: state,
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [createStyleDecl()],
        },
        sheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(sheet.cssText).toContain(`:where([data-ws-id="box"])${state}`);
    }
  );

  test("global Tag descendant preview keeps the saved selector specificity", () => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "box",
        selectedState: " h2:hover",
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [createStyleDecl({ styleSourceId: getTagStyleId("div") })],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toContain(
      ':where([data-ws-id="box"]):where(div) h2:hover'
    );
  });

  test.each([
    [":hover .button", " .button"],
    [":hover > .icon", " > .icon"],
  ])("previews a source state on its descendant: %s", (state, descendant) => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "box",
        selectedState: state,
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [createStyleDecl()],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toContain(
      `[data-ws-id="box"]:is(*, :hover)${descendant}`
    );
    expect(sheet.cssText).not.toContain(`:is(*, ${state})`);
  });

  test("previews a Tag state on its descendant", () => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "box",
        selectedState: ":hover .button",
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [createStyleDecl({ styleSourceId: getTagStyleId("div") })],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toContain(
      ':where([data-ws-id="box"]):is(div, div:hover) .button'
    );
    expect(sheet.cssText).not.toContain("div:hover .button)");
  });

  test("Tag preview selectors stay below instance selectors at every breakpoint", () => {
    const sheet = createTestSheet();
    const tagStyleId = getTagStyleId("button");
    renderStateStyles({
      instanceStyles: {
        instanceId: "button",
        selectedState: ":hover",
        breakpoints: [
          { id: "base", label: "Base" },
          { id: "mobile", label: "Mobile" },
        ],
        styles: [
          createStyleDecl({
            styleSourceId: tagStyleId,
            breakpointId: "mobile",
            state: ":hover",
            value: { type: "keyword", value: "red" },
          }),
          createStyleDecl({
            styleSourceId: "local",
            breakpointId: "base",
            state: ":hover",
            value: { type: "keyword", value: "blue" },
          }),
        ],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });

    expect(sheet.cssText).toContain(':where([data-ws-id="button"])');
    expect(sheet.cssText).toContain('[data-ws-id="button"]');
  });

  test("creates nesting rule with correct instance selector", () => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "my-instance-123",
        selectedState: ":hover",
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [createStyleDecl()],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toContain('[data-ws-id="my-instance-123"]');
  });

  test("renders multiple style declarations", () => {
    const sheet = createTestSheet();
    renderStateStyles({
      instanceStyles: {
        instanceId: "box",
        selectedState: "::before",
        breakpoints: [{ id: "base", label: "Base" }],
        styles: [
          createStyleDecl({
            property: "content",
            value: { type: "keyword", value: '""' },
          }),
          createStyleDecl({
            property: "color",
            value: { type: "keyword", value: "red" },
          }),
          createStyleDecl({
            property: "fontSize",
            value: { type: "unit", unit: "px", value: 16 },
          }),
        ],
      },
      sheet,
      transformValue: mockTransformValue,
      toStyleValue: mockToStyleValue,
    });
    expect(sheet.cssText).toContain('content: ""');
    expect(sheet.cssText).toContain("color: red");
    expect(sheet.cssText).toContain("font-size: 16px");
  });
});

describe("shouldRenderInBackgroundTask", () => {
  test("returns true when document is hidden", () => {
    expect(shouldRenderInBackgroundTask("hidden")).toBe(true);
  });

  test("returns true when document is prerender", () => {
    expect(shouldRenderInBackgroundTask("prerender")).toBe(true);
  });

  test("returns false when document is visible", () => {
    expect(shouldRenderInBackgroundTask("visible")).toBe(false);
  });

  test("returns false when visibility state is unavailable", () => {
    expect(shouldRenderInBackgroundTask(undefined)).toBe(false);
  });
});

describe("getEphemeralProperty", () => {
  test("generates property name from styleSourceId, state, and property", () => {
    expect(
      getEphemeralProperty({
        styleSourceId: "source-1",
        state: ":hover",
        property: "color",
      })
    ).toBe("--source-1-:hover-color");
  });

  test("handles missing state as empty string", () => {
    expect(
      getEphemeralProperty({
        styleSourceId: "source-1",
        property: "backgroundColor",
      })
    ).toBe("--source-1--backgroundColor");
  });

  test("handles pseudo-element state", () => {
    expect(
      getEphemeralProperty({
        styleSourceId: "abc",
        state: "::before",
        property: "content",
      })
    ).toBe("--abc-::before-content");
  });
});

describe("computeDescendantSelectors", () => {
  const createInstance = (
    id: string,
    component: string,
    children: Instance["children"] = []
  ): Instance => ({
    type: "instance",
    id,
    component,
    children,
  });

  const createProp = (
    id: string,
    instanceId: string,
    name: string,
    value: string
  ) => ({
    id,
    instanceId,
    name,
    type: "string" as const,
    value,
  });

  test("returns empty map when no descendant components", () => {
    const instances = new Map([
      ["box", createInstance("box", "Box", [{ type: "id", value: "text" }])],
      ["text", createInstance("text", "Text")],
    ]);
    const props = new Map();
    expect(computeDescendantSelectors(instances, props)).toEqual(new Map());
  });

  test("computes selector for descendant component with parent and selector prop", () => {
    const instances = new Map([
      [
        "parent",
        createInstance("parent", "Box", [{ type: "id", value: "descendant" }]),
      ],
      ["descendant", createInstance("descendant", descendantComponent)],
    ]);
    const props = new Map([
      ["prop-1", createProp("prop-1", "descendant", "selector", " > div")],
    ]);
    const result = computeDescendantSelectors(instances, props);
    expect(result.get("descendant")).toBe('[data-ws-id="parent"] > div');
  });

  test("ignores descendant without selector prop", () => {
    const instances = new Map([
      [
        "parent",
        createInstance("parent", "Box", [{ type: "id", value: "descendant" }]),
      ],
      ["descendant", createInstance("descendant", descendantComponent)],
    ]);
    const props = new Map();
    const result = computeDescendantSelectors(instances, props);
    expect(result.has("descendant")).toBe(false);
  });

  test("ignores descendant without parent", () => {
    const instances = new Map([
      ["descendant", createInstance("descendant", descendantComponent)],
    ]);
    const props = new Map([
      ["prop-1", createProp("prop-1", "descendant", "selector", " > div")],
    ]);
    const result = computeDescendantSelectors(instances, props);
    expect(result.has("descendant")).toBe(false);
  });

  test("handles multiple descendants", () => {
    const instances = new Map([
      [
        "parent",
        createInstance("parent", "Box", [
          { type: "id", value: "desc1" },
          { type: "id", value: "desc2" },
        ]),
      ],
      ["desc1", createInstance("desc1", descendantComponent)],
      ["desc2", createInstance("desc2", descendantComponent)],
    ]);
    const props = new Map([
      ["p1", createProp("p1", "desc1", "selector", " .item")],
      ["p2", createProp("p2", "desc2", "selector", " a")],
    ]);
    const result = computeDescendantSelectors(instances, props);
    expect(result.get("desc1")).toBe('[data-ws-id="parent"] .item');
    expect(result.get("desc2")).toBe('[data-ws-id="parent"] a');
  });
});

describe("computeInstanceStyles", () => {
  const createInstance = (id: string): Instance => ({
    type: "instance",
    id,
    component: "Box",
    children: [],
  });

  test("returns undefined when selectedInstance is undefined", () => {
    expect(
      computeInstanceStyles({
        selectedInstance: undefined,
        selectedStyleState: ":hover",
        breakpoints: new Map(),
        styleSourceSelections: new Map(),
        styles: new Map(),
      })
    ).toBeUndefined();
  });

  test("returns undefined when selectedStyleState is undefined", () => {
    expect(
      computeInstanceStyles({
        selectedInstance: createInstance("box"),
        selectedStyleState: undefined,
        breakpoints: new Map(),
        styleSourceSelections: new Map(),
        styles: new Map(),
      })
    ).toBeUndefined();
  });

  test("filters styles by selected state and instance style sources", () => {
    const result = computeInstanceStyles({
      selectedInstance: createInstance("box"),
      selectedStyleState: ":hover",
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSourceSelections: new Map([
        ["box", { values: ["local", "token-1"] }],
      ]),
      styles: new Map([
        [
          "key1",
          createStyleDecl({
            styleSourceId: "local",
            breakpointId: "base",
            state: ":hover",
            property: "color",
            value: { type: "keyword", value: "red" },
          }),
        ],
        [
          "key2",
          createStyleDecl({
            styleSourceId: "local",
            breakpointId: "base",
            property: "fontSize",
            value: { type: "unit", unit: "px", value: 16 },
          }),
        ],
        [
          "key3",
          createStyleDecl({
            styleSourceId: "other",
            breakpointId: "base",
            state: ":hover",
            property: "marginTop",
            value: { type: "unit", unit: "px", value: 0 },
          }),
        ],
      ]),
    });
    expect(result).toEqual({
      instanceId: "box",
      selectedState: ":hover",
      breakpoints: [{ id: "base", label: "Base" }],
      styles: [
        {
          styleSourceId: "local",
          breakpointId: "base",
          state: ":hover",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    });
  });

  test("previews Tag state styles before instance styles", () => {
    const tagStyleId = getTagStyleId("button");
    const result = computeInstanceStyles({
      selectedInstance: { ...createInstance("button"), tag: "button" },
      selectedStyleState: ":hover",
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSourceSelections: new Map([["button", { values: ["local"] }]]),
      temporaryTagStyleId: tagStyleId,
      styles: new Map([
        [
          "local",
          createStyleDecl({
            styleSourceId: "local",
            state: ":hover",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
        [
          "tag",
          createStyleDecl({
            styleSourceId: tagStyleId,
            state: ":hover",
            property: "color",
            value: { type: "keyword", value: "red" },
          }),
        ],
      ]),
    });

    expect(result?.styles.map((styleDecl) => styleDecl.styleSourceId)).toEqual([
      tagStyleId,
      "local",
    ]);
  });

  test("includes matching Tag state styles without a temporary chip", () => {
    const tagStyleId = getTagStyleId("button");
    const result = computeInstanceStyles({
      selectedInstance: createInstance("button"),
      selectedStyleState: ":hover",
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSourceSelections: new Map([["button", { values: ["local"] }]]),
      instanceTag: "button",
      styles: new Map([
        [
          "local",
          createStyleDecl({
            styleSourceId: "local",
            state: ":hover",
            property: "paddingTop",
            value: { type: "unit", unit: "px", value: 8 },
          }),
        ],
        [
          "tag",
          createStyleDecl({
            styleSourceId: tagStyleId,
            state: ":hover",
            property: "color",
            value: { type: "keyword", value: "red" },
          }),
        ],
      ]),
    });

    expect(result?.styles.map((styleDecl) => styleDecl.styleSourceId)).toEqual([
      tagStyleId,
      "local",
    ]);
  });

  test("includes styles from multiple style sources", () => {
    const result = computeInstanceStyles({
      selectedInstance: createInstance("box"),
      selectedStyleState: "::before",
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSourceSelections: new Map([
        ["box", { values: ["local", "token-1"] }],
      ]),
      styles: new Map([
        [
          "key1",
          createStyleDecl({
            styleSourceId: "local",
            breakpointId: "base",
            state: "::before",
            property: "content",
            value: { type: "keyword", value: '""' },
          }),
        ],
        [
          "key2",
          createStyleDecl({
            styleSourceId: "token-1",
            breakpointId: "base",
            state: "::before",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
      ]),
    });
    expect(result?.styles).toHaveLength(2);
  });
});

describe("computeEditableCursorRules", () => {
  test("returns empty array when no selectors", () => {
    const result = computeEditableCursorRules([]);
    expect(result).toEqual([]);
  });

  test("generates cursor rule for editable instances", () => {
    const selectors = [["inst-1"], ["inst-2"]] as [string][];
    const result = computeEditableCursorRules(selectors);
    expect(result).toHaveLength(1);
    expect(result[0]).toContain('[data-ws-id="inst-1"]');
    expect(result[0]).toContain('[data-ws-id="inst-2"]');
    expect(result[0]).toContain("cursor: text");
  });

  test("chunks selectors into groups of 20", () => {
    const selectors: [string][] = [];
    for (let i = 0; i < 25; i++) {
      const id = `inst-${i}`;
      selectors.push([id]);
    }
    const result = computeEditableCursorRules(selectors);
    expect(result).toHaveLength(2);
  });
});

describe("computeStylesDiff", () => {
  const style1 = createStyleDecl({
    styleSourceId: "source-1",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "red" },
  });
  const style2 = createStyleDecl({
    styleSourceId: "source-2",
    breakpointId: "base",
    property: "display",
    value: { type: "keyword", value: "flex" },
  });
  const mockTransform = () => undefined;

  test("returns all styles as added when prev is empty", () => {
    const styles = new Map([
      ["key1", style1],
      ["key2", style2],
    ]);
    const result = computeStylesDiff({
      styles,
      transformValue: mockTransform,
      prevStylesSet: new Set(),
      prevTransformValue: mockTransform,
    });
    expect(result.addedStyles.size).toBe(2);
    expect(result.deletedStyles.size).toBe(0);
    expect(result.nextPrevStylesSet.size).toBe(2);
  });

  test("returns removed styles as deleted", () => {
    const prevStyles = new Set([style1, style2]);
    const styles = new Map([["key1", style1]]);
    const result = computeStylesDiff({
      styles,
      transformValue: mockTransform,
      prevStylesSet: prevStyles,
      prevTransformValue: mockTransform,
    });
    expect(result.addedStyles.size).toBe(0);
    expect(result.deletedStyles.size).toBe(1);
    expect(result.deletedStyles.has(style2)).toBe(true);
  });

  test("returns new styles as added and removed as deleted", () => {
    const style3 = createStyleDecl({
      styleSourceId: "source-3",
      breakpointId: "base",
      property: "width",
      value: { type: "unit", value: 100, unit: "px" },
    });
    const prevStyles = new Set([style1, style2]);
    const styles = new Map([
      ["key1", style1],
      ["key3", style3],
    ]);
    const result = computeStylesDiff({
      styles,
      transformValue: mockTransform,
      prevStylesSet: prevStyles,
      prevTransformValue: mockTransform,
    });
    expect(result.addedStyles.size).toBe(1);
    expect(result.addedStyles.has(style3)).toBe(true);
    expect(result.deletedStyles.size).toBe(1);
    expect(result.deletedStyles.has(style2)).toBe(true);
  });

  test("invalidates cache when transformValue changes", () => {
    const newTransform = () => undefined;
    const prevStyles = new Set([style1]);
    const styles = new Map([
      ["key1", style1],
      ["key2", style2],
    ]);
    const result = computeStylesDiff({
      styles,
      transformValue: newTransform,
      prevStylesSet: prevStyles,
      prevTransformValue: mockTransform, // different reference
    });
    // All styles are "added" because cache was invalidated
    expect(result.addedStyles.size).toBe(2);
    expect(result.deletedStyles.size).toBe(0);
  });

  test("moves only animation declarations between sheets during an asset refresh", () => {
    const animation = createStyleDecl({
      breakpointId: "toggle",
      property: "animationDuration",
      value: { type: "unit", value: 1, unit: "s" },
    });
    const color = { ...style1, breakpointId: "toggle" };
    const styles = new Map([
      ["animation", animation],
      ["color", color],
    ]);
    const newTransform = () => undefined;
    const reduced = computeStylesDiff({
      styles,
      transformValue: newTransform,
      prevStylesSet: new Set(styles.values()),
      prevTransformValue: mockTransform,
      pureReducedMotionBreakpointIds: new Set(["toggle"]),
    });
    expect(reduced.deletedStyles).toEqual(new Set([animation]));
    expect(reduced.addedStyles).toEqual(new Set([color]));
    const normal = computeStylesDiff({
      styles,
      transformValue: newTransform,
      prevStylesSet: reduced.nextPrevStylesSet,
      prevTransformValue: newTransform,
      pureReducedMotionBreakpointIds: new Set(),
    });
    expect(normal.addedStyles).toEqual(new Set([animation]));
    expect(normal.deletedStyles.size).toBe(0);
  });

  test("no changes when styles are identical", () => {
    const prevStyles = new Set([style1, style2]);
    const styles = new Map([
      ["key1", style1],
      ["key2", style2],
    ]);
    const result = computeStylesDiff({
      styles,
      transformValue: mockTransform,
      prevStylesSet: prevStyles,
      prevTransformValue: mockTransform,
    });
    expect(result.addedStyles.size).toBe(0);
    expect(result.deletedStyles.size).toBe(0);
  });
});

describe("toDeclarationParams", () => {
  test("converts StyleDecl to declaration params", () => {
    const styleDecl = createStyleDecl({
      breakpointId: "tablet",
      state: ":hover",
      property: "backgroundColor",
    });
    const result = toDeclarationParams(styleDecl);
    expect(result).toEqual({
      breakpoint: "tablet",
      selector: ":hover",
      property: "backgroundColor",
    });
  });

  test("converts undefined state to empty string", () => {
    const styleDecl = createStyleDecl({
      breakpointId: "base",
      state: undefined,
      property: "color",
    });
    const result = toDeclarationParams(styleDecl);
    expect(result).toEqual({
      breakpoint: "base",
      selector: "",
      property: "color",
    });
  });

  test("handles pseudo-element state", () => {
    const styleDecl = createStyleDecl({
      breakpointId: "base",
      state: "::before",
      property: "content",
    });
    const result = toDeclarationParams(styleDecl);
    expect(result).toEqual({
      breakpoint: "base",
      selector: "::before",
      property: "content",
    });
  });
});

describe("getInstanceSelector", () => {
  test("returns :root for ROOT_INSTANCE_ID", () => {
    expect(getInstanceSelector(ROOT_INSTANCE_ID)).toBe(":root");
  });

  test("returns attribute selector for regular instance ID", () => {
    expect(getInstanceSelector("inst-123")).toBe('[data-ws-id="inst-123"]');
  });

  test("returns attribute selector for empty string", () => {
    expect(getInstanceSelector("")).toBe('[data-ws-id=""]');
  });
});

describe("getPresetStyleSelector", () => {
  test("keeps root preset below tag style specificity", () => {
    expect(getPresetStyleSelector(rootComponent, "div")).toBe(":where(:root)");
  });

  test("html Tag style overrides the root preset in the canvas cascade", () => {
    const preset = document.createElement("style");
    const tagStyle = document.createElement("style");
    preset.textContent = `${getPresetStyleSelector(rootComponent, "html")} { --root-preset-test: red; }`;
    tagStyle.textContent = "html { --root-preset-test: blue; }";
    document.head.appendChild(preset);
    document.head.appendChild(tagStyle);
    try {
      expect(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--root-preset-test")
          .trim()
      ).toBe("blue");
    } finally {
      preset.remove();
      tagStyle.remove();
    }
  });

  test("returns :where selector for regular component", () => {
    expect(getPresetStyleSelector("Box", "div")).toBe(
      'div:where([data-ws-component="Box"])'
    );
  });

  test("uses tag in selector", () => {
    expect(getPresetStyleSelector("Button", "button")).toBe(
      'button:where([data-ws-component="Button"])'
    );
  });

  test("handles custom component names", () => {
    expect(getPresetStyleSelector("MyCustomComponent", "span")).toBe(
      'span:where([data-ws-component="MyCustomComponent"])'
    );
  });
});

describe("shouldRenderEphemeralTagState", () => {
  test("does not let an ephemeral Tag state override an instance declaration", () => {
    const tagStyleId = getTagStyleId("button");
    const declaration = createStyleDecl({
      styleSourceId: tagStyleId,
      state: ":hover",
      property: "color",
    });

    expect(
      shouldRenderEphemeralTagState(declaration, true, {
        name: "overwritten",
        styleSourceId: tagStyleId,
      })
    ).toBe(false);
    expect(
      shouldRenderEphemeralTagState(declaration, true, {
        name: "local",
        styleSourceId: "local",
      })
    ).toBe(false);
    expect(
      shouldRenderEphemeralTagState(declaration, true, {
        name: "remote",
        styleSourceId: tagStyleId,
      })
    ).toBe(true);
  });
});

describe("getStatePreviewSelector", () => {
  test("keeps descendant and pseudo-element selectors on live edits", () => {
    expect(getStatePreviewSelector(" h1")).toBe(" h1");
    expect(getStatePreviewSelector("::before")).toBe("::before");
  });

  test("previews pseudo-classes without requiring interaction", () => {
    expect(getStatePreviewSelector(":hover")).toBe("");
  });
});

test("ephemeral Tag state edits update and clean up the selected preview", () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($styles),
    saveStore($instances),
    saveStore($temporaryTagStyleId),
    saveStore($selectedStyleState),
    saveStore($allSelectedInstanceSelectors)
  );
  const tagStyleId = getTagStyleId("p");
  const instance: Instance = {
    type: "instance",
    id: "ephemeral-tag-test",
    component: "Box",
    tag: "p",
    children: [],
  };
  mountStyles();
  $instances.set(new Map([[instance.id, instance]]));
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $styles.set(new Map());
  $temporaryTagStyleId.set(tagStyleId);
  $allSelectedInstanceSelectors.set([[instance.id]]);
  $selectedStyleState.set(":hover");
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();
  const declaration = createStyleDecl({
    styleSourceId: tagStyleId,
    state: ":hover",
  });
  try {
    $ephemeralStyles.set([declaration]);
    const property = getEphemeralProperty(declaration);
    expect(document.documentElement.style.getPropertyValue(property)).toBe(
      "red"
    );
    expect(
      document.querySelector('style[data-webstudio="tag-state-styles"]')
        ?.textContent
    ).toContain("var(");
    expect(
      document.querySelector('style[data-webstudio="state-styles"]')
        ?.textContent
    ).toBe("");

    $ephemeralStyles.set([]);
    expect(document.documentElement.style.getPropertyValue(property)).toBe("");
    expect(
      document.querySelector('style[data-webstudio="tag-state-styles"]')
        ?.textContent
    ).not.toContain("var(");

    $selectedStyleState.set(" h1");
    const descendantDeclaration = createStyleDecl({
      state: " h1",
      property: "paddingTop",
    });
    $ephemeralStyles.set([descendantDeclaration]);
    expect(
      document.querySelector('style[data-webstudio="state-styles"]')
        ?.textContent
    ).toContain(':where([data-ws-id="ephemeral-tag-test"]) h1');

    $ephemeralStyles.set([]);
    $selectedStyleState.set(":hover .button");
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: tagStyleId,
        state: ":hover .button",
        property: "paddingTop",
      }),
    ]);
    expect(
      document.querySelector('style[data-webstudio="tag-state-styles"]')
        ?.textContent
    ).toContain(
      ':where([data-ws-id="ephemeral-tag-test"]):is(p, p:hover) .button'
    );
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    restoreStores();
  }
});

describe("toVarValue", () => {
  test("returns var type with escaped property name", () => {
    const result = toVarValue(
      createStyleDecl({
        styleSourceId: "source-1",
        state: ":hover",
        property: "color",
      }),
      mockTransformValue
    );
    expect(result.type).toBe("var");
    expect(result.value).toBe(CSS.escape("source-1-:hover-color"));
  });

  test("uses style decl value as fallback by default", () => {
    const result = toVarValue(
      createStyleDecl({
        value: { type: "keyword", value: "red" },
      }),
      mockTransformValue
    );
    expect(result.fallback).toEqual({ type: "keyword", value: "red" });
  });

  test("uses explicit fallback when provided", () => {
    const result = toVarValue(
      createStyleDecl({
        value: { type: "keyword", value: "red" },
      }),
      mockTransformValue,
      { type: "keyword", value: "blue" }
    );
    expect(result.fallback).toEqual({ type: "keyword", value: "blue" });
  });

  test("handles missing state", () => {
    const result = toVarValue(
      createStyleDecl({
        styleSourceId: "local",
        state: undefined,
        property: "display",
      }),
      mockTransformValue
    );
    expect(result.value).toBe(CSS.escape("local--display"));
  });

  test("handles pseudo-element state", () => {
    const result = toVarValue(
      createStyleDecl({
        styleSourceId: "abc",
        state: "::before",
        property: "content",
      }),
      mockTransformValue
    );
    expect(result.value).toBe(CSS.escape("abc-::before-content"));
  });
});

describe("simulateConditionBreakpoints", () => {
  const base = { id: "base", label: "Base" };
  const dark = {
    id: "dark",
    label: "Dark",
    condition: "prefers-color-scheme:dark",
  };
  const light = {
    id: "light",
    label: "Light",
    condition: "prefers-color-scheme:light",
  };
  const tablet = { id: "tablet", label: "Tablet", maxWidth: 991 };
  const portrait = {
    id: "portrait",
    label: "Portrait",
    condition: "orientation:portrait",
  };

  test("passes breakpoints through when no condition is selected", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, tablet],
      selectedBreakpoint: base,
    });
    expect(result).toEqual(
      new Map([
        ["base", base],
        ["dark", dark],
        ["tablet", tablet],
      ])
    );
  });

  test("simulates matching condition as all", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, light],
      selectedBreakpoint: dark,
    });
    expect(result.get("dark")).toEqual({
      mediaType: "all",
      sortCondition: dark.condition,
    });
  });

  test("simulates non-matching same-feature condition as not all", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, light],
      selectedBreakpoint: dark,
    });
    expect(result.get("light")).toEqual({
      mediaType: "not all",
      sortCondition: light.condition,
    });
  });

  test("does not affect base breakpoint", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, light],
      selectedBreakpoint: dark,
    });
    expect(result.get("base")).toEqual(base);
  });

  test("does not affect unrelated condition breakpoints", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, portrait],
      selectedBreakpoint: dark,
    });
    expect(result.get("portrait")).toEqual(portrait);
  });

  test("does not affect width-based breakpoints", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, tablet],
      selectedBreakpoint: dark,
    });
    expect(result.get("tablet")).toEqual(tablet);
  });

  test("handles undefined selected breakpoint", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark],
      selectedBreakpoint: undefined,
    });
    expect(result).toEqual(
      new Map([
        ["base", base],
        ["dark", dark],
      ])
    );
  });

  test("handles breakpoint with empty string condition", () => {
    const emptyCondition = { id: "empty", label: "Empty", condition: "" };
    const result = simulateConditionBreakpoints({
      breakpoints: [base, emptyCondition, dark],
      selectedBreakpoint: dark,
    });
    // Empty condition doesn't parse, so it passes through unchanged
    expect(result.get("empty")).toEqual(emptyCondition);
  });

  test("preserves reduced-motion and other conditions when simulating a normal condition breakpoint", () => {
    const reduceAndDark = {
      id: "reduce-and-dark",
      label: "Reduce & Dark",
      condition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)",
    };
    const darkAndReduce = {
      id: "dark-and-reduce",
      label: "Dark & Reduce",
      condition:
        "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
    };
    const reduceAndLight = {
      id: "reduce-and-light",
      label: "Reduce & Light",
      condition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)",
    };
    const reduceOrDarkList = {
      id: "reduce-or-dark-list",
      label: "Reduce or Dark",
      condition:
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)",
    };
    const reduceOrLightList = {
      id: "reduce-or-light-list",
      label: "Reduce or Light",
      condition:
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: light)",
    };
    const compoundCommaList = {
      id: "compound-comma-list",
      label: "Compound Comma List",
      condition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px)",
    };
    const plainReduce = {
      id: "plain-reduce",
      label: "Plain Reduce",
      condition: "(prefers-reduced-motion: reduce)",
    };

    const result = simulateConditionBreakpoints({
      breakpoints: [
        base,
        dark,
        light,
        reduceAndDark,
        darkAndReduce,
        reduceAndLight,
        reduceOrDarkList,
        reduceOrLightList,
        compoundCommaList,
        plainReduce,
      ],
      selectedBreakpoint: dark,
    });

    expect(result.get("dark")).toEqual({
      mediaType: "all",
      sortCondition: dark.condition,
    });
    expect(result.get("light")).toEqual({
      mediaType: "not all",
      sortCondition: light.condition,
    });
    expect(result.get("reduce-and-dark")).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition: reduceAndDark.condition,
    });
    expect(result.get("dark-and-reduce")).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition: darkAndReduce.condition,
    });
    expect(result.get("reduce-and-light")).toEqual({
      mediaType: "not all",
      sortCondition: reduceAndLight.condition,
    });
    expect(result.get("reduce-or-dark-list")).toEqual({
      mediaType: "all",
      sortCondition: reduceOrDarkList.condition,
    });
    expect(result.get("reduce-or-light-list")).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition: reduceOrLightList.condition,
    });
    expect(result.get("compound-comma-list")).toEqual({
      condition: "(prefers-reduced-motion:reduce), (min-width:768px)",
      sortCondition: compoundCommaList.condition,
    });
    expect(result.get("plain-reduce")).toEqual(plainReduce);

    // Selecting a mixed comma-list breakpoint does not falsely collapse dark/light breakpoints
    const mixedSelectedResult = simulateConditionBreakpoints({
      breakpoints: [base, dark, light, reduceOrDarkList],
      selectedBreakpoint: reduceOrDarkList,
    });
    expect(mixedSelectedResult.get("dark")).toEqual(dark);
    expect(mixedSelectedResult.get("light")).toEqual(light);
    expect(mixedSelectedResult.get("reduce-or-dark-list")).toEqual(
      reduceOrDarkList
    );
  });
});

test("canvas styles emit Global Root local @keyframes and ignore token, non-root, tag, and stateful @keyframes", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles)
  );
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const kfValue: Extract<StyleDecl["value"], { type: "keyframes" }> =
      createOpacityKeyframes();
    const rootGlobalKf = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfValue,
    });
    const rootMobileKf = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes mobilePop",
      value: kfValue,
    });
    const rootStatefulKf = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes invalidStateful",
      value: kfValue,
    });
    const rootTokenKf = createStyleDecl({
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes tokenAnim",
      value: kfValue,
    });
    const boxKf = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "@keyframes nonRootAnim",
      value: kfValue,
    });
    const tagKf = createStyleDecl({
      styleSourceId: "tag-div",
      breakpointId: "base",
      property: "@keyframes tagAnim",
      value: kfValue,
    });
    const animDecl = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    });
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ])
    );
    $styleSources.set(
      new Map([
        ["root-token", { type: "token", id: "root-token", name: "Theme" }],
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
        ["tag-div", { type: "tag", id: "tag-div", tag: "div" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-token", "root-local"],
          },
        ],
        ["box-1", { instanceId: "box-1", values: ["box-local"] }],
      ])
    );
    $styles.set(
      createStylesMap([
        rootGlobalKf,
        rootMobileKf,
        rootStatefulKf,
        rootTokenKf,
        boxKf,
        tagKf,
        animDecl,
      ])
    );

    await flushAnimationFrames();

    const userCss = getSheetCss("user-styles");
    const tagCss = getSheetCss("tag-style-styles");

    expect(userCss).toContain("@keyframes fadeIn {");
    expect(userCss).toContain(
      "@media all and (max-width: 767px) {\n  @keyframes mobilePop {"
    );
    expect(userCss).toContain(
      "animation-name: var(--box-local--animationName, fadeIn)"
    );
    expect(userCss).not.toContain("invalidStateful");
    expect(userCss).not.toContain("tokenAnim");
    expect(userCss).not.toContain("nonRootAnim");

    expect(tagCss).not.toContain("tagAnim");
  } finally {
    unsubscribe();
    restoreStores();
  }
});

test("ephemeral keyframe preview updates Global Root local keyframes and cleans dropped local preview declarations", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors)
  );
  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();
  try {
    const localKf: StyleDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes shared",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
          },
        ],
      },
    });
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([["root-local", { type: "local", id: "root-local" }]])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local"],
          },
        ],
      ])
    );
    $styles.set(new Map([["root-local:base:@keyframes shared:", localKf]]));
    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).toContain("@keyframes shared {");
    expect(getSheetCss("user-styles")).toContain("opacity: 0.9");

    // Preview updating the root-local @keyframes, then cancel.
    $ephemeralStyles.set([
      {
        ...localKf,
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                opacity: { type: "unit", unit: "number", value: 0.25 },
              },
            },
          ],
        },
      },
    ]);
    expect(getSheetCss("user-styles")).toContain("opacity: 0.25");
    expect(getSheetCss("user-styles")).not.toContain("opacity: 0.9");

    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).toContain("opacity: 0.9");
    expect(getSheetCss("user-styles")).not.toContain("opacity: 0.25");

    // Preview deleting the root-local @keyframes via hidden: true, then cancel.
    $ephemeralStyles.set([
      {
        ...localKf,
        value: {
          ...localKf.value,
          hidden: true,
        },
      },
    ]);
    expect(getSheetCss("user-styles")).not.toContain("@keyframes shared {");
    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).toContain("@keyframes shared {");

    // Preview two local declarations, then drop one while the other stays active.
    const colorDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    });
    const bgDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "backgroundColor",
      value: { type: "keyword", value: "blue" },
    });
    $ephemeralStyles.set([colorDecl, bgDecl]);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(colorDecl)
      )
    ).toBe("red");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(bgDecl)
      )
    ).toBe("blue");

    $ephemeralStyles.set([bgDecl]);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(colorDecl)
      )
    ).toBe("");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(bgDecl)
      )
    ).toBe("blue");

    $ephemeralStyles.set([]);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(bgDecl)
      )
    ).toBe("");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeStyles();
    restoreStores();
  }
});
test("canvas emits reduced-motion media rules for instances and tags and honors explicit reduced-motion breakpoint overrides", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles)
  );

  mountStyles();
  const unsubscribe = subscribeStyles();

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "box-default",
          {
            type: "instance",
            id: "box-default",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "box-explicit",
          {
            type: "instance",
            id: "box-explicit",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["default-local", { type: "local", id: "default-local" }],
        ["explicit-local", { type: "local", id: "explicit-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "box-default",
          { instanceId: "box-default", values: ["default-local"] },
        ],
        [
          "box-explicit",
          { instanceId: "box-explicit", values: ["explicit-local"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "div-spin" },
          }),
        ],
        [
          "default-local:mobile:animationName::hover",
          createStyleDecl({
            styleSourceId: "default-local",
            breakpointId: "mobile",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "hover-pop" },
          }),
        ],
        [
          "explicit-local:base:animationName:",
          createStyleDecl({
            styleSourceId: "explicit-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "essential-spin" },
          }),
        ],
        [
          "explicit-local:reduced:animationName:",
          createStyleDecl({
            styleSourceId: "explicit-local",
            breakpointId: "reduced",
            property: "animationName",
            value: { type: "unparsed", value: "essential-spin" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    const userRmCss = getSheetCss("user-reduced-motion-styles");
    const userExplicitRmCss = getSheetCss(
      "user-explicit-reduced-motion-styles"
    );
    const tagRmCss = getSheetCss("tag-reduced-motion-styles");

    expect(userRmCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(userRmCss).toContain(
      '[data-ws-id="box-default"]:hover {\n    animation-name: none\n  }'
    );
    expect(userRmCss).not.toContain('[data-ws-id="box-explicit"]');
    expect(userExplicitRmCss).toContain("essential-spin");
    expect(tagRmCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(tagRmCss).toContain("div {\n    animation-name: none\n  }");
  } finally {
    unsubscribe();
    restoreStores();
  }
});

test("canvas CSS renderer paths skip malformed keyframes values on non-keyframes properties", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($selectedStyleState),
    saveStore($allSelectedInstanceSelectors)
  );
  const malformedKfValue: Extract<StyleDecl["value"], { type: "keyframes" }> =
    createOpacityKeyframes();

  // 1. renderStateStyles skips malformed keyframes values on non-keyframes properties
  const stateSheet = createTestSheet();
  renderStateStyles({
    instanceStyles: {
      instanceId: "box-1",
      selectedState: ":hover",
      breakpoints: [{ id: "base", label: "Base" }],
      styles: [
        createStyleDecl({
          styleSourceId: "box-local",
          state: ":hover",
          property: "color",
          value: malformedKfValue,
        }),
        createStyleDecl({
          styleSourceId: "box-local",
          state: ":hover",
          property: "display",
          value: { type: "keyword", value: "flex" },
        }),
      ],
    },
    sheet: stateSheet,
    transformValue: mockTransformValue,
    toStyleValue: mockToStyleValue,
  });
  expect(stateSheet.cssText).toContain("display: flex");
  expect(stateSheet.cssText).not.toContain("color:");
  expect(stateSheet.cssText).not.toContain("opacity");

  // 2. subscribeStyles (user + tag sheets) and subscribeEphemeralStyle skip malformed keyframes values
  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();
  try {
    const tagStyleId = getTagStyleId("div");
    const malformedUserDecl = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "color",
      value: malformedKfValue,
    });
    const malformedTagDecl = createStyleDecl({
      styleSourceId: tagStyleId,
      breakpointId: "base",
      property: "color",
      value: malformedKfValue,
    });
    const validUserDecl = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "flex" },
    });
    const validTagDecl = createStyleDecl({
      styleSourceId: tagStyleId,
      breakpointId: "base",
      property: "display",
      value: { type: "keyword", value: "block" },
    });

    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          "box-1",
          {
            type: "instance",
            id: "box-1",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["box-local", { type: "local", id: "box-local" }],
        [tagStyleId, { type: "tag", id: tagStyleId, tag: "div" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([["box-1", { instanceId: "box-1", values: ["box-local"] }]])
    );
    $allSelectedInstanceSelectors.set([["box-1"]]);
    $selectedStyleState.set(":hover");
    $styles.set(
      createStylesMap([
        malformedUserDecl,
        malformedTagDecl,
        validUserDecl,
        validTagDecl,
      ])
    );

    await flushAnimationFrames();

    const userCss = getSheetCss("user-styles");
    const tagCss = getSheetCss("tag-style-styles");

    expect(userCss).toContain("display:");
    expect(userCss).not.toContain("--box-local--color");
    expect(userCss).not.toContain("opacity");
    expect(tagCss).toContain("display: block");
    expect(tagCss).not.toContain("color:");
    expect(tagCss).not.toContain("opacity");

    const ephemeralMalformedDecl = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      state: ":hover",
      property: "color",
      value: malformedKfValue,
    });
    $ephemeralStyles.set([ephemeralMalformedDecl]);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralMalformedDecl)
      )
    ).toBe("");
    const liveStateCss = getSheetCss("state-styles");
    expect(liveStateCss).not.toContain("color:");
    expect(liveStateCss).not.toContain("opacity");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});
test("canvas simulated reduced-motion handles boolean/negated/compound media conditions, explicit local state overrides, and Tag descendant states", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState),
    saveStore($temporaryTagStyleId)
  );

  // 1. Boolean, negated, and compound media condition simulation
  expect(
    getReducedMotionMediaRuleOptions({
      id: "rm-bool",
      label: "RM Bool",
      condition: "(prefers-reduced-motion)",
    })
  ).toEqual({ mediaType: "all" });
  expect(
    getReducedMotionMediaRuleOptions({
      id: "rm-not-no-pref",
      label: "RM Not NoPref",
      condition: "not (prefers-reduced-motion: no-preference)",
    })
  ).toEqual({ mediaType: "all" });
  expect(
    getReducedMotionMediaRuleOptions({
      id: "rm-not-reduce",
      label: "RM Not Reduce",
      condition: "not (prefers-reduced-motion: reduce)",
    })
  ).toEqual({ mediaType: "not all" });
  expect(
    getReducedMotionMediaRuleOptions({
      id: "rm-not-bool",
      label: "RM Not Bool",
      condition: "not (prefers-reduced-motion)",
    })
  ).toEqual({ mediaType: "not all" });

  const simulatedWhenReduce = simulateConditionBreakpoints({
    breakpoints: [
      { id: "base", label: "Base" },
      {
        id: "rm-bool",
        label: "RM Bool",
        condition: "(prefers-reduced-motion)",
      },
      {
        id: "rm-not-reduce",
        label: "Not Reduce",
        condition: "not (prefers-reduced-motion: reduce)",
      },
      {
        id: "rm-compound",
        label: "Compound",
        condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
      },
    ],
    selectedBreakpoint: {
      id: "rm-bool",
      label: "RM Bool",
      condition: "(prefers-reduced-motion)",
    },
  });
  expect(simulatedWhenReduce.get("rm-bool")).toEqual({
    mediaType: "all",
    sortCondition: "(prefers-reduced-motion)",
  });
  expect(simulatedWhenReduce.get("rm-not-reduce")).toEqual({
    mediaType: "not all",
    sortCondition: "not (prefers-reduced-motion: reduce)",
  });
  expect(simulatedWhenReduce.get("rm-compound")).toEqual({
    condition: "(min-width:768px)",
    sortCondition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
  });

  // 2. Live state preview with explicit local override (overriding Tag animation & responsive breakpoint)
  //    and Tag descendant state (" span")
  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        [
          "rm-bool",
          {
            id: "rm-bool",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "card",
          {
            type: "instance",
            id: "card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["card-local", { type: "local", id: "card-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([["card", { instanceId: "card", values: ["card-local"] }]])
    );
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName::hover`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "tag-hover-spin" },
          }),
        ],
        [
          `${divTagId}:base:animationName: span`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "tag-descendant-spin" },
          }),
        ],
        [
          "card-local:mobile:animationName::hover",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "mobile",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "mobile-hover-spin" },
          }),
        ],
        [
          "card-local:rm-bool:animationName::hover",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "rm-bool",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "local-gentle-hover" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["card"]]);
    $selectedBreakpointId.set("rm-bool");
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    const stateRmCss = getSheetCss("state-reduced-motion-styles");
    const stateExplicitRmCss = getSheetCss(
      "state-explicit-reduced-motion-styles"
    );
    const userExplicitRmCss = getSheetCss(
      "user-explicit-reduced-motion-styles"
    );

    // Explicit local reduced-motion override on :hover must NOT be clobbered by stateReducedMotionSheet
    // even though Tag div also defines a :hover animation, and must simulate as @media all
    expect(stateRmCss).not.toContain("animation-name: none");
    expect(stateExplicitRmCss).toContain("@media all");
    expect(stateExplicitRmCss).toContain("local-gentle-hover");
    expect(userExplicitRmCss).toContain("@media all");
    expect(userExplicitRmCss).toContain("local-gentle-hover");

    // Verify DOM stylesheet order: explicit reduced-motion sheets follow both normal and auto RM sheets,
    // and Tag state sheets precede instance/user sheets.
    const styleNames = Array.from(
      document.querySelectorAll("style[data-webstudio]")
    ).map((el) => el.getAttribute("data-webstudio"));
    expect(
      styleNames.indexOf("user-explicit-reduced-motion-styles")
    ).toBeGreaterThan(styleNames.indexOf("user-reduced-motion-styles"));
    expect(
      styleNames.indexOf("state-explicit-reduced-motion-styles")
    ).toBeGreaterThan(styleNames.indexOf("state-reduced-motion-styles"));
    expect(
      styleNames.indexOf("tag-state-explicit-reduced-motion-styles")
    ).toBeLessThan(styleNames.indexOf("user-styles"));
    expect(styleNames.indexOf("tag-state-styles")).toBeLessThan(
      styleNames.indexOf("state-styles")
    );

    // Selecting Tag descendant state " span" must emit reduced-motion animation-name: none in Tag state preview
    $temporaryTagStyleId.set(divTagId);
    $selectedStyleState.set(" span");

    await flushAnimationFrames(1);

    const descendantStateRmCss = getSheetCss("tag-state-reduced-motion-styles");
    expect(descendantStateRmCss).toContain("@media all");
    expect(descendantStateRmCss).toContain(
      ':where([data-ws-id="card"]):where(div) span {\n    animation-name: none\n  }'
    );
  } finally {
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("canvas ephemeral previews on pure reduced-motion breakpoints work for unstyled/token-only elements and implicit local/temporary Tag sources", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState),
    saveStore($temporaryTagStyleId)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "unstyled-box",
          {
            type: "instance",
            id: "unstyled-box",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "token-only-box",
          {
            type: "instance",
            id: "token-only-box",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [
          "motion-token",
          { type: "token", id: "motion-token", name: "MotionToken" },
        ],
      ])
    );
    // Note: "unstyled-box" has NO entry in $styleSourceSelections;
    // "token-only-box" only has "motion-token" (no local style source yet);
    // divTagId is NOT in $styleSources (temporary Tag source).
    $styleSourceSelections.set(
      new Map([
        [
          "token-only-box",
          { instanceId: "token-only-box", values: ["motion-token"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "motion-token:base:animationName:",
          createStyleDecl({
            styleSourceId: "motion-token",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "token-spin" },
          }),
        ],
        [
          "motion-token:base:animationName::hover",
          createStyleDecl({
            styleSourceId: "motion-token",
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "token-hover-spin" },
          }),
        ],
      ])
    );

    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(undefined);

    // 1. Unstyled element + implicit local source on pure reduced-motion breakpoint
    $allSelectedInstanceSelectors.set([["unstyled-box"]]);
    const unstyledEphemeral = createStyleDecl({
      styleSourceId: "implicit-unstyled-local",
      breakpointId: "rm",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 250 },
    });
    $ephemeralStyles.set([unstyledEphemeral]);

    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(unstyledEphemeral)
      )
    ).toBe("250ms");
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "@media all"
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      '[data-ws-id="unstyled-box"]'
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-duration: var(--implicit-unstyled-local--animationDuration, 250ms)"
    );

    $ephemeralStyles.set([]);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(unstyledEphemeral)
      )
    ).toBe("");
    expect(getSheetCss("user-explicit-reduced-motion-styles")).not.toContain(
      "implicit-unstyled-local"
    );

    // 2. Token-only element + implicit local source on pure reduced-motion breakpoint
    //    (both stateless and :hover state)
    $allSelectedInstanceSelectors.set([["token-only-box"]]);
    expect(getSheetCss("user-reduced-motion-styles")).toContain(
      '[data-ws-id="token-only-box"] {\n    animation-name: none\n  }'
    );

    const tokenOnlyImplicitLocal = createStyleDecl({
      styleSourceId: "implicit-token-box-local",
      breakpointId: "rm",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-fade" },
    });
    $ephemeralStyles.set([tokenOnlyImplicitLocal]);

    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      '[data-ws-id="token-only-box"]'
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-name: var(--implicit-token-box-local--animationName, gentle-fade)"
    );
    // Automatic reduced-motion suppression yields to the ephemeral implicit local override
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="token-only-box"] {\n    animation-name: none\n  }'
    );

    // State preview (:hover) on token-only element with implicit local override
    $ephemeralStyles.set([]);
    $selectedStyleState.set(":hover");
    expect(getSheetCss("state-reduced-motion-styles")).toContain(
      "animation-name: none"
    );

    const tokenOnlyHoverImplicitLocal = createStyleDecl({
      styleSourceId: "implicit-token-box-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-hover" },
    });
    $ephemeralStyles.set([tokenOnlyHoverImplicitLocal]);

    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "@media all"
    );
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      '[data-ws-id="token-only-box"]:is(*, :hover)'
    );
    expect(getSheetCss("state-reduced-motion-styles")).not.toContain(
      "animation-name: none"
    );
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(tokenOnlyHoverImplicitLocal)
      )
    ).toBe("gentle-hover");

    $ephemeralStyles.set([]);
    expect(getSheetCss("state-explicit-reduced-motion-styles")).not.toContain(
      "implicit-token-box-local"
    );
    expect(getSheetCss("state-reduced-motion-styles")).toContain(
      "animation-name: none"
    );

    // 3. Temporary Tag source (unsaved in $styleSources) on unstyled element
    $allSelectedInstanceSelectors.set([["unstyled-box"]]);
    $temporaryTagStyleId.set(divTagId);
    $selectedStyleState.set(undefined);

    // 3a. Ephemeral base animation on temporary Tag is suppressed in tagReducedMotionSheet
    const tempTagBaseAnim = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "temp-tag-spin" },
    });
    $ephemeralStyles.set([tempTagBaseAnim]);
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );

    // 3b. Ephemeral pure reduced-motion animation style on temporary Tag renders in tagExplicitReducedMotionSheet
    const tempTagRmStyle = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "rm",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 300 },
    });
    $ephemeralStyles.set([tempTagRmStyle]);
    expect(getSheetCss("tag-explicit-reduced-motion-styles")).toContain(
      "@media all"
    );
    expect(getSheetCss("tag-explicit-reduced-motion-styles")).toContain(
      "div {\n    animation-duration: 300ms\n  }"
    );

    // 3c. Ephemeral :hover animation style on temporary Tag at pure reduced-motion renders in tagStateExplicitReducedMotionSheet
    $ephemeralStyles.set([]);
    $selectedStyleState.set(":hover");
    const tempTagRmHover = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "rm",
      state: ":hover",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 150 },
    });
    $ephemeralStyles.set([tempTagRmHover]);
    expect(getSheetCss("tag-state-explicit-reduced-motion-styles")).toContain(
      "@media all"
    );
    expect(getSheetCss("tag-state-explicit-reduced-motion-styles")).toContain(
      ':where([data-ws-id="unstyled-box"]):is(div, div:hover)'
    );
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(tempTagRmHover)
      )
    ).toBe("150ms");

    $ephemeralStyles.set([]);
    expect(getSheetCss("tag-explicit-reduced-motion-styles")).not.toContain(
      "opacity"
    );
    expect(
      getSheetCss("tag-state-explicit-reduced-motion-styles")
    ).not.toContain("opacity");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("canceled ephemeral animationName preview removes ephemeral-only userSheet declaration and mixin so Tag reduced-motion suppression holds under both OS and simulated reduced motion", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  const localBoxEl = document.createElement("div");
  localBoxEl.setAttribute("data-ws-id", "tag-anim-local-box");
  const unstyledBoxEl = document.createElement("div");
  unstyledBoxEl.setAttribute("data-ws-id", "tag-anim-unstyled-box");
  document.body.appendChild(localBoxEl);
  document.body.appendChild(unstyledBoxEl);

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "tag-anim-local-box",
          {
            type: "instance",
            id: "tag-anim-local-box",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "tag-anim-unstyled-box",
          {
            type: "instance",
            id: "tag-anim-unstyled-box",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["tag-anim-local", { type: "local", id: "tag-anim-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "tag-anim-local-box",
          { instanceId: "tag-anim-local-box", values: ["tag-anim-local"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "tag-spin" },
          }),
        ],
        [
          "tag-anim-local:base:color:",
          createStyleDecl({
            styleSourceId: "tag-anim-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
      ])
    );

    $selectedStyleState.set(undefined);
    $allSelectedInstanceSelectors.set([["tag-anim-local-box"]]);

    // 1. OS reduced motion mode (base breakpoint selected)
    $selectedBreakpointId.set("base");
    await flushAnimationFrames();

    expect(getSheetCss("tag-style-styles")).toContain(
      "div {\n    animation-name: tag-spin\n  }"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--animationName"
    );
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="tag-anim-local-box"] {\n    color: var(--tag-anim-local--color, blue)\n  }'
    );

    const localPreviewAnim = createStyleDecl({
      styleSourceId: "tag-anim-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "preview-spin" },
    });
    const localPreviewOpacity = createStyleDecl({
      styleSourceId: "tag-anim-local",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.6 },
    });

    // Preview animationName + opacity, then drop animationName, then cancel
    $ephemeralStyles.set([localPreviewAnim, localPreviewOpacity]);
    expect(getSheetCss("user-styles")).toContain(
      "animation-name: var(--tag-anim-local--animationName"
    );
    expect(getComputedStyle(localBoxEl).animationName).toBe("preview-spin");
    expect(getSheetCss("user-reduced-motion-styles")).toContain(
      '[data-ws-id="tag-anim-local-box"] {\n    animation-name: none\n  }'
    );

    // Partial drop of animationName removes stale userSheet declaration while preserving opacity
    $ephemeralStyles.set([localPreviewOpacity]);
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--animationName"
    );
    expect(getSheetCss("user-styles")).toContain(
      "opacity: var(--tag-anim-local--opacity"
    );
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="tag-anim-local-box"]'
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );

    // Full cancel removes opacity too while keeping persisted color
    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--animationName"
    );
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--opacity"
    );
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="tag-anim-local-box"] {\n    color: var(--tag-anim-local--color, blue)\n  }'
    );

    // Direct preview -> cancel flow under OS reduced motion
    $ephemeralStyles.set([localPreviewAnim]);
    expect(getSheetCss("user-styles")).toContain(
      "--tag-anim-local--animationName"
    );
    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--animationName"
    );
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="tag-anim-local-box"] {\n    color: var(--tag-anim-local--color, blue)\n  }'
    );
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="tag-anim-local-box"]'
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );
    expect(getComputedStyle(localBoxEl).animationName).toBe("tag-spin");

    // 2. Simulated reduced motion mode (rm breakpoint selected)
    $selectedBreakpointId.set("rm");
    await flushAnimationFrames();

    expect(getSheetCss("tag-reduced-motion-styles")).toContain("@media all");
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );
    expect(getComputedStyle(localBoxEl).animationName).toBe("none");

    // Preview animationName on existing local source, then cancel
    $ephemeralStyles.set([localPreviewAnim]);
    expect(getSheetCss("user-styles")).toContain(
      "--tag-anim-local--animationName"
    );
    expect(getComputedStyle(localBoxEl).animationName).toBe("none");
    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).not.toContain(
      "--tag-anim-local--animationName"
    );
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="tag-anim-local-box"] {\n    color: var(--tag-anim-local--color, blue)\n  }'
    );
    expect(getComputedStyle(localBoxEl).animationName).toBe("none");

    // Preview animationName on unstyled element (implicit local source), then cancel
    $allSelectedInstanceSelectors.set([["tag-anim-unstyled-box"]]);
    const unstyledPreviewAnim = createStyleDecl({
      styleSourceId: "implicit-tag-anim-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "preview-spin" },
    });
    $ephemeralStyles.set([unstyledPreviewAnim]);
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="tag-anim-unstyled-box"]'
    );
    expect(getSheetCss("user-styles")).toContain(
      "--implicit-tag-anim-local--animationName"
    );
    $ephemeralStyles.set([]);
    expect(getSheetCss("user-styles")).not.toContain(
      '[data-ws-id="tag-anim-unstyled-box"]'
    );
    expect(getSheetCss("user-styles")).not.toContain(
      "--implicit-tag-anim-local--animationName"
    );
    expect(getComputedStyle(unstyledBoxEl).animationName).toBe("none");
  } finally {
    $ephemeralStyles.set([]);
    localBoxEl.remove();
    unstyledBoxEl.remove();
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("removing one declaration from a multi-declaration ephemeral preview on a pure reduced-motion breakpoint + state rebuilds stateExplicitReducedMotionSheet without stale animation rules while preserving other preview declarations", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "rm-state-multi-card");
  document.body.appendChild(cardEl);

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "rm-state-multi-card",
          {
            type: "instance",
            id: "rm-state-multi-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["rm-state-multi-local", { type: "local", id: "rm-state-multi-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "rm-state-multi-card",
          {
            instanceId: "rm-state-multi-card",
            values: ["rm-state-multi-local"],
          },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "rm-state-multi-local:base:animationName::hover",
          createStyleDecl({
            styleSourceId: "rm-state-multi-local",
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "base-hover-spin" },
          }),
        ],
        [
          "rm-state-multi-local:rm:animationDelay::hover",
          createStyleDecl({
            styleSourceId: "rm-state-multi-local",
            breakpointId: "rm",
            state: ":hover",
            property: "animationDelay",
            value: { type: "unit", unit: "ms", value: 120 },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["rm-state-multi-card"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    expect(getSheetCss("state-reduced-motion-styles")).toContain(
      "animation-name: none"
    );
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-delay: var(--rm-state-multi-local-\\:hover-animationDelay, 120ms)"
    );
    expect(getSheetCss("state-explicit-reduced-motion-styles")).not.toContain(
      "animation-name:"
    );

    const previewAnim = createStyleDecl({
      styleSourceId: "rm-state-multi-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-hover" },
    });
    const previewDuration = createStyleDecl({
      styleSourceId: "rm-state-multi-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 400 },
    });

    // Multi-declaration preview on pure reduced-motion breakpoint + :hover
    $ephemeralStyles.set([previewAnim, previewDuration]);

    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-name: var(--rm-state-multi-local-\\:hover-animationName"
    );
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration: var(--rm-state-multi-local-\\:hover-animationDuration"
    );
    expect(getSheetCss("state-reduced-motion-styles")).not.toContain(
      "animation-name: none"
    );
    expect(getComputedStyle(cardEl).animationName).toBe("gentle-hover");
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.4s");

    // Remove animationName while keeping animationDuration active in the preview
    $ephemeralStyles.set([previewDuration]);

    const rebuiltStateExplicitCss = getSheetCss(
      "state-explicit-reduced-motion-styles"
    );
    expect(rebuiltStateExplicitCss).not.toContain("animation-name:");
    expect(rebuiltStateExplicitCss).not.toContain("base-hover-spin");
    expect(rebuiltStateExplicitCss).toContain(
      "animation-duration: var(--rm-state-multi-local-\\:hover-animationDuration"
    );
    expect(rebuiltStateExplicitCss).toContain(
      "animation-delay: var(--rm-state-multi-local-\\:hover-animationDelay, 120ms)"
    );
    expect(getSheetCss("state-reduced-motion-styles")).toContain(
      "animation-name: none"
    );
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(previewAnim)
      )
    ).toBe("");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(previewDuration)
      )
    ).toBe("400ms");
    expect(getComputedStyle(cardEl).animationName).toBe("none");
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.4s");

    // Cancel remaining preview declaration
    $ephemeralStyles.set([]);
    const clearedStateExplicitCss = getSheetCss(
      "state-explicit-reduced-motion-styles"
    );
    expect(clearedStateExplicitCss).not.toContain("animation-duration:");
    expect(clearedStateExplicitCss).not.toContain("animation-name:");
    expect(clearedStateExplicitCss).toContain(
      "animation-delay: var(--rm-state-multi-local-\\:hover-animationDelay, 120ms)"
    );
  } finally {
    $ephemeralStyles.set([]);
    cardEl.remove();
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("canvas preserves published breakpoint cascade order when simulating a normal condition simplifies compound, boolean/negated, and mixed reduced-motion queries", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($selectedBreakpointId)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();

  const extractMarkers = (css: string) =>
    Array.from(
      css.matchAll(/--bp-marker: (?:var\([^,]+,\s*)?([a-z0-9-]+)/g)
    ).map((match) => match[1]);

  try {
    const breakpointList = [
      { id: "base", label: "Base" },
      { id: "dark", label: "Dark", condition: "prefers-color-scheme:dark" },
      {
        id: "portrait",
        label: "Portrait",
        condition: "orientation:portrait",
      },
      {
        id: "contrast",
        label: "Contrast",
        condition: "prefers-contrast:more",
      },
      {
        id: "not-reduce",
        label: "Not Reduce",
        condition: "not (prefers-reduced-motion: reduce)",
      },
      {
        id: "dark-and-not-reduce",
        label: "Dark & Not Reduce",
        condition:
          "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: reduce))",
      },
      {
        id: "reduce-or-light",
        label: "Reduce or Light",
        condition:
          "(prefers-reduced-motion: reduce), (prefers-color-scheme: light)",
      },
      {
        id: "bool-reduce-or-light",
        label: "Bool Reduce or Light",
        condition: "(prefers-reduced-motion), (prefers-color-scheme: light)",
      },
      {
        id: "not-no-pref-or-light",
        label: "Not NoPref or Light",
        condition:
          "not (prefers-reduced-motion: no-preference), (prefers-color-scheme: light)",
      },
      {
        id: "reduce-or-dark",
        label: "Reduce or Dark",
        condition:
          "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)",
      },
      {
        id: "compound-comma-list",
        label: "Compound Comma List",
        condition:
          "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px) and (prefers-color-scheme: light)",
      },
      {
        id: "plain-reduce",
        label: "Plain Reduce",
        condition: "prefers-reduced-motion:reduce",
      },
      {
        id: "bool-reduce",
        label: "Bool Reduce",
        condition: "(prefers-reduced-motion)",
      },
      {
        id: "not-no-pref",
        label: "Not NoPref",
        condition: "not (prefers-reduced-motion: no-preference)",
      },
      {
        id: "dark-and-reduce",
        label: "Dark & Reduce",
        condition:
          "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
      },
      {
        id: "reduce-and-dark",
        label: "Reduce & Dark",
        condition:
          "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)",
      },
      {
        id: "dark-and-bool-reduce",
        label: "Dark & Bool Reduce",
        condition: "(prefers-color-scheme: dark) and (prefers-reduced-motion)",
      },
      {
        id: "dark-and-not-no-pref",
        label: "Dark & Not NoPref",
        condition:
          "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: no-preference))",
      },
    ];

    const breakpointsMap = new Map(breakpointList.map((bp) => [bp.id, bp]));
    const instancesMap = new Map<string, Instance>([
      [
        "cascade-box",
        {
          type: "instance",
          id: "cascade-box",
          component: "Box",
          tag: "div",
          children: [],
        },
      ],
    ]);
    const styleSourcesMap = new Map([
      ["cascade-local", { type: "local" as const, id: "cascade-local" }],
    ]);
    const selectionsMap = new Map([
      ["cascade-box", { instanceId: "cascade-box", values: ["cascade-local"] }],
    ]);
    const stylesMap = new Map<string, StyleDecl>(
      breakpointList.map((bp) => [
        `cascade-local:${bp.id}:--bp-marker:`,
        createStyleDecl({
          styleSourceId: "cascade-local",
          breakpointId: bp.id,
          property: "--bp-marker",
          value: { type: "unparsed", value: bp.id },
        }),
      ])
    );

    const { cssText: publishedCss } = generateCss({
      assets: new Map(),
      instances: instancesMap,
      props: new Map(),
      breakpoints: breakpointsMap,
      styles: stylesMap,
      styleSources: styleSourcesMap,
      styleSourceSelections: selectionsMap,
      componentMetas: new Map(),
      assetBaseUrl: "/",
      atomic: false,
    });
    const publishedOrder = extractMarkers(publishedCss);

    $breakpoints.set(breakpointsMap);
    $instances.set(instancesMap);
    $styleSources.set(styleSourcesMap);
    $styleSourceSelections.set(selectionsMap);
    $styles.set(stylesMap);
    $selectedBreakpointId.set("dark");

    await flushAnimationFrames();

    const userCss = getSheetCss("user-styles");
    const userExplicitRmCss = getSheetCss(
      "user-explicit-reduced-motion-styles"
    );
    const simulatedOrder = [
      ...extractMarkers(userCss),
      ...extractMarkers(userExplicitRmCss),
    ];

    expect(simulatedOrder).toEqual(publishedOrder);

    // Explicitly verify pure reduced-motion compounds (including boolean and
    // negated reduce forms) remain after all plain unconditional reduce rules
    // within compareMedia order.
    const normalOrder = extractMarkers(userCss);
    for (const plainId of ["plain-reduce", "bool-reduce", "not-no-pref"]) {
      for (const compoundId of [
        "dark-and-reduce",
        "reduce-and-dark",
        "dark-and-bool-reduce",
        "dark-and-not-no-pref",
      ]) {
        expect(normalOrder.indexOf(compoundId)).toBeGreaterThan(
          normalOrder.indexOf(plainId)
        );
      }
    }

    // Explicitly verify mixed comma lists stay in userSheet in their original
    // rank-0 order relative to portrait, dark, contrast, and negated reduce.
    for (const mixedId of [
      "reduce-or-light",
      "bool-reduce-or-light",
      "not-no-pref-or-light",
      "reduce-or-dark",
      "compound-comma-list",
    ]) {
      expect(normalOrder.indexOf(mixedId)).toBeGreaterThan(0);
      expect(normalOrder.indexOf(mixedId)).toBeLessThan(
        normalOrder.indexOf("portrait")
      );
      expect(normalOrder.indexOf(mixedId)).toBeLessThan(
        normalOrder.indexOf("dark")
      );
    }
    expect(normalOrder.indexOf("dark-and-not-reduce")).toBeLessThan(
      normalOrder.indexOf("not-reduce")
    );
  } finally {
    unsubscribeStyles();
    restoreStores();
  }
});

test("subscribeStateStyles teardown clears and renders stateSheet and reduced-motion state sheets while a state remains selected", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "state-teardown-card");
  document.body.appendChild(cardEl);

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "state-teardown-card",
          {
            type: "instance",
            id: "state-teardown-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["state-teardown-local", { type: "local", id: "state-teardown-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "state-teardown-card",
          {
            instanceId: "state-teardown-card",
            values: ["state-teardown-local"],
          },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "state-teardown-local:base:color::hover",
          createStyleDecl({
            styleSourceId: "state-teardown-local",
            breakpointId: "base",
            state: ":hover",
            property: "color",
            value: { type: "keyword", value: "red" },
          }),
        ],
        [
          "state-teardown-local:base:animationName::hover",
          createStyleDecl({
            styleSourceId: "state-teardown-local",
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "hover-spin" },
          }),
        ],
        [
          "state-teardown-local:rm:animationDuration::hover",
          createStyleDecl({
            styleSourceId: "state-teardown-local",
            breakpointId: "rm",
            state: ":hover",
            property: "animationDuration",
            value: { type: "unit", unit: "ms", value: 500 },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["state-teardown-card"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    expect(getSheetCss("state-styles")).toContain(
      '[data-ws-id="state-teardown-card"]:is(*, :hover)'
    );
    expect(getSheetCss("state-styles")).toContain("color:");
    expect(getSheetCss("state-reduced-motion-styles")).toContain(
      "animation-name: none"
    );
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.5s");

    // Teardown while :hover state remains selected
    unsubscribeState();

    expect($selectedStyleState.get()).toBe(":hover");
    expect(getSheetCss("state-styles")).toBe("");
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toBe("");
    expect(getComputedStyle(cardEl).animationDuration).toBe("0s");
  } finally {
    cardEl.remove();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("subscribeEphemeralStyle and manageDesignModeStyles teardown clean up active ephemeral previews while $ephemeralStyles is non-empty without reintroducing state rules", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  // Ensure inert prevention window (100ms after initial timestamp) has elapsed
  vi.advanceTimersByTime(200);

  const styledEl = document.createElement("div");
  styledEl.setAttribute("data-ws-id", "ephemeral-teardown-styled");
  styledEl.setAttribute(selectorIdAttribute, "ephemeral-teardown-styled");
  const unstyledEl = document.createElement("div");
  unstyledEl.setAttribute("data-ws-id", "ephemeral-teardown-unstyled");
  unstyledEl.setAttribute(selectorIdAttribute, "ephemeral-teardown-unstyled");
  document.body.appendChild(styledEl);
  document.body.appendChild(unstyledEl);

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "ephemeral-teardown-styled",
          {
            type: "instance",
            id: "ephemeral-teardown-styled",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "ephemeral-teardown-unstyled",
          {
            type: "instance",
            id: "ephemeral-teardown-unstyled",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [
          "ephemeral-teardown-local",
          { type: "local", id: "ephemeral-teardown-local" },
        ],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "ephemeral-teardown-styled",
          {
            instanceId: "ephemeral-teardown-styled",
            values: ["ephemeral-teardown-local"],
          },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "ephemeral-teardown-local:base:color:",
          createStyleDecl({
            styleSourceId: "ephemeral-teardown-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
        [
          "ephemeral-teardown-local:base:backgroundColor::hover",
          createStyleDecl({
            styleSourceId: "ephemeral-teardown-local",
            breakpointId: "base",
            state: ":hover",
            property: "backgroundColor",
            value: { type: "keyword", value: "green" },
          }),
        ],
      ])
    );

    // 1. Full manageDesignModeStyles teardown while :hover is selected and $ephemeralStyles is non-empty
    const abortController = new AbortController();
    manageDesignModeStyles({ signal: abortController.signal });

    $allSelectedInstanceSelectors.set([["ephemeral-teardown-styled"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    const ephemeralUserDecl = createStyleDecl({
      styleSourceId: "ephemeral-teardown-local",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.4 },
    });
    const ephemeralImplicitMixinDecl = createStyleDecl({
      styleSourceId: "ephemeral-only-mixin",
      breakpointId: "base",
      property: "paddingTop",
      value: { type: "unit", unit: "px", value: 12 },
    });
    const ephemeralStateDecl = createStyleDecl({
      styleSourceId: "ephemeral-teardown-local",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dashed" },
    });
    const ephemeralExplicitRmStateDecl = createStyleDecl({
      styleSourceId: "ephemeral-teardown-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 200 },
    });

    $ephemeralStyles.set([
      ephemeralUserDecl,
      ephemeralImplicitMixinDecl,
      ephemeralStateDecl,
      ephemeralExplicitRmStateDecl,
    ]);

    expect(document.body.getAttribute("inert")).toBe("true");
    // Advance 500ms: setInert uses 1000ms auto-dispose so inert is still active
    vi.advanceTimersByTime(500);
    expect(document.body.getAttribute("inert")).toBe("true");

    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralUserDecl)
      )
    ).toBe("0.4");
    expect(
      styledEl.style.getPropertyValue(getEphemeralProperty(ephemeralUserDecl))
    ).toBe("0.4");
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-teardown-local--opacity"
    );
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-only-mixin--paddingTop"
    );
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );

    // Abort Design mode while $ephemeralStyles is still non-empty and :hover is still selected
    abortController.abort();

    expect($ephemeralStyles.get().length).toBe(4);
    // Teardown called canvasApi.resetInert() (300ms dispose instead of remaining 500ms from setInert)
    vi.advanceTimersByTime(350);
    expect(document.body.hasAttribute("inert")).toBe(false);
    for (const decl of [
      ephemeralUserDecl,
      ephemeralImplicitMixinDecl,
      ephemeralStateDecl,
      ephemeralExplicitRmStateDecl,
    ]) {
      const prop = getEphemeralProperty(decl);
      expect(document.documentElement.style.getPropertyValue(prop)).toBe("");
      expect(styledEl.style.getPropertyValue(prop)).toBe("");
    }
    expect(getSheetCss("user-styles")).not.toContain(
      "--ephemeral-teardown-local--opacity"
    );
    expect(getSheetCss("user-styles")).not.toContain("--ephemeral-only-mixin");
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="ephemeral-teardown-styled"] {\n    color: var(--ephemeral-teardown-local--color, blue)\n  }'
    );
    // Teardown order must NOT reintroduce state rules after subscribeStateStyles cleared them
    expect(getSheetCss("state-styles")).toBe("");
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toBe("");
    expect(getSheetCss("helpers")).toBe("");

    // 2. Standalone subscribeEphemeralStyle teardown on an unstyled element while subscribeStateStyles
    //    is active removes ephemeral-only mixin, inline vars, inert, and ephemeral state rules
    $ephemeralStyles.set([]);
    $allSelectedInstanceSelectors.set([["ephemeral-teardown-unstyled"]]);
    $selectedStyleState.set(":hover");
    const unsubscribeState2 = subscribeStateStyles();
    const unsubscribeEphemeralOnly = subscribeEphemeralStyle();
    const unstyledUserDecl = createStyleDecl({
      styleSourceId: "implicit-unstyled-teardown",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.3 },
    });
    const unstyledStateDecl = createStyleDecl({
      styleSourceId: "implicit-unstyled-teardown",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "solid" },
    });

    $ephemeralStyles.set([unstyledUserDecl, unstyledStateDecl]);
    expect(document.body.getAttribute("inert")).toBe("true");
    vi.advanceTimersByTime(500);
    expect(document.body.getAttribute("inert")).toBe("true");
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="ephemeral-teardown-unstyled"]'
    );
    expect(getSheetCss("state-styles")).toContain("outline-style:");

    // Unsubscribe ephemeral first (while state subscription is still active)
    unsubscribeEphemeralOnly();

    vi.advanceTimersByTime(350);
    expect(document.body.hasAttribute("inert")).toBe(false);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(unstyledUserDecl)
      )
    ).toBe("");
    expect(
      unstyledEl.style.getPropertyValue(getEphemeralProperty(unstyledUserDecl))
    ).toBe("");
    expect(getSheetCss("user-styles")).not.toContain(
      '[data-ws-id="ephemeral-teardown-unstyled"]'
    );
    expect(getSheetCss("state-styles")).not.toContain("outline-style:");
    unsubscribeState2();

    // 3. Even if unsubscribeStateStyles runs before unsubscribeEphemeralStyle,
    //    ephemeral teardown must NOT reintroduce persisted state rules
    $ephemeralStyles.set([]);
    $allSelectedInstanceSelectors.set([["ephemeral-teardown-styled"]]);
    $selectedStyleState.set(":hover");
    const unsubscribeState3 = subscribeStateStyles();
    const unsubscribeEphemeral3 = subscribeEphemeralStyle();
    $ephemeralStyles.set([ephemeralStateDecl]);
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-styles")).toContain("background-color:");

    unsubscribeState3();
    unsubscribeEphemeral3();
    expect(getSheetCss("state-styles")).toBe("");
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toBe("");
  } finally {
    $ephemeralStyles.set([]);
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.removeAttribute("inert");
    styledEl.remove();
    unstyledEl.remove();
    unsubscribeStyles();
    restoreStores();
  }
});

test("canvas handles ROOT_INSTANCE_ID and html tag reduced-motion suppression and explicit overrides", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();

  try {
    const htmlTagId = getTagStyleId("html");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [htmlTagId, { type: "tag", id: htmlTagId, tag: "html" }],
        ["root-local", { type: "local", id: "root-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ])
    );

    // Simulate reduced motion so browser computed styles evaluate active reduced-motion rules
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(undefined);

    // 1. Default suppression on html Tag (base + :hover + descendant) and :root
    $styles.set(
      new Map([
        [
          `${htmlTagId}:base:animationName:`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "html-spin" },
          }),
        ],
        [
          `${htmlTagId}:base:animationName::hover`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "html-hover-spin" },
          }),
        ],
        [
          `${htmlTagId}:base:animationName: body`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            state: " body",
            property: "animationName",
            value: { type: "unparsed", value: "body-spin" },
          }),
        ],
        [
          "root-local:base:animationName:",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "root-spin" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "html {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "html:hover {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      ":where(html) body {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("user-reduced-motion-styles")).toContain(
      ":root {\n    animation-name: none\n  }"
    );
    expect(getComputedStyle(document.documentElement).animationName).toBe(
      "none"
    );

    // State preview on ROOT_INSTANCE_ID (:hover) suppresses html:hover in tagStateReducedMotionSheet
    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    expect(getSheetCss("tag-state-styles")).toContain(
      ":where(:root):is(html, html:hover)"
    );
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ":where(:root):is(html, html:hover) {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getComputedStyle(document.documentElement).animationName).toBe(
      "none"
    );

    // 2. Explicit reduced-motion override on :root keeps the chosen animation active
    $selectedStyleState.set(undefined);
    $styles.set(
      new Map([
        [
          "root-local:base:animationName:",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "root-spin" },
          }),
        ],
        [
          "root-local:rm:animationName:",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "rm",
            property: "animationName",
            value: { type: "unparsed", value: "root-gentle" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(":root");
    expect(getComputedStyle(document.documentElement).animationName).toBe(
      "root-gentle"
    );
  } finally {
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("Design-mode ephemeral teardown immediately reverts all long-lived subscribeStyles sheets to persisted-only output while subscribeStyles remains mounted", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "long-lived-card");
  cardEl.setAttribute(selectorIdAttribute, "long-lived-card");
  document.body.appendChild(cardEl);

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [{ type: "id", value: "long-lived-card" }],
          },
        ],
        [
          "long-lived-card",
          {
            type: "instance",
            id: "long-lived-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["root-local", { type: "local", id: "root-local" }],
        ["card-local", { type: "local", id: "card-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        [
          "long-lived-card",
          { instanceId: "long-lived-card", values: ["card-local"] },
        ],
      ])
    );
    const persistedBaseKf: StyleDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes persisted-spin",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
          },
        ],
      },
    });
    const persistedRmKf: StyleDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "rm",
      property: "@keyframes persisted-rm-fade",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.8 } },
          },
        ],
      },
    });
    $styles.set(
      new Map([
        ["root-local:base:@keyframes persisted-spin:", persistedBaseKf],
        ["root-local:rm:@keyframes persisted-rm-fade:", persistedRmKf],
        [
          `${divTagId}:base:borderTopStyle:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            property: "borderTopStyle",
            value: { type: "keyword", value: "solid" },
          }),
        ],
        [
          `${divTagId}:rm:animationDuration:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "rm",
            property: "animationDuration",
            value: { type: "unit", unit: "ms", value: 400 },
          }),
        ],
        [
          "card-local:base:animationName:",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "persisted-card-spin" },
          }),
        ],
        [
          "card-local:rm:animationDuration:",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "rm",
            property: "animationDuration",
            value: { type: "unit", unit: "ms", value: 800 },
          }),
        ],
      ])
    );

    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(undefined);
    $allSelectedInstanceSelectors.set([["long-lived-card"]]);

    await flushAnimationFrames();

    const persistedSnapshots = {
      userStyles: getSheetCss("user-styles"),
      userReducedMotion: getSheetCss("user-reduced-motion-styles"),
      userExplicitReducedMotion: getSheetCss(
        "user-explicit-reduced-motion-styles"
      ),
      tagStyles: getSheetCss("tag-style-styles"),
      tagReducedMotion: getSheetCss("tag-reduced-motion-styles"),
      tagExplicitReducedMotion: getSheetCss(
        "tag-explicit-reduced-motion-styles"
      ),
    };

    expect(persistedSnapshots.userStyles).toContain(
      "@keyframes persisted-spin"
    );
    expect(persistedSnapshots.userStyles).toContain("opacity: 0.9");
    expect(persistedSnapshots.userReducedMotion).toContain(
      '[data-ws-id="long-lived-card"] {\n    animation-name: none\n  }'
    );
    expect(persistedSnapshots.userExplicitReducedMotion).toContain(
      "@keyframes persisted-rm-fade"
    );
    expect(persistedSnapshots.userExplicitReducedMotion).toContain(
      "animation-duration: var(--card-local--animationDuration, 800ms)"
    );
    expect(persistedSnapshots.tagStyles).toContain("border-top-style: solid");
    expect(persistedSnapshots.tagReducedMotion).toBe("");
    expect(persistedSnapshots.tagExplicitReducedMotion).toContain(
      "animation-duration: 400ms"
    );
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.8s");

    // Mount Design mode and populate ephemeral effects across every long-lived sheet
    const abortController = new AbortController();
    manageDesignModeStyles({ signal: abortController.signal });

    const ephemeralBaseKf: StyleDecl = {
      ...persistedBaseKf,
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.15 } },
          },
        ],
      },
    };
    const ephemeralRmKf: StyleDecl = {
      ...persistedRmKf,
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
          },
        ],
      },
    };
    const ephemeralExplicitRmDuration = createStyleDecl({
      styleSourceId: "card-local",
      breakpointId: "rm",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 300 },
    });
    const ephemeralExplicitRmImplicitMixin = createStyleDecl({
      styleSourceId: "ephemeral-implicit-rm",
      breakpointId: "rm",
      property: "animationDelay",
      value: { type: "unit", unit: "ms", value: 150 },
    });
    const ephemeralTagBase = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "borderTopStyle",
      value: { type: "keyword", value: "dashed" },
    });
    const ephemeralTagRm = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "rm",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 250 },
    });
    const ephemeralTagAnim = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "ephemeral-tag-spin" },
    });
    const ephemeralUserExplicitRmAnim = createStyleDecl({
      styleSourceId: "card-local",
      breakpointId: "rm",
      property: "animationName",
      value: { type: "unparsed", value: "ephemeral-gentle" },
    });

    $ephemeralStyles.set([
      ephemeralBaseKf,
      ephemeralRmKf,
      ephemeralExplicitRmDuration,
      ephemeralExplicitRmImplicitMixin,
      ephemeralTagBase,
      ephemeralTagRm,
      ephemeralTagAnim,
      ephemeralUserExplicitRmAnim,
    ]);

    expect(getSheetCss("user-styles")).toContain("opacity: 0.15");
    expect(getSheetCss("user-styles")).not.toContain("opacity: 0.9");
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "opacity: 0.25"
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-duration: var(--card-local--animationDuration, 300ms)"
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-delay: var(--ephemeral-implicit-rm--animationDelay, 150ms)"
    );
    expect(getSheetCss("tag-style-styles")).toContain(
      "border-top-style: dashed"
    );
    expect(getSheetCss("tag-explicit-reduced-motion-styles")).toContain(
      "animation-duration: 250ms"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "animation-name: none"
    );
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="long-lived-card"]'
    );
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralExplicitRmDuration)
      )
    ).toBe("300ms");
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.3s");
    expect(getComputedStyle(cardEl).animationDelay).toBe("0.15s");

    // End Design mode while subscribeStyles() stays mounted and $ephemeralStyles remains non-empty
    abortController.abort();

    // Immediately (without waiting for RAF) every long-lived sheet reverts to persisted-only output
    expect($ephemeralStyles.get().length).toBe(8);
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralExplicitRmDuration)
      )
    ).toBe("");
    expect(
      cardEl.style.getPropertyValue(
        getEphemeralProperty(ephemeralExplicitRmDuration)
      )
    ).toBe("");
    expect(getSheetCss("user-styles")).toBe(persistedSnapshots.userStyles);
    expect(getSheetCss("user-reduced-motion-styles")).toBe(
      persistedSnapshots.userReducedMotion
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toBe(
      persistedSnapshots.userExplicitReducedMotion
    );
    expect(getSheetCss("tag-style-styles")).toBe(persistedSnapshots.tagStyles);
    expect(getSheetCss("tag-reduced-motion-styles")).toBe(
      persistedSnapshots.tagReducedMotion
    );
    expect(getSheetCss("tag-explicit-reduced-motion-styles")).toBe(
      persistedSnapshots.tagExplicitReducedMotion
    );
    expect(getComputedStyle(cardEl).animationDuration).toBe("0.8s");
    expect(getComputedStyle(cardEl).animationDelay).toBe("0s");

    // Subsequent $ephemeralStyles updates while Design mode is unmounted must stay ignored
    $ephemeralStyles.set([ephemeralBaseKf, ephemeralTagBase]);
    expect(getSheetCss("user-styles")).toBe(persistedSnapshots.userStyles);
    expect(getSheetCss("tag-style-styles")).toBe(persistedSnapshots.tagStyles);

    // Keyframes-and-explicit-rm ephemeral teardown
    $ephemeralStyles.set([]);
    const unsubscribeEphemeralOnly = subscribeEphemeralStyle();
    $ephemeralStyles.set([
      ephemeralBaseKf,
      ephemeralRmKf,
      ephemeralUserExplicitRmAnim,
    ]);
    expect(getSheetCss("user-styles")).toContain("opacity: 0.15");
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "opacity: 0.25"
    );
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="long-lived-card"]'
    );

    unsubscribeEphemeralOnly();

    expect(getSheetCss("user-styles")).toBe(persistedSnapshots.userStyles);
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toBe(
      persistedSnapshots.userExplicitReducedMotion
    );
    expect(getSheetCss("user-reduced-motion-styles")).toBe(
      persistedSnapshots.userReducedMotion
    );
  } finally {
    $ephemeralStyles.set([]);
    cardEl.remove();
    unsubscribeStyles();
    restoreStores();
  }
});

test("renderStateReducedMotionStyles does not let Tag descendant suppression override an explicit reduced-motion instance or root animation on the same descendant state", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "descendant-optout-card");
  const spanEl = document.createElement("span");
  cardEl.appendChild(spanEl);
  document.body.appendChild(cardEl);

  try {
    const divTagId = getTagStyleId("div");
    const htmlTagId = getTagStyleId("html");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [{ type: "id", value: "descendant-optout-card" }],
          },
        ],
        [
          "descendant-optout-card",
          {
            type: "instance",
            id: "descendant-optout-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        [htmlTagId, { type: "tag", id: htmlTagId, tag: "html" }],
        ["card-local", { type: "local", id: "card-local" }],
        ["root-local", { type: "local", id: "root-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        [
          "descendant-optout-card",
          { instanceId: "descendant-optout-card", values: ["card-local"] },
        ],
      ])
    );

    $selectedBreakpointId.set("rm");

    // 1. Normal element: Tag div animates " span", while card-local defines an
    //    explicit reduced-motion animation on " span".
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName: span`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "tag-span-spin" },
          }),
        ],
        [
          "card-local:base:animationName: span",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "base",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "local-span-spin" },
          }),
        ],
        [
          "card-local:rm:animationName: span",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "rm",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "local-span-gentle" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["descendant-optout-card"]]);
    $selectedStyleState.set(" span");

    await flushAnimationFrames();

    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ':where([data-ws-id="descendant-optout-card"]):where(div) span {\n    animation-name: none\n  }'
    );
    expect(getComputedStyle(spanEl).animationName).toBe("local-span-gentle");

    // When card-local has NO explicit reduced-motion animation on " span",
    // Tag div's descendant animation is suppressed in state preview.
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName: span`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "tag-span-spin" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ':where([data-ws-id="descendant-optout-card"]):where(div) span {\n    animation-name: none\n  }'
    );
    expect(getComputedStyle(spanEl).animationName).toBe("none");

    // 2. :root / html: Tag html animates " body", while root-local defines an
    //    explicit reduced-motion animation on " body".
    $styles.set(
      new Map([
        [
          `${htmlTagId}:base:animationName: body`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            state: " body",
            property: "animationName",
            value: { type: "unparsed", value: "html-body-spin" },
          }),
        ],
        [
          "root-local:base:animationName: body",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            state: " body",
            property: "animationName",
            value: { type: "unparsed", value: "root-body-spin" },
          }),
        ],
        [
          "root-local:rm:animationName: body",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "rm",
            state: " body",
            property: "animationName",
            value: { type: "unparsed", value: "root-body-gentle" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);
    $selectedStyleState.set(" body");

    await flushAnimationFrames();

    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ":where(:root):where(html) body {\n    animation-name: none\n  }"
    );
    expect(getComputedStyle(document.body).animationName).toBe(
      "root-body-gentle"
    );

    // When root-local has NO explicit reduced-motion animation on " body",
    // html Tag's descendant animation is suppressed in state preview.
    $styles.set(
      new Map([
        [
          `${htmlTagId}:base:animationName: body`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            state: " body",
            property: "animationName",
            value: { type: "unparsed", value: "html-body-spin" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ":where(:root):where(html) body {\n    animation-name: none\n  }"
    );
    expect(getComputedStyle(document.body).animationName).toBe("none");
  } finally {
    cardEl.remove();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test.each([
  {
    state: '[data-state="closed"]::before',
    pseudoElement: "::before",
    expectedInstanceSelector:
      '[data-ws-id="compound-pseudo-box"]:is(*, [data-state="closed"])::before',
    expectedTagSelector:
      ':where([data-ws-id="compound-pseudo-box"]):is(div, div[data-state="closed"])::before',
  },
  {
    state: ":hover::after",
    pseudoElement: "::after",
    expectedInstanceSelector:
      '[data-ws-id="compound-pseudo-box"]:is(*, :hover)::after',
    expectedTagSelector:
      ':where([data-ws-id="compound-pseudo-box"]):is(div, div:hover)::after',
  },
])(
  "compound pseudo-element state preview emits pseudo-element outside :is(...) for instance/tag normal, reduced-motion, and ephemeral previews: $state",
  async ({
    state,
    pseudoElement,
    expectedInstanceSelector,
    expectedTagSelector,
  }) => {
    const restoreStores = createStoreRestorer(
      saveStore($ephemeralStyles),
      saveStore($breakpoints),
      saveStore($instances),
      saveStore($styleSources),
      saveStore($styleSourceSelections),
      saveStore($styles),
      saveStore($allSelectedInstanceSelectors),
      saveStore($selectedBreakpointId),
      saveStore($selectedStyleState)
    );

    mountStyles();
    const unsubscribeStyles = subscribeStyles();
    const unsubscribeState = subscribeStateStyles();
    const unsubscribeEphemeral = subscribeEphemeralStyle();

    const boxEl = document.createElement("div");
    boxEl.setAttribute("data-ws-id", "compound-pseudo-box");
    boxEl.setAttribute(selectorIdAttribute, "compound-pseudo-box");
    document.body.appendChild(boxEl);

    try {
      const divTagId = getTagStyleId("div");

      // Unit check on renderStateStyles for both Tag and instance selectors
      const unitSheet = createTestSheet();
      renderStateStyles({
        instanceStyles: {
          instanceId: "compound-pseudo-box",
          selectedState: state,
          breakpoints: [{ id: "base", label: "Base" }],
          styles: [
            createStyleDecl({
              styleSourceId: divTagId,
              state,
              property: "content",
              value: { type: "keyword", value: '""' },
            }),
            createStyleDecl({
              styleSourceId: "compound-local",
              state,
              property: "color",
              value: { type: "keyword", value: "red" },
            }),
          ],
        },
        sheet: unitSheet,
        transformValue: mockTransformValue,
        toStyleValue: mockToStyleValue,
      });
      expect(unitSheet.cssText).toContain(expectedTagSelector);
      expect(unitSheet.cssText).toContain(expectedInstanceSelector);
      expect(unitSheet.cssText).not.toContain(`${pseudoElement})`);

      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          [
            "rm",
            {
              id: "rm",
              label: "Reduced Motion",
              condition: "(prefers-reduced-motion: reduce)",
            },
          ],
        ])
      );
      $instances.set(
        new Map([
          [
            "compound-pseudo-box",
            {
              type: "instance",
              id: "compound-pseudo-box",
              component: "Box",
              tag: "div",
              children: [],
            },
          ],
        ])
      );
      $styleSources.set(
        new Map([
          [divTagId, { type: "tag", id: divTagId, tag: "div" }],
          ["compound-local", { type: "local", id: "compound-local" }],
        ])
      );
      $styleSourceSelections.set(
        new Map([
          [
            "compound-pseudo-box",
            { instanceId: "compound-pseudo-box", values: ["compound-local"] },
          ],
        ])
      );
      $styles.set(
        new Map([
          [
            `${divTagId}:base:content:${state}`,
            createStyleDecl({
              styleSourceId: divTagId,
              breakpointId: "base",
              state,
              property: "content",
              value: { type: "keyword", value: '""' },
            }),
          ],
          [
            `${divTagId}:base:animationName:${state}`,
            createStyleDecl({
              styleSourceId: divTagId,
              breakpointId: "base",
              state,
              property: "animationName",
              value: { type: "unparsed", value: "tag-pseudo-spin" },
            }),
          ],
          [
            `compound-local:base:animationName:${state}`,
            createStyleDecl({
              styleSourceId: "compound-local",
              breakpointId: "base",
              state,
              property: "animationName",
              value: { type: "unparsed", value: "local-pseudo-spin" },
            }),
          ],
          [
            `compound-local:base:color:${state}`,
            createStyleDecl({
              styleSourceId: "compound-local",
              breakpointId: "base",
              state,
              property: "color",
              value: { type: "keyword", value: "rgb(255, 0, 0)" },
            }),
          ],
          [
            `compound-local:rm:animationDuration:${state}`,
            createStyleDecl({
              styleSourceId: "compound-local",
              breakpointId: "rm",
              state,
              property: "animationDuration",
              value: { type: "unit", unit: "ms", value: 600 },
            }),
          ],
        ])
      );

      $allSelectedInstanceSelectors.set([["compound-pseudo-box"]]);
      $selectedBreakpointId.set("base");
      $selectedStyleState.set(state);

      await flushAnimationFrames();

      // Normal state preview targets the pseudo-element, not the host element
      expect(getSheetCss("tag-state-styles")).toContain(expectedTagSelector);
      expect(getSheetCss("tag-state-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getSheetCss("state-styles")).toContain(expectedInstanceSelector);
      expect(getSheetCss("state-styles")).not.toContain(`${pseudoElement})`);
      expect(getComputedStyle(boxEl, pseudoElement).color).toBe(
        "rgb(255, 0, 0)"
      );
      expect(getComputedStyle(boxEl).color).not.toBe("rgb(255, 0, 0)");
      expect(getComputedStyle(boxEl, pseudoElement).animationName).toBe(
        "local-pseudo-spin"
      );

      // Automatic & explicit reduced-motion state previews emit pseudo-element outside :is(...)
      $selectedBreakpointId.set("rm");
      await flushAnimationFrames();

      expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
        expectedTagSelector
      );
      expect(getSheetCss("tag-state-reduced-motion-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getSheetCss("state-reduced-motion-styles")).toContain(
        expectedInstanceSelector
      );
      expect(getSheetCss("state-reduced-motion-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
        expectedInstanceSelector
      );
      expect(getSheetCss("state-explicit-reduced-motion-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getComputedStyle(boxEl, pseudoElement).animationName).toBe("none");
      expect(getComputedStyle(boxEl, pseudoElement).animationDuration).toBe(
        "0.6s"
      );
      expect(getComputedStyle(boxEl).animationDuration).toBe("0s");

      // Ephemeral preview (both normal and explicit RM, for both Tag and instance)
      const ephemeralTagBase = createStyleDecl({
        styleSourceId: divTagId,
        breakpointId: "base",
        state,
        property: "letterSpacing",
        value: { type: "unit", unit: "px", value: 3 },
      });
      const ephemeralLocalRm = createStyleDecl({
        styleSourceId: "compound-local",
        breakpointId: "rm",
        state,
        property: "animationDuration",
        value: { type: "unit", unit: "ms", value: 250 },
      });
      $ephemeralStyles.set([ephemeralTagBase, ephemeralLocalRm]);

      expect(getSheetCss("tag-state-styles")).toContain(expectedTagSelector);
      expect(getSheetCss("tag-state-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
        expectedInstanceSelector
      );
      expect(getSheetCss("state-explicit-reduced-motion-styles")).not.toContain(
        `${pseudoElement})`
      );
      expect(getComputedStyle(boxEl, pseudoElement).letterSpacing).toBe("3px");
      expect(getComputedStyle(boxEl, pseudoElement).animationDuration).toBe(
        "0.25s"
      );
      expect(getComputedStyle(boxEl).animationDuration).toBe("0s");
    } finally {
      $ephemeralStyles.set([]);
      boxEl.remove();
      unsubscribeEphemeral();
      unsubscribeState();
      unsubscribeStyles();
      restoreStores();
    }
  }
);

test("descendant state previews preserve Tag-before-instance cascade order for explicit Tag reduced motion and responsive reduced-motion overrides matching published CSS", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "cascade-desc-card");
  cardEl.setAttribute(selectorIdAttribute, "cascade-desc-card");
  const spanEl = document.createElement("span");
  cardEl.appendChild(spanEl);
  document.body.appendChild(cardEl);

  try {
    // 1. Verify full DOM mount sequence places all Tag & Tag-state sheets before user & instance-state sheets
    const styleNames = Array.from(
      document.querySelectorAll("style[data-webstudio]")
    ).map((el) => el.getAttribute("data-webstudio"));
    const expectedOrder = [
      "tag-style-styles",
      "tag-state-styles",
      "tag-reduced-motion-styles",
      "tag-state-reduced-motion-styles",
      "tag-explicit-reduced-motion-styles",
      "tag-state-explicit-reduced-motion-styles",
      "user-styles",
      "state-styles",
      "user-reduced-motion-styles",
      "state-reduced-motion-styles",
      "user-explicit-reduced-motion-styles",
      "state-explicit-reduced-motion-styles",
    ];
    for (let i = 1; i < expectedOrder.length; i += 1) {
      expect(styleNames.indexOf(expectedOrder[i])).toBeGreaterThan(
        styleNames.indexOf(expectedOrder[i - 1])
      );
    }

    const divTagId = getTagStyleId("div");
    const htmlTagId = getTagStyleId("html");
    const breakpoints = new Map([
      ["base", { id: "base", label: "Base" }],
      [
        "narrow-rm",
        {
          id: "narrow-rm",
          label: "Narrow Reduced",
          condition: "(max-width: 100px) and (prefers-reduced-motion: reduce)",
        },
      ],
      [
        "wide-rm",
        {
          id: "wide-rm",
          label: "Wide Reduced",
          condition: "(min-width: 100px) and (prefers-reduced-motion: reduce)",
        },
      ],
      [
        "rm",
        {
          id: "rm",
          label: "Reduced Motion",
          condition: "(prefers-reduced-motion: reduce)",
        },
      ],
    ]);
    const instances = new Map<string, Instance>([
      [
        ROOT_INSTANCE_ID,
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: rootComponent,
          children: [{ type: "id", value: "cascade-desc-card" }],
        },
      ],
      [
        "cascade-desc-card",
        {
          type: "instance",
          id: "cascade-desc-card",
          component: "Box",
          tag: "div",
          children: [],
        },
      ],
    ]);
    const styleSources = new Map([
      [divTagId, { type: "tag" as const, id: divTagId, tag: "div" }],
      [htmlTagId, { type: "tag" as const, id: htmlTagId, tag: "html" }],
      ["card-local", { type: "local" as const, id: "card-local" }],
      ["root-local", { type: "local" as const, id: "root-local" }],
    ]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      [
        "cascade-desc-card",
        { instanceId: "cascade-desc-card", values: ["card-local"] },
      ],
    ]);
    $breakpoints.set(breakpoints);
    $instances.set(instances);
    $styleSources.set(styleSources);
    $styleSourceSelections.set(styleSourceSelections);
    $selectedBreakpointId.set("rm");

    // 2. Explicit Tag reduced-motion rules on " span" cannot override instance base " span"
    //    declarations (persisted or ephemeral)
    const explicitTagVsInstanceStyles = new Map<string, StyleDecl>([
      [
        `${divTagId}:rm:animationDuration: span`,
        createStyleDecl({
          styleSourceId: divTagId,
          breakpointId: "rm",
          state: " span",
          property: "animationDuration",
          value: { type: "unit", unit: "ms", value: 900 },
        }),
      ],
      [
        "card-local:base:animationDuration: span",
        createStyleDecl({
          styleSourceId: "card-local",
          breakpointId: "base",
          state: " span",
          property: "animationDuration",
          value: { type: "unit", unit: "ms", value: 300 },
        }),
      ],
    ]);
    $styles.set(explicitTagVsInstanceStyles);
    $allSelectedInstanceSelectors.set([["cascade-desc-card"]]);
    $selectedStyleState.set(" span");

    await flushAnimationFrames();

    expect(getSheetCss("tag-state-explicit-reduced-motion-styles")).toContain(
      ':where([data-ws-id="cascade-desc-card"]):where(div) span'
    );
    expect(getSheetCss("state-styles")).toContain(
      ':where([data-ws-id="cascade-desc-card"]) span'
    );
    expect(getComputedStyle(spanEl).animationDuration).toBe("0.3s");

    // Ephemeral Tag explicit RM edit on " span" must also stay below instance base " span"
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: divTagId,
        breakpointId: "rm",
        state: " span",
        property: "animationDuration",
        value: { type: "unit", unit: "ms", value: 700 },
      }),
    ]);
    expect(getComputedStyle(spanEl).animationDuration).toBe("0.3s");
    $ephemeralStyles.set([]);

    // Verify published CSS agrees: tag explicit RM precedes user rules
    const publishedExplicit = generateCss({
      assets: new Map(),
      instances,
      props: new Map(),
      breakpoints,
      styles: explicitTagVsInstanceStyles,
      styleSources,
      styleSourceSelections,
      componentMetas: new Map([
        [rootComponent, { type: "container", label: "Root" }],
        ["Box", { type: "container", label: "Box", tag: "div" }],
      ]),
      assetBaseUrl: "/",
      atomic: false,
    });
    expect(publishedExplicit.cssText.indexOf("900ms")).toBeLessThan(
      publishedExplicit.cssText.indexOf("300ms")
    );

    // 3. Explicit Tag reduced-motion rules on " span" cannot override ancestor :root base " span"
    //    even while child div is selected with state " span"
    $styles.set(
      new Map([
        [
          `${divTagId}:rm:color: span`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "rm",
            state: " span",
            property: "color",
            value: { type: "keyword", value: "rgb(255, 0, 0)" },
          }),
        ],
        [
          "root-local:base:color: span",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            state: " span",
            property: "color",
            value: { type: "keyword", value: "rgb(0, 0, 255)" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getComputedStyle(spanEl).color).toBe("rgb(0, 0, 255)");

    // 4. Explicit html Tag reduced-motion rules on " body" cannot override :root base " body"
    $styles.set(
      new Map([
        [
          `${htmlTagId}:rm:letterSpacing: body`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "rm",
            state: " body",
            property: "letterSpacing",
            value: { type: "unit", unit: "px", value: 9 },
          }),
        ],
        [
          "root-local:base:letterSpacing: body",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            state: " body",
            property: "letterSpacing",
            value: { type: "unit", unit: "px", value: 3 },
          }),
        ],
      ])
    );
    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);
    $selectedStyleState.set(" body");

    await flushAnimationFrames();

    expect(getComputedStyle(document.body).letterSpacing).toBe("3px");

    // 5. Conditional responsive reduced-motion state animation on an instance must NOT cancel
    //    Tag suppression at non-matching widths, while still applying at matching widths (matching published CSS)
    const responsiveRmStyles = new Map<string, StyleDecl>([
      [
        `${divTagId}:base:animationName: span`,
        createStyleDecl({
          styleSourceId: divTagId,
          breakpointId: "base",
          state: " span",
          property: "animationName",
          value: { type: "unparsed", value: "tag-span-spin" },
        }),
      ],
      [
        "card-local:narrow-rm:animationName: span",
        createStyleDecl({
          styleSourceId: "card-local",
          breakpointId: "narrow-rm",
          state: " span",
          property: "animationName",
          value: { type: "unparsed", value: "narrow-span-spin" },
        }),
      ],
    ]);
    $styles.set(responsiveRmStyles);
    $allSelectedInstanceSelectors.set([["cascade-desc-card"]]);
    $selectedStyleState.set(" span");

    await flushAnimationFrames();

    // Viewport width > 100px: narrow-rm (max-width: 100px) does NOT match, so Tag suppression wins
    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ':where([data-ws-id="cascade-desc-card"]):where(div) span {\n    animation-name: none\n  }'
    );
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getComputedStyle(spanEl).animationName).toBe("none");

    // Compare against published CSS evaluated in the same browser viewport under simulated RM
    const publishedResponsive = generateCss({
      assets: new Map(),
      instances,
      props: new Map(),
      breakpoints,
      styles: responsiveRmStyles,
      styleSources,
      styleSourceSelections,
      componentMetas: new Map([
        [rootComponent, { type: "container", label: "Root" }],
        ["Box", { type: "container", label: "Box", tag: "div" }],
      ]),
      assetBaseUrl: "/",
      atomic: false,
    });
    expect(publishedResponsive.cssText).toContain(
      ":where(div) span {\n    animation-name: none\n  }"
    );
    expect(
      publishedResponsive.cssText.indexOf("animation-name: none")
    ).toBeLessThan(publishedResponsive.cssText.indexOf("narrow-span-spin"));

    // At a matching conditional reduced-motion breakpoint (min-width: 100px), instance override wins
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName: span`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "tag-span-spin" },
          }),
        ],
        [
          "card-local:wide-rm:animationName: span",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "wide-rm",
            state: " span",
            property: "animationName",
            value: { type: "unparsed", value: "wide-span-spin" },
          }),
        ],
      ])
    );

    await flushAnimationFrames();

    expect(getComputedStyle(spanEl).animationName).toBe("wide-span-spin");
  } finally {
    $ephemeralStyles.set([]);
    cardEl.remove();
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("subscribeStyles teardown clears all sheets including tagStyleSheet and userSheet, guards idempotently against parent-before-child unmount, and preserves remount/persisted isolation", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "teardown-all-card");
  cardEl.setAttribute(selectorIdAttribute, "teardown-all-card");
  document.body.appendChild(cardEl);

  const ownedSheetNames = [
    "tag-style-styles",
    "tag-reduced-motion-styles",
    "tag-explicit-reduced-motion-styles",
    "user-styles",
    "user-reduced-motion-styles",
    "user-explicit-reduced-motion-styles",
  ];
  const stateSheetNames = [
    "tag-state-styles",
    "tag-state-reduced-motion-styles",
    "tag-state-explicit-reduced-motion-styles",
    "state-styles",
    "state-reduced-motion-styles",
    "state-explicit-reduced-motion-styles",
  ];

  let unsubscribeStyles1: (() => void) | undefined;
  let unsubscribeStyles2: (() => void) | undefined;
  let unsubscribeRemount: (() => void) | undefined;
  let abortController: AbortController | undefined;

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [{ type: "id", value: "teardown-all-card" }],
          },
        ],
        [
          "teardown-all-card",
          {
            type: "instance",
            id: "teardown-all-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["root-local", { type: "local", id: "root-local" }],
        ["card-local", { type: "local", id: "card-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        [
          "teardown-all-card",
          { instanceId: "teardown-all-card", values: ["card-local"] },
        ],
      ])
    );
    const persistedBaseKf: StyleDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes persisted-teardown-spin",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
          },
        ],
      },
    });
    const persistedRmKf: StyleDecl = createStyleDecl({
      styleSourceId: "root-local",
      breakpointId: "rm",
      property: "@keyframes persisted-teardown-rm",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.85 } },
          },
        ],
      },
    });
    $styles.set(
      new Map([
        [
          "root-local:base:@keyframes persisted-teardown-spin:",
          persistedBaseKf,
        ],
        ["root-local:rm:@keyframes persisted-teardown-rm:", persistedRmKf],
        [
          "card-local:base:color:",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "rgb(0, 128, 0)" },
          }),
        ],
        [
          "card-local:base:animationName:",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "persisted-teardown-spin" },
          }),
        ],
        [
          "card-local:rm:animationDuration:",
          createStyleDecl({
            styleSourceId: "card-local",
            breakpointId: "rm",
            property: "animationDuration",
            value: { type: "unit", unit: "ms", value: 800 },
          }),
        ],
        [
          `${divTagId}:base:borderTopStyle:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            property: "borderTopStyle",
            value: { type: "keyword", value: "solid" },
          }),
        ],
        [
          `${divTagId}:rm:outlineStyle:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "rm",
            property: "outlineStyle",
            value: { type: "keyword", value: "dotted" },
          }),
        ],
      ])
    );

    // Mount two overlapping subscribeStyles subscriptions to verify refcount + idempotency
    unsubscribeStyles1 = subscribeStyles();
    unsubscribeStyles2 = subscribeStyles();
    abortController = new AbortController();
    manageDesignModeStyles({ signal: abortController.signal });

    $allSelectedInstanceSelectors.set([["teardown-all-card"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    await flushAnimationFrames();

    const ephemeralTagBase = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "borderTopStyle",
      value: { type: "keyword", value: "dashed" },
    });
    const ephemeralTagHover = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      state: ":hover",
      property: "borderBottomStyle",
      value: { type: "keyword", value: "groove" },
    });
    const ephemeralUserColor = createStyleDecl({
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "rgb(255, 0, 0)" },
    });
    const ephemeralUserOnlyMixin = createStyleDecl({
      styleSourceId: "ephemeral-only-source",
      breakpointId: "base",
      property: "paddingTop",
      value: { type: "unit", unit: "px", value: 14 },
    });
    const ephemeralBaseKf: StyleDecl = {
      ...persistedBaseKf,
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.15 } },
          },
        ],
      },
    };
    const ephemeralExplicitRmAnim = createStyleDecl({
      styleSourceId: "card-local",
      breakpointId: "rm",
      property: "animationName",
      value: { type: "unparsed", value: "ephemeral-gentle" },
    });

    $ephemeralStyles.set([
      ephemeralTagBase,
      ephemeralTagHover,
      ephemeralUserColor,
      ephemeralUserOnlyMixin,
      ephemeralBaseKf,
      ephemeralExplicitRmAnim,
    ]);

    expect(getSheetCss("tag-style-styles")).toContain(
      "border-top-style: dashed"
    );
    expect(getSheetCss("user-styles")).toContain("opacity: 0.15");
    expect(getSheetCss("user-styles")).toContain("--ephemeral-only-source");
    expect(getSheetCss("tag-state-styles")).toContain("border-bottom-style:");
    expect(getSheetCss("user-reduced-motion-styles")).not.toContain(
      '[data-ws-id="teardown-all-card"]'
    );

    // Ending first subscription (even twice) must NOT clear sheets while second is active
    unsubscribeStyles1();
    unsubscribeStyles1();
    expect(getSheetCss("user-styles")).not.toBe("");
    expect(getSheetCss("tag-style-styles")).not.toBe("");

    // Simulate parent-before-child unmount: end last subscribeStyles BEFORE Design mode teardown
    unsubscribeStyles2();
    unsubscribeStyles2();

    for (const name of ownedSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }

    // Now child Design mode tears down while $ephemeralStyles is STILL non-empty:
    // ephemeral cleanup must NOT repopulate userSheet or any subscribeStyles sheet!
    abortController.abort();
    abortController = undefined;

    expect($ephemeralStyles.get().length).toBe(6);
    for (const name of [...ownedSheetNames, ...stateSheetNames]) {
      expect(getSheetCss(name)).toBe("");
    }
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralUserColor)
      )
    ).toBe("");
    expect(
      cardEl.style.getPropertyValue(getEphemeralProperty(ephemeralUserColor))
    ).toBe("");

    // Remount subscribeStyles alone while $ephemeralStyles is still non-empty:
    // must render ONLY persisted styles with zero ephemeral leakage
    unsubscribeRemount = subscribeStyles();
    await flushAnimationFrames();

    expect(getSheetCss("tag-style-styles")).toContain(
      "border-top-style: solid"
    );
    expect(getSheetCss("tag-style-styles")).not.toContain("dashed");
    expect(getSheetCss("user-styles")).toContain("opacity: 0.9");
    expect(getSheetCss("user-styles")).not.toContain("opacity: 0.15");
    expect(getSheetCss("user-styles")).not.toContain("ephemeral-only-source");
    expect(getSheetCss("user-reduced-motion-styles")).toContain(
      '[data-ws-id="teardown-all-card"] {\n    animation-name: none\n  }'
    );
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-duration: var(--card-local--animationDuration, 800ms)"
    );
    expect(getComputedStyle(cardEl).color).toBe("rgb(0, 128, 0)");
    expect(getComputedStyle(cardEl).animationName).toBe("none");

    // Final teardown clears everything again
    unsubscribeRemount();
    unsubscribeRemount = undefined;
    for (const name of ownedSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }
  } finally {
    $ephemeralStyles.set([]);
    abortController?.abort();
    unsubscribeStyles1?.();
    unsubscribeStyles2?.();
    unsubscribeRemount?.();
    cardEl.remove();
    restoreStores();
  }
});

test("batched transaction changing pure reduced-motion breakpoints while deleting ordinary declarations still deletes those declarations from userSheet", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($selectedBreakpointId)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();

  // Helper that updates $breakpoints and $styles within a single nanostores listenerQueue
  // flush so computed([$styles, $transformValue, $breakpoints]) observes both changes in one call.
  const runBatchedUpdate = (update: () => void) => {
    const trigger = atom(0);
    const unbind = trigger.listen(() => {
      update();
    });
    trigger.set(1);
    unbind();
  };

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["toggle", { id: "toggle", label: "Toggle", maxWidth: 900 }],
      ])
    );
    $instances.set(
      new Map([
        [
          "batch-box",
          {
            type: "instance",
            id: "batch-box",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([["batch-local", { type: "local", id: "batch-local" }]])
    );
    $styleSourceSelections.set(
      new Map([
        ["batch-box", { instanceId: "batch-box", values: ["batch-local"] }],
      ])
    );

    const declColor = createStyleDecl({
      styleSourceId: "batch-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    });
    const declPadding = createStyleDecl({
      styleSourceId: "batch-local",
      breakpointId: "base",
      property: "paddingTop",
      value: { type: "unit", unit: "px", value: 10 },
    });
    const declMargin = createStyleDecl({
      styleSourceId: "batch-local",
      breakpointId: "base",
      property: "marginTop",
      value: { type: "unit", unit: "px", value: 20 },
    });
    const declOutline = createStyleDecl({
      styleSourceId: "batch-local",
      breakpointId: "base",
      property: "outlineStyle",
      value: { type: "keyword", value: "solid" },
    });
    const declToggle = createStyleDecl({
      styleSourceId: "batch-local",
      breakpointId: "toggle",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 700 },
    });

    $styles.set(
      new Map([
        ["color", declColor],
        ["padding", declPadding],
        ["margin", declMargin],
        ["outline", declOutline],
        ["toggle", declToggle],
      ])
    );

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).toContain("color:");
    expect(getSheetCss("user-styles")).toContain("padding-top:");
    expect(getSheetCss("user-styles")).toContain("margin-top:");
    expect(getSheetCss("user-styles")).toContain("outline-style:");
    expect(getSheetCss("user-styles")).toContain("animation-duration:");

    // 1. Add a pure RM breakpoint AND delete ordinary declColor in one batched transaction
    runBatchedUpdate(() => {
      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          ["toggle", { id: "toggle", label: "Toggle", maxWidth: 900 }],
          [
            "rm",
            {
              id: "rm",
              label: "Reduced Motion",
              condition: "(prefers-reduced-motion: reduce)",
            },
          ],
        ])
      );
      $styles.set(
        new Map([
          ["padding", declPadding],
          ["margin", declMargin],
          ["outline", declOutline],
          ["toggle", declToggle],
        ])
      );
    });

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).not.toContain("color:");
    expect(getSheetCss("user-styles")).toContain("padding-top:");

    // 2. Edit ordinary breakpoint "toggle" into pure RM AND delete ordinary declPadding in one batch
    runBatchedUpdate(() => {
      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          [
            "toggle",
            {
              id: "toggle",
              label: "Toggle RM",
              condition: "(prefers-reduced-motion: reduce)",
            },
          ],
          [
            "rm",
            {
              id: "rm",
              label: "Reduced Motion",
              condition: "(prefers-reduced-motion: reduce)",
            },
          ],
        ])
      );
      $styles.set(
        new Map([
          ["margin", declMargin],
          ["outline", declOutline],
          ["toggle", declToggle],
        ])
      );
    });

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).not.toContain("padding-top:");
    expect(getSheetCss("user-styles")).not.toContain("animation-duration:");
    expect(getSheetCss("user-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );

    // 3. Edit pure RM breakpoint "toggle" back to ordinary AND delete ordinary declMargin in one batch
    runBatchedUpdate(() => {
      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          ["toggle", { id: "toggle", label: "Toggle", maxWidth: 900 }],
          [
            "rm",
            {
              id: "rm",
              label: "Reduced Motion",
              condition: "(prefers-reduced-motion: reduce)",
            },
          ],
        ])
      );
      $styles.set(
        new Map([
          ["outline", declOutline],
          ["toggle", declToggle],
        ])
      );
    });

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).not.toContain("margin-top:");
    expect(getSheetCss("user-styles")).toContain("animation-duration:");
    expect(getSheetCss("user-styles")).toContain("outline-style:");

    // 4. Remove pure RM breakpoint "rm" AND delete ordinary declOutline in one batch
    runBatchedUpdate(() => {
      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          ["toggle", { id: "toggle", label: "Toggle", maxWidth: 900 }],
        ])
      );
      $styles.set(new Map([["toggle", declToggle]]));
    });

    await flushAnimationFrames();

    expect(getSheetCss("user-styles")).not.toContain("outline-style:");
    expect(getSheetCss("user-styles")).toContain("animation-duration:");
  } finally {
    unsubscribeStyles();
    restoreStores();
  }
});

test("subscribeEphemeralStyle gates every state-sheet render and rebuild on activeStateStylesSubscriptions > 0", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "state-gate-card");
  cardEl.setAttribute(selectorIdAttribute, "state-gate-card");
  document.body.appendChild(cardEl);

  const stateSheetNames = [
    "tag-state-styles",
    "tag-state-reduced-motion-styles",
    "tag-state-explicit-reduced-motion-styles",
    "state-styles",
    "state-reduced-motion-styles",
    "state-explicit-reduced-motion-styles",
  ];

  let unsubscribeState: (() => void) | undefined;
  let unsubscribeEphemeral: (() => void) | undefined;

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "state-gate-card",
          {
            type: "instance",
            id: "state-gate-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["state-gate-local", { type: "local", id: "state-gate-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "state-gate-card",
          { instanceId: "state-gate-card", values: ["state-gate-local"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "state-gate-local:base:backgroundColor::hover",
          createStyleDecl({
            styleSourceId: "state-gate-local",
            breakpointId: "base",
            state: ":hover",
            property: "backgroundColor",
            value: { type: "keyword", value: "green" },
          }),
        ],
        [
          `${divTagId}:base:borderTopStyle::hover`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: ":hover",
            property: "borderTopStyle",
            value: { type: "keyword", value: "solid" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["state-gate-card"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    // 1. Partial ephemeral removal after subscribeStateStyles unsubscribes must NOT
    //    reintroduce persisted or remaining ephemeral state rules
    unsubscribeState = subscribeStateStyles();
    unsubscribeEphemeral = subscribeEphemeralStyle();

    const ephemeralLocalA = createStyleDecl({
      styleSourceId: "state-gate-local",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dashed" },
    });
    const ephemeralLocalB = createStyleDecl({
      styleSourceId: "state-gate-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 200 },
    });
    const ephemeralTagHover = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      state: ":hover",
      property: "borderBottomStyle",
      value: { type: "keyword", value: "dotted" },
    });

    $ephemeralStyles.set([ephemeralLocalA, ephemeralLocalB, ephemeralTagHover]);
    expect(getSheetCss("state-styles")).toContain("background-color:");
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );
    expect(getSheetCss("tag-state-styles")).toContain("border-bottom-style:");

    // Unsubscribe state styles while ephemeral preview remains active
    unsubscribeState();
    unsubscribeState = undefined;
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }

    // Partial removal of ephemeralLocalA triggers rebuildStateSheets while inactive:
    // state sheets must stay empty (neither persisted nor remaining ephemeral rules reintroduced)
    $ephemeralStyles.set([ephemeralLocalB, ephemeralTagHover]);
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralLocalA)
      )
    ).toBe("");

    // Reset remaining ephemeral styles and unsubscribe
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeEphemeral = undefined;
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }

    // 2. Ephemeral state updates without any state subscription must never write to state sheets
    unsubscribeEphemeral = subscribeEphemeralStyle();
    $ephemeralStyles.set([ephemeralLocalA, ephemeralLocalB, ephemeralTagHover]);
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }

    // Partial removal and full reset without state subscription keep all state sheets empty
    $ephemeralStyles.set([ephemeralLocalB]);
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }
    $ephemeralStyles.set([]);
    for (const name of stateSheetNames) {
      expect(getSheetCss(name)).toBe("");
    }
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral?.();
    unsubscribeState?.();
    unsubscribeStyles();
    cardEl.remove();
    restoreStores();
  }
});

test("overlapping subscribeEphemeralStyle subscriptions preserve shared preview state when one unmounts until the survivor tears down", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeStateStyles = subscribeStateStyles();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  // Ensure inert prevention window (100ms after initial timestamp) has elapsed
  vi.advanceTimersByTime(200);

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "ephemeral-overlap-card");
  cardEl.setAttribute(selectorIdAttribute, "ephemeral-overlap-card");
  document.body.appendChild(cardEl);

  let unsubscribeFirst: (() => void) | undefined;
  let unsubscribeSecond: (() => void) | undefined;

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "rm",
          {
            id: "rm",
            label: "Reduced Motion",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "ephemeral-overlap-card",
          {
            type: "instance",
            id: "ephemeral-overlap-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [
          "ephemeral-overlap-local",
          { type: "local", id: "ephemeral-overlap-local" },
        ],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "ephemeral-overlap-card",
          {
            instanceId: "ephemeral-overlap-card",
            values: ["ephemeral-overlap-local"],
          },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "ephemeral-overlap-local:base:color:",
          createStyleDecl({
            styleSourceId: "ephemeral-overlap-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
        [
          "ephemeral-overlap-local:base:backgroundColor::hover",
          createStyleDecl({
            styleSourceId: "ephemeral-overlap-local",
            breakpointId: "base",
            state: ":hover",
            property: "backgroundColor",
            value: { type: "keyword", value: "green" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["ephemeral-overlap-card"]]);
    $selectedBreakpointId.set("rm");
    $selectedStyleState.set(":hover");

    const ephemeralUserOpacity = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.4 },
    });
    const ephemeralOnlyMixinPadding = createStyleDecl({
      styleSourceId: "ephemeral-overlap-only",
      breakpointId: "base",
      property: "paddingTop",
      value: { type: "unit", unit: "px", value: 12 },
    });
    const ephemeralStateOutline = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dashed" },
    });
    const ephemeralRmStateDuration = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "rm",
      state: ":hover",
      property: "animationDuration",
      value: { type: "unit", unit: "ms", value: 200 },
    });

    // Mount two overlapping ephemeral subscriptions while $ephemeralStyles is non-empty
    $ephemeralStyles.set([
      ephemeralUserOpacity,
      ephemeralOnlyMixinPadding,
      ephemeralStateOutline,
      ephemeralRmStateDuration,
    ]);
    unsubscribeFirst = subscribeEphemeralStyle();
    unsubscribeSecond = subscribeEphemeralStyle();

    expect(document.body.getAttribute("inert")).toBe("true");
    for (const decl of [
      ephemeralUserOpacity,
      ephemeralOnlyMixinPadding,
      ephemeralStateOutline,
      ephemeralRmStateDuration,
    ]) {
      const prop = getEphemeralProperty(decl);
      expect(document.documentElement.style.getPropertyValue(prop)).not.toBe(
        ""
      );
      expect(cardEl.style.getPropertyValue(prop)).not.toBe("");
    }
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-overlap-local--opacity"
    );
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-overlap-only--paddingTop"
    );
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );

    // Advance 500ms (still inside 1000ms setInert timeout), then unmount the first subscription
    vi.advanceTimersByTime(500);
    unsubscribeFirst();
    // Repeated unmount call must remain a no-op
    unsubscribeFirst();
    unsubscribeFirst = undefined;

    // Departing subscription must NOT call resetInert() (300ms dispose) or wipe shared preview state
    vi.advanceTimersByTime(350);
    expect(document.body.getAttribute("inert")).toBe("true");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralUserOpacity)
      )
    ).toBe("0.4");
    expect(
      cardEl.style.getPropertyValue(getEphemeralProperty(ephemeralUserOpacity))
    ).toBe("0.4");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralOnlyMixinPadding)
      )
    ).toBe("12px");
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-overlap-local--opacity"
    );
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-overlap-only--paddingTop"
    );
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );

    // Updating $ephemeralStyles proves the survivor still owns and reconciles preview state
    const updatedOpacity = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.8 },
    });
    const updatedStateOutline = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dotted" },
    });
    const addedStateBorder = createStyleDecl({
      styleSourceId: "ephemeral-overlap-local",
      breakpointId: "base",
      state: ":hover",
      property: "borderBottomStyle",
      value: { type: "keyword", value: "solid" },
    });
    $ephemeralStyles.set([
      updatedOpacity,
      updatedStateOutline,
      ephemeralRmStateDuration,
      addedStateBorder,
    ]);

    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(updatedOpacity)
      )
    ).toBe("0.8");
    expect(
      cardEl.style.getPropertyValue(getEphemeralProperty(updatedOpacity))
    ).toBe("0.8");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(ephemeralOnlyMixinPadding)
      )
    ).toBe("");
    expect(
      cardEl.style.getPropertyValue(
        getEphemeralProperty(ephemeralOnlyMixinPadding)
      )
    ).toBe("");
    expect(getSheetCss("user-styles")).not.toContain(
      "--ephemeral-overlap-only"
    );
    expect(getSheetCss("user-styles")).toContain(
      "--ephemeral-overlap-local--opacity"
    );
    expect(getSheetCss("state-styles")).toContain("outline-style:");
    expect(getSheetCss("state-styles")).toContain("border-bottom-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).toContain(
      "animation-duration:"
    );

    // Final teardown of the surviving subscription while $ephemeralStyles is still non-empty
    // must reset inert, DOM custom properties, userSheet declarations/mixins, and state sheets
    vi.advanceTimersByTime(500);
    unsubscribeSecond();
    unsubscribeSecond = undefined;

    expect($ephemeralStyles.get().length).toBe(4);
    vi.advanceTimersByTime(350);
    expect(document.body.hasAttribute("inert")).toBe(false);
    for (const decl of [
      updatedOpacity,
      ephemeralOnlyMixinPadding,
      updatedStateOutline,
      ephemeralRmStateDuration,
      addedStateBorder,
    ]) {
      const prop = getEphemeralProperty(decl);
      expect(document.documentElement.style.getPropertyValue(prop)).toBe("");
      expect(cardEl.style.getPropertyValue(prop)).toBe("");
    }
    expect(getSheetCss("user-styles")).not.toContain(
      "--ephemeral-overlap-local--opacity"
    );
    expect(getSheetCss("user-styles")).not.toContain(
      "--ephemeral-overlap-only"
    );
    expect(getSheetCss("user-styles")).toContain(
      '[data-ws-id="ephemeral-overlap-card"] {\n    color: var(--ephemeral-overlap-local--color, blue)\n  }'
    );
    expect(getSheetCss("state-styles")).toContain("background-color:");
    expect(getSheetCss("state-styles")).not.toContain("outline-style:");
    expect(getSheetCss("state-styles")).not.toContain("border-bottom-style:");
    expect(getSheetCss("state-explicit-reduced-motion-styles")).not.toContain(
      "animation-duration:"
    );
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeFirst?.();
    unsubscribeSecond?.();
    unsubscribeStateStyles();
    unsubscribeStyles();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    cardEl.remove();
    restoreStores();
  }
});

test("shared subscribeEphemeralStyle lifecycle cleans old elements and preview state across diverging overlapping subscriptions, selection switches, and last unsubscription", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeStateStyles = subscribeStateStyles();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.advanceTimersByTime(200);

  const cardA = document.createElement("div");
  cardA.setAttribute("data-ws-id", "diverge-card-a");
  cardA.setAttribute(selectorIdAttribute, "diverge-card-a");
  document.body.appendChild(cardA);

  const cardB = document.createElement("div");
  cardB.setAttribute("data-ws-id", "diverge-card-b");
  cardB.setAttribute(selectorIdAttribute, "diverge-card-b");
  document.body.appendChild(cardB);

  const cardBReplacement = document.createElement("div");
  cardBReplacement.setAttribute("data-ws-id", "diverge-card-b");
  cardBReplacement.setAttribute(selectorIdAttribute, "diverge-card-b");

  let unsubscribeFirst: (() => void) | undefined;
  let unsubscribeSecond: (() => void) | undefined;

  try {
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          "diverge-card-a",
          {
            type: "instance",
            id: "diverge-card-a",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "diverge-card-b",
          {
            type: "instance",
            id: "diverge-card-b",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["shared-token", { type: "token", id: "shared-token", name: "Shared" }],
        ["card-a-local", { type: "local", id: "card-a-local" }],
        ["card-b-local", { type: "local", id: "card-b-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "diverge-card-a",
          { instanceId: "diverge-card-a", values: ["card-a-local"] },
        ],
        [
          "diverge-card-b",
          { instanceId: "diverge-card-b", values: ["card-b-local"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        [
          "card-a-local:base:color:",
          createStyleDecl({
            styleSourceId: "card-a-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "blue" },
          }),
        ],
      ])
    );

    // 1. First subscriber mounts on cardA while ephemeral declarations are active
    $allSelectedInstanceSelectors.set([["diverge-card-a"]]);
    $selectedBreakpointId.set("base");
    $selectedStyleState.set(":hover");

    const declOnlyOnA = createStyleDecl({
      styleSourceId: "ephemeral-only-a",
      breakpointId: "base",
      property: "paddingTop",
      value: { type: "unit", unit: "px", value: 10 },
    });
    const sharedTokenOpacityV1 = createStyleDecl({
      styleSourceId: "shared-token",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.4 },
    });
    const sharedTokenHoverV1 = createStyleDecl({
      styleSourceId: "shared-token",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dashed" },
    });

    $ephemeralStyles.set([
      declOnlyOnA,
      sharedTokenOpacityV1,
      sharedTokenHoverV1,
    ]);
    unsubscribeFirst = subscribeEphemeralStyle();

    expect(document.body.getAttribute("inert")).toBe("true");
    expect(
      cardA.style.getPropertyValue(getEphemeralProperty(declOnlyOnA))
    ).toBe("10px");
    expect(
      cardA.style.getPropertyValue(getEphemeralProperty(sharedTokenOpacityV1))
    ).toBe("0.4");
    expect(getSheetCss("user-styles")).toContain("--ephemeral-only-a");
    expect(getSheetCss("state-styles")).toContain(
      '[data-ws-id="diverge-card-a"]:is(*, :hover)'
    );

    // 2. Selection switches to cardB and a second overlapping subscriber mounts
    $allSelectedInstanceSelectors.set([["diverge-card-b"]]);
    $selectedStyleState.set(":hover");
    unsubscribeSecond = subscribeEphemeralStyle();

    // Update existing shared-token entries on cardB and replace declOnlyOnA with declOnlyOnB
    const declOnlyOnB = createStyleDecl({
      styleSourceId: "ephemeral-only-b",
      breakpointId: "base",
      property: "marginTop",
      value: { type: "unit", unit: "px", value: 16 },
    });
    const sharedTokenOpacityV2 = createStyleDecl({
      styleSourceId: "shared-token",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.7 },
    });
    const sharedTokenHoverV2 = createStyleDecl({
      styleSourceId: "shared-token",
      breakpointId: "base",
      state: ":hover",
      property: "outlineStyle",
      value: { type: "keyword", value: "dotted" },
    });

    $ephemeralStyles.set([
      declOnlyOnB,
      sharedTokenOpacityV2,
      sharedTokenHoverV2,
    ]);

    // Old element (cardA) and old preview sheet mutations are cleaned immediately on update
    expect(
      cardA.style.getPropertyValue(getEphemeralProperty(declOnlyOnA))
    ).toBe("");
    expect(
      cardA.style.getPropertyValue(getEphemeralProperty(sharedTokenOpacityV1))
    ).toBe("");
    expect(
      cardA.style.getPropertyValue(getEphemeralProperty(sharedTokenHoverV1))
    ).toBe("");
    expect(
      document.documentElement.style.getPropertyValue(
        getEphemeralProperty(declOnlyOnA)
      )
    ).toBe("");
    expect(getSheetCss("user-styles")).not.toContain("--ephemeral-only-a");
    expect(getSheetCss("state-styles")).not.toContain(
      '[data-ws-id="diverge-card-a"]:is(*, :hover)'
    );

    // New element (cardB) has the active preview
    expect(
      cardB.style.getPropertyValue(getEphemeralProperty(declOnlyOnB))
    ).toBe("16px");
    expect(
      cardB.style.getPropertyValue(getEphemeralProperty(sharedTokenOpacityV2))
    ).toBe("0.7");
    expect(getSheetCss("user-styles")).toContain("--ephemeral-only-b");
    expect(getSheetCss("state-styles")).toContain(
      '[data-ws-id="diverge-card-b"]:is(*, :hover)'
    );

    // 3. Replace DOM node for cardB while keeping the same instanceId & styleDeclKey
    cardB.remove();
    document.body.appendChild(cardBReplacement);
    const sharedTokenOpacityV3 = createStyleDecl({
      styleSourceId: "shared-token",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.9 },
    });
    $ephemeralStyles.set([
      declOnlyOnB,
      sharedTokenOpacityV3,
      sharedTokenHoverV2,
    ]);

    // Detached old cardB element has its inline properties removed on update
    expect(
      cardB.style.getPropertyValue(getEphemeralProperty(declOnlyOnB))
    ).toBe("");
    expect(
      cardB.style.getPropertyValue(getEphemeralProperty(sharedTokenOpacityV2))
    ).toBe("");
    expect(
      cardBReplacement.style.getPropertyValue(
        getEphemeralProperty(sharedTokenOpacityV3)
      )
    ).toBe("0.9");

    // 4. First subscriber unmounts while second survives: inert and preview stay intact
    vi.advanceTimersByTime(500);
    unsubscribeFirst();
    unsubscribeFirst = undefined;
    vi.advanceTimersByTime(350);
    expect(document.body.getAttribute("inert")).toBe("true");
    expect(
      cardBReplacement.style.getPropertyValue(
        getEphemeralProperty(sharedTokenOpacityV3)
      )
    ).toBe("0.9");

    // 5. Last subscriber unmounts while $ephemeralStyles is still non-empty:
    //    resets inert, documentElement/element inline properties, and preview sheets
    vi.advanceTimersByTime(500);
    unsubscribeSecond();
    unsubscribeSecond = undefined;

    vi.advanceTimersByTime(350);
    expect(document.body.hasAttribute("inert")).toBe(false);
    for (const decl of [
      declOnlyOnA,
      declOnlyOnB,
      sharedTokenOpacityV3,
      sharedTokenHoverV2,
    ]) {
      const prop = getEphemeralProperty(decl);
      expect(document.documentElement.style.getPropertyValue(prop)).toBe("");
      expect(cardA.style.getPropertyValue(prop)).toBe("");
      expect(cardB.style.getPropertyValue(prop)).toBe("");
      expect(cardBReplacement.style.getPropertyValue(prop)).toBe("");
    }
    expect(getSheetCss("user-styles")).not.toContain("--ephemeral-only-a");
    expect(getSheetCss("user-styles")).not.toContain("--ephemeral-only-b");
    expect(getSheetCss("user-styles")).not.toContain("--shared-token");
    expect(getSheetCss("state-styles")).not.toContain("outline-style:");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeFirst?.();
    unsubscribeSecond?.();
    unsubscribeStateStyles();
    unsubscribeStyles();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    cardA.remove();
    cardB.remove();
    cardBReplacement.remove();
    restoreStores();
  }
});

test("Canvas, generated CSS, and Style Panel agree when reduced-motion and width breakpoints both change animation-name and a non-animation property", async () => {
  // Established compareMedia convention orders base < condition < width-based.
  // Non-animation properties (e.g. color) stay in userSheet/tagStyleSheet so
  // width breakpoints override condition breakpoints consistently across
  // Canvas, generated CSS, Style Panel, and inflator. Only animation properties
  // on pure reduced-motion breakpoints are deferred past responsive rules and
  // automatic `animation-name: none`.
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();

  try {
    const breakpoints = new Map([
      ["base", { id: "base", label: "Base" }],
      [
        "reduced",
        {
          id: "reduced",
          label: "Reduced",
          condition: "(prefers-reduced-motion: reduce)",
        },
      ],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ]);
    const instances = new Map<string, Instance>([
      [
        "order-card",
        {
          type: "instance",
          id: "order-card",
          component: "Box",
          tag: "div",
          children: [],
        },
      ],
    ]);
    const styleSources = new Map([
      ["order-local", { type: "local" as const, id: "order-local" }],
    ]);
    const styleSourceSelections = new Map([
      ["order-card", { instanceId: "order-card", values: ["order-local"] }],
    ]);
    const styles = new Map<string, StyleDecl>([
      [
        "order-local:reduced:color:",
        createStyleDecl({
          styleSourceId: "order-local",
          breakpointId: "reduced",
          property: "color",
          value: { type: "keyword", value: "gray" },
        }),
      ],
      [
        "order-local:reduced:animationName:",
        createStyleDecl({
          styleSourceId: "order-local",
          breakpointId: "reduced",
          property: "animationName",
          value: { type: "unparsed", value: "gentle-fade" },
        }),
      ],
      [
        "order-local:mobile:color:",
        createStyleDecl({
          styleSourceId: "order-local",
          breakpointId: "mobile",
          property: "color",
          value: { type: "keyword", value: "red" },
        }),
      ],
      [
        "order-local:mobile:animationName:",
        createStyleDecl({
          styleSourceId: "order-local",
          breakpointId: "mobile",
          property: "animationName",
          value: { type: "unparsed", value: "mobile-slide" },
        }),
      ],
    ]);

    $breakpoints.set(breakpoints);
    $instances.set(instances);
    $styleSources.set(styleSources);
    $styleSourceSelections.set(styleSourceSelections);
    $styles.set(styles);
    $allSelectedInstanceSelectors.set([["order-card"]]);
    $selectedStyleState.set(undefined);
    $selectedBreakpointId.set("mobile");

    await flushAnimationFrames();

    // Style Panel follows compareMedia order: base < reduced < mobile
    expect($matchingBreakpoints.get()).toEqual(["base", "reduced", "mobile"]);
    const mobileColorDecl = createComputedStyleDeclStore("color").get();
    expect(mobileColorDecl.cascadedValue).toEqual({
      type: "keyword",
      value: "red",
    });
    expect(mobileColorDecl.source.breakpointId).toBe("mobile");

    // Canvas CSS puts non-animation `color` in user-styles in compareMedia order
    // (reduced before mobile), while `animation-name` on reduced stays in
    // user-explicit-reduced-motion-styles after user-styles.
    const canvasUserCss = getSheetCss("user-styles");
    const canvasExplicitRmCss = getSheetCss(
      "user-explicit-reduced-motion-styles"
    );
    expect(
      canvasUserCss.indexOf("color: var(--order-local--color, gray)")
    ).toBeGreaterThan(-1);
    expect(
      canvasUserCss.indexOf("color: var(--order-local--color, red)")
    ).toBeGreaterThan(
      canvasUserCss.indexOf("color: var(--order-local--color, gray)")
    );
    expect(canvasExplicitRmCss).not.toContain("color:");
    expect(canvasUserCss).toContain("mobile-slide");
    expect(canvasExplicitRmCss).toContain("gentle-fade");

    // Generated CSS agrees with Canvas and Style Panel
    const { cssText: publishedCss } = generateCss({
      assets: new Map(),
      instances,
      props: new Map(),
      breakpoints,
      styles,
      styleSources,
      styleSourceSelections,
      componentMetas: new Map(),
      assetBaseUrl: "/",
      atomic: false,
    });
    expect(publishedCss.indexOf("color: gray")).toBeGreaterThan(-1);
    expect(publishedCss.indexOf("color: red")).toBeGreaterThan(
      publishedCss.indexOf("color: gray")
    );
    expect(publishedCss.indexOf("mobile-slide")).toBeGreaterThan(-1);
    expect(publishedCss.indexOf("gentle-fade")).toBeGreaterThan(
      publishedCss.indexOf("mobile-slide")
    );
  } finally {
    unsubscribeStyles();
    restoreStores();
  }
});

test("Canvas emits Tag suppression before conditional Tag reduced-motion overrides for normal elements and root/html", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "cond-tag-card");
  document.body.appendChild(cardEl);

  try {
    const divTagId = getTagStyleId("div");
    const htmlTagId = getTagStyleId("html");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "cond-rm",
          {
            id: "cond-rm",
            label: "Conditional Reduced",
            condition: "(min-width: 1px) and (prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "cond-tag-card",
          {
            type: "instance",
            id: "cond-tag-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        [htmlTagId, { type: "tag", id: htmlTagId, tag: "html" }],
      ])
    );
    $styleSourceSelections.set(new Map());
    $styles.set(
      new Map([
        [
          `${divTagId}:base:animationName:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "div-base-spin" },
          }),
        ],
        [
          `${divTagId}:cond-rm:animationName:`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "cond-rm",
            property: "animationName",
            value: { type: "unparsed", value: "div-cond-gentle" },
          }),
        ],
        [
          `${divTagId}:base:animationName::hover`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "base",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "div-hover-spin" },
          }),
        ],
        [
          `${divTagId}:cond-rm:animationName::hover`,
          createStyleDecl({
            styleSourceId: divTagId,
            breakpointId: "cond-rm",
            state: ":hover",
            property: "animationName",
            value: { type: "unparsed", value: "div-cond-hover-gentle" },
          }),
        ],
        [
          `${htmlTagId}:base:animationName:`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "html-base-spin" },
          }),
        ],
        [
          `${htmlTagId}:cond-rm:animationName:`,
          createStyleDecl({
            styleSourceId: htmlTagId,
            breakpointId: "cond-rm",
            property: "animationName",
            value: { type: "unparsed", value: "html-cond-gentle" },
          }),
        ],
      ])
    );

    $allSelectedInstanceSelectors.set([["cond-tag-card"]]);
    $selectedBreakpointId.set("cond-rm");
    $selectedStyleState.set(undefined);

    await flushAnimationFrames();

    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "div {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("tag-reduced-motion-styles")).toContain(
      "html {\n    animation-name: none\n  }"
    );
    expect(getSheetCss("user-reduced-motion-styles")).toBe("");
    expect(getComputedStyle(cardEl).animationName).toBe("div-cond-gentle");
    expect(getComputedStyle(document.documentElement).animationName).toBe(
      "html-cond-gentle"
    );

    $selectedStyleState.set(":hover");
    await flushAnimationFrames();

    expect(getSheetCss("tag-state-reduced-motion-styles")).toContain(
      ':where([data-ws-id="cond-tag-card"]):is(div, div:hover)'
    );
    expect(getSheetCss("state-reduced-motion-styles")).toBe("");
    expect(getComputedStyle(cardEl).animationName).toBe(
      "div-cond-hover-gentle"
    );
  } finally {
    cardEl.remove();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("direct base-to-mobile ephemeral update for the same source/state/property preserves the updated custom property on root and selected element", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "ephemeral-bp-card");
  cardEl.setAttribute(selectorIdAttribute, "ephemeral-bp-card");
  document.body.appendChild(cardEl);

  const otherEl = document.createElement("div");
  otherEl.setAttribute("data-ws-id", "ephemeral-bp-other");
  otherEl.setAttribute(selectorIdAttribute, "ephemeral-bp-other");
  document.body.appendChild(otherEl);

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ])
    );
    $instances.set(
      new Map([
        [
          "ephemeral-bp-card",
          {
            type: "instance",
            id: "ephemeral-bp-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "ephemeral-bp-other",
          {
            type: "instance",
            id: "ephemeral-bp-other",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [
          "ephemeral-bp-token",
          { type: "token", id: "ephemeral-bp-token", name: "SharedToken" },
        ],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "ephemeral-bp-card",
          { instanceId: "ephemeral-bp-card", values: ["ephemeral-bp-token"] },
        ],
        [
          "ephemeral-bp-other",
          { instanceId: "ephemeral-bp-other", values: ["ephemeral-bp-token"] },
        ],
      ])
    );
    $styles.set(new Map());
    $selectedStyleState.set(undefined);
    $selectedBreakpointId.set("base");
    $allSelectedInstanceSelectors.set([["ephemeral-bp-card"]]);

    const baseDecl = createStyleDecl({
      styleSourceId: "ephemeral-bp-token",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.4 },
    });
    const mobileDecl = createStyleDecl({
      styleSourceId: "ephemeral-bp-token",
      breakpointId: "mobile",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.85 },
    });
    const ephemeralProp = getEphemeralProperty(baseDecl);
    expect(getEphemeralProperty(mobileDecl)).toBe(ephemeralProp);

    $ephemeralStyles.set([baseDecl]);
    expect(
      getComputedStyle(document.documentElement)
        .getPropertyValue(ephemeralProp)
        .trim()
    ).toBe("0.4");
    expect(
      getComputedStyle(cardEl).getPropertyValue(ephemeralProp).trim()
    ).toBe("0.4");

    // Direct base -> mobile transition without an intermediate empty reset
    $selectedBreakpointId.set("mobile");
    $ephemeralStyles.set([mobileDecl]);

    expect(document.documentElement.style.getPropertyValue(ephemeralProp)).toBe(
      "0.85"
    );
    expect(
      getComputedStyle(document.documentElement)
        .getPropertyValue(ephemeralProp)
        .trim()
    ).toBe("0.85");
    expect(cardEl.style.getPropertyValue(ephemeralProp)).toBe("0.85");
    expect(
      getComputedStyle(cardEl).getPropertyValue(ephemeralProp).trim()
    ).toBe("0.85");

    // Direct mobile -> base transition while also switching selected element:
    // clears old element while preserving root and newly selected element
    $allSelectedInstanceSelectors.set([["ephemeral-bp-other"]]);
    $selectedBreakpointId.set("base");
    const otherBaseDecl = createStyleDecl({
      styleSourceId: "ephemeral-bp-token",
      breakpointId: "base",
      property: "opacity",
      value: { type: "unit", unit: "number", value: 0.6 },
    });
    $ephemeralStyles.set([otherBaseDecl]);

    expect(
      getComputedStyle(document.documentElement)
        .getPropertyValue(ephemeralProp)
        .trim()
    ).toBe("0.6");
    expect(cardEl.style.getPropertyValue(ephemeralProp)).toBe("");
    expect(
      getComputedStyle(otherEl).getPropertyValue(ephemeralProp).trim()
    ).toBe("0.6");

    // Resetting clears all remaining inline custom properties
    $ephemeralStyles.set([]);
    expect(document.documentElement.style.getPropertyValue(ephemeralProp)).toBe(
      ""
    );
    expect(otherEl.style.getPropertyValue(ephemeralProp)).toBe("");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeStyles();
    cardEl.remove();
    otherEl.remove();
    restoreStores();
  }
});

test("recognizes first-ever ephemeral :root local @keyframes in reduced-motion preview without affecting non-root ephemeral local sources", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map<string, Instance>([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: "ws:root",
            children: [],
          },
        ],
        [
          "rm-ephemeral-card",
          {
            type: "instance",
            id: "rm-ephemeral-card",
            component: "Box",
            children: [],
          },
        ],
        [
          "rm-ephemeral-other",
          {
            type: "instance",
            id: "rm-ephemeral-other",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    // Intentionally NO persisted :root local style source in $styleSources or $styleSourceSelections yet
    $styleSources.set(
      new Map([
        ["card-local", { type: "local", id: "card-local" }],
        ["other-local", { type: "local", id: "other-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "rm-ephemeral-card",
          { instanceId: "rm-ephemeral-card", values: ["card-local"] },
        ],
        [
          "rm-ephemeral-other",
          { instanceId: "rm-ephemeral-other", values: ["other-local"] },
        ],
      ])
    );
    const cardAnim = createStyleDecl({
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "hero-enter" },
    });
    const otherAnim = createStyleDecl({
      styleSourceId: "other-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slide-only" },
    });
    $styles.set(createStylesMap([cardAnim, otherAnim]));
    $selectedStyleState.set(undefined);
    $selectedBreakpointId.set("reduced");
    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);

    const ephemeralRootKeyframe = createStyleDecl({
      styleSourceId: "first-root-ephemeral-local",
      breakpointId: "reduced",
      property: "@keyframes hero-enter",
      value: createOpacityKeyframes(),
    });
    $ephemeralStyles.set([ephemeralRootKeyframe]);

    expect(userExplicitReducedMotionSheet.cssText).toContain(
      "@keyframes hero-enter"
    );
    const reducedCssWithRoot = userReducedMotionSheet.cssText;
    expect(reducedCssWithRoot).not.toContain(
      '[data-ws-id="rm-ephemeral-card"]'
    );
    expect(reducedCssWithRoot).toContain('[data-ws-id="rm-ephemeral-other"]');

    // When a non-root instance is selected, an unpersisted ephemeral local source must NOT
    // be treated as a Global Root source.
    $allSelectedInstanceSelectors.set([["rm-ephemeral-card"]]);
    const reducedCssWithNonRoot = userReducedMotionSheet.cssText;
    expect(reducedCssWithNonRoot).toContain('[data-ws-id="rm-ephemeral-card"]');
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeStyles();
    restoreStores();
  }
});

test("applies ephemeral animation overrides over persisted declarations in reduced-motion preview", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map<string, Instance>([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: "ws:root",
            children: [],
          },
        ],
        [
          "ephemeral-card",
          {
            type: "instance",
            id: "ephemeral-card",
            component: "Box",
            children: [],
          },
        ],
        [
          "ephemeral-explicit",
          {
            type: "instance",
            id: "ephemeral-explicit",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["card-local", { type: "local", id: "card-local" }],
        ["explicit-local", { type: "local", id: "explicit-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        [
          "ephemeral-card",
          { instanceId: "ephemeral-card", values: ["card-local"] },
        ],
        [
          "ephemeral-explicit",
          { instanceId: "ephemeral-explicit", values: ["explicit-local"] },
        ],
      ])
    );
    const decls = [
      createStyleDecl({
        styleSourceId: "root-local",
        breakpointId: "reduced",
        property: "@keyframes hero-enter",
        value: createOpacityKeyframes(),
      }),
      createStyleDecl({
        styleSourceId: "card-local",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "spin" },
      }),
      createStyleDecl({
        styleSourceId: "card-local",
        breakpointId: "base",
        state: ":hover",
        property: "animationName",
        value: { type: "unparsed", value: "spin" },
      }),
      createStyleDecl({
        styleSourceId: "explicit-local",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "spin" },
      }),
      createStyleDecl({
        styleSourceId: "explicit-local",
        breakpointId: "reduced",
        property: "animationName",
        value: { type: "unparsed", value: "gentle" },
      }),
    ];
    $styles.set(createStylesMap(decls));
    $selectedBreakpointId.set("reduced");
    $selectedStyleState.set(undefined);
    $allSelectedInstanceSelectors.set([["ephemeral-card"]]);

    // Baseline before ephemeral edits: uncovered spin is suppressed; explicit reduced-motion override is not.
    expect(userReducedMotionSheet.cssText).toContain(
      '[data-ws-id="ephemeral-card"] {'
    );
    expect(userReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="ephemeral-explicit"]'
    );

    // 1. Ephemeral covered animation-name replaces persisted uncovered spin in base & :hover state preview.
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "card-local",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "hero-enter" },
      }),
    ]);
    expect(userReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="ephemeral-card"] {'
    );

    $ephemeralStyles.set([]);
    $selectedStyleState.set(":hover");
    expect(stateReducedMotionSheet.cssText).toContain(
      '[data-ws-id="ephemeral-card"]'
    );
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "card-local",
        breakpointId: "base",
        state: ":hover",
        property: "animationName",
        value: { type: "unparsed", value: "hero-enter" },
      }),
    ]);
    expect(stateReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="ephemeral-card"]'
    );

    // 2. Ephemeral hidden explicit reduced-motion override restores automatic suppression.
    $ephemeralStyles.set([]);
    $selectedStyleState.set(undefined);
    $allSelectedInstanceSelectors.set([["ephemeral-explicit"]]);
    expect(userReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="ephemeral-explicit"]'
    );
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "explicit-local",
        breakpointId: "reduced",
        property: "animationName",
        value: { type: "keyword", value: "gentle", hidden: true },
      }),
    ]);
    expect(userReducedMotionSheet.cssText).toContain(
      '[data-ws-id="ephemeral-explicit"]'
    );
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("single-pass ephemeral reduced-motion source collection handles mixed non-keyframe/keyframe :root local decls alongside an unpersisted Tag source", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map<string, Instance>([
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: "ws:root",
            children: [],
          },
        ],
        [
          "single-pass-card",
          {
            type: "instance",
            id: "single-pass-card",
            component: "Box",
            children: [],
          },
        ],
        [
          "single-pass-other",
          {
            type: "instance",
            id: "single-pass-other",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["card-local", { type: "local", id: "card-local" }],
        ["other-local", { type: "local", id: "other-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "single-pass-card",
          { instanceId: "single-pass-card", values: ["card-local"] },
        ],
        [
          "single-pass-other",
          { instanceId: "single-pass-other", values: ["other-local"] },
        ],
      ])
    );
    $styles.set(
      createStylesMap([
        createStyleDecl({
          styleSourceId: "card-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "hero-enter" },
        }),
        createStyleDecl({
          styleSourceId: "other-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "slide-only" },
        }),
      ])
    );
    $selectedStyleState.set(undefined);
    $selectedBreakpointId.set("reduced");
    $allSelectedInstanceSelectors.set([[ROOT_INSTANCE_ID]]);

    const spanTagId = getTagStyleId("span");
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "first-root-ephemeral-local",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "root-spin" },
      }),
      createStyleDecl({
        styleSourceId: "first-root-ephemeral-local",
        breakpointId: "reduced",
        property: "@keyframes hero-enter",
        value: createOpacityKeyframes(),
      }),
      createStyleDecl({
        styleSourceId: spanTagId,
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "span-spin" },
      }),
    ]);

    expect(userReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="single-pass-card"]'
    );
    expect(userReducedMotionSheet.cssText).toContain(
      '[data-ws-id="single-pass-other"]'
    );
    expect(tagReducedMotionSheet.cssText).toContain(
      "span {\n    animation-name: none\n  }"
    );
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeStyles();
    restoreStores();
  }
});

test("skips rebuilding Canvas reduced-motion sheets on unrelated selection and ephemeral style updates while rebuilding on motion/keyframe updates", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "rm-skip-card");
  cardEl.setAttribute(selectorIdAttribute, "rm-skip-card");
  document.body.appendChild(cardEl);

  const otherEl = document.createElement("div");
  otherEl.setAttribute("data-ws-id", "rm-skip-other");
  otherEl.setAttribute(selectorIdAttribute, "rm-skip-other");
  document.body.appendChild(otherEl);

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced",
            condition: "(prefers-reduced-motion: reduce)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "rm-skip-card",
          {
            type: "instance",
            id: "rm-skip-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
        [
          "rm-skip-other",
          {
            type: "instance",
            id: "rm-skip-other",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["rm-skip-card-local", { type: "local", id: "rm-skip-card-local" }],
        ["rm-skip-other-local", { type: "local", id: "rm-skip-other-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "rm-skip-card",
          { instanceId: "rm-skip-card", values: ["rm-skip-card-local"] },
        ],
        [
          "rm-skip-other",
          { instanceId: "rm-skip-other", values: ["rm-skip-other-local"] },
        ],
      ])
    );
    $styles.set(
      createStylesMap([
        createStyleDecl({
          styleSourceId: "rm-skip-card-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "spin" },
        }),
      ])
    );
    $selectedStyleState.set(undefined);
    $selectedBreakpointId.set("base");
    $allSelectedInstanceSelectors.set([["rm-skip-card"]]);

    const userRmRenderSpy = vi.spyOn(userReducedMotionSheet, "render");
    const tagRmRenderSpy = vi.spyOn(tagReducedMotionSheet, "render");
    const explicitRmRenderSpy = vi.spyOn(
      userExplicitReducedMotionSheet,
      "render"
    );

    // 1. Unrelated instance selection changes do not rebuild reduced-motion sheets.
    $allSelectedInstanceSelectors.set([["rm-skip-other"]]);
    $allSelectedInstanceSelectors.set([["rm-skip-card"]]);
    expect(userRmRenderSpy).not.toHaveBeenCalled();
    expect(tagRmRenderSpy).not.toHaveBeenCalled();
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();

    // 2. Unrelated width-only breakpoint switch does not rebuild reduced-motion sheets.
    $selectedBreakpointId.set("mobile");
    $selectedBreakpointId.set("base");
    expect(userRmRenderSpy).not.toHaveBeenCalled();
    expect(tagRmRenderSpy).not.toHaveBeenCalled();
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();

    // 3. Unrelated ephemeral style updates (e.g. color) and reset do not rebuild reduced-motion sheets.
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "rm-skip-card-local",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "blue" },
      }),
    ]);
    $ephemeralStyles.set([]);
    expect(userRmRenderSpy).not.toHaveBeenCalled();
    expect(tagRmRenderSpy).not.toHaveBeenCalled();
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();

    // 4. Motion ephemeral style update DOES rebuild reduced-motion sheets, and clearing it rebuilds again.
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "rm-skip-other-local",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "pulse" },
      }),
    ]);
    expect(userRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(tagRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();
    expect(userReducedMotionSheet.cssText).toContain(
      '[data-ws-id="rm-skip-other"]'
    );

    $ephemeralStyles.set([]);
    expect(userRmRenderSpy).toHaveBeenCalledTimes(2);
    expect(userReducedMotionSheet.cssText).not.toContain(
      '[data-ws-id="rm-skip-other"]'
    );

    // 5. Explicit reduced-motion animation ephemeral update DOES rebuild userExplicitReducedMotionSheet.
    $ephemeralStyles.set([
      createStyleDecl({
        styleSourceId: "rm-skip-card-local",
        breakpointId: "reduced",
        property: "animationDuration",
        value: { type: "unit", value: 0.01, unit: "s" },
      }),
    ]);
    expect(explicitRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(userExplicitReducedMotionSheet.cssText).toContain(
      "animation-duration"
    );

    userRmRenderSpy.mockRestore();
    tagRmRenderSpy.mockRestore();
    explicitRmRenderSpy.mockRestore();
  } finally {
    $ephemeralStyles.set([]);
    cardEl.remove();
    otherEl.remove();
    unsubscribeEphemeral();
    unsubscribeStyles();
    restoreStores();
  }
});

test("updates reduced-motion preview media rules when switching between non-reduced-motion condition breakpoints", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();

  try {
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ["hover", { id: "hover", label: "Hover", condition: "hover:hover" }],
        [
          "hover-none",
          { id: "hover-none", label: "Hover None", condition: "hover:none" },
        ],
        [
          "pointer",
          { id: "pointer", label: "Pointer", condition: "pointer:coarse" },
        ],
        [
          "rm-hover",
          {
            id: "rm-hover",
            label: "RM Hover",
            condition: "(prefers-reduced-motion: reduce) and (hover: hover)",
          },
        ],
        [
          "rm-pointer",
          {
            id: "rm-pointer",
            label: "RM Pointer",
            condition: "(prefers-reduced-motion: reduce) and (pointer: coarse)",
          },
        ],
      ])
    );
    $instances.set(
      new Map([
        [
          "rm-cond-card",
          {
            type: "instance",
            id: "rm-cond-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([["rm-cond-local", { type: "local", id: "rm-cond-local" }]])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "rm-cond-card",
          { instanceId: "rm-cond-card", values: ["rm-cond-local"] },
        ],
      ])
    );
    $styles.set(
      createStylesMap([
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "spin" },
        }),
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "base",
          state: ":hover",
          property: "animationName",
          value: { type: "unparsed", value: "spin-hover" },
        }),
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "rm-hover",
          property: "animationDuration",
          value: { type: "unit", value: 0.1, unit: "s" },
        }),
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "rm-pointer",
          property: "animationDuration",
          value: { type: "unit", value: 0.2, unit: "s" },
        }),
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "rm-hover",
          state: ":hover",
          property: "animationDuration",
          value: { type: "unit", value: 0.3, unit: "s" },
        }),
        createStyleDecl({
          styleSourceId: "rm-cond-local",
          breakpointId: "rm-pointer",
          state: ":hover",
          property: "animationDuration",
          value: { type: "unit", value: 0.4, unit: "s" },
        }),
      ])
    );
    $allSelectedInstanceSelectors.set([["rm-cond-card"]]);
    $selectedStyleState.set(":hover");
    $selectedBreakpointId.set("hover");

    // When hover:hover is selected, rm-hover simplifies to (prefers-reduced-motion:reduce)
    // while rm-pointer keeps its pointer:coarse constraint.
    expect(userExplicitReducedMotionSheet.cssText).toMatch(
      /@media \(prefers-reduced-motion:reduce\) \{[\s\S]*0\.1s/
    );
    expect(userExplicitReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce) and (pointer: coarse)"
    );
    expect(stateExplicitReducedMotionSheet.cssText).toMatch(
      /@media \(prefers-reduced-motion:reduce\) \{[\s\S]*0\.3s/
    );
    expect(stateExplicitReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce) and (pointer: coarse)"
    );
    expect(userReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );
    expect(stateReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );

    const userRmRenderSpy = vi.spyOn(userReducedMotionSheet, "render");
    const explicitRmRenderSpy = vi.spyOn(
      userExplicitReducedMotionSheet,
      "render"
    );
    const stateRmRenderSpy = vi.spyOn(stateReducedMotionSheet, "render");
    const stateExplicitRmRenderSpy = vi.spyOn(
      stateExplicitReducedMotionSheet,
      "render"
    );

    // Switching to another non-reduced-motion condition (pointer:coarse) refreshes
    // automatic and explicit reduced-motion sheets and swaps the simplified media rules.
    $selectedBreakpointId.set("pointer");
    expect(userRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(explicitRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(stateRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(stateExplicitRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(userExplicitReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce) and (hover: hover)"
    );
    expect(userExplicitReducedMotionSheet.cssText).toMatch(
      /@media \(prefers-reduced-motion:reduce\) \{[\s\S]*0\.2s/
    );
    expect(stateExplicitReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce) and (hover: hover)"
    );
    expect(stateExplicitReducedMotionSheet.cssText).toMatch(
      /@media \(prefers-reduced-motion:reduce\) \{[\s\S]*0\.4s/
    );
    expect(userReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );
    expect(stateReducedMotionSheet.cssText).toContain(
      "@media (prefers-reduced-motion: reduce)"
    );

    // Switching to hover:none disables the rm-hover compound rule via `not all`.
    $selectedBreakpointId.set("hover-none");
    expect(userExplicitReducedMotionSheet.cssText).toMatch(
      /@media not all \{[\s\S]*0\.1s/
    );
    expect(stateExplicitReducedMotionSheet.cssText).toMatch(
      /@media not all \{[\s\S]*0\.3s/
    );

    // Switching between width-only breakpoints still skips reduced-motion rebuilds.
    $selectedBreakpointId.set("base");
    userRmRenderSpy.mockClear();
    explicitRmRenderSpy.mockClear();
    stateRmRenderSpy.mockClear();
    $selectedBreakpointId.set("mobile");
    $selectedBreakpointId.set("base");
    expect(userRmRenderSpy).not.toHaveBeenCalled();
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();
    expect(stateRmRenderSpy).not.toHaveBeenCalled();

    // Clearing the selected state updates only the state sheet, and subsequent
    // condition switches while no state is selected do not re-clear it.
    $selectedStyleState.set(undefined);
    expect(userRmRenderSpy).not.toHaveBeenCalled();
    expect(explicitRmRenderSpy).not.toHaveBeenCalled();
    expect(stateRmRenderSpy).toHaveBeenCalledTimes(1);
    expect(stateReducedMotionSheet.cssText).toBe("");

    stateRmRenderSpy.mockClear();
    $selectedBreakpointId.set("hover");
    $selectedBreakpointId.set("pointer");
    expect(stateRmRenderSpy).not.toHaveBeenCalled();

    userRmRenderSpy.mockRestore();
    explicitRmRenderSpy.mockRestore();
    stateRmRenderSpy.mockRestore();
    stateExplicitRmRenderSpy.mockRestore();
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    restoreStores();
  }
});

test("skips tag stylesheet rebuilds and root keyframes scans on unrelated ephemeral edits and canvas clicks", () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );
  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeEphemeral = subscribeEphemeralStyle();
  try {
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $selectedBreakpointId.set("base");
    $instances.set(
      new Map([
        [
          "body",
          {
            type: "instance",
            id: "body",
            component: "Body",
            children: [
              { type: "id", value: "box-1" },
              { type: "id", value: "box-2" },
            ],
          },
        ],
        [
          "box-1",
          { type: "instance", id: "box-1", component: "Box", children: [] },
        ],
        [
          "box-2",
          { type: "instance", id: "box-2", component: "Box", children: [] },
        ],
      ])
    );
    const tagId = getTagStyleId("div");
    $styleSources.set(
      new Map([
        [tagId, { type: "tag", id: tagId, tag: "div" }],
        ["root-local", { type: "local", id: "root-local" }],
        ["box-1-local", { type: "local", id: "box-1-local" }],
        ["box-2-local", { type: "local", id: "box-2-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box-1", { instanceId: "box-1", values: ["box-1-local"] }],
        ["box-2", { instanceId: "box-2", values: ["box-2-local"] }],
      ])
    );
    const stylesMap = new Map<string, StyleDecl>([
      [
        `${tagId}:base:color:`,
        {
          styleSourceId: tagId,
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "black" },
        },
      ],
      [
        "root-local:base:@keyframes fadeIn:",
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
          value: {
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
          },
        },
      ],
    ]);
    $styles.set(stylesMap);
    $allSelectedInstanceSelectors.set([["box-1", "body"]]);

    const tagExplicitRenderSpy = vi.spyOn(
      tagExplicitReducedMotionSheet,
      "render"
    );
    const stylesValuesSpy = vi.spyOn(stylesMap, "values");

    // 1. Scrubbing an unrelated Box style (padding) must not rebuild tag sheets or rescan $styles for keyframes
    $ephemeralStyles.set([
      {
        styleSourceId: "box-1-local",
        breakpointId: "base",
        property: "paddingTop",
        value: { type: "unit", unit: "px", value: 12 },
      },
    ]);
    $ephemeralStyles.set([
      {
        styleSourceId: "box-1-local",
        breakpointId: "base",
        property: "paddingTop",
        value: { type: "unit", unit: "px", value: 16 },
      },
    ]);
    expect(tagExplicitRenderSpy).not.toHaveBeenCalled();
    expect(stylesValuesSpy).not.toHaveBeenCalled();

    $ephemeralStyles.set([]);
    expect(tagExplicitRenderSpy).not.toHaveBeenCalled();

    // 2. Clicking between instances on the canvas must not rescan $styles for keyframes
    stylesValuesSpy.mockClear();
    $allSelectedInstanceSelectors.set([["box-2", "body"]]);
    $allSelectedInstanceSelectors.set([["box-1", "body"]]);
    expect(stylesValuesSpy).not.toHaveBeenCalled();

    // 3. Actual ephemeral tag edit still rebuilds tag sheets
    $ephemeralStyles.set([
      {
        styleSourceId: tagId,
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "red" },
      },
    ]);
    expect(tagExplicitRenderSpy).toHaveBeenCalledTimes(1);

    tagExplicitRenderSpy.mockRestore();
    stylesValuesSpy.mockRestore();
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeStyles();
    restoreStores();
  }
});

test("distinguishes empty live reset from final unsubscribe when no user or state sheet targets exist", async () => {
  const restoreStores = createStoreRestorer(
    saveStore($ephemeralStyles),
    saveStore($breakpoints),
    saveStore($instances),
    saveStore($styleSources),
    saveStore($styleSourceSelections),
    saveStore($styles),
    saveStore($allSelectedInstanceSelectors),
    saveStore($selectedBreakpointId),
    saveStore($selectedStyleState)
  );

  mountStyles();
  const unsubscribeStyles = subscribeStyles();
  const unsubscribeState = subscribeStateStyles();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.advanceTimersByTime(200);

  const cardEl = document.createElement("div");
  cardEl.setAttribute("data-ws-id", "empty-reset-card");
  cardEl.setAttribute(selectorIdAttribute, "empty-reset-card");
  document.body.appendChild(cardEl);

  const stateRenderSpies = [
    vi.spyOn(stateSheet, "render"),
    vi.spyOn(tagStateSheet, "render"),
    vi.spyOn(stateExplicitReducedMotionSheet, "render"),
    vi.spyOn(tagStateExplicitReducedMotionSheet, "render"),
  ];
  const stageLocalColor = (color: string) => {
    $styles.set(
      createStylesMap([
        createStyleDecl({
          styleSourceId: "empty-reset-local",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: color },
        }),
      ])
    );
    expect(getSheetCss("user-styles")).not.toContain(color);
    for (const spy of stateRenderSpies) {
      spy.mockClear();
    }
  };
  const expectStateRenders = (times: number) => {
    for (const spy of stateRenderSpies) {
      expect(spy).toHaveBeenCalledTimes(times);
    }
  };

  let unsubscribeEphemeral: (() => void) | undefined;

  try {
    const divTagId = getTagStyleId("div");
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          "empty-reset-card",
          {
            type: "instance",
            id: "empty-reset-card",
            component: "Box",
            tag: "div",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        [divTagId, { type: "tag", id: divTagId, tag: "div" }],
        ["empty-reset-local", { type: "local", id: "empty-reset-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "empty-reset-card",
          { instanceId: "empty-reset-card", values: ["empty-reset-local"] },
        ],
      ])
    );
    $styles.set(
      createStylesMap([
        createStyleDecl({
          styleSourceId: "empty-reset-local",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "blue" },
        }),
        createStyleDecl({
          styleSourceId: "empty-reset-local",
          breakpointId: "base",
          state: ":hover",
          property: "backgroundColor",
          value: { type: "keyword", value: "green" },
        }),
      ])
    );
    $allSelectedInstanceSelectors.set([["empty-reset-card"]]);
    $selectedBreakpointId.set("base");
    $selectedStyleState.set(":hover");
    await flushAnimationFrames();

    const tagBaseDecl = createStyleDecl({
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "letterSpacing",
      value: { type: "unit", unit: "px", value: 2 },
    });
    const tagBaseProp = getEphemeralProperty(tagBaseDecl);
    const activateTagBasePreview = () => {
      $ephemeralStyles.set([tagBaseDecl]);
      expect(document.body.getAttribute("inert")).toBe("true");
      vi.advanceTimersByTime(500);
      expect(document.body.getAttribute("inert")).toBe("true");
      expect(document.documentElement.style.getPropertyValue(tagBaseProp)).toBe(
        "2px"
      );
      expect(cardEl.style.getPropertyValue(tagBaseProp)).toBe("2px");
    };
    const expectTagBasePreviewCleared = () => {
      vi.advanceTimersByTime(350);
      expect(document.body.hasAttribute("inert")).toBe(false);
      expect(document.documentElement.style.getPropertyValue(tagBaseProp)).toBe(
        ""
      );
      expect(cardEl.style.getPropertyValue(tagBaseProp)).toBe("");
    };

    // 1. Empty live reset from a clean state (initial [] subscription with valid selection)
    //    flushes userSheet and re-renders all four state sheets.
    $ephemeralStyles.set([]);
    stageLocalColor("crimson");
    unsubscribeEphemeral = subscribeEphemeralStyle();
    expect(getSheetCss("user-styles")).toContain("crimson");
    expectStateRenders(1);

    // 2. Final unsubscribe from a clean state is a no-op even with a valid selection.
    stageLocalColor("orange");
    unsubscribeEphemeral();
    unsubscribeEphemeral = undefined;
    expect(getSheetCss("user-styles")).not.toContain("orange");
    expectStateRenders(0);

    // 3. Live empty reset after a non-user/non-state target (tag base style) resets inert,
    //    clears DOM custom properties, and still flushes userSheet and state sheets.
    await flushAnimationFrames();
    expect(getSheetCss("user-styles")).toContain("orange");
    unsubscribeEphemeral = subscribeEphemeralStyle();
    activateTagBasePreview();
    stageLocalColor("purple");
    $ephemeralStyles.set([]);
    expectTagBasePreviewCleared();
    expect(getSheetCss("user-styles")).toContain("purple");
    expectStateRenders(1);

    // 4. Final unsubscribe while only a non-user/non-state target is active resets inert and
    //    clears DOM properties without gratuitously re-rendering userSheet or state sheets.
    activateTagBasePreview();
    stageLocalColor("teal");
    unsubscribeEphemeral();
    unsubscribeEphemeral = undefined;
    expectTagBasePreviewCleared();
    expect(getSheetCss("user-styles")).not.toContain("teal");
    expectStateRenders(0);
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral?.();
    unsubscribeState();
    unsubscribeStyles();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    for (const spy of stateRenderSpies) {
      spy.mockRestore();
    }
    cardEl.remove();
    restoreStores();
  }
});

test("subscribeStyles initializes cleanly with a prepopulated root style selection and orders :root before theme rules", async () => {
  const previous = {
    breakpoints: $breakpoints.get(),
    styles: $styles.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleManager: $styleManager.get(),
  };
  mountStyles();
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $styleSources.set(
    new Map([
      ["root-local", { id: "root-local", type: "local" }],
      [
        "theme-dark-token",
        { id: "theme-dark-token", type: "token", name: "Dark" },
      ],
      ["box-local", { id: "box-local", type: "local" }],
    ])
  );
  $styles.set(
    new Map([
      [
        "root-local:base:--surface:",
        createStyleDecl({
          styleSourceId: "root-local",
          property: "--surface",
          value: { type: "unparsed", value: "white" },
        }),
      ],
      [
        "theme-dark-token:base:--surface:",
        createStyleDecl({
          styleSourceId: "theme-dark-token",
          property: "--surface",
          value: { type: "unparsed", value: "black" },
        }),
      ],
      [
        "box-local:base:color:",
        createStyleDecl({
          styleSourceId: "box-local",
          property: "color",
          value: { type: "keyword", value: "blue" },
        }),
      ],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["box-1", { instanceId: "box-1", values: ["box-local"] }],
    ])
  );
  $styleManager.set({
    groups: [],
    themes: [
      { id: "theme-dark", name: "dark", tokenIds: ["theme-dark-token"] },
    ],
    activeThemeId: "theme-dark",
  });

  let unsubscribe: (() => void) | undefined;
  try {
    expect(() => {
      unsubscribe = subscribeStyles();
    }).not.toThrow();

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 60));

    const cssText =
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";
    const rootIndex = cssText.indexOf(":root");
    const themeIndex = cssText.indexOf('[data-theme="dark"]');
    const boxIndex = cssText.indexOf('[data-ws-id="box-1"]');
    expect(rootIndex).toBeGreaterThanOrEqual(0);
    expect(themeIndex).toBeGreaterThan(rootIndex);
    expect(boxIndex).toBeGreaterThan(themeIndex);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  } finally {
    unsubscribe?.();
    $styleManager.set(previous.styleManager);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $styles.set(previous.styles);
    $breakpoints.set(previous.breakpoints);
  }
});
