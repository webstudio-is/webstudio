import { describe, test, expect } from "vitest";
import type { Instance, StyleDecl } from "@webstudio-is/sdk";
import {
  descendantComponent,
  getTagStyleId,
  ROOT_INSTANCE_ID,
  rootComponent,
} from "@webstudio-is/sdk";
import {
  createRegularStyleSheet,
  FakeStyleElement,
  getScopedKeyframesCssName,
} from "@webstudio-is/css-engine";

// polyfill CSS.escape for Node environment
import "css.escape";

import { $ephemeralStyles } from "../stores";
import {
  $selectedStyleState,
  $temporaryTagStyleId,
} from "~/shared/nano-states";
import { $allSelectedInstanceSelectors } from "~/shared/nano-states/instance-selection";
import {
  $breakpoints,
  $instances,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import { __testing__, mountStyles, subscribeStyles } from "./styles";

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
  const previous = {
    instances: $instances.get(),
    breakpoints: $breakpoints.get(),
    styles: $styles.get(),
    temporaryTagStyleId: $temporaryTagStyleId.get(),
    selectedStyleState: $selectedStyleState.get(),
    selections: $allSelectedInstanceSelectors.get(),
  };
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
      document.querySelector('style[data-webstudio="state-styles"]')
        ?.textContent
    ).toContain("var(");

    $ephemeralStyles.set([]);
    expect(document.documentElement.style.getPropertyValue(property)).toBe("");
    expect(
      document.querySelector('style[data-webstudio="state-styles"]')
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
      document.querySelector('style[data-webstudio="state-styles"]')
        ?.textContent
    ).toContain(
      ':where([data-ws-id="ephemeral-tag-test"]):is(p, p:hover) .button'
    );
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    $allSelectedInstanceSelectors.set(previous.selections);
    $selectedStyleState.set(previous.selectedStyleState);
    $temporaryTagStyleId.set(previous.temporaryTagStyleId);
    $instances.set(previous.instances);
    $styles.set(previous.styles);
    $breakpoints.set(previous.breakpoints);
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
    expect(result.get("dark")).toEqual({ mediaType: "all" });
  });

  test("simulates non-matching same-feature condition as not all", () => {
    const result = simulateConditionBreakpoints({
      breakpoints: [base, dark, light],
      selectedBreakpoint: dark,
    });
    expect(result.get("light")).toEqual({ mediaType: "not all" });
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
});

test("canvas user-styles emits scoped @keyframes and rewrites animation-name", async () => {
  const previous = {
    breakpoints: $breakpoints.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styles: $styles.get(),
  };
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const kfDecl = createStyleDecl({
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
    });
    const animDecl = createStyleDecl({
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    });
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $styleSources.set(
      new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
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
    $styles.set(
      new Map([
        ["root-local:base:@keyframes fadeIn:", kfDecl],
        ["box-local:base:animationName:", animDecl],
      ])
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const scopedName = getScopedKeyframesCssName({
      styleSourceId: "root-local",
      breakpointId: "base",
      name: "fadeIn",
    });
    const cssText =
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";
    expect(cssText).toContain(`@keyframes ${scopedName}`);
    expect(cssText).toContain(`--ws-kf-fadeIn: ${scopedName}`);
    expect(cssText).toContain("var(--ws-kf-fadeIn, fadeIn)");
  } finally {
    unsubscribe();
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $breakpoints.set(previous.breakpoints);
  }
});

test("canvas styles rewrite animation shorthand only for in-scope keyframes and isolate siblings", async () => {
  const previous = {
    instances: $instances.get(),
    styles: $styles.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleSources: $styleSources.get(),
    breakpoints: $breakpoints.get(),
  };
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const pulseKfDecl = createStyleDecl({
      styleSourceId: "cardA-local",
      breakpointId: "base",
      property: "@keyframes pulse",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
          },
        ],
      },
    });
    const sharedTokenAnimDecl = {
      styleSourceId: "shared-token",
      breakpointId: "base",
      property: "animation",
      value: {
        type: "unparsed",
        value: "pulse 1s ease-in, externalSpin 2s linear",
      },
    } as unknown as StyleDecl;
    const childAAnimDecl = {
      styleSourceId: "childA-local",
      breakpointId: "base",
      property: "animation",
      value: {
        type: "unparsed",
        value: "pulse 500ms ease-out",
      },
    } as unknown as StyleDecl;
    const cardBAnimNameDecl = createStyleDecl({
      styleSourceId: "cardB-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "pulse" },
    });

    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          "page",
          {
            type: "instance",
            id: "page",
            component: "Body",
            children: [
              { type: "id", value: "cardA" },
              { type: "id", value: "cardB" },
            ],
          },
        ],
        [
          "cardA",
          {
            type: "instance",
            id: "cardA",
            component: "Box",
            children: [{ type: "id", value: "childA" }],
          },
        ],
        [
          "childA",
          {
            type: "instance",
            id: "childA",
            component: "Box",
            children: [],
          },
        ],
        [
          "cardB",
          {
            type: "instance",
            id: "cardB",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["cardA-local", { type: "local", id: "cardA-local" }],
        ["childA-local", { type: "local", id: "childA-local" }],
        ["cardB-local", { type: "local", id: "cardB-local" }],
        ["shared-token", { type: "token", id: "shared-token", name: "Shared" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          "cardA",
          { instanceId: "cardA", values: ["shared-token", "cardA-local"] },
        ],
        ["childA", { instanceId: "childA", values: ["childA-local"] }],
        [
          "cardB",
          { instanceId: "cardB", values: ["shared-token", "cardB-local"] },
        ],
      ])
    );
    $styles.set(
      new Map([
        ["cardA-local:base:@keyframes pulse:", pulseKfDecl],
        ["shared-token:base:animation:", sharedTokenAnimDecl],
        ["childA-local:base:animation:", childAAnimDecl],
        ["cardB-local:base:animationName:", cardBAnimNameDecl],
      ])
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const cssText =
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";

    const getBlock = (id: string) => {
      const marker = `[data-ws-id="${id}"] {`;
      const start = cssText.indexOf(marker);
      const end = start === -1 ? -1 : cssText.indexOf("}", start);
      return start === -1 || end === -1 ? "" : cssText.slice(start, end + 1);
    };

    const cardABlock = getBlock("cardA");
    const childABlock = getBlock("childA");
    const cardBBlock = getBlock("cardB");

    // cardA and childA bind in-scope pulse and keep externalSpin raw
    expect(cardABlock).toContain(
      "var(--ws-kf-pulse, pulse) 1s ease-in, externalSpin 2s linear"
    );
    expect(childABlock).toContain("var(--ws-kf-pulse, pulse) 500ms ease-out");

    // Sibling cardB must NOT bind out-of-scope pulse in either shorthand or animation-name
    expect(cardBBlock).toContain("pulse 1s ease-in, externalSpin 2s linear");
    expect(cardBBlock).not.toContain("var(--ws-kf-pulse");

    // Moving cardB inside cardA brings pulse into scope; moving it back reverts
    $instances.set(
      new Map([
        [
          "page",
          {
            type: "instance",
            id: "page",
            component: "Body",
            children: [{ type: "id", value: "cardA" }],
          },
        ],
        [
          "cardA",
          {
            type: "instance",
            id: "cardA",
            component: "Box",
            children: [
              { type: "id", value: "childA" },
              { type: "id", value: "cardB" },
            ],
          },
        ],
        [
          "childA",
          {
            type: "instance",
            id: "childA",
            component: "Box",
            children: [],
          },
        ],
        [
          "cardB",
          {
            type: "instance",
            id: "cardB",
            component: "Box",
            children: [],
          },
        ],
      ])
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const movedCssText =
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";
    const movedStart = movedCssText.indexOf('[data-ws-id="cardB"] {');
    const movedEnd =
      movedStart === -1 ? -1 : movedCssText.indexOf("}", movedStart);
    const movedCardBBlock =
      movedStart === -1 || movedEnd === -1
        ? ""
        : movedCssText.slice(movedStart, movedEnd + 1);
    expect(movedCardBBlock).toContain(
      "var(--ws-kf-pulse, pulse) 1s ease-in, externalSpin 2s linear"
    );
    expect(movedCardBBlock).toContain("var(--ws-kf-pulse, pulse)");
  } finally {
    unsubscribe();
    $instances.set(previous.instances);
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $breakpoints.set(previous.breakpoints);
  }
});

test("canvas styles bind overlapping mobile/hover/ancestor-state keyframes with fallback and isolate disjoint contexts", async () => {
  const previous = {
    instances: $instances.get(),
    styles: $styles.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleSources: $styleSources.get(),
    breakpoints: $breakpoints.get(),
  };
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const kfValue: StyleDecl["value"] = {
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

    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
      ])
    );
    $instances.set(
      new Map([
        [
          "box",
          {
            type: "instance",
            id: "box",
            component: "Box",
            children: [{ type: "id", value: "child" }],
          },
        ],
        [
          "child",
          {
            type: "instance",
            id: "child",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
        ["child-local", { type: "local", id: "child-local" }],
        ["tag-div", { type: "tag", id: "tag-div", tag: "div" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["box-local"] }],
        ["child", { instanceId: "child", values: ["child-local"] }],
      ])
    );
    $styles.set(
      new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes baseFade:",
          createStyleDecl({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes baseFade",
            value: kfValue,
          }),
        ],
        [
          "box-local:base:@keyframes hoverGlow::hover",
          createStyleDecl({
            styleSourceId: "box-local",
            breakpointId: "base",
            state: ":hover",
            property: "@keyframes hoverGlow",
            value: kfValue,
          }),
        ],
        [
          "box-local:mobile:@keyframes mobilePop:",
          createStyleDecl({
            styleSourceId: "box-local",
            breakpointId: "mobile",
            property: "@keyframes mobilePop",
            value: kfValue,
          }),
        ],
        [
          "box-local:base:@keyframes beforeOnly:::before",
          createStyleDecl({
            styleSourceId: "box-local",
            breakpointId: "base",
            state: "::before",
            property: "@keyframes beforeOnly",
            value: kfValue,
          }),
        ],
        // Box base binds baseFade, hoverGlow (on hover), mobilePop (on mobile); does NOT bind beforeOnly
        [
          "box-local:base:animation:",
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "animation",
            value: {
              type: "unparsed",
              value:
                "baseFade 1s, hoverGlow 300ms ease, mobilePop 200ms, beforeOnly 100ms",
            },
          } as unknown as StyleDecl,
        ],
        // Child base inherits ancestor box:hover hoverGlow and box mobile mobilePop, not box::before
        [
          "child-local:base:animation:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animation",
            value: {
              type: "unparsed",
              value: "hoverGlow 300ms, mobilePop 200ms, beforeOnly 100ms",
            },
          } as unknown as StyleDecl,
        ],
        // Child desktop (min 1280) is disjoint from mobilePop (max 767)
        [
          "child-local:desktop:animationName:",
          createStyleDecl({
            styleSourceId: "child-local",
            breakpointId: "desktop",
            property: "animationName",
            value: { type: "unparsed", value: "baseFade, mobilePop" },
          }),
        ],
        // Tag div: mobile-only keyframe binds on base tag rule, NOT on disjoint desktop tag rule
        [
          "tag-div:mobile:@keyframes tagMobile:",
          createStyleDecl({
            styleSourceId: "tag-div",
            breakpointId: "mobile",
            property: "@keyframes tagMobile",
            value: kfValue,
          }),
        ],
        [
          "tag-div:base:animationName:",
          createStyleDecl({
            styleSourceId: "tag-div",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "baseFade, tagMobile" },
          }),
        ],
        [
          "tag-div:desktop:animationName:",
          createStyleDecl({
            styleSourceId: "tag-div",
            breakpointId: "desktop",
            property: "animationName",
            value: { type: "unparsed", value: "baseFade, tagMobile" },
          }),
        ],
      ])
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const userCss =
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";
    const tagCss =
      document.querySelector('style[data-webstudio="tag-style-styles"]')
        ?.textContent ?? "";

    // Box base binds overlapping baseFade, hoverGlow, mobilePop; keeps beforeOnly raw
    expect(userCss).toContain(
      "var(--ws-kf-baseFade, baseFade) 1s, var(--ws-kf-hoverGlow, hoverGlow) 300ms ease, var(--ws-kf-mobilePop, mobilePop) 200ms, beforeOnly 100ms"
    );
    // Child base inherits box:hover and mobilePop; keeps beforeOnly raw
    expect(userCss).toContain(
      "var(--ws-kf-hoverGlow, hoverGlow) 300ms, var(--ws-kf-mobilePop, mobilePop) 200ms, beforeOnly 100ms"
    );
    // Child desktop is disjoint from mobilePop
    expect(userCss).toContain("var(--ws-kf-baseFade, baseFade), mobilePop");
    // Tag div: base binds tagMobile, desktop keeps tagMobile raw
    expect(tagCss).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), var(--ws-kf-tagMobile, tagMobile)"
    );
    expect(tagCss).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), tagMobile"
    );
  } finally {
    unsubscribe();
    $instances.set(previous.instances);
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $breakpoints.set(previous.breakpoints);
  }
});

test("canvas tag styles bind keyframes defined on an ancestor of any matching tag instance", async () => {
  const previous = {
    instances: $instances.get(),
    styles: $styles.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleSources: $styleSources.get(),
    breakpoints: $breakpoints.get(),
  };
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const pulseKf: StyleDecl["value"] = {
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

    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $instances.set(
      new Map([
        [
          "page",
          {
            type: "instance",
            id: "page",
            component: "ws:element",
            tag: "body",
            children: [
              { type: "id", value: "sectionA" },
              { type: "id", value: "sectionB" },
            ],
          },
        ],
        [
          "sectionA",
          {
            type: "instance",
            id: "sectionA",
            component: "ws:element",
            tag: "section",
            children: [{ type: "id", value: "divInA" }],
          },
        ],
        [
          "divInA",
          {
            type: "instance",
            id: "divInA",
            component: "ws:element",
            tag: "div",
            children: [],
          },
        ],
        [
          "sectionB",
          {
            type: "instance",
            id: "sectionB",
            component: "ws:element",
            tag: "section",
            children: [
              { type: "id", value: "divInB" },
              { type: "id", value: "spanInB" },
            ],
          },
        ],
        [
          "divInB",
          {
            type: "instance",
            id: "divInB",
            component: "ws:element",
            tag: "div",
            children: [],
          },
        ],
        [
          "spanInB",
          {
            type: "instance",
            id: "spanInB",
            component: "ws:element",
            tag: "span",
            children: [],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["sectionA-local", { type: "local", id: "sectionA-local" }],
        ["tag-div", { type: "tag", id: "tag-div", tag: "div" }],
        ["tag-span", { type: "tag", id: "tag-span", tag: "span" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        ["sectionA", { instanceId: "sectionA", values: ["sectionA-local"] }],
      ])
    );
    $styles.set(
      new Map<string, StyleDecl>([
        [
          "sectionA-local:base:@keyframes pulse:",
          createStyleDecl({
            styleSourceId: "sectionA-local",
            breakpointId: "base",
            property: "@keyframes pulse",
            value: pulseKf,
          }),
        ],
        [
          "tag-div:base:animationName:",
          createStyleDecl({
            styleSourceId: "tag-div",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "pulse" },
          }),
        ],
        [
          "tag-span:base:animationName:",
          createStyleDecl({
            styleSourceId: "tag-span",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "pulse" },
          }),
        ],
      ])
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const tagCss =
      document.querySelector('style[data-webstudio="tag-style-styles"]')
        ?.textContent ?? "";
    expect(tagCss).toContain(
      "div {\n    animation-name: var(--ws-kf-pulse, pulse)"
    );
    expect(tagCss).toContain("span {\n    animation-name: pulse");
  } finally {
    unsubscribe();
    $instances.set(previous.instances);
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $breakpoints.set(previous.breakpoints);
  }
});
