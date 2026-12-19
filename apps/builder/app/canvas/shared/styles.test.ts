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

test("canvas styles emit Global Root local @keyframes and ignore token, non-root, tag, and stateful @keyframes", async () => {
  const previous = {
    breakpoints: $breakpoints.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styles: $styles.get(),
  };
  mountStyles();
  const unsubscribe = subscribeStyles();
  try {
    const kfValue: Extract<StyleDecl["value"], { type: "keyframes" }> = {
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
      new Map([
        ["root-local:base:@keyframes fadeIn:", rootGlobalKf],
        ["root-local:mobile:@keyframes mobilePop:", rootMobileKf],
        ["root-local:base:@keyframes invalidStateful::hover", rootStatefulKf],
        ["root-token:base:@keyframes tokenAnim:", rootTokenKf],
        ["box-local:base:@keyframes nonRootAnim:", boxKf],
        ["tag-div:base:@keyframes tagAnim:", tagKf],
        ["box-local:base:animationName:", animDecl],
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
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $breakpoints.set(previous.breakpoints);
  }
});

test("ephemeral keyframe preview updates Global Root local keyframes and cleans dropped local preview declarations", async () => {
  const previous = {
    breakpoints: $breakpoints.get(),
    instances: $instances.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styles: $styles.get(),
    selectedSelectors: $allSelectedInstanceSelectors.get(),
    ephemeralStyles: $ephemeralStyles.get(),
  };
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

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const getUserCss = () =>
      document.querySelector('style[data-webstudio="user-styles"]')
        ?.textContent ?? "";

    expect(getUserCss()).toContain("@keyframes shared {");
    expect(getUserCss()).toContain("opacity: 0.9");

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
    expect(getUserCss()).toContain("opacity: 0.25");
    expect(getUserCss()).not.toContain("opacity: 0.9");

    $ephemeralStyles.set([]);
    expect(getUserCss()).toContain("opacity: 0.9");
    expect(getUserCss()).not.toContain("opacity: 0.25");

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
    expect(getUserCss()).not.toContain("@keyframes shared {");
    $ephemeralStyles.set([]);
    expect(getUserCss()).toContain("@keyframes shared {");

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
    $allSelectedInstanceSelectors.set(previous.selectedSelectors);
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $instances.set(previous.instances);
    $breakpoints.set(previous.breakpoints);
    $ephemeralStyles.set(previous.ephemeralStyles);
  }
});

test("canvas CSS renderer paths skip malformed keyframes values on non-keyframes properties", async () => {
  const previous = {
    breakpoints: $breakpoints.get(),
    instances: $instances.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styles: $styles.get(),
    selectedSelectors: $allSelectedInstanceSelectors.get(),
    selectedStyleState: $selectedStyleState.get(),
    ephemeralStyles: $ephemeralStyles.get(),
  };
  const malformedKfValue: Extract<StyleDecl["value"], { type: "keyframes" }> = {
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
      new Map([
        ["box-local:base:color:", malformedUserDecl],
        [`${tagStyleId}:base:color:`, malformedTagDecl],
        ["box-local:base:display:", validUserDecl],
        [`${tagStyleId}:base:display:`, validTagDecl],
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
    const liveStateCss =
      document.querySelector('style[data-webstudio="state-styles"]')
        ?.textContent ?? "";
    expect(liveStateCss).not.toContain("color:");
    expect(liveStateCss).not.toContain("opacity");
  } finally {
    $ephemeralStyles.set([]);
    unsubscribeEphemeral();
    unsubscribeState();
    unsubscribeStyles();
    $allSelectedInstanceSelectors.set(previous.selectedSelectors);
    $selectedStyleState.set(previous.selectedStyleState);
    $styles.set(previous.styles);
    $styleSourceSelections.set(previous.styleSourceSelections);
    $styleSources.set(previous.styleSources);
    $instances.set(previous.instances);
    $breakpoints.set(previous.breakpoints);
    $ephemeralStyles.set(previous.ephemeralStyles);
  }
});
