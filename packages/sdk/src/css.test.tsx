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
import { getScopedKeyframesCssName } from "@webstudio-is/css-engine";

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

test("generates scoped @keyframes on :root and overrides on descendants without collisions", () => {
  const data = renderData(
    <Body ws:id="body">
      <Box ws:id="card" />
    </Body>
  );
  const rootDecl: StyleDecl = {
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
  };
  const cardDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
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
  const hiddenDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes hiddenAnim",
    value: {
      type: "keyframes",
      hidden: true,
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
      ],
    },
  };
  const cardAnimationDecl: StyleDecl = {
    styleSourceId: "card-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn, externalAnim" },
  };
  const rootScoped = getScopedKeyframesCssName({
    styleSourceId: "root-local",
    breakpointId: "base",
    name: "fadeIn",
  });
  const cardScoped = getScopedKeyframesCssName({
    styleSourceId: "card-local",
    breakpointId: "base",
    name: "fadeIn",
  });

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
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
      [getStyleDeclKey(rootDecl), rootDecl],
      [getStyleDeclKey(cardDecl), cardDecl],
      [getStyleDeclKey(hiddenDecl), hiddenDecl],
      [getStyleDeclKey(cardAnimationDecl), cardAnimationDecl],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  expect(rootScoped).not.toBe(cardScoped);
  for (const output of [cssText, atomicCssText]) {
    expect(output).toContain(`@keyframes ${rootScoped}`);
    expect(output).toContain(`@keyframes ${cardScoped}`);
    expect(output).toContain(`--ws-kf-fadeIn: ${rootScoped}`);
    expect(output).toContain(`--ws-kf-fadeIn: ${cardScoped}`);
    expect(output).toContain(
      `animation-name: var(--ws-kf-fadeIn, fadeIn), externalAnim`
    );
    expect(output).not.toContain("hiddenAnim");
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

test("rewrites animation shorthand only for in-scope keyframes and isolates siblings and shared tokens", () => {
  const data = renderData(
    <Box ws:id="page">
      <Box ws:id="cardA">
        <Box ws:id="childA" />
      </Box>
      <Box ws:id="cardB" />
    </Box>
  );
  const rootFadeDecl: StyleDecl = {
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
  };
  const cardAPulseDecl: StyleDecl = {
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
          styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
        },
      ],
    },
  };
  // Shared token references both in-scope-on-A `pulse`, global `fadeIn`, and external `externalSpin`
  const sharedTokenAnimDecl = {
    styleSourceId: "shared-token",
    breakpointId: "base",
    property: "animation",
    value: {
      type: "unparsed",
      value:
        "pulse 1s ease-in infinite alternate forwards, fadeIn 300ms linear, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1)",
    },
  } as unknown as StyleDecl;
  // Child of cardA inherits pulse and uses var() alongside it
  const childAAnimDecl = {
    styleSourceId: "childA-local",
    breakpointId: "base",
    property: "animation",
    value: {
      type: "unparsed",
      value: "pulse var(--dur) ease-out, var(--dynamic-anim) 1s",
    },
  } as unknown as StyleDecl;
  // Sibling cardB directly uses animation-name: pulse (out of scope!)
  const cardBAnimNameDecl: StyleDecl = {
    styleSourceId: "cardB-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "pulse" },
  };

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
      ["cardA-local", { type: "local", id: "cardA-local" }],
      ["childA-local", { type: "local", id: "childA-local" }],
      ["cardB-local", { type: "local", id: "cardB-local" }],
      ["shared-token", { type: "token", id: "shared-token", name: "Shared" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      [
        "cardA",
        { instanceId: "cardA", values: ["shared-token", "cardA-local"] },
      ],
      ["childA", { instanceId: "childA", values: ["childA-local"] }],
      [
        "cardB",
        { instanceId: "cardB", values: ["shared-token", "cardB-local"] },
      ],
    ]),
    styles: new Map([
      [getStyleDeclKey(rootFadeDecl), rootFadeDecl],
      [getStyleDeclKey(cardAPulseDecl), cardAPulseDecl],
      [getStyleDeclKey(sharedTokenAnimDecl), sharedTokenAnimDecl],
      [getStyleDeclKey(childAAnimDecl), childAAnimDecl],
      [getStyleDeclKey(cardBAnimNameDecl), cardBAnimNameDecl],
    ]),
    componentMetas: new Map(),
    assetBaseUrl: "/",
  });

  for (const output of [cssText, atomicCssText]) {
    // cardA has both pulse and fadeIn in scope; externalSpin stays untouched
    expect(output).toContain(
      "animation: var(--ws-kf-pulse, pulse) 1s ease-in infinite alternate forwards, var(--ws-kf-fadeIn, fadeIn) 300ms linear, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1)"
    );
    // childA inherits pulse from cardA and preserves var() expressions
    expect(output).toContain(
      "animation: var(--ws-kf-pulse, pulse) var(--dur) ease-out, var(--dynamic-anim) 1s"
    );
    // cardB inherits global fadeIn, does NOT rewrite out-of-scope pulse in either shorthand or animation-name
    expect(output).toContain(
      "animation: pulse 1s ease-in infinite alternate forwards, var(--ws-kf-fadeIn, fadeIn) 300ms linear, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1)"
    );
    expect(output).toContain("animation-name: pulse");
    expect(output).not.toContain("animation-name: var(--ws-kf-pulse");
  }
});

test("tag style animation binds keyframes reachable by any matching tag instance while preserving fallback outside", () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="page">
      <ws.element ws:tag="section" ws:id="sectionA">
        <ws.element ws:tag="div" ws:id="divInA" />
      </ws.element>
      <ws.element ws:tag="section" ws:id="sectionB">
        <ws.element ws:tag="div" ws:id="divInB" />
        <ws.element ws:tag="span" ws:id="spanInB" />
      </ws.element>
    </ws.element>
  );
  const rootFadeDecl: StyleDecl = {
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
  };
  const sectionAPulseDecl: StyleDecl = {
    styleSourceId: "sectionA-local",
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
          styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
        },
      ],
    },
  };
  // Shared div tag style: divInA is inside sectionA (where pulse is defined), while divInB is outside
  const divTagAnimDecl = {
    styleSourceId: "tag-div",
    breakpointId: "base",
    property: "animation",
    value: {
      type: "unparsed",
      value: "fadeIn 1s ease-in, pulse 2s linear, externalAnim 500ms",
    },
  } as unknown as StyleDecl;
  // Shared span tag style: NO span is inside sectionA, only spanInB outside
  const spanTagAnimDecl: StyleDecl = {
    styleSourceId: "tag-span",
    breakpointId: "base",
    property: "animationName",
    value: {
      type: "unparsed",
      value: "fadeIn, pulse",
    },
  };

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints: toMap<Breakpoint>([{ id: "base", label: "Base" }]),
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
      ["sectionA-local", { type: "local", id: "sectionA-local" }],
      ["tag-div", { type: "tag", id: "tag-div", tag: "div" }],
      ["tag-span", { type: "tag", id: "tag-span", tag: "span" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["sectionA", { instanceId: "sectionA", values: ["sectionA-local"] }],
    ]),
    styles: new Map([
      [getStyleDeclKey(rootFadeDecl), rootFadeDecl],
      [getStyleDeclKey(sectionAPulseDecl), sectionAPulseDecl],
      [getStyleDeclKey(divTagAnimDecl), divTagAnimDecl],
      [getStyleDeclKey(spanTagAnimDecl), spanTagAnimDecl],
    ]),
    componentMetas: new Map([
      ["Box", { type: "container", label: "Box" }],
      ["Text", { type: "rich-text", label: "Text", presetStyle: { span: [] } }],
    ]),
    assetBaseUrl: "/",
  });

  for (const output of [cssText, atomicCssText]) {
    // div tag style rewrites pulse via var() so divInA binds inside sectionA and divInB falls back to pulse
    expect(output).toContain(
      "animation: var(--ws-kf-fadeIn, fadeIn) 1s ease-in, var(--ws-kf-pulse, pulse) 2s linear, externalAnim 500ms"
    );
    // span tag style has no span under sectionA, so pulse stays raw while :root fadeIn binds
    expect(output).toContain(
      "animation-name: var(--ws-kf-fadeIn, fadeIn), pulse"
    );
  }
});

test("rewrites overlapping media/state and ancestor-state keyframes with fallback while isolating disjoint contexts", () => {
  const data = renderData(
    <Box ws:id="page">
      <Box ws:id="card">
        <Box ws:id="child" />
      </Box>
      <Box ws:id="sibling" />
    </Box>
  );

  const breakpoints = toMap<Breakpoint>([
    { id: "base", label: "Base" },
    { id: "mobile", label: "Mobile", maxWidth: 767 },
    { id: "desktop", label: "Desktop", minWidth: 1280 },
    {
      id: "dark",
      label: "Dark",
      condition: "(prefers-color-scheme: dark)",
    },
    {
      id: "light",
      label: "Light",
      condition: "(prefers-color-scheme: light)",
    },
  ]);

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

  const decls: StyleDecl[] = [
    // Base definition on :root -> cascades everywhere
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes baseFade",
      value: kfValue,
    },
    // Mobile-only definition on :root -> overlaps base & mobile, disjoint from desktop (min 1280)
    {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes mobilePop",
      value: kfValue,
    },
    // Dark-mode-only definition on :root -> overlaps base & dark, disjoint from light
    {
      styleSourceId: "root-local",
      breakpointId: "dark",
      property: "@keyframes darkPulse",
      value: kfValue,
    },
    // Hover-only definition on card -> overlaps card base/hover AND child (inherited), NOT sibling
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes hoverGlow",
      value: kfValue,
    },
    // ::before-only definition on card -> applies ONLY to card::before, NOT card base, card::after, or child
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: "::before",
      property: "@keyframes beforeOnly",
      value: kfValue,
    },
    // Card base shorthand: binds baseFade, mobilePop (active on mobile, fallback otherwise),
    // darkPulse (active in dark mode), hoverGlow (active on hover); does NOT bind beforeOnly
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "animation",
      value: {
        type: "unparsed",
        value:
          "baseFade 1s, mobilePop 200ms, darkPulse 300ms, hoverGlow 400ms, beforeOnly 500ms",
      },
    } as unknown as StyleDecl,
    // Card ::before binds beforeOnly (and baseFade); card ::after does NOT bind beforeOnly
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: "::before",
      property: "animationName",
      value: { type: "unparsed", value: "beforeOnly, baseFade" },
    },
    {
      styleSourceId: "card-local",
      breakpointId: "base",
      state: "::after",
      property: "animationName",
      value: { type: "unparsed", value: "beforeOnly, baseFade" },
    },
    // Child base inherits card:hover hoverGlow and :root mobilePop, NOT card::before beforeOnly
    {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animation",
      value: {
        type: "unparsed",
        value: "hoverGlow 300ms ease, mobilePop 200ms, beforeOnly 100ms",
      },
    } as unknown as StyleDecl,
    // Child desktop (min 1280) is disjoint from mobilePop (max 767), still binds baseFade & hoverGlow
    {
      styleSourceId: "child-local",
      breakpointId: "desktop",
      property: "animationName",
      value: {
        type: "unparsed",
        value: "baseFade, hoverGlow, mobilePop",
      },
    },
    // Child light mode is disjoint from darkPulse
    {
      styleSourceId: "child-local",
      breakpointId: "light",
      property: "animationName",
      value: {
        type: "unparsed",
        value: "baseFade, darkPulse",
      },
    },
    // Sibling is outside card: does NOT inherit card:hover hoverGlow
    {
      styleSourceId: "sibling-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "unparsed",
        value: "baseFade, hoverGlow",
      },
    },
    // Tag div: base binds mobilePop (fallback on desktop), desktop does NOT bind mobilePop
    {
      styleSourceId: "tag-div",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "baseFade, mobilePop" },
    },
    {
      styleSourceId: "tag-div",
      breakpointId: "desktop",
      property: "animationName",
      value: { type: "unparsed", value: "baseFade, mobilePop" },
    },
  ];

  const { cssText, atomicCssText } = generateAllCss({
    ...data,
    breakpoints,
    styleSources: new Map([
      ["root-local", { type: "local", id: "root-local" }],
      ["card-local", { type: "local", id: "card-local" }],
      ["child-local", { type: "local", id: "child-local" }],
      ["sibling-local", { type: "local", id: "sibling-local" }],
      ["tag-div", { type: "tag", id: "tag-div", tag: "div" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["card", { instanceId: "card", values: ["card-local"] }],
      ["child", { instanceId: "child", values: ["child-local"] }],
      ["sibling", { instanceId: "sibling", values: ["sibling-local"] }],
    ]),
    styles: new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])),
    componentMetas: new Map([["Box", { type: "container", label: "Box" }]]),
    assetBaseUrl: "/",
  });

  for (const output of [cssText, atomicCssText]) {
    // Card base: binds baseFade, mobilePop, darkPulse, hoverGlow; keeps beforeOnly raw
    expect(output).toContain(
      "animation: var(--ws-kf-baseFade, baseFade) 1s, var(--ws-kf-mobilePop, mobilePop) 200ms, var(--ws-kf-darkPulse, darkPulse) 300ms, var(--ws-kf-hoverGlow, hoverGlow) 400ms, beforeOnly 500ms"
    );
    // Card ::before binds beforeOnly; ::after keeps beforeOnly raw
    expect(output).toContain(
      "animation-name: var(--ws-kf-beforeOnly, beforeOnly), var(--ws-kf-baseFade, baseFade)"
    );
    expect(output).toContain(
      "animation-name: beforeOnly, var(--ws-kf-baseFade, baseFade)"
    );
    // Child base inherits card:hover hoverGlow & mobilePop, keeps beforeOnly raw
    expect(output).toContain(
      "animation: var(--ws-kf-hoverGlow, hoverGlow) 300ms ease, var(--ws-kf-mobilePop, mobilePop) 200ms, beforeOnly 100ms"
    );
    // Child desktop: disjoint from mobilePop (stays raw)
    expect(output).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), var(--ws-kf-hoverGlow, hoverGlow), mobilePop"
    );
    // Child light: disjoint from darkPulse (stays raw)
    expect(output).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), darkPulse"
    );
    // Sibling: does NOT inherit card:hover hoverGlow
    expect(output).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), hoverGlow"
    );
    // Tag div: base binds mobilePop, desktop keeps mobilePop raw
    expect(output).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), var(--ws-kf-mobilePop, mobilePop)"
    );
    expect(output).toContain(
      "animation-name: var(--ws-kf-baseFade, baseFade), mobilePop"
    );
  }
});
