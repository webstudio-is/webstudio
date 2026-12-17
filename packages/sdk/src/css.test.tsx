import { expect, test } from "vitest";
import {
  createTemplateComponentFixture,
  ws,
  css,
  renderData,
} from "@webstudio-is/template";
import { generateCss, type CssConfig } from "./css";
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

test("emits literal Global Root @keyframes and private local @keyframes while ignoring non-root named or stateful @keyframes", () => {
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
    property: "@keyframes -a1000001",
    value: { ...kfValue, name: "fadeIn" },
  };
  const rootMobileDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "mobile",
    property: "@keyframes -a1000002",
    value: { ...kfValue, name: "mobilePop" },
  };
  const rootStatefulDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    state: ":hover",
    property: "@keyframes -a1000003",
    value: { ...kfValue, name: "invalidStateful" },
  };
  const hiddenGlobalDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a1000004",
    value: { ...kfValue, name: "hiddenAnim", hidden: true },
  };
  const rootHashLookingGlobalDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a1000005",
    value: { ...kfValue, name: "hero-d4e5f6a7" },
  };
  const rootLocalDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -c3d4e5f6",
    value: kfValue,
  };
  const cardLocalDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes -a1b2c3d4",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  };
  const cardSecondLocalDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes -b2c3d4e5",
    value: kfValue,
  };
  // Non-root global @keyframes (with authored name) must NOT emit, even if name looks hashed
  const nonRootNamedDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes -d1000001",
    value: { ...kfValue, name: "leakedGlobal" },
  };
  const nonRootHashedGlobalDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes -d1000002",
    value: { ...kfValue, name: "fake-local-e5f6a7b8" },
  };
  const cardAnimationDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "animationName",
    value: {
      type: "layers",
      value: [
        { type: "unparsed", value: "-a1b2c3d4", label: "Card bounce" },
        { type: "unparsed", value: "-b2c3d4e5" },
        { type: "unparsed", value: "fadeIn", label: "Global fade" },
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
    styles: new Map([
      [getStyleDeclKey(rootGlobalDecl), rootGlobalDecl],
      [getStyleDeclKey(rootHashLookingGlobalDecl), rootHashLookingGlobalDecl],
      [getStyleDeclKey(rootLocalDecl), rootLocalDecl],
      [getStyleDeclKey(rootMobileDecl), rootMobileDecl],
      [getStyleDeclKey(rootStatefulDecl), rootStatefulDecl],
      [getStyleDeclKey(hiddenGlobalDecl), hiddenGlobalDecl],
      [getStyleDeclKey(cardLocalDecl), cardLocalDecl],
      [getStyleDeclKey(cardSecondLocalDecl), cardSecondLocalDecl],
      [getStyleDeclKey(nonRootNamedDecl), nonRootNamedDecl],
      [getStyleDeclKey(nonRootHashedGlobalDecl), nonRootHashedGlobalDecl],
      [getStyleDeclKey(cardAnimationDecl), cardAnimationDecl],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  for (const output of [cssText, atomicCssText]) {
    expect(output).toContain("@keyframes fadeIn {");
    expect(output).toContain("@keyframes hero-d4e5f6a7 {");
    expect(output).toContain("@keyframes -c3d4e5f6 {");
    expect(output).toContain(
      "@media all and (max-width: 767px) {\n  @keyframes mobilePop {"
    );
    expect(output).toContain("@keyframes -a1b2c3d4 {");
    expect(output).toContain("@keyframes -b2c3d4e5 {");
    expect(output).toContain(
      "animation-name: -a1b2c3d4, -b2c3d4e5, fadeIn, externalAnim"
    );
    expect(output).not.toContain("@keyframes -a1000001");
    expect(output).not.toContain("--ws-kf-");
    expect(output).not.toContain("hiddenAnim");
    expect(output).not.toContain("invalidStateful");
    expect(output).not.toContain("leakedGlobal");
    expect(output).not.toContain("fake-local-e5f6a7b8");
    expect(output).not.toContain("Card bounce");
    expect(output).not.toContain("Global fade");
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
  expect(cssText).not.toContain("--ws-kf-");
});

test("skips invalid @keyframes declarations and orders Global Root @keyframes by styleSourceSelections", () => {
  const data = renderData(<Body ws:id="body" />);
  const localWinner: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a2000001",
    value: {
      type: "keyframes",
      name: "fadeIn",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    },
  };
  const tokenBase: StyleDecl = {
    styleSourceId: "root-token",
    breakpointId: "base",
    property: "@keyframes -a2000002",
    value: {
      type: "keyframes",
      name: "fadeIn",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.1 } },
        },
      ],
    },
  };
  const malformedValue: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a2000003",
    value: { type: "unparsed", value: "foo" },
  };
  const invalidName: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a2000004",
    value: {
      type: "keyframes",
      name: "bad name",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    },
  };

  // Insert root-local BEFORE root-token in styles Map, while selection puts
  // root-local AFTER root-token so root-local must emit last.
  const { cssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-token", { type: "token", id: "root-token", name: "Theme" }],
      ["root-local", { type: "local", id: "root-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-token", "root-local"] },
      ],
    ]),
    styles: new Map([
      [getStyleDeclKey(localWinner), localWinner],
      [getStyleDeclKey(tokenBase), tokenBase],
      [getStyleDeclKey(malformedValue), malformedValue],
      [getStyleDeclKey(invalidName), invalidName],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(cssText).not.toContain("brokenVal");
  expect(cssText).not.toContain("bad name");
  expect(cssText.indexOf("opacity: 0.1")).toBeLessThan(
    cssText.indexOf("opacity: 0.9")
  );
});
