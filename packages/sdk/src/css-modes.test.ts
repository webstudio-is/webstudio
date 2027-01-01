import { describe, expect, test } from "vitest";
import {
  ROOT_INSTANCE_ID,
  generateCss,
  getStyleDeclKey,
  type Breakpoint,
  type Instance,
  type StyleDecl,
  type StyleManagerMode,
  type StyleSource,
  type StyleSourceSelection,
} from "./index";

const baseBreakpoint: Breakpoint = { id: "base", label: "Base" };
const mobileBreakpoint: Breakpoint = {
  id: "mobile",
  label: "Mobile",
  maxWidth: 479,
};

const buildCss = ({
  styles,
  modes,
  atomic = false,
}: {
  styles: StyleDecl[];
  modes: StyleManagerMode[];
  atomic?: boolean;
}) => {
  const instances = new Map<string, Instance>([
    [
      "card-1",
      {
        type: "instance",
        id: "card-1",
        component: "Box",
        children: [],
      },
    ],
  ]);
  const styleSources = new Map<string, StyleSource>([
    ["root-local", { type: "local", id: "root-local" }],
    ["card-token", { type: "token", id: "card-token", name: "card" }],
  ]);
  const styleSourceSelections = new Map<string, StyleSourceSelection>([
    [
      ROOT_INSTANCE_ID,
      { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
    ],
    ["card-1", { instanceId: "card-1", values: ["card-token"] }],
  ]);

  return generateCss({
    assets: new Map(),
    instances,
    props: new Map(),
    breakpoints: new Map([
      [baseBreakpoint.id, baseBreakpoint],
      [mobileBreakpoint.id, mobileBreakpoint],
    ]),
    styles: new Map(styles.map((decl) => [getStyleDeclKey(decl), decl])),
    styleSources,
    styleSourceSelections,
    modes,
    componentMetas: new Map(),
    assetBaseUrl: "/",
    atomic,
  });
};

describe("generateCss mode scopes and cascade precedence", () => {
  const darkMode: StyleManagerMode = {
    id: "m-dark",
    name: "theme",
    value: "dark",
  };
  const compactMode: StyleManagerMode = {
    id: "m-compact",
    name: "density",
    value: "compact",
  };
  const modes = [darkMode, compactMode];

  test("emits @scope with lower boundary for nested scope overrides and :scope for :root", () => {
    const { cssText } = buildCss({
      modes,
      styles: [
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "--surface",
          value: { type: "keyword", value: "white" },
        },
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          modes: [darkMode.id],
          property: "--surface",
          value: { type: "keyword", value: "black" },
        },
        {
          styleSourceId: "card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
        {
          styleSourceId: "card-token",
          breakpointId: "base",
          modes: [darkMode.id],
          property: "color",
          value: { type: "keyword", value: "navy" },
        },
      ],
    });

    expect(cssText).toContain(":root {\n    --surface: white\n  }");
    expect(cssText).toContain(
      '@scope ([data-theme="dark"]) to ([data-theme]) {\n    :scope {\n      --surface: black\n    }\n  }'
    );
    expect(cssText).toContain(
      '@scope ([data-theme="dark"]) to ([data-theme]) {\n    .w-box {\n      color: navy\n    }\n  }'
    );
    expect(cssText.indexOf("color: blue")).toBeLessThan(
      cssText.indexOf("color: navy")
    );
  });

  test("orders equal-arity modes by defined order (later wins) and combined conditions after single modes", () => {
    const styles: StyleDecl[] = [
      {
        styleSourceId: "card-token",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "blue" },
      },
      {
        styleSourceId: "card-token",
        breakpointId: "base",
        modes: [darkMode.id],
        property: "color",
        value: { type: "keyword", value: "navy" },
      },
      {
        styleSourceId: "card-token",
        breakpointId: "base",
        modes: [compactMode.id],
        property: "color",
        value: { type: "keyword", value: "green" },
      },
      {
        styleSourceId: "card-token",
        breakpointId: "base",
        modes: [darkMode.id, compactMode.id],
        property: "color",
        value: { type: "keyword", value: "purple" },
      },
    ];

    for (const atomic of [false, true]) {
      const { cssText } = buildCss({ styles, modes, atomic });
      const baseIdx = cssText.indexOf("color: blue");
      const darkIdx = cssText.indexOf("color: navy");
      const compactIdx = cssText.indexOf("color: green");
      const combinedIdx = cssText.indexOf("color: purple");

      expect(baseIdx).toBeGreaterThan(-1);
      expect(darkIdx).toBeGreaterThan(baseIdx);
      expect(compactIdx).toBeGreaterThan(darkIdx);
      expect(combinedIdx).toBeGreaterThan(compactIdx);
      // Combined condition emits both nesting orders so either ancestor order matches
      expect(cssText).toContain(
        '@scope ([data-theme="dark"]) to ([data-theme]) {\n    @scope ([data-density="compact"]) to ([data-density]) {'
      );
      expect(cssText).toContain(
        '@scope ([data-density="compact"]) to ([data-density]) {\n    @scope ([data-theme="dark"]) to ([data-theme]) {'
      );
    }
  });

  test("combines breakpoint, mode, and pseudo-class state cleanly", () => {
    const { cssText } = buildCss({
      modes,
      styles: [
        {
          styleSourceId: "card-token",
          breakpointId: "mobile",
          state: ":hover",
          modes: [darkMode.id],
          property: "color",
          value: { type: "keyword", value: "yellow" },
        },
      ],
    });

    expect(cssText).toContain("@media all and (max-width: 479px)");
    expect(cssText).toContain('@scope ([data-theme="dark"]) to ([data-theme])');
    expect(cssText).toContain(".w-box:hover {\n      color: yellow\n    }");
  });
});
