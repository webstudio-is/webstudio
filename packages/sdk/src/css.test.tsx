import { expect, test } from "vitest";
import {
  createTemplateComponentFixture,
  ws,
  css,
  renderData,
} from "@webstudio-is/template";
import { toValue } from "@webstudio-is/css-engine";
import {
  collectGlobalRootAnimationKeyframes,
  createImageValueTransformer,
  generateCss,
  type CssConfig,
} from "./css";
import type { Breakpoint } from "./schema/breakpoints";
import type { Asset } from "./schema/assets";
import { rootComponent } from "./core-metas";
import { ROOT_INSTANCE_ID } from "./instances-utils";
import { getTagStyleId } from "./schema/style-sources";
import { getStyleDeclKey, type StyleDecl } from "./schema/styles";

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const ListItem = createTemplateComponentFixture("ListItem");

const toMap = <T extends { id: string }>(list: T[]) =>
  new Map(list.map((item) => [item.id, item] as const));

const generateAllCss = (config: Omit<CssConfig, "atomic">) => {
  const { cssText, classes } = generateCss({
    ...config,
    atomic: false,
  });
  const { cssText: atomicCssText, classes: atomicClasses } = generateCss({
    ...config,
    atomic: true,
  });
  return { cssText, atomicCssText, classes, atomicClasses };
};

test("renders theme tokens after root variables in atomic and regular CSS", () => {
  const data = renderData(<Box ws:id="box" />);
  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-local", { id: "root-local", type: "local" }],
      ["dark-token", { id: "dark-token", type: "token", name: "Dark" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ]),
    styles: new Map([
      [
        "root-color",
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "--surface",
          value: { type: "keyword", value: "white" },
        },
      ],
      [
        "theme-color",
        {
          styleSourceId: "dark-token",
          breakpointId: "base",
          property: "--surface",
          value: { type: "keyword", value: "black" },
        },
      ],
    ]),
    styleManager: {
      groups: [],
      themes: [{ id: "dark", name: "Dark", tokenIds: ["dark-token"] }],
    },
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });
  for (const output of [cssText, atomicCssText]) {
    expect(output).toContain(":root");
    expect(output).toContain('[data-theme="Dark"]');
    expect(output).toContain("--surface: white");
    expect(output).toContain("--surface: black");
    expect(output.indexOf(":root")).toBeLessThan(
      output.indexOf('[data-theme="Dark"]')
    );
  }
});

test("renders an unattached tag token before instance styles", () => {
  const data = renderData(
    <Box
      ws:id="box"
      ws:style={css`
        color: blue;
      `}
    />
  );
  const id = getTagStyleId("p");
  const declaration = {
    styleSourceId: id,
    breakpointId: "base",
    property: "color" as const,
    value: { type: "keyword" as const, value: "red" },
  };
  const hoverDeclaration = {
    ...declaration,
    state: ":hover",
  };
  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ...data.styleSources,
      [id, { type: "tag" as const, id, tag: "p" }],
    ]),
    styles: new Map([
      ...data.styles,
      ["tag-color", declaration],
      ["tag-hover-color", hoverDeclaration],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).toContain("p {\n    color: red\n  }");
  expect(atomicCssText).toContain("p {\n    color: red\n  }");
  expect(cssText).toContain("p:hover");
  expect(atomicCssText).toContain("p:hover");
  expect(cssText.indexOf("p {")).toBeLessThan(cssText.indexOf("color: blue"));
});

test("renders a tag selector inside an attached token as a descendant", () => {
  const data = renderData(<Box ws:id="box" />);
  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    styleSources: new Map([
      ...data.styleSources,
      ["token", { type: "token" as const, id: "token", name: "Token" }],
    ]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: ["token"] }],
    ]),
    styles: new Map([
      [
        "token-descendant",
        {
          styleSourceId: "token",
          breakpointId: "base",
          state: " p",
          property: "color",
          value: { type: "keyword" as const, value: "red" },
        },
      ],
    ]),
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).toContain(":where(.w-box) p");
  expect(atomicCssText).toMatch(/:where\(\.c[a-z0-9]+\) p/);
});

test("generates distinct upright and italic variable font faces", () => {
  const variableFontAsset = (style: "normal" | "italic"): Asset => ({
    id: style,
    projectId: "project",
    name: `family-${style}.woff2`,
    type: "font",
    size: 1,
    format: "woff2",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: {
      family: "Family",
      style,
      variationAxes: {
        wght: { name: "Weight", min: 100, default: 400, max: 900 },
      },
    },
  });
  const assets = toMap([
    variableFontAsset("normal"),
    variableFontAsset("italic"),
  ]);
  const { cssText } = generateCss({
    ...renderData(<Body />),
    assets,
    atomic: false,
    componentMetas: new Map(),
    assetBaseUrl: "/assets/",
  });

  expect(cssText).toBe(`@font-face {
  font-family: Family; font-style: normal; font-weight: 100 900; font-display: swap; src: url("/assets/family-normal.woff2") format("woff2");
}
@font-face {
  font-family: Family; font-style: italic; font-weight: 100 900; font-display: swap; src: url("/assets/family-italic.woff2") format("woff2");
}
`);
});

test("generate css for one instance with two tokens", () => {
  const { cssText, atomicCssText, atomicClasses } = generateAllCss({
    ...renderData(<Box ws:id="box"></Box>),
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "" }]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: ["token", "local"] }],
    ]),
    styles: new Map([
      [
        "token:base:color",
        {
          styleSourceId: "local",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],

      [
        "local:base:color",
        {
          styleSourceId: "token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
      ],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"
@media all {
  .w-box {
    color: red
  }
}"
`);
  expect(atomicCssText).toMatchInlineSnapshot(`
"
@media all {
  .cawkhls {
    color: red
  }
}"
`);
  expect(atomicClasses).toMatchInlineSnapshot(`
Map {
  "box" => [
    "cawkhls",
  ],
}
`);
});

test("generate descendant selector", () => {
  const { cssText, atomicCssText, atomicClasses } = generateAllCss({
    ...renderData(
      <Body
        ws:id="body"
        ws:style={css`
          color: blue;
          &:hover {
            color: red;
          }
        `}
      >
        <ws.descendant
          ws:id="descendant"
          selector=" a"
          ws:style={css`
            color: blue;
            &:hover {
              color: red;
            }
          `}
        />
      </Body>
    ),
    componentMetas: new Map(),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
    "
    @media all {
      .w-body {
        color: blue
      }
      .w-body:hover {
        color: red
      }
      :where(.w-body) a {
        color: blue
      }
      :where(.w-body) a:hover {
        color: red
      }
    }"
  `);
  expect(atomicCssText).toMatchInlineSnapshot(`
    "
    @media all {
      .c17hlgoh {
        color: blue
      }
      .c92zrdl:hover {
        color: red
      }
      :where(.chhpmat) a {
        color: blue
      }
      :where(.c32fhpn) a:hover {
        color: red
      }
    }"
  `);
  expect(atomicClasses).toMatchInlineSnapshot(`
Map {
  "body" => [
    "c17hlgoh",
    "c92zrdl",
    "chhpmat",
    "c32fhpn",
  ],
}
`);
});

test("generate component presets with multiple tags", () => {
  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...renderData(
      <ListItem tag="div">
        <ListItem tag="a"></ListItem>
      </ListItem>
    ),
    assets: new Map(),
    breakpoints: new Map(),
    styleSourceSelections: new Map([]),
    styles: new Map(),
    componentMetas: new Map([
      [
        "ListItem",
        {
          presetStyle: {
            div: css`
              display: block;
            `,
            a: css`
              user-select: none;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"@layer presets {
  div.w-list-item {
    display: block
  }
  a.w-list-item {
    -webkit-user-select: none;
    user-select: none
  }
}
"
`);
  expect(cssText).toEqual(atomicCssText);
  expect(classes).toEqual(
    new Map([
      ["0", ["w-list-item"]],
      ["1", ["w-list-item"]],
    ])
  );
  expect(classes).toEqual(atomicClasses);
});

test("deduplicate component presets for similarly named components", () => {
  const RadixListItem = createTemplateComponentFixture(
    "@webstudio/radix:ListItem"
  );
  const AriaListItem = createTemplateComponentFixture(
    "@webstudio/aria:ListItem"
  );
  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...renderData(
      <ListItem>
        <RadixListItem>
          <AriaListItem></AriaListItem>
        </RadixListItem>
      </ListItem>
    ),
    assets: new Map(),
    breakpoints: new Map(),
    styleSourceSelections: new Map([]),
    styles: new Map(),
    componentMetas: new Map([
      [
        "ListItem",
        {
          presetStyle: {
            div: css`
              display: block;
            `,
          },
        },
      ],
      [
        "@webstudio/radix:ListItem",
        {
          presetStyle: {
            div: css`
              display: flex;
            `,
          },
        },
      ],
      [
        "@webstudio/aria:ListItem",
        {
          presetStyle: {
            div: css`
              display: grid;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"@layer presets {
  div.w-list-item {
    display: block
  }
  div.w-list-item-1 {
    display: flex
  }
  div.w-list-item-2 {
    display: grid
  }
}
"
`);
  expect(cssText).toEqual(atomicCssText);
  expect(classes).toEqual(
    new Map([
      ["0", ["w-list-item"]],
      ["1", ["w-list-item-1"]],
      ["2", ["w-list-item-2"]],
    ])
  );
  expect(classes).toEqual(atomicClasses);
});

test("expose preset classes to instances", () => {
  const { atomicCssText, classes, atomicClasses } = generateAllCss({
    ...renderData(
      <Body
        ws:id="body"
        ws:style={css`
          color: blue;
        `}
      >
        <Box
          ws:id="box"
          ws:style={css`
            color: red;
          `}
        ></Box>
      </Body>
    ),
    componentMetas: new Map([
      [
        "Body",
        {
          presetStyle: {
            div: css`
              display: block;
            `,
          },
        },
      ],
      [
        "Box",
        {
          presetStyle: {
            div: css`
              display: flex;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(atomicCssText).toMatchInlineSnapshot(`
"@layer presets {
  div.w-body {
    display: block
  }
  div.w-box {
    display: flex
  }
}
@media all {
  .c17hlgoh {
    color: blue
  }
  .cawkhls {
    color: red
  }
}"
`);
  expect(classes).toMatchInlineSnapshot(`
Map {
  "body" => [
    "w-body",
    "w-body-1",
  ],
  "box" => [
    "w-box",
    "w-box-1",
  ],
}
`);
  expect(atomicClasses).toMatchInlineSnapshot(`
Map {
  "body" => [
    "w-body",
    "c17hlgoh",
  ],
  "box" => [
    "w-box",
    "cawkhls",
  ],
}
`);
});

test("generate classes with instance and meta label", () => {
  const { cssText, classes } = generateAllCss({
    ...renderData(
      <Body
        ws:id="body"
        ws:style={css`
          color: blue;
        `}
      >
        <Box
          ws:id="box"
          ws:label="box%instance#label"
          ws:style={css`
            color: red;
          `}
        ></Box>
      </Body>
    ),
    componentMetas: new Map([
      [
        "Body",
        {
          label: "body meta label",
          presetStyle: {
            div: css`
              display: block;
            `,
          },
        },
      ],
      [
        "Box",
        {
          label: "box meta label",
          presetStyle: {
            div: css`
              display: flex;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"@layer presets {
  div.w-body-meta-label {
    display: block
  }
  div.w-box-meta-label {
    display: flex
  }
}
@media all {
  .w-body-meta-label-1 {
    color: blue
  }
  .w-box-instance-label {
    color: red
  }
}"
`);
  expect(classes).toMatchInlineSnapshot(`
Map {
  "body" => [
    "w-body-meta-label",
    "w-body-meta-label-1",
  ],
  "box" => [
    "w-box-meta-label",
    "w-box-instance-label",
  ],
}
`);
});

test("generate :root preset and user styles", () => {
  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...renderData(
      <Body ws:id="body">
        <Box ws:id="box"></Box>
      </Body>
    ),
    breakpoints: toMap([{ id: "base", label: "" }]),
    styleSourceSelections: new Map([
      [":root", { instanceId: ":root", values: ["local"] }],
    ]),
    styles: new Map([
      [
        "local:base:color",
        {
          styleSourceId: "local",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
      ],
      [
        "local:base:fontSize",
        {
          styleSourceId: "local",
          breakpointId: "base",
          property: "fontSize",
          value: { type: "keyword", value: "medium" },
        },
      ],
    ]),
    componentMetas: new Map([
      [
        rootComponent,
        {
          label: "Global root",
          presetStyle: {
            html: css`
              display: grid;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"@layer presets {
  :root {
    display: grid
  }
}
@media all {
  :root {
    color: blue;
    font-size: medium
  }
}"
`);
  expect(classes).toEqual(new Map());
  expect(atomicCssText).toMatchInlineSnapshot(`
"@layer presets {
  :root {
    display: grid
  }
}
@media all {
  :root {
    color: blue;
    font-size: medium
  }
}"
`);
  expect(atomicClasses).toEqual(new Map());
});

test("generate presets only for used tags", () => {
  const { cssText, classes } = generateCss({
    ...renderData(
      <Body ws:id="body">
        {/* first tag in preset */}
        <Box></Box>
        {/* legacy tag property */}
        <Box tag="span"></Box>
        {/* modern ws:tag property */}
        <Box ws:tag="article"></Box>
      </Body>
    ),
    atomic: false,
    breakpoints: toMap([{ id: "base", label: "" }]),
    styleSourceSelections: new Map(),
    styles: new Map(),
    componentMetas: new Map([
      [
        "Box",
        {
          presetStyle: {
            div: css`
              display: block;
            `,
            span: css`
              display: block;
            `,
            article: css`
              display: block;
            `,
            section: css`
              display: block;
            `,
            main: css`
              display: block;
            `,
          },
        },
      ],
    ]),
    assetBaseUrl: "",
  });
  expect(cssText).toMatchInlineSnapshot(`
"@layer presets {
  div.w-box {
    display: block
  }
  span.w-box {
    display: block
  }
  article.w-box {
    display: block
  }
}
"`);
  expect(classes).toEqual(
    new Map([
      ["0", ["w-box"]],
      ["1", ["w-box"]],
      ["2", ["w-box"]],
    ])
  );
});

test("emits Global Root local @keyframes and ignores non-root, token, tag, hidden, and stateful @keyframes", () => {
  const data = renderData(
    <Body ws:id="body">
      <Box ws:id="card" />
    </Body>
  );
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
  const rootGlobalDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: kfValue,
  };
  const rootMobileDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "mobile",
    property: "@keyframes mobilePop",
    value: kfValue,
  };
  const rootStatefulDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    state: ":hover",
    property: "@keyframes invalidStateful",
    value: kfValue,
  };
  const hiddenGlobalDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes hiddenAnim",
    value: { ...kfValue, hidden: true },
  };
  const rootTokenDecl: StyleDecl = {
    styleSourceId: "root-token",
    breakpointId: "base",
    property: "@keyframes tokenAnim",
    value: kfValue,
  };
  const cardDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes nonRootAnim",
    value: kfValue,
  };
  const tagDecl: StyleDecl = {
    styleSourceId: getTagStyleId("div"),
    breakpointId: "base",
    property: "@keyframes tagAnim",
    value: kfValue,
  };
  const cardAnimationDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "animationName",
    value: {
      type: "layers",
      value: [
        { type: "unparsed", value: "fadeIn" },
        { type: "unparsed", value: "externalAnim" },
      ],
    },
  };

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      { id: "mobile", label: "Mobile", maxWidth: 767 },
    ]),
    styleSources: new Map([
      ["root-token", { type: "token", id: "root-token", name: "Theme" }],
      ["root-local", { type: "local", id: "root-local" }],
      ["card-local", { type: "local", id: "card-local" }],
      [
        getTagStyleId("div"),
        { type: "tag", id: getTagStyleId("div"), tag: "div" },
      ],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-token", "root-local"] },
      ],
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map([
      [getStyleDeclKey(rootGlobalDecl), rootGlobalDecl],
      [getStyleDeclKey(rootMobileDecl), rootMobileDecl],
      [getStyleDeclKey(rootStatefulDecl), rootStatefulDecl],
      [getStyleDeclKey(hiddenGlobalDecl), hiddenGlobalDecl],
      [getStyleDeclKey(rootTokenDecl), rootTokenDecl],
      [getStyleDeclKey(cardDecl), cardDecl],
      [getStyleDeclKey(tagDecl), tagDecl],
      [getStyleDeclKey(cardAnimationDecl), cardAnimationDecl],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  for (const output of [cssText, atomicCssText]) {
    expect(output).toContain("@keyframes fadeIn {");
    expect(output).toContain(
      "@media all and (max-width: 767px) {\n  @keyframes mobilePop {"
    );
    expect(output).toContain("animation-name: fadeIn, externalAnim");
    expect(output).not.toContain("hiddenAnim");
    expect(output).not.toContain("invalidStateful");
    expect(output).not.toContain("tokenAnim");
    expect(output).not.toContain("nonRootAnim");
    expect(output).not.toContain("tagAnim");
  }
});

test("leaves animation-name untouched when no matching Webstudio keyframes exist", () => {
  const data = renderData(<Box ws:id="card" />);
  const animDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "externalSpin" },
  };
  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["card-local", { type: "local", id: "card-local" }],
    ]),
    styleSourceSelections: new Map([
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map([[getStyleDeclKey(animDecl), animDecl]]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).toContain("animation-name: externalSpin");
  expect(atomicCssText).toContain("animation-name: externalSpin");
});

test("skips invalid @keyframes declarations on Global Root", () => {
  const data = renderData(<Body ws:id="body" />);
  const validDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    },
  };
  const malformedValue: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes brokenVal",
    value: { type: "unparsed", value: "foo" },
  };
  const invalidName: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes bad name",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    },
  };

  const { cssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ]),
    styles: new Map([
      [getStyleDeclKey(validDecl), validDecl],
      [getStyleDeclKey(malformedValue), malformedValue],
      [getStyleDeclKey(invalidName), invalidName],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).toContain("@keyframes fadeIn {");
  expect(cssText).not.toContain("brokenVal");
  expect(cssText).not.toContain("bad name");
});

test("skips keyframes style values on non-@keyframes properties and orders multiple root local sources by selection order", () => {
  const data = renderData(
    <Body ws:id="body">
      <Box ws:id="box" />
    </Body>
  );
  const malformedPropDecl: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "color",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
      ],
    },
  };
  const earlierRootDecl: StyleDecl = {
    styleSourceId: "root-local-1",
    breakpointId: "base",
    property: "@keyframes shared",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
        },
      ],
    },
  };
  const laterRootDecl: StyleDecl = {
    styleSourceId: "root-local-2",
    breakpointId: "base",
    property: "@keyframes shared",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.8 } },
        },
      ],
    },
  };

  const { cssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-local-1", { type: "local", id: "root-local-1" }],
      ["root-local-2", { type: "local", id: "root-local-2" }],
      ["box-local", { type: "local", id: "box-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["root-local-1", "root-local-2"],
        },
      ],
      ["box", { instanceId: "box", values: ["box-local"] }],
    ]),
    styles: new Map([
      [getStyleDeclKey(malformedPropDecl), malformedPropDecl],
      [getStyleDeclKey(laterRootDecl), laterRootDecl],
      [getStyleDeclKey(earlierRootDecl), earlierRootDecl],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).not.toContain("color:");
  expect(cssText).toContain("@keyframes shared {");
  expect(cssText.indexOf("opacity: 0.2")).toBeGreaterThan(-1);
  expect(cssText.indexOf("opacity: 0.2")).toBeLessThan(
    cssText.indexOf("opacity: 0.8")
  );
});

test("respects reduced motion by default across base, states, tags, root, and responsive breakpoints", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:tag="div" ws:id="card" />
    </Body>
  );
  const divTagId = getTagStyleId("div");
  const decls: StyleDecl[] = [
    {
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "div-spin" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "root-fade" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "fade-in" },
          { type: "unparsed", value: "slide-in" },
        ],
      },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: '[data-state="closed"]',
      property: "animationName",
      value: { type: "unparsed", value: "fade-out" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "desktop",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "hover-pop" },
    },
  ];
  const { cssText, classes, atomicCssText, atomicClasses } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      { id: "desktop", label: "Desktop", minWidth: 1024 },
    ]),
    styleSources: new Map([
      [divTagId, { type: "tag", id: divTagId, tag: "div" }],
      ["root-local", { type: "local", id: "root-local" }],
      ["card-local", { type: "local", id: "card-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  const cardClass = classes.get("card")![0];
  // Tag and user reduced-motion blocks suppress authored animations by default
  expect(cssText).toContain(`div {\n    animation-name: none\n  }`);
  expect(cssText).toContain(`:root {\n    animation-name: none\n  }`);
  // User reduced-motion block is emitted AFTER width-based breakpoints
  const desktopIndex = cssText.indexOf("@media all and (min-width: 1024px)");
  const userReducedMotionIndex = cssText.indexOf(
    `.${cardClass} {\n    animation-name: none\n  }`
  );
  expect(desktopIndex).toBeGreaterThan(-1);
  expect(userReducedMotionIndex).toBeGreaterThan(desktopIndex);
  expect(cssText).toContain(
    `.${cardClass}[data-state="closed"] {\n    animation-name: none\n  }`
  );
  expect(cssText).toContain(
    `.${cardClass}:hover {\n    animation-name: none\n  }`
  );

  const atomicDesktopIndex = atomicCssText.indexOf(
    "@media all and (min-width: 1024px)"
  );
  const atomicReducedMotionIndex = atomicCssText.lastIndexOf(
    "@media (prefers-reduced-motion: reduce)"
  );
  expect(atomicDesktopIndex).toBeGreaterThan(-1);
  expect(atomicReducedMotionIndex).toBeGreaterThan(atomicDesktopIndex);
  expect(atomicCssText).toContain(`div {\n    animation-name: none\n  }`);
  expect(atomicCssText).toContain(`:root {\n    animation-name: none\n  }`);
  expect(atomicCssText).toContain("animation-name: none");
  expect((atomicClasses.get("card") ?? []).length).toBeGreaterThanOrEqual(6);
  expect(atomicClasses.get(ROOT_INSTANCE_ID)).toBeUndefined();
});

test("honors explicit author-authored prefers-reduced-motion animation rules", () => {
  const data = renderData(<Box ws:id="card" />);
  const decls: StyleDecl[] = [
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "big-bounce" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "reduced",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-fade" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "hover-shake" },
    },
  ];
  const { cssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "prefers-reduced-motion:reduce",
      },
    ]),
    styleSources: new Map([
      ["card-local", { type: "local", id: "card-local" }],
    ]),
    styleSourceSelections: new Map([
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  // Author's explicit reduced-motion animation rule on base state is preserved (not overridden with none)
  expect(cssText).toContain("animation-name: gentle-fade");
  expect(cssText).not.toContain(`.w-box {\n    animation-name: none\n  }`);
  // Unhandled :hover state still receives automatic reduced motion
  expect(cssText).toContain(`.w-box:hover {\n    animation-name: none\n  }`);
});

test("tag explicit reduced-motion declaration does not suppress automatic reduction for local or token animations on the same state", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:id="localBox" ws:tag="div" />
      <ws.element ws:id="tokenBox" ws:tag="div" />
    </Body>
  );
  const divTagId = getTagStyleId("div");
  const decls: StyleDecl[] = [
    // Tag div defines explicit reduced-motion override for base state
    {
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "tag-spin" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "reduced",
      property: "animationName",
      value: { type: "unparsed", value: "tag-gentle" },
    },
    // localBox overrides base animation locally without its own explicit reduced-motion rule
    {
      styleSourceId: "local-box",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "local-bounce" },
    },
    // tokenBox overrides base animation via token without its own explicit reduced-motion rule
    {
      styleSourceId: "motion-token",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "token-bounce" },
    },
  ];

  const { cssText, classes, atomicCssText, atomicClasses } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
    ]),
    styleSources: new Map([
      [divTagId, { type: "tag", id: divTagId, tag: "div" }],
      ["local-box", { type: "local", id: "local-box" }],
      [
        "motion-token",
        { type: "token", id: "motion-token", name: "MotionToken" },
      ],
    ]),
    styleSourceSelections: new Map([
      ["localBox", { instanceId: "localBox", values: ["local-box"] }],
      ["tokenBox", { instanceId: "tokenBox", values: ["motion-token"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  const localBoxClass = classes.get("localBox")![0];
  const tokenBoxClass = classes.get("tokenBox")![0];

  // Both local and token instances must still receive automatic animation-name: none
  expect(cssText).toContain(
    `.${localBoxClass} {\n    animation-name: none\n  }`
  );
  expect(cssText).toContain(
    `.${tokenBoxClass} {\n    animation-name: none\n  }`
  );
  // div Tag's own explicit reduced-motion override prevents automatic div { animation-name: none }
  expect(cssText).not.toContain(`div {\n    animation-name: none\n  }`);
  expect(cssText).toContain(`div {\n    animation-name: tag-gentle\n  }`);
  // Atomic mode also attaches the automatic reduced-motion class to both localBox and tokenBox
  expect((atomicClasses.get("localBox") ?? []).length).toBe(2);
  expect((atomicClasses.get("tokenBox") ?? []).length).toBe(2);
  expect(atomicCssText).toContain("animation-name: none");
});

test("orders explicit reduced-motion overrides after responsive breakpoints and automatic reduced-motion, and classifies compound, negated, and comma-list queries", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:id="responsiveCard" ws:tag="div" />
      <ws.element ws:id="compoundCard" ws:tag="div" />
      <ws.element ws:id="mixedCard" ws:tag="div" />
      <ws.element ws:id="negatedNoPrefCard" ws:tag="div" />
    </Body>
  );
  const decls: StyleDecl[] = [
    // responsiveCard: mobile responsive animation + explicit reduced-motion override
    {
      styleSourceId: "responsive-local",
      breakpointId: "mobile",
      property: "animationName",
      value: { type: "unparsed", value: "mobile-slide" },
    },
    {
      styleSourceId: "responsive-local",
      breakpointId: "reduced",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-fade" },
    },
    // compoundCard: base animation + compound desktop reduced-motion override
    {
      styleSourceId: "compound-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "base-spin" },
    },
    {
      styleSourceId: "compound-local",
      breakpointId: "desktop-reduced",
      property: "animationName",
      value: { type: "unparsed", value: "desktop-gentle" },
    },
    // mixedCard: comma-list with no-preference OR min-width still matches under reduce on >=768px
    {
      styleSourceId: "mixed-local",
      breakpointId: "comma-mixed",
      property: "animationName",
      value: { type: "unparsed", value: "mixed-spin" },
    },
    // negatedNoPrefCard: `not (prefers-reduced-motion: no-preference)` is an unconditional reduced-motion override
    {
      styleSourceId: "negated-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "negated-base" },
    },
    {
      styleSourceId: "negated-local",
      breakpointId: "not-no-pref",
      property: "animationName",
      value: { type: "unparsed", value: "negated-gentle" },
    },
  ];

  const { cssText, classes, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      { id: "mobile", label: "Mobile", maxWidth: 767 },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
      {
        id: "desktop-reduced",
        label: "Desktop Reduced",
        condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
      },
      {
        id: "comma-mixed",
        label: "Comma Mixed",
        condition:
          "(prefers-reduced-motion: no-preference), (min-width: 768px)",
      },
      {
        id: "not-no-pref",
        label: "Not No Preference",
        condition: "not (prefers-reduced-motion: no-preference)",
      },
    ]),
    styleSources: new Map([
      ["responsive-local", { type: "local", id: "responsive-local" }],
      ["compound-local", { type: "local", id: "compound-local" }],
      ["mixed-local", { type: "local", id: "mixed-local" }],
      ["negated-local", { type: "local", id: "negated-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        "responsiveCard",
        { instanceId: "responsiveCard", values: ["responsive-local"] },
      ],
      [
        "compoundCard",
        { instanceId: "compoundCard", values: ["compound-local"] },
      ],
      ["mixedCard", { instanceId: "mixedCard", values: ["mixed-local"] }],
      [
        "negatedNoPrefCard",
        { instanceId: "negatedNoPrefCard", values: ["negated-local"] },
      ],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  const responsiveClass = classes.get("responsiveCard")![0];
  const compoundClass = classes.get("compoundCard")![0];
  const mixedClass = classes.get("mixedCard")![0];
  const negatedClass = classes.get("negatedNoPrefCard")![0];

  // Explicit reduced-motion override must appear AFTER responsive max-width rule in both modes
  expect(cssText.indexOf("mobile-slide")).toBeGreaterThan(-1);
  expect(cssText.indexOf("gentle-fade")).toBeGreaterThan(
    cssText.indexOf("mobile-slide")
  );
  expect(atomicCssText.indexOf("mobile-slide")).toBeGreaterThan(-1);
  expect(atomicCssText.indexOf("gentle-fade")).toBeGreaterThan(
    atomicCssText.indexOf("mobile-slide")
  );
  expect(cssText).not.toContain(
    `.${responsiveClass} {\n    animation-name: none\n  }`
  );

  // Compound reduced-motion does NOT suppress auto none (for <768px),
  // AND appears AFTER auto none so desktop-gentle wins on >=768px
  const autoCompoundRule = `.${compoundClass} {\n    animation-name: none\n  }`;
  expect(cssText).toContain(autoCompoundRule);
  expect(cssText.indexOf("desktop-gentle")).toBeGreaterThan(
    cssText.indexOf(autoCompoundRule)
  );
  expect(atomicCssText.indexOf("desktop-gentle")).toBeGreaterThan(
    atomicCssText.indexOf("animation-name: none")
  );

  // Comma-list `(prefers-reduced-motion: no-preference), (min-width: 768px)` still gets auto none
  expect(cssText).toContain(`.${mixedClass} {\n    animation-name: none\n  }`);

  // `not (prefers-reduced-motion: no-preference)` is recognized as unconditional reduced-motion override
  expect(cssText).toContain("negated-gentle");
  expect(cssText).not.toContain(
    `.${negatedClass} {\n    animation-name: none\n  }`
  );
});

test("keeps non-animation properties on pure reduced-motion breakpoints in compareMedia order before width breakpoints while deferring animation overrides", () => {
  // Established compareMedia convention orders base < condition < width-based
  // (matching Style Panel and Canvas inflator). Only animation properties on
  // pure reduced-motion breakpoints are deferred after responsive breakpoints
  // and automatic `animation-name: none`; non-animation properties retain
  // compareMedia precedence so width breakpoints still override them.
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:id="card" ws:tag="div" />
    </Body>
  );
  const divTagId = getTagStyleId("div");
  const decls: StyleDecl[] = [
    // Instance local styles on reduced and mobile breakpoints
    {
      styleSourceId: "card-local",
      breakpointId: "reduced",
      property: "color",
      value: { type: "keyword", value: "gray" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "reduced",
      property: "animationName",
      value: { type: "unparsed", value: "gentle-fade" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "mobile",
      property: "color",
      value: { type: "keyword", value: "red" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "mobile",
      property: "animationName",
      value: { type: "unparsed", value: "mobile-slide" },
    },
    // Tag styles on reduced and mobile breakpoints
    {
      styleSourceId: divTagId,
      breakpointId: "reduced",
      property: "backgroundColor",
      value: { type: "keyword", value: "silver" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "reduced",
      property: "animationName",
      value: { type: "unparsed", value: "tag-gentle" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "mobile",
      property: "backgroundColor",
      value: { type: "keyword", value: "navy" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "mobile",
      property: "animationName",
      value: { type: "unparsed", value: "tag-mobile-slide" },
    },
  ];

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
      { id: "mobile", label: "Mobile", maxWidth: 767 },
    ]),
    styleSources: new Map([
      [divTagId, { type: "tag", id: divTagId, tag: "div" }],
      ["card-local", { type: "local", id: "card-local" }],
    ]),
    styleSourceSelections: new Map([
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  for (const css of [cssText, atomicCssText]) {
    // Non-animation properties keep compareMedia order: condition before width-based
    expect(css.indexOf("color: gray")).toBeGreaterThan(-1);
    expect(css.indexOf("color: red")).toBeGreaterThan(
      css.indexOf("color: gray")
    );
    expect(css.indexOf("background-color: silver")).toBeGreaterThan(-1);
    expect(css.indexOf("background-color: navy")).toBeGreaterThan(
      css.indexOf("background-color: silver")
    );

    // Animation properties on pure reduced-motion breakpoints still follow width-based animations
    expect(css.indexOf("mobile-slide")).toBeGreaterThan(-1);
    expect(css.indexOf("gentle-fade")).toBeGreaterThan(
      css.indexOf("mobile-slide")
    );
    expect(css.indexOf("tag-mobile-slide")).toBeGreaterThan(-1);
    expect(css.indexOf("tag-gentle")).toBeGreaterThan(
      css.indexOf("tag-mobile-slide")
    );
  }
});

test("keeps animation-name active when Global Root defines an unconditional reduced-motion @keyframes override while suppressing non-overridden, mixed, dynamic, and raw shorthand animations", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:id="overriddenCard" ws:tag="div" />
      <ws.element ws:id="multiLayerCard" ws:tag="div" />
      <ws.element ws:id="plainCard" ws:tag="div" />
      <ws.element ws:id="mixedCard" ws:tag="div" />
      <ws.element ws:id="conditionalCard" ws:tag="div" />
      <ws.element ws:id="varCard" ws:tag="div" />
      <ws.element ws:id="shorthandCard" ws:tag="div" />
      <ws.element ws:id="explicitShorthandCard" ws:tag="div" />
    </Body>
  );

  const fadeBase = {
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          transform: { type: "unparsed" as const, value: "translateY(24px)" },
          opacity: { type: "unit" as const, unit: "number" as const, value: 0 },
        },
      },
      {
        offset: 1,
        styles: {
          transform: { type: "keyword" as const, value: "none" },
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  };
  const fadeGentle = {
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 0 },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  };

  const decls: StyleDecl[] = [
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes hero-enter",
      value: fadeBase,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "reduced",
      property: "@keyframes hero-enter",
      value: fadeGentle,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "reduced",
      property: "@keyframes gentle-fade",
      value: fadeGentle,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes slide-only",
      value: fadeBase,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "reduced-desktop",
      property: "@keyframes desktop-reduced",
      value: fadeGentle,
    },
    {
      styleSourceId: "overridden-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "hero-enter" },
    },
    {
      styleSourceId: "multi-layer-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "hero-enter" },
          { type: "keyword", value: "none" },
          { type: "unparsed", value: "gentle-fade" },
        ],
      },
    },
    {
      styleSourceId: "plain-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slide-only" },
    },
    {
      styleSourceId: "mixed-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "hero-enter" },
          { type: "unparsed", value: "slide-only" },
        ],
      },
    },
    {
      styleSourceId: "conditional-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "desktop-reduced" },
    },
    {
      styleSourceId: "var-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "var", value: "hero-anim" },
    },
    {
      styleSourceId: "shorthand-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "300ms ease-out hero-enter both" },
    },
    {
      styleSourceId: "explicit-shorthand-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "300ms ease-out slide-only both" },
    },
    {
      styleSourceId: "explicit-shorthand-local",
      breakpointId: "reduced",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "200ms linear gentle-fade both" },
    },
  ];

  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
      {
        id: "reduced-desktop",
        label: "Reduced Desktop",
        condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
      },
    ]),
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
      ["overridden-local", { type: "local", id: "overridden-local" }],
      ["multi-layer-local", { type: "local", id: "multi-layer-local" }],
      ["plain-local", { type: "local", id: "plain-local" }],
      ["mixed-local", { type: "local", id: "mixed-local" }],
      ["conditional-local", { type: "local", id: "conditional-local" }],
      ["var-local", { type: "local", id: "var-local" }],
      ["shorthand-local", { type: "local", id: "shorthand-local" }],
      [
        "explicit-shorthand-local",
        { type: "local", id: "explicit-shorthand-local" },
      ],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      [
        "overriddenCard",
        { instanceId: "overriddenCard", values: ["overridden-local"] },
      ],
      [
        "multiLayerCard",
        { instanceId: "multiLayerCard", values: ["multi-layer-local"] },
      ],
      ["plainCard", { instanceId: "plainCard", values: ["plain-local"] }],
      ["mixedCard", { instanceId: "mixedCard", values: ["mixed-local"] }],
      [
        "conditionalCard",
        { instanceId: "conditionalCard", values: ["conditional-local"] },
      ],
      ["varCard", { instanceId: "varCard", values: ["var-local"] }],
      [
        "shorthandCard",
        { instanceId: "shorthandCard", values: ["shorthand-local"] },
      ],
      [
        "explicitShorthandCard",
        {
          instanceId: "explicitShorthandCard",
          values: ["explicit-shorthand-local"],
        },
      ],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  const hasAutoAnimationNone = (
    outputCss: string,
    instanceClasses: string[] | undefined
  ) =>
    (instanceClasses ?? []).some((cls) =>
      new RegExp(`\\.${cls}\\s*\\{[^}]*animation-name:\\s*none`).test(outputCss)
    );

  for (const [outputCss, classMap] of [
    [cssText, classes],
    [atomicCssText, atomicClasses],
  ] as const) {
    // Explicit reduced-motion @keyframes hero-enter is emitted after base @keyframes hero-enter
    expect(outputCss).toContain("@media (prefers-reduced-motion: reduce)");
    const baseKeyframeIndex = outputCss.indexOf("translateY(24px)");
    const reducedKeyframeIndex = outputCss.lastIndexOf("@keyframes hero-enter");
    expect(baseKeyframeIndex).toBeGreaterThan(-1);
    expect(reducedKeyframeIndex).toBeGreaterThan(baseKeyframeIndex);

    // animation-name single & multi-layer lists covered by unconditional reduced-motion @keyframes
    // are NOT neutralized with automatic `animation-name: none`.
    expect(
      hasAutoAnimationNone(outputCss, classMap.get("overriddenCard"))
    ).toBe(false);
    expect(
      hasAutoAnimationNone(outputCss, classMap.get("multiLayerCard"))
    ).toBe(false);
    // Explicit reduced-motion shorthand override stays active via userExplicitReducedMotionSheet.
    expect(
      hasAutoAnimationNone(outputCss, classMap.get("explicitShorthandCard"))
    ).toBe(false);
    expect(outputCss).toContain("200ms linear gentle-fade both");

    // Non-overridden, mixed, conditional, dynamic var(), and raw unexpanded shorthands
    // retain safe default `animation-name: none` suppression.
    expect(hasAutoAnimationNone(outputCss, classMap.get("plainCard"))).toBe(
      true
    );
    expect(hasAutoAnimationNone(outputCss, classMap.get("mixedCard"))).toBe(
      true
    );
    expect(
      hasAutoAnimationNone(outputCss, classMap.get("conditionalCard"))
    ).toBe(true);
    expect(hasAutoAnimationNone(outputCss, classMap.get("varCard"))).toBe(true);
    expect(hasAutoAnimationNone(outputCss, classMap.get("shorthandCard"))).toBe(
      true
    );
  }
});

const hasAutoAnimationNone = (
  outputCss: string,
  instanceClasses: string[] | undefined
) =>
  (instanceClasses ?? []).some((cls) =>
    new RegExp(`\\.${cls}\\s*\\{[^}]*animation-name:\\s*none`).test(outputCss)
  );

const generateReducedMotionCascadeFixture = (
  selectionValues: string[],
  decls: StyleDecl[]
) => {
  const data = renderData(
    <ws.root ws:id={ROOT_INSTANCE_ID}>
      <Body>
        <Box ws:id="target" />
      </Body>
    </ws.root>
  );
  const styleSources = new Map<
    string,
    { type: "local"; id: string } | { type: "token"; id: string; name: string }
  >([["root-local", { type: "local", id: "root-local" }]]);
  for (const id of selectionValues) {
    styleSources.set(
      id,
      id.includes("token")
        ? { type: "token", id, name: id }
        : { type: "local", id }
    );
  }
  return generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
    ]),
    styleSources,
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["target", { instanceId: "target", values: selectionValues }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });
};

test("skips automatic reduced-motion suppression when a later style source overrides with a covered keyframe", () => {
  const { cssText, atomicCssText, classes, atomicClasses } =
    generateReducedMotionCascadeFixture(
      ["spin-token", "covered-local"],
      [
        {
          styleSourceId: "root-local",
          breakpointId: "reduced",
          property: "@keyframes hero-enter",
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
        {
          styleSourceId: "spin-token",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "spin" },
        },
        {
          styleSourceId: "covered-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "hero-enter" },
        },
      ]
    );

  for (const [outputCss, classMap] of [
    [cssText, classes],
    [atomicCssText, atomicClasses],
  ] as const) {
    expect(hasAutoAnimationNone(outputCss, classMap.get("target"))).toBe(false);
  }
});

test("restores automatic reduced-motion suppression when a later style source hides an explicit override", () => {
  const { cssText, atomicCssText, classes, atomicClasses } =
    generateReducedMotionCascadeFixture(
      ["explicit-token", "hiding-local"],
      [
        {
          styleSourceId: "explicit-token",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "spin" },
        },
        {
          styleSourceId: "explicit-token",
          breakpointId: "reduced",
          property: "animationName",
          value: { type: "keyword", value: "gentle-fade" },
        },
        {
          styleSourceId: "hiding-local",
          breakpointId: "reduced",
          property: "animationName",
          value: { type: "keyword", value: "gentle-fade", hidden: true },
        },
      ]
    );

  for (const [outputCss, classMap] of [
    [cssText, classes],
    [atomicCssText, atomicClasses],
  ] as const) {
    expect(hasAutoAnimationNone(outputCss, classMap.get("target"))).toBe(true);
  }
});

test("preserves descendant reduced-motion selectors and multiple Tag source ordering across base, automatic, and explicit sheets", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.descendant ws:id="descendant" selector=" a" />
    </Body>
  );
  const divTagId = getTagStyleId("div");
  const spanTagId = getTagStyleId("span");
  const decls: StyleDecl[] = [
    {
      styleSourceId: divTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "div-spin" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "base",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "div-hover-spin" },
    },
    {
      styleSourceId: divTagId,
      breakpointId: "desktop-reduced",
      property: "animationName",
      value: { type: "unparsed", value: "div-desktop-gentle" },
    },
    {
      styleSourceId: spanTagId,
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "span-spin" },
    },
    {
      styleSourceId: "descendant-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "link-spin" },
    },
    {
      styleSourceId: "descendant-local",
      breakpointId: "base",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "link-hover-spin" },
    },
  ];

  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "desktop-reduced",
        label: "Desktop Reduced",
        condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
      },
    ]),
    styleSources: new Map([
      [divTagId, { type: "tag", id: divTagId, tag: "div" }],
      [spanTagId, { type: "tag", id: spanTagId, tag: "span" }],
      ["descendant-local", { type: "local", id: "descendant-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        "descendant",
        { instanceId: "descendant", values: ["descendant-local"] },
      ],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  const bodyClass = classes.get("body")![0];
  for (const outputCss of [cssText, atomicCssText]) {
    const divBaseIdx = outputCss.indexOf("div-spin");
    const spanBaseIdx = outputCss.indexOf("span-spin");
    const divNoneIdx = outputCss.indexOf(
      "div {\n    animation-name: none\n  }"
    );
    const divHoverNoneIdx = outputCss.indexOf(
      "div:hover {\n    animation-name: none\n  }"
    );
    const spanNoneIdx = outputCss.indexOf(
      "span {\n    animation-name: none\n  }"
    );
    const divExplicitIdx = outputCss.indexOf("div-desktop-gentle");
    const linkBaseIdx = outputCss.indexOf("link-spin");

    expect(divBaseIdx).toBeGreaterThan(-1);
    expect(spanBaseIdx).toBeGreaterThan(divBaseIdx);
    expect(divNoneIdx).toBeGreaterThan(spanBaseIdx);
    expect(divHoverNoneIdx).toBeGreaterThan(divNoneIdx);
    expect(spanNoneIdx).toBeGreaterThan(divHoverNoneIdx);
    expect(divExplicitIdx).toBeGreaterThan(spanNoneIdx);
    expect(linkBaseIdx).toBeGreaterThan(divExplicitIdx);
  }

  expect(cssText).toContain(
    `:where(.${bodyClass}) a {\n    animation-name: none\n  }`
  );
  expect(cssText).toContain(
    `:where(.${bodyClass}) a:hover {\n    animation-name: none\n  }`
  );
  const atomicBodyClasses = atomicClasses.get("body") ?? [];
  expect(
    atomicBodyClasses.some((cls) =>
      atomicCssText.includes(
        `:where(.${cls}) a {\n    animation-name: none\n  }`
      )
    )
  ).toBe(true);
  expect(
    atomicBodyClasses.some((cls) =>
      atomicCssText.includes(
        `:where(.${cls}) a:hover {\n    animation-name: none\n  }`
      )
    )
  ).toBe(true);
});

test("recognizes quoted, escaped, and commented animation-name values covered by reduced-motion @keyframes", () => {
  const { cssText } = generateAllCss({
    instances: new Map([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [{ type: "id", value: "box" }],
        },
      ],
      ["box", { type: "instance", id: "box", component: "Box", children: [] }],
    ]),
    props: new Map(),
    assets: new Map(),
    breakpoints: new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      [
        "reduced",
        {
          id: "reduced",
          label: "Reduced",
          condition:
            "prefers-color-scheme:dark and prefers-reduced-motion:reduce",
        },
      ],
      [
        "reduced-only",
        {
          id: "reduced-only",
          label: "Reduced Only",
          condition: "(prefers-reduced-motion: reduce)",
        },
      ],
    ]),
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
      ["box-local", { type: "local", id: "box-local" }],
    ]),
    styleSourceSelections: new Map([
      [":root", { instanceId: ":root", values: ["root-local"] }],
      ["box", { instanceId: "box", values: ["box-local"] }],
    ]),
    styles: new Map(
      (
        [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes hero-enter",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 0 },
                  },
                },
                {
                  offset: 1,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
              ],
            },
          },
          {
            styleSourceId: "root-local",
            breakpointId: "reduced-only",
            property: "@keyframes hero-enter",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
                {
                  offset: 1,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
              ],
            },
          },
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "animationName",
            value: {
              type: "unparsed",
              value: '"hero-enter", \\68 ero-enter, hero-enter /* note */',
            },
          },
          {
            styleSourceId: "box-local",
            breakpointId: "reduced",
            property: "color",
            value: { type: "keyword", value: "white" },
          },
        ] satisfies StyleDecl[]
      ).map((decl) => [getStyleDeclKey(decl), decl])
    ),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  // Covered by reduced-motion @keyframes hero-enter -> must NOT suppress with animation-name: none
  expect(cssText).not.toContain("animation-name: none");
  // Legacy bare compound condition must serialize with valid parentheses
  expect(cssText).toContain(
    "@media (prefers-color-scheme:dark) and (prefers-reduced-motion:reduce)"
  );
});

test("does not emit reduced-motion animation-name: none for initial/unset resets or when local animation-name overrides token animation shorthand", () => {
  const data = renderData(
    <Body ws:id="body">
      <ws.element ws:id="box" ws:tag="div" />
    </Body>
  );

  const cssWithInitialReset = generateCss({
    atomic: false,
    assets: new Map(),
    props: data.props,
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      { id: "mobile", label: "Mobile", maxWidth: 767 },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
    ]),
    instances: data.instances,
    styleSources: toMap([
      { type: "local", id: "root-local" },
      { type: "token", id: "tok", name: "Spin" },
      { type: "local", id: "box-local" },
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["box", { instanceId: "box", values: ["tok", "box-local"] }],
    ]),
    styles: new Map(
      (
        [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes hero-enter",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 0 },
                  },
                },
                {
                  offset: 1,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
              ],
            },
          },
          {
            styleSourceId: "root-local",
            breakpointId: "reduced",
            property: "@keyframes hero-enter",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
                {
                  offset: 1,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
              ],
            },
          },
          {
            styleSourceId: "tok",
            breakpointId: "base",
            property: "animation" as StyleDecl["property"],
            value: { type: "unparsed", value: "var(--d) spin" },
          },
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "hero-enter" },
          },
          {
            styleSourceId: "box-local",
            breakpointId: "mobile",
            property: "animationName",
            value: { type: "keyword", value: "initial" },
          },
        ] satisfies StyleDecl[]
      ).map((decl) => [getStyleDeclKey(decl), decl])
    ),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssWithInitialReset).not.toContain("animation-name: none");
});

const imageAsset: Asset = {
  id: "hero-img",
  projectId: "project",
  name: "hero.png",
  type: "image",
  size: 100,
  format: "png",
  createdAt: "2026-01-01T00:00:00.000Z",
  description: null,
  meta: { width: 100, height: 100 },
};
const assetBgValue: StyleDecl["value"] = {
  type: "image",
  value: { type: "asset", value: "hero-img" },
};

test("combines tag, Global Root, descendant, regular instance, and asset transforms across main, automatic, and explicit reduced-motion sheets in both atomic modes", () => {
  const data = renderData(
    <ws.root ws:id={ROOT_INSTANCE_ID}>
      <Body ws:id="body">
        <ws.descendant ws:id="descendant" selector=" span" />
        <Box ws:id="card" />
      </Body>
    </ws.root>
  );
  const tagId = getTagStyleId("a");
  const makeFade = (startOpacity: number): StyleDecl["value"] => ({
    type: "keyframes",
    value: [
      {
        offset: 0,
        styles: {
          opacity: { type: "unit", unit: "number", value: startOpacity },
        },
      },
      {
        offset: 1,
        styles: { opacity: { type: "unit", unit: "number", value: 1 } },
      },
    ],
  });
  const animDecl = (
    styleSourceId: string,
    breakpointId: string,
    value: string,
    state?: string
  ): StyleDecl => ({
    styleSourceId,
    breakpointId,
    ...(state === undefined ? {} : { state }),
    property: "animationName",
    value: { type: "unparsed", value },
  });
  const bgDecl = (styleSourceId: string): StyleDecl => ({
    styleSourceId,
    breakpointId: "base",
    property: "backgroundImage",
    value: assetBgValue,
  });
  const decls: StyleDecl[] = [
    bgDecl(tagId),
    animDecl(tagId, "base", "tag-spin"),
    animDecl(tagId, "base", "tag-hover-spin", ":hover"),
    animDecl(tagId, "reduced", "tag-gentle"),
    bgDecl("root-local"),
    animDecl("root-local", "base", "root-spin"),
    animDecl("root-local", "reduced", "root-gentle"),
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes root-fade",
      value: makeFade(0),
    },
    {
      styleSourceId: "root-local",
      breakpointId: "reduced",
      property: "@keyframes root-fade",
      value: makeFade(0.8),
    },
    bgDecl("descendant-local"),
    animDecl("descendant-local", "base", "desc-spin"),
    animDecl("descendant-local", "base", "desc-hover-spin", ":hover"),
    animDecl("descendant-local", "reduced", "desc-gentle"),
    bgDecl("card-local"),
    animDecl("card-local", "base", "card-spin"),
    animDecl("card-local", "reduced", "card-gentle"),
  ];

  const { cssText, atomicCssText, classes, atomicClasses } = generateAllCss({
    ...data,
    assets: toMap([imageAsset]),
    breakpoints: toMap<Breakpoint>([
      { id: "base", label: "Base" },
      {
        id: "reduced",
        label: "Reduced",
        condition: "(prefers-reduced-motion: reduce)",
      },
    ]),
    styleSources: new Map([
      [tagId, { type: "tag", id: tagId, tag: "a" }],
      ["root-local", { type: "local", id: "root-local" }],
      ["descendant-local", { type: "local", id: "descendant-local" }],
      ["card-local", { type: "local", id: "card-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      [
        "descendant",
        { instanceId: "descendant", values: ["descendant-local"] },
      ],
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map(),
    assetBaseUrl: "/assets/",
  });

  // Global Root stays unkeyed and descendant classes attach to parent body, never descendant
  expect(classes.has(ROOT_INSTANCE_ID)).toBe(false);
  expect(atomicClasses.has(ROOT_INSTANCE_ID)).toBe(false);
  expect(classes.has("descendant")).toBe(false);
  expect(atomicClasses.has("descendant")).toBe(false);
  expect(classes.get("body")?.length).toBeGreaterThan(0);
  expect(atomicClasses.get("body")?.length).toBeGreaterThan(0);
  expect(classes.get("card")?.length).toBeGreaterThan(0);
  expect(atomicClasses.get("card")?.length).toBeGreaterThan(0);

  for (const [outputCss, classMap] of [
    [cssText, classes],
    [atomicCssText, atomicClasses],
  ] as const) {
    // Asset image transformer applies to tag, :root, descendant, and card sheets
    expect(outputCss.match(/url\("\/assets\/hero\.png"\)/g)).toHaveLength(4);

    // Ordering: tag main < tag auto none < tag explicit < user main (:root/keyframes) < user auto none < user explicit
    const tagMainIdx = outputCss.indexOf("animation-name: tag-spin");
    const tagAutoNoneIdx = outputCss.indexOf(
      "a:hover {\n    animation-name: none\n  }"
    );
    const tagExplicitIdx = outputCss.indexOf("animation-name: tag-gentle");
    const rootMainIdx = outputCss.indexOf("animation-name: root-spin");
    const descHoverNoneIdx = outputCss.indexOf(
      " span:hover {\n    animation-name: none"
    );
    const rootExplicitIdx = outputCss.indexOf("animation-name: root-gentle");
    const descExplicitIdx = outputCss.indexOf("animation-name: desc-gentle");
    const cardExplicitIdx = outputCss.indexOf("animation-name: card-gentle");
    const baseKeyframeIdx = outputCss.indexOf("opacity: 0\n");
    const reducedKeyframeIdx = outputCss.indexOf("opacity: 0.8\n");

    expect(tagMainIdx).toBeGreaterThan(-1);
    expect(tagAutoNoneIdx).toBeGreaterThan(tagMainIdx);
    expect(tagExplicitIdx).toBeGreaterThan(tagAutoNoneIdx);
    expect(rootMainIdx).toBeGreaterThan(tagExplicitIdx);
    expect(baseKeyframeIdx).toBeGreaterThan(tagExplicitIdx);
    expect(descHoverNoneIdx).toBeGreaterThan(rootMainIdx);
    expect(rootExplicitIdx).toBeGreaterThan(descHoverNoneIdx);
    expect(descExplicitIdx).toBeGreaterThan(descHoverNoneIdx);
    expect(cardExplicitIdx).toBeGreaterThan(descHoverNoneIdx);
    expect(reducedKeyframeIdx).toBeGreaterThan(descHoverNoneIdx);

    // :root remains unkeyed in both modes
    expect(outputCss).toContain(
      ':root {\n    background-image: url("/assets/hero.png");\n    animation-name: root-spin\n  }'
    );
    expect(outputCss).toContain(
      ":root {\n    animation-name: root-gentle\n  }"
    );

    // Descendant automatic & explicit reduced-motion classes belong to parent body
    const bodyClasses = classMap.get("body") ?? [];
    expect(
      bodyClasses.some((cls) =>
        outputCss.includes(
          `:where(.${cls}) span:hover {\n    animation-name: none\n  }`
        )
      )
    ).toBe(true);
    expect(
      bodyClasses.some((cls) =>
        outputCss.includes(
          `:where(.${cls}) span {\n    animation-name: desc-gentle\n  }`
        )
      )
    ).toBe(true);

    // Card explicit reduced-motion class belongs to card
    const cardClasses = classMap.get("card") ?? [];
    expect(
      cardClasses.some((cls) =>
        outputCss.includes(`.${cls} {\n    animation-name: card-gentle\n  }`)
      )
    ).toBe(true);
  }
});

test("Animation Group resolves direct and layered assets like CSS without mutating Global Root", () => {
  const transformValue = createImageValueTransformer(toMap([imageAsset]), {
    assetBaseUrl: "/assets/",
  });
  const declaration: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes hero",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            backgroundImage: assetBgValue,
            translate: {
              type: "tuple",
              value: [{ type: "unit", value: 1, unit: "px" }],
            },
          },
        },
        {
          offset: 1,
          styles: {
            backgroundImage: {
              type: "layers",
              value: [assetBgValue, { type: "keyword", value: "none" }],
            },
          },
        },
      ],
    },
  };
  const result = collectGlobalRootAnimationKeyframes({
    styles: [declaration],
    transformValue,
    styleSources: new Map([["root-local", { type: "local" }]]),
    styleSourceSelections: new Map([
      [ROOT_INSTANCE_ID, { values: ["root-local"] }],
    ]),
    breakpoints: new Map([["base", { id: "base" }]]),
  });
  const values = result.hero[0][1].map((stop) =>
    toValue(stop.styles["background-image"])
  );
  expect(values).toEqual([
    'url("/assets/hero.png")',
    'url("/assets/hero.png"), none',
  ]);
  expect(toValue(declaration.value, transformValue)).toContain(values[1]);
  expect(assetBgValue.value.type).toBe("asset");
  expect(result.hero[0][1][0].styles.translate.type).toBe("tuple");
});
