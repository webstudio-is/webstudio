import type { JSX } from "react";
import { describe, expect, test, vi } from "vitest";
import type { HtmlTags } from "@webstudio-is/html-data";
import {
  type Breakpoint,
  type Styles,
  type StyleSourceSelections,
  type Instance,
  type StyleDecl,
  getStyleDeclKey,
  getTagStyleId,
} from "@webstudio-is/sdk";
import {
  createTemplateComponentFixture,
  renderData,
} from "@webstudio-is/template";
import { camelCaseProperty, parseCss } from "@webstudio-is/css-data";
import {
  styleValue,
  type ColorValue,
  type CssProperty,
  type LayersValue,
  type ShadowValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  type StyleObjectModel,
  getComputedStyleDecl,
  getPresetStyleDeclKey,
  indexNestedTagStyles,
  indexStyleSourceSelectionOrder,
} from "./style-object-model";

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const Heading = createTemplateComponentFixture("Heading");
const Input = createTemplateComponentFixture("Input");
const Span = createTemplateComponentFixture("Span");

/**
 * Create model fixture with a few features
 *
 * presets
 * - each selector is a tag name
 *
 * css
 * - each selector is style source id
 * - media prelude is breakpoint id
 *
 * jsx
 * - ws:id - instance id
 * - ws:tag - instance tag
 * - class - the list of style source ids
 */
const createModel = ({
  presets,
  css,
  jsx,
  matchingBreakpoints,
  matchingStates,
}: {
  presets?: Record<string, string>;
  css: string;
  jsx: JSX.Element;
  matchingBreakpoints?: Breakpoint["id"][];
  matchingStates?: Set<string>;
}): StyleObjectModel => {
  const instanceTags = new Map<Instance["id"], HtmlTags>();
  const { styles: parsedStyles } = parseCss(css, new Map());
  const styles: Styles = new Map();
  for (const { breakpoint, selector, state, property, value } of parsedStyles) {
    const styleDecl: StyleDecl = {
      styleSourceId: selector,
      breakpointId: breakpoint ?? "base",
      state,
      property: camelCaseProperty(property),
      value,
    };
    styles.set(getStyleDeclKey(styleDecl), styleDecl);
  }
  const { instances, props } = renderData(jsx);
  const styleSourceSelections: StyleSourceSelections = new Map();
  for (const prop of props.values()) {
    if (prop.name === "class" && prop.type === "string") {
      styleSourceSelections.set(prop.instanceId, {
        instanceId: prop.instanceId,
        values: prop.value.split(" "),
      });
    }
  }
  const instanceComponents = new Map<string, string>();
  for (const instance of instances.values()) {
    instanceComponents.set(instance.id, instance.component);
    instanceTags.set(instance.id, (instance.tag ?? "div") as HtmlTags);
  }
  const presetStyles = new Map<string, StyleValue>();
  for (const [componentName, css] of Object.entries(presets ?? {})) {
    const { styles: parsedStyles } = parseCss(css, new Map());
    for (const styleDecl of parsedStyles) {
      const key = getPresetStyleDeclKey({
        component: componentName,
        tag: styleDecl.selector,
        state: styleDecl.state,
        property: styleDecl.property,
      });
      presetStyles.set(key, styleDecl.value);
    }
  }
  return {
    styles,
    nestedTagStyles: indexNestedTagStyles(styles),
    tagStyleIds: new Map(),
    styleSourceSelections,
    styleSourceSelectionOrder: indexStyleSourceSelectionOrder(
      styleSourceSelections
    ),
    presetStyles,
    instanceTags,
    instanceComponents,
    matchingBreakpoints: matchingBreakpoints ?? ["base"],
    matchingStates: matchingStates ?? new Set(),
  };
};

const setStyle = (model: StyleObjectModel, declaration: StyleDecl) => {
  model.styles.set(getStyleDeclKey(declaration), declaration);
  model.nestedTagStyles = indexNestedTagStyles(model.styles);
};

test("use cascaded style when specified and fallback to initial value", () => {
  const model = createModel({
    css: `
      bodyLocal {
        width: 10px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  // cascaded property
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 10 });
  // initial for not inherited property
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "height" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
  // initial for inherited property
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "black" });
});

test("support initial keyword", () => {
  const model = createModel({
    css: `
      bodyLocal {
        width: initial;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
});

test("support inherit keyword", () => {
  const model = createModel({
    css: `
      level1Local {
        height: 20px;
      }
      level2Local {
        width: 10px;
      }
      level3Local {
        width: inherit;
        height: inherit;
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local">
          <Box ws:id="level3" class="level3Local"></Box>
        </Box>
      </Box>
    ),
  });
  const instanceSelector = ["level3", "level2", "level1"];
  // should inherit declared value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 10 });
  // should inherit initial value as height is not inherited
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "height" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
});

test("support unset keyword", () => {
  const model = createModel({
    css: `
      level1Local {
        color: blue;
        width: 10px;
      }
      level2Local {
        color: unset;
        width: unset;
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local"></Box>
      </Box>
    ),
  });
  const instanceSelector = ["level2", "level1"];
  // when property is not inherited use initial value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
  // when property is inherited use inherited value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "blue" });
});

test("inherit style from ancestors", () => {
  const model = createModel({
    css: `
      level1Local {
        color: blue;
        width: 10px;
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local">
          <Box ws:id="level3" class="level3Local"></Box>
        </Box>
      </Box>
    ),
  });
  const instanceSelector = ["level3", "level2", "level1"];
  // inherited value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "blue" });
  // not inherited value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
});

test("support currentcolor keyword", () => {
  const model = createModel({
    css: `
      level1Local {
        color: blue;
      }
      level2Local {
        /* support lower case */
        border-top-color: currentcolor;
        /* support camel case */
        background-color: currentColor;
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local"></Box>
      </Box>
    ),
  });
  const instanceSelector = ["level2", "level1"];
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector,
      property: "border-top-color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "blue" });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector,
      property: "background-color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "blue" });
});

test("in color property currentcolor is inherited", () => {
  const model = createModel({
    css: `
      level1Local {
        color: blue;
      }
      level2Local {
        color: currentcolor;
      }
      level3Local {
        color: currentcolor;
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local"></Box>
      </Box>
    ),
  });
  const instanceSelector = ["level3", "level2", "level1"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "blue" });
});

test("in root color property currentcolor is initial", () => {
  const model = createModel({
    css: `
      bodyLocal {
        color: currentcolor;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "black" });
});

test("support custom properties", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --my-property: blue;
        color: var(--my-property);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "--my-property" })
      .cascadedValue
  ).toEqual({ type: "unparsed", value: "blue" });
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "blue" });
});

test("compute single custom property without layers", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --gradient: linear-gradient(#fff, #000), linear-gradient(#000, #fff);
        background-image: var(--gradient);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "background-image",
    }).computedValue
  ).toEqual({
    type: "unparsed",
    value: "linear-gradient(#fff,#000),linear-gradient(#000,#fff)",
  });
});

test("support custom properties in layers", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --gradient-1: linear-gradient(#fff, #000);
        --gradient-2: linear-gradient(#000, #fff);
        background-image: var(--gradient-1), var(--gradient-2);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "background-image",
    }).computedValue
  ).toEqual({
    type: "layers",
    value: [
      { type: "unparsed", value: "linear-gradient(#fff,#000)" },
      { type: "unparsed", value: "linear-gradient(#000,#fff)" },
    ],
  });
});

test("parse single custom property without tuples", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --noise: contrast(300%) brightness(100%);
        filter: var(--noise);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "filter",
    }).computedValue
  ).toEqual({ type: "unparsed", value: "contrast(300%) brightness(100%)" });
});

test("compute custom properties in shadows", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --blur: 30px;
        --color: #ff0000;
        box-shadow: 10px 20px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const layers = model.styles.get("bodyLocal:base:boxShadow:")
    ?.value as LayersValue;
  const shadowValue = layers.value[0] as ShadowValue;
  shadowValue.blur = { type: "var", value: "blur" };
  shadowValue.color = { type: "var", value: "color" };
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "box-shadow",
    }).computedValue
  ).toEqual({
    type: "layers",
    value: [
      {
        type: "shadow",
        position: "outset",
        offsetX: { type: "unit", unit: "px", value: 10 },
        offsetY: { type: "unit", unit: "px", value: 20 },
        blur: { type: "unit", value: 30, unit: "px" },
        color: {
          type: "color",
          colorSpace: "hex",
          components: [1, 0, 0],
          alpha: 1,
        },
      },
    ],
  });
});

test("keeps schema-valid shadow values when shadow vars resolve to incompatible types", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --unit-only: 5px;
        box-shadow: 10px 20px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const layers = model.styles.get("bodyLocal:base:boxShadow:")
    ?.value as LayersValue;
  const shadowValue = layers.value[0] as ShadowValue;
  shadowValue.blur = { type: "var", value: "missing-blur" };
  shadowValue.color = { type: "var", value: "unit-only" };

  const computed = getComputedStyleDecl({
    model,
    instanceSelector: ["body"],
    property: "box-shadow",
  }).computedValue;
  expect(styleValue.safeParse(computed).success).toBe(true);
  expect(computed).toEqual({
    type: "layers",
    value: [
      {
        type: "shadow",
        position: "outset",
        offsetX: { type: "unit", unit: "px", value: 10 },
        offsetY: { type: "unit", unit: "px", value: 20 },
        blur: { type: "var", value: "missing-blur" },
        color: { type: "var", value: "unit-only" },
      },
    ],
  });
});

test("keeps schema-valid layers and tuples when var substitution resolves to nested containers", () => {
  const model = createModel({
    css: `
      bodyLocal {
        text-shadow: 1px 1px black;
      }
      boxLocal {
        text-shadow: var(--missing), 2px 2px red;
        transform-origin: var(--missing) 10px;
      }
    `,
    jsx: (
      <Body ws:id="body" class="bodyLocal">
        <Box ws:id="box" class="boxLocal"></Box>
      </Body>
    ),
  });

  const computedShadow = getComputedStyleDecl({
    model,
    instanceSelector: ["box", "body"],
    property: "text-shadow",
  }).computedValue;
  expect(styleValue.safeParse(computedShadow).success).toBe(true);
  expect(computedShadow).toEqual({
    type: "layers",
    value: [
      { type: "unparsed", value: "1px 1px black" },
      {
        type: "shadow",
        position: "outset",
        offsetX: { type: "unit", unit: "px", value: 2 },
        offsetY: { type: "unit", unit: "px", value: 2 },
        color: { type: "keyword", value: "red" },
      },
    ],
  });

  const computedOrigin = getComputedStyleDecl({
    model,
    instanceSelector: ["box", "body"],
    property: "transform-origin",
  }).computedValue;
  expect(styleValue.safeParse(computedOrigin).success).toBe(true);
  expect(computedOrigin).toEqual({
    type: "tuple",
    value: [
      { type: "unparsed", value: "50% 50% 0px" },
      { type: "unit", unit: "px", value: 10 },
    ],
  });
});

test("resolve custom property in color alpha channel", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --tw-opacity: 0.5;
        color: #ff0000;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  // Mutate the color value to have a VarValue alpha, simulating parsed
  // Tailwind output like `rgb(28 25 23 / var(--tw-opacity))`
  const colorDecl = model.styles.get("bodyLocal:base:color:")!;
  const colorValue = colorDecl.value as ColorValue;
  colorValue.alpha = {
    type: "var",
    value: "tw-opacity",
    fallback: { type: "unit", unit: "number", value: 1 },
  };
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "color",
    }).computedValue
  ).toEqual({
    type: "color",
    colorSpace: "hex",
    components: [1, 0, 0],
    alpha: 0.5,
  });
});

test("support custom properties in tuples", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --noise-1: contrast(300%);
        --noise-2: brightness(100%);
        filter: var(--noise-1) var(--noise-2);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "filter",
    }).computedValue
  ).toEqual({
    type: "tuple",
    value: [
      { type: "unparsed", value: "contrast(300%)" },
      { type: "unparsed", value: "brightness(100%)" },
    ],
  });
});

test("support custom properties in unparsed values", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --size: 10px;
        width: calc(var(--size) * 2);
        height: calc(var(--height, 20px) * 2);
        box-shadow: var(--size) red, var(--size) blue;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "width",
    }).computedValue
  ).toEqual({
    type: "unparsed",
    value: "calc(10px*2)",
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "height",
    }).computedValue
  ).toEqual({
    type: "unparsed",
    value: "calc(20px*2)",
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "box-shadow",
    }).computedValue
  ).toEqual({
    type: "layers",
    value: [
      { type: "unparsed", value: "10px red" },
      { type: "unparsed", value: "10px blue" },
    ],
  });
});

test("support empty custom properties", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --inset: ;
        box-shadow: var(--inset) red;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "--inset",
    }).computedValue
  ).toEqual({ type: "unparsed", value: "" });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "box-shadow",
    }).computedValue
  ).toEqual({
    type: "layers",
    value: [{ type: "unparsed", value: "red" }],
  });
});

test("use fallback value when custom property does not exist", () => {
  const model = createModel({
    css: `
      bodyLocal {
        color: var(--my-property, red);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "red" });
});

test("use initial value when custom property does not exist", () => {
  const model = createModel({
    css: `
      bodyLocal {
        color: var(--my-property);
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "black" });
});

test("use inherited value when custom property does not exist", () => {
  const model = createModel({
    css: `
      bodyLocal {
        color: red;
        width: fit-content;
      }
      boxLocal {
        color: var(--my-property);
        width: var(--my-property);
      }
    `,
    jsx: (
      <Body ws:id="body" class="bodyLocal">
        <Box ws:id="box" class="boxLocal"></Box>
      </Body>
    ),
  });
  const instanceSelector = ["box", "body"];
  // inherited property use inherited value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "red" });
  // not inherited property use initial value
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "keyword", value: "auto" });
});

test("inherit custom property", () => {
  const model = createModel({
    css: `
      level1Local {
        --my-property: blue;
      }
      level3Local {
        color: var(--my-property);
      }
    `,
    jsx: (
      <Box ws:id="level1" class="level1Local">
        <Box ws:id="level2" class="level2Local">
          <Box ws:id="level3" class="level3Local"></Box>
        </Box>
      </Box>
    ),
  });
  const instanceSelector = ["level3", "level2", "level1"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "--my-property" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "blue" });
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "blue" });
});

test("resolve dependency cycles in custom properties", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --color: red;
      }
      boxLocal {
        --color: var(--another);
        --another: var(--color);
        color: var(--color);
      }
    `,
    jsx: (
      <Body ws:id="body" class="bodyLocal">
        <Box ws:id="box" class="boxLocal"></Box>
      </Body>
    ),
  });
  const instanceSelector = ["box", "body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "keyword", value: "black" });
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "--color" })
      .usedValue
  ).toEqual({ type: "invalid", value: "" });
});

test("resolve non-cyclic references in custom properties", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --color: red;
        --another: var(--color);
      }
      boxLocal {
        --color: var(--another);
        color: var(--color);
      }
    `,
    jsx: (
      <Body ws:id="body" class="bodyLocal">
        <Box ws:id="box" class="boxLocal"></Box>
      </Body>
    ),
  });
  const instanceSelector = ["box", "body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "color" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "red" });
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "--color" })
      .usedValue
  ).toEqual({ type: "unparsed", value: "red" });
});

test("allow multiple usages of the same custom property", () => {
  const model = createModel({
    css: `
      bodyLocal {
        --gradient: linear-gradient(#fff, #000);
      }
      boxLocal {
        background-image: var(--gradient), var(--gradient);
      }
    `,
    jsx: (
      <Body ws:id="body" class="bodyLocal">
        <Box ws:id="box" class="boxLocal"></Box>
      </Body>
    ),
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box", "body"],
      property: "background-image",
    }).usedValue
  ).toEqual({
    type: "layers",
    value: [
      { type: "unparsed", value: "linear-gradient(#fff,#000)" },
      { type: "unparsed", value: "linear-gradient(#fff,#000)" },
    ],
  });
});

test("cascade value from matching breakpoints", () => {
  const model = createModel({
    css: `
      @media small {
        bodyLocal {
          width: 20px;
        }
      }
      @media large {
        bodyLocal {
          width: 30px;
        }
      }
      bodyLocal {
        width: 10px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingBreakpoints: ["base", "small", "large"],
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 30 });
});

test("ignore values from not matching breakpoints", () => {
  const model = createModel({
    css: `
      bodyLocal {
        width: 10px;
      }
      @media small {
        bodyLocal {
          width: 20px;
        }
      }
      @media large {
        bodyLocal {
          width: 30px;
        }
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    // large is not matching breakpoint
    matchingBreakpoints: ["base", "small"],
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 20 });
});

test("cascade value from matching style sources", () => {
  const model = createModel({
    css: `
      bodyLocal {
        width: 20px;
      }
      bodyToken {
        width: 10px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyToken bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  // the latest token value wins
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 20 });
});

test("cascade values with matching states", () => {
  const model = createModel({
    css: `
      bodyLocal:hover {
        width: 20px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingStates: new Set([":hover"]),
  });
  const instanceSelector = ["body"];
  // value with state wins
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 20 });
});

test("prefer stateless values over matching states", () => {
  const model = createModel({
    css: `
      bodyLocal {
        width: 10px;
      }
      bodyLocal:hover {
        width: 20px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingStates: new Set([":hover"]),
  });
  const instanceSelector = ["body"];
  // value with state wins
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 10 });
});

test("ignore values from not matching states", () => {
  const model = createModel({
    css: `
      bodyLocal:hover {
        width: 20px;
      }
      bodyLocal:focus {
        width: 30px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingStates: new Set([":hover"]),
  });
  const instanceSelector = ["body"];
  // ignore :focus state because it is not matching
  expect(
    getComputedStyleDecl({ model, instanceSelector, property: "width" })
      .usedValue
  ).toEqual({ type: "unit", unit: "px", value: 20 });
});

test("support html styles", () => {
  // @layer browser { body { display: block } }
  const model = createModel({
    css: "",
    jsx: (
      <Body ws:id="bodyId" ws:tag="body">
        <Span ws:id="spanId" ws:tag="span"></Span>
        <Heading ws:id="headingId" ws:tag="h1"></Heading>
      </Body>
    ),
  });
  // tag with browser styles
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["bodyId"],
      property: "display",
    }).usedValue
  ).toEqual({ type: "keyword", value: "block" });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["headingId", "bodyId"],
      property: "margin-top",
    }).usedValue
  ).toEqual({ type: "unit", value: 0.67, unit: "em" });
  // tag without browser styles
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["spanId"],
      property: "display",
    }).usedValue
  ).toEqual({ type: "keyword", value: "inline" });
});

test("support preset styles", () => {
  // @layer preset { body:hover { width: 100px } }
  const model = createModel({
    presets: {
      Body: `
        body {
          width: 100px;
        }
      `,
    },
    css: ``,
    jsx: <Body ws:id="body" ws:tag="body"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "width",
    }).usedValue
  ).toEqual({ type: "unit", value: 100, unit: "px" });
});

test("ignore values from not matching states in preset styles", () => {
  // @layer preset {
  //   body { color: red }
  //   body:focus { color: blue }
  // }
  const model = createModel({
    presets: {
      Body: `
        body {
          color: red;
        }
        body:focus {
          color: blue;
        }
      `,
    },
    css: ``,
    jsx: <Body ws:id="body" ws:tag="body"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "red" });
});

test("breakpoints are more specific than style sources", () => {
  const model = createModel({
    css: `
      @media small {
        bodyToken {
          width: 20px;
        }
      }
      bodyLocal {
        width: 10px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyToken bodyLocal"></Body>,
    matchingBreakpoints: ["base", "small"],
  });
  // bigger breakpoint on current style source should overide
  // when the next style source has the same property on smaller breakpoint
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "width",
    }).usedValue
  ).toEqual({ type: "unit", unit: "px", value: 20 });
});

test("breakpoints are more specific than matching states", () => {
  const model = createModel({
    css: `
      @media small {
        bodyLocal {
          width: 10px;
        }
      }
      bodyLocal:hover {
        width: 20px;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingBreakpoints: ["base", "small"],
    matchingStates: new Set([":hover"]),
  });
  // values with states override values without states on bigger breakpoint
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "width",
    }).usedValue
  ).toEqual({ type: "unit", unit: "px", value: 10 });
});

test("user styles are more specific than preset styles", () => {
  // @layer preset { body:hover { color: blue } }
  const model = createModel({
    presets: {
      Body: `
        /* with state */
        body:hover {
          color: blue;
        }
      `,
    },
    css: `
      /* without state */
      bodyLocal {
        color: red;
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
    matchingStates: new Set([":hover"]),
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "red" });
});

test("tag token provides the source for an unstyled matching element", () => {
  const model = createModel({
    css: "",
    jsx: <Box ws:id="box" ws:tag="p" />,
  });
  const id = getTagStyleId("p");
  const declaration: StyleDecl = {
    styleSourceId: id,
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  model.tagStyleIds.set("p", id);
  setStyle(model, declaration);

  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box"],
      property: "color",
    }).source
  ).toMatchObject({ styleSourceId: id, instanceId: "box" });
});

test("shows the div's nested h2 color when h2 is selected", () => {
  const model = createModel({
    css: "container { color: black; }",
    jsx: (
      <Box ws:id="container" class="container">
        <Heading ws:id="heading" ws:tag="h2" class="headingLocal" />
      </Box>
    ),
  });
  const descendantStyle: StyleDecl = {
    styleSourceId: "container",
    breakpointId: "base",
    state: " h2",
    property: "color",
    value: { type: "keyword", value: "purple" },
  };
  setStyle(model, descendantStyle);

  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      styleSourceId: "headingLocal",
      property: "color",
    })
  ).toMatchObject({
    cascadedValue: { type: "keyword", value: "purple" },
    usedValue: { type: "keyword", value: "purple" },
    source: {
      instanceId: "container",
      styleSourceId: "container",
      state: " h2",
    },
  });

  for (const state of ['[a="123"]', ":hover", "::before"]) {
    const scopedStyle: StyleDecl = {
      ...descendantStyle,
      state: ` h2${state}`,
      value: { type: "keyword", value: "green" },
    };
    setStyle(model, scopedStyle);
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["heading", "container"],
        styleSourceId: "headingLocal",
        state,
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "green" });
  }

  model.styleSourceSelections.set("heading", {
    instanceId: "heading",
    values: ["headingToken"],
  });
  const headingStyle: StyleDecl = {
    ...descendantStyle,
    styleSourceId: "headingToken",
    state: undefined,
    value: { type: "keyword", value: "red" },
  };
  setStyle(model, headingStyle);
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "red" });
});

test("does not scan all declarations while resolving a selected descendant", () => {
  const model = createModel({
    css: "container { color: black; }",
    jsx: (
      <Box ws:id="container" class="container">
        <Heading ws:id="heading" ws:tag="h2" />
      </Box>
    ),
  });
  setStyle(model, {
    styleSourceId: "container",
    breakpointId: "base",
    state: " h2",
    property: "color",
    value: { type: "keyword", value: "purple" },
  });
  const values = vi.spyOn(model.styles, "values");
  const selections = vi.spyOn(model.styleSourceSelections, Symbol.iterator);
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "purple" });
  expect(values).not.toHaveBeenCalled();
  expect(selections).not.toHaveBeenCalled();
});

test("keeps a descendant attribute state off its ancestor's inherited color", () => {
  const model = createModel({
    css: "container { color: black; }",
    jsx: (
      <Box ws:id="container" class="container">
        <Heading ws:id="heading" ws:tag="h2" />
      </Box>
    ),
    matchingStates: new Set(["[data-active]"]),
  });
  model.matchingStatesByInstanceId = new Map([
    ["container", new Set()],
    ["heading", new Set(["[data-active]"])],
  ]);
  const parentState: StyleDecl = {
    styleSourceId: "container",
    breakpointId: "base",
    state: "[data-active]",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  const nestedState: StyleDecl = {
    ...parentState,
    state: " h2[data-active]",
    property: "paddingTop",
    value: { type: "unit", unit: "px", value: 10 },
  };
  for (const styleDecl of [parentState, nestedState]) {
    setStyle(model, styleDecl);
  }
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      styleSourceId: "heading",
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "black" });
  model.matchingStatesByInstanceId?.set(
    "container",
    new Set(["[data-active]"])
  );
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      styleSourceId: "heading",
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "red" });
});

test("matches saved nested tag casing and leading whitespace", () => {
  const model = createModel({
    css: "",
    jsx: (
      <Box ws:id="container" class="container">
        <Heading ws:id="heading" ws:tag="h2" />
      </Box>
    ),
  });
  const styleDecl: StyleDecl = {
    styleSourceId: "container",
    breakpointId: "base",
    state: "  H2",
    property: "color",
    value: { type: "keyword", value: "purple" },
  };
  setStyle(model, styleDecl);
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "container"],
      property: "color",
    })
  ).toMatchObject({
    usedValue: { type: "keyword", value: "purple" },
    source: { state: "  H2" },
  });
});

test("shows nested global Tag color and lets an attached Token override it", () => {
  const model = createModel({
    css: "",
    jsx: (
      <Box ws:id="container">
        <Heading ws:id="heading" ws:tag="h2" class="headingToken" />
      </Box>
    ),
    matchingBreakpoints: ["base", "small"],
  });
  const id = getTagStyleId("div");
  model.tagStyleIds.set("div", id);
  const globalStyle: StyleDecl = {
    styleSourceId: id,
    breakpointId: "base",
    state: " h2:hover",
    property: "color",
    value: { type: "keyword", value: "purple" },
  };
  setStyle(model, globalStyle);
  const selected = {
    model,
    instanceSelector: ["heading", "container"],
    state: ":hover",
    property: "color" as const,
  };
  expect(getComputedStyleDecl(selected).usedValue).toEqual({
    type: "keyword",
    value: "purple",
  });
  const headingTagId = getTagStyleId("h2");
  model.tagStyleIds.set("h2", headingTagId);
  const headingTagStyle: StyleDecl = {
    ...globalStyle,
    styleSourceId: headingTagId,
    state: ":hover",
    value: { type: "keyword", value: "red" },
  };
  setStyle(model, headingTagStyle);
  expect(getComputedStyleDecl(selected).usedValue).toEqual({
    type: "keyword",
    value: "red",
  });
  const responsiveStyle: StyleDecl = {
    ...globalStyle,
    breakpointId: "small",
    value: { type: "keyword", value: "green" },
  };
  setStyle(model, responsiveStyle);
  expect(getComputedStyleDecl(selected).usedValue).toEqual({
    type: "keyword",
    value: "green",
  });
  const tokenStyle: StyleDecl = {
    ...globalStyle,
    styleSourceId: "headingToken",
    state: ":hover",
    value: { type: "keyword", value: "blue" },
  };
  setStyle(model, tokenStyle);
  expect(getComputedStyleDecl(selected).usedValue).toEqual({
    type: "keyword",
    value: "blue",
  });
});

test("matches breakpoint and source order for nested Tag styles", () => {
  const model = createModel({
    css: "",
    jsx: (
      <Box ws:id="outer" class="outer">
        <Box ws:id="inner" class="inner">
          <Heading ws:id="heading" ws:tag="h2" />
        </Box>
      </Box>
    ),
    matchingBreakpoints: ["base", "small"],
  });
  const innerStyle: StyleDecl = {
    styleSourceId: "inner",
    breakpointId: "base",
    state: " h2",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  const outerStyle: StyleDecl = {
    ...innerStyle,
    styleSourceId: "outer",
    breakpointId: "small",
    value: { type: "keyword", value: "purple" },
  };
  setStyle(model, innerStyle);
  setStyle(model, outerStyle);

  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "inner", "outer"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "purple" });

  model.styles.delete(getStyleDeclKey(outerStyle));
  outerStyle.breakpointId = "base";
  setStyle(model, outerStyle);
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "inner", "outer"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "red" });

  model.styleSourceSelections = new Map(
    [...model.styleSourceSelections].reverse()
  );
  model.styleSourceSelectionOrder = indexStyleSourceSelectionOrder(
    model.styleSourceSelections
  );
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["heading", "inner", "outer"],
      property: "color",
    }).usedValue
  ).toEqual({ type: "keyword", value: "purple" });
});

test("selected tag token remains the source when an instance overrides it", () => {
  const model = createModel({
    css: "local { color: blue; }",
    jsx: <Box ws:id="box" ws:tag="p" class="local" />,
  });
  const id = getTagStyleId("p");
  const declaration: StyleDecl = {
    styleSourceId: id,
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  model.tagStyleIds.set("p", id);
  setStyle(model, declaration);

  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box"],
      styleSourceId: id,
      property: "color",
    }).source
  ).toMatchObject({ name: "overwritten", styleSourceId: id });
});

test("base instance style wins over responsive tag style", () => {
  const model = createModel({
    css: "local { color: blue; }",
    jsx: <Box ws:id="box" ws:tag="p" class="local" />,
    matchingBreakpoints: ["base", "small"],
  });
  const id = getTagStyleId("p");
  const declaration: StyleDecl = {
    styleSourceId: id,
    breakpointId: "small",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  model.tagStyleIds.set("p", id);
  setStyle(model, declaration);

  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box"],
      property: "color",
    })
  ).toMatchObject({
    usedValue: { type: "keyword", value: "blue" },
    source: { styleSourceId: "local" },
  });
});

test("preset styles are more specific than browser styles", () => {
  // @layer browser { body { display: block } }
  // @layer preset { body { display: flex } }
  const model = createModel({
    presets: {
      Body: `
        body {
          display: flex;
        }
      `,
    },
    css: ``,
    jsx: <Body ws:id="body" ws:tag="body"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "display",
    }).usedValue
  ).toEqual({ type: "keyword", value: "flex" });
});

test("access cascaded value without resolving", () => {
  const model = createModel({
    css: `
      local {
        color: initial;
      }
    `,
    jsx: <Body ws:id="body" class="local"></Body>,
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["body"],
      property: "color",
    }).cascadedValue
  ).toEqual({ type: "keyword", value: "initial" });
});

test("fallback cascaded value to initial value", () => {
  const model = createModel({
    css: `
      body {
        width: 10px;
      }
    `,
    jsx: (
      <Body ws:id="body" class="body">
        <Box ws:id="box" class="box"></Box>
      </Body>
    ),
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box", "body"],
      property: "width",
    }).cascadedValue
  ).toEqual({ type: "keyword", value: "auto" });
});

test("fallback cascaded value to inherited unresolved value", () => {
  const model = createModel({
    css: `
      body {
        --color: red;
        color: var(--color);
      }
    `,
    jsx: (
      <Body ws:id="body" class="body">
        <Box ws:id="box" class="box"></Box>
      </Body>
    ),
  });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector: ["box", "body"],
      property: "color",
    }).cascadedValue
  ).toEqual({ type: "var", value: "color" });
});

test("work with unknown or invalid properties", () => {
  const model = createModel({
    css: `
      bodyLocal {
        unknown-property: [object Object];
      }
    `,
    jsx: <Body ws:id="body" class="bodyLocal"></Body>,
  });
  const instanceSelector = ["body"];
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector,
      property: "unknownProperty" as CssProperty,
    }).usedValue
  ).toEqual({ type: "invalid", value: "[object Object]" });
  expect(
    getComputedStyleDecl({
      model,
      instanceSelector,
      property: "undefinedProperty" as CssProperty,
    }).usedValue
  ).toEqual({ type: "invalid", value: "" });
});

describe("selected style", () => {
  test("access selected style source value within cascade", () => {
    const model = createModel({
      css: `
        token {
          color: red;
        }
        local {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" class="token local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "token",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("fallback to previous style source", () => {
    const model = createModel({
      css: `
        token {
          color: red;
        }
      `,
      jsx: <Body ws:id="body" class="token local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "local",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("fallback to final style source", () => {
    const model = createModel({
      css: `
        first {
          color: red;
        }
        local {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" class="first second local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "second",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "blue" });
  });

  test("access selected state value", () => {
    const model = createModel({
      css: `
        local {
          color: red;
        }
        local:hover {
          color: green;
        }
      `,
      jsx: <Body ws:id="body" class="local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "green" });
  });

  test("fallback to stateless value", () => {
    const model = createModel({
      css: `
        local {
          color: red;
        }
      `,
      jsx: <Body ws:id="body" class="local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("prefer stateless when states are matched but not selected", () => {
    const model = createModel({
      css: `
        local {
          color: red;
        }
        local:hover {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" class="local"></Body>,
      matchingStates: new Set([":hover"]),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("prefer selected state over matched one", () => {
    const model = createModel({
      css: `
        local:hover {
          color: green;
        }
        local:focus {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" class="local"></Body>,
      matchingStates: new Set([":hover", ":focus"]),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "green" });
  });

  test("prefer selected state over breakpoint", () => {
    const model = createModel({
      css: `
        local:hover {
          color: red;
        }
        @media small {
          local {
            color: blue;
          }
        }
      `,
      jsx: <Body ws:id="body" class="local"></Body>,
      matchingBreakpoints: ["base", "small"],
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("prefer selected state from preset", () => {
    const model = createModel({
      presets: {
        Body: `
          body {
            color: red;
          }
          body:hover {
            color: blue;
          }
        `,
      },
      css: "",
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "blue" });
  });
});

describe("style value source", () => {
  test("default", () => {
    const model = createModel({
      css: "",
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).source
    ).toEqual({ name: "default" });
  });

  test("preset", () => {
    const model = createModel({
      presets: {
        Body: `
          body {
            color: red;
          }
        `,
      },
      css: "",
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).source
    ).toEqual({ name: "preset", instanceId: "body" });
  });

  test("remote style source", () => {
    const model = createModel({
      // presets should be ignored
      presets: {
        Body: `
          body {
            color: yellow;
          }
        `,
      },
      css: `
        second {
          color: red;
        }
      `,
      jsx: <Body ws:id="body" ws:tag="body" class="first second third"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "first",
        property: "color",
      }).source
    ).toEqual({
      name: "remote",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "second",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "second",
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "second",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "third",
        property: "color",
      }).source
    ).toEqual({
      name: "remote",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "second",
    });
  });

  test("overwritten style source", () => {
    const model = createModel({
      // presets should be ignored
      presets: {
        Body: `
          body {
            color: yellow;
          }
        `,
      },
      css: `
        first {
          color: red;
        }
        second {
          color: green;
        }
        third {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" ws:tag="body" class="first second third"></Body>,
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "first",
        property: "color",
      }).source
    ).toEqual({
      name: "overwritten",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "third",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "second",
        property: "color",
      }).source
    ).toEqual({
      name: "overwritten",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "third",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        styleSourceId: "third",
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "third",
    });
  });

  test("remote matching state", () => {
    const model = createModel({
      css: `
        local:hover {
          color: red;
        }
      `,
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
      matchingStates: new Set([":hover"]),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).source
    ).toEqual({
      name: "remote",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "local",
      state: ":hover",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "local",
      state: ":hover",
    });
  });

  test("overwritten stateless", () => {
    const model = createModel({
      css: `
        local {
          color: red;
        }
        local:hover {
          color: blue;
        }
      `,
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
      matchingStates: new Set([":hover"]),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).source
    ).toEqual({
      name: "overwritten",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "local",
      state: ":hover",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        state: ":hover",
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "local",
      state: ":hover",
    });
  });

  test("remote breakpoint", () => {
    const model = createModel({
      css: `
        local {
          color: red;
        }
        @media small {
          local {
            border-top-color: blue;
          }
        }
      `,
      jsx: <Body ws:id="body" ws:tag="body" class="local"></Body>,
      matchingBreakpoints: ["base", "small"],
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "color",
      }).source
    ).toEqual({
      name: "remote",
      instanceId: "body",
      breakpointId: "base",
      styleSourceId: "local",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["body"],
        property: "border-top-color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "body",
      breakpointId: "small",
      styleSourceId: "local",
    });
  });

  test("remote inherited", () => {
    const model = createModel({
      css: `
        bodyLocal {
          color: red;
        }
        boxLocal {
          color: blue;
          width: 100%;
        }
      `,
      jsx: (
        <Body ws:id="body" ws:tag="body" class="bodyLocal">
          <Box ws:id="outer" ws:tag="div" class="outerLocal">
            <Box ws:id="box" ws:tag="div" class="boxLocal">
              <Box ws:id="inner" ws:tag="div" class="innerLocal"></Box>
            </Box>
          </Box>
        </Body>
      ),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["inner", "box", "outer", "body"],
        property: "color",
      }).source
    ).toEqual({
      name: "remote",
      instanceId: "box",
      breakpointId: "base",
      styleSourceId: "boxLocal",
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["inner", "box", "outer", "body"],
        property: "width",
      }).source
    ).toEqual({ name: "default" });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["box", "outer", "body"],
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "box",
      breakpointId: "base",
      styleSourceId: "boxLocal",
    });
  });

  test("local with inherit keyword", () => {
    const model = createModel({
      css: `
        bodyLocal {
          color: red;
        }
        boxLocal {
          color: inherit;
        }
      `,
      jsx: (
        <Body ws:id="body" ws:tag="body" class="bodyLocal">
          <Box ws:id="box" ws:tag="div" class="boxLocal"></Box>
        </Body>
      ),
    });
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector: ["box", "body"],
        property: "color",
      }).source
    ).toEqual({
      name: "local",
      instanceId: "box",
      breakpointId: "base",
      styleSourceId: "boxLocal",
    });
  });
});

describe("pseudo-element inheritance", () => {
  test("pseudo-elements do not cascade non-inherited properties", () => {
    const model = createModel({
      css: `
        boxLocal {
          width: 100px;
          height: 50px;
          display: flex;
        }
        boxLocal::before {
          content: "test";
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Non-inherited properties should NOT cascade to pseudo-element
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "width",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "height",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "display",
      }).usedValue
    ).toEqual({ type: "keyword", value: "inline" });

    // Directly set property on pseudo-element should work
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "content",
      }).usedValue
    ).toEqual({ type: "unparsed", value: '"test"' });
  });

  test("pseudo-elements inherit inherited properties", () => {
    const model = createModel({
      css: `
        boxLocal {
          color: red;
          font-size: 16px;
          font-family: Arial;
        }
        boxLocal::before {
          content: "test";
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Inherited properties should be inherited by pseudo-element
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "font-size",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 16 });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "font-family",
      }).usedValue
    ).toEqual({ type: "fontFamily", value: ["Arial"] });
  });

  test("pseudo-elements can override inherited properties", () => {
    const model = createModel({
      css: `
        boxLocal {
          color: red;
          font-size: 16px;
        }
        boxLocal::before {
          color: blue;
          font-size: 20px;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Pseudo-element can override inherited properties
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "blue" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "font-size",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 20 });
  });

  test("pseudo-elements support inherit keyword", () => {
    const model = createModel({
      css: `
        boxLocal {
          width: 100px;
          color: red;
        }
        boxLocal::before {
          width: inherit;
          color: inherit;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Explicit inherit should work for non-inherited properties
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "width",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 100 });

    // Explicit inherit should work for inherited properties
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });
  });

  test("pseudo-elements support initial keyword", () => {
    const model = createModel({
      css: `
        boxLocal {
          color: red;
        }
        boxLocal::before {
          color: initial;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Initial keyword should reset to initial value
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "black" });
  });

  test("pseudo-elements support unset keyword", () => {
    const model = createModel({
      css: `
        boxLocal {
          color: red;
          width: 100px;
        }
        boxLocal::before {
          color: unset;
          width: unset;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Unset on inherited property should inherit
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "red" });

    // Unset on non-inherited property should use initial value
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "width",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });
  });

  test("multiple pseudo-elements on same instance", () => {
    const model = createModel({
      css: `
        boxLocal {
          color: red;
          width: 100px;
        }
        boxLocal::before {
          content: "before";
          color: blue;
        }
        boxLocal::after {
          content: "after";
          color: green;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // ::before should have its own color
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "blue" });

    // ::before should not cascade width
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "width",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });

    // ::after should have its own color
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::after",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "green" });

    // ::after should not cascade width
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::after",
        property: "width",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });
  });

  test("pseudo-elements with custom properties", () => {
    const model = createModel({
      css: `
        boxLocal {
          --my-color: red;
          --my-size: 100px;
          color: var(--my-color);
        }
        boxLocal::before {
          color: var(--my-color);
          width: var(--my-size);
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
    });
    const instanceSelector = ["box"];

    // Custom properties are always inherited
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "--my-color",
      }).computedValue
    ).toEqual({ type: "unparsed", value: "red" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "--my-size",
      }).computedValue
    ).toEqual({ type: "unit", unit: "px", value: 100 });

    // Pseudo-element should be able to use inherited custom properties
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "color",
      }).usedValue
    ).toEqual({ type: "unparsed", value: "red" });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::before",
        property: "width",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 100 });
  });

  test("pseudo-classes still cascade properties (not pseudo-elements)", () => {
    const model = createModel({
      css: `
        boxLocal {
          width: 100px;
          color: red;
        }
        boxLocal:hover {
          color: blue;
        }
      `,
      jsx: <Box ws:id="box" class="boxLocal"></Box>,
      matchingStates: new Set([":hover"]),
    });
    const instanceSelector = ["box"];

    // Pseudo-classes should still cascade properties (original behavior)
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: ":hover",
        property: "width",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 100 });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: ":hover",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "blue" });
  });

  test("pseudo-element ::placeholder", () => {
    const model = createModel({
      css: `
        inputLocal {
          color: black;
          font-size: 16px;
          width: 200px;
        }
        inputLocal::placeholder {
          color: gray;
        }
      `,
      jsx: <Input ws:id="input" ws:tag="input" class="inputLocal"></Input>,
    });
    const instanceSelector = ["input"];

    // ::placeholder should inherit font-size but not width
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::placeholder",
        property: "font-size",
      }).usedValue
    ).toEqual({ type: "unit", unit: "px", value: 16 });

    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::placeholder",
        property: "width",
      }).usedValue
    ).toEqual({ type: "keyword", value: "auto" });

    // ::placeholder should have its own color
    expect(
      getComputedStyleDecl({
        model,
        instanceSelector,
        state: "::placeholder",
        property: "color",
      }).usedValue
    ).toEqual({ type: "keyword", value: "gray" });
  });
});
