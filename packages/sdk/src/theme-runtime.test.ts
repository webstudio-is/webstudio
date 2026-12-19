import { describe, expect, test } from "vitest";
import { generateCss } from "./css";
import { parseStyleManagerData } from "./schema/style-manager";
import {
  THEME_ATTRIBUTE_NAME,
  clearTheme,
  createThemeAction,
  getTheme,
  registerThemeRuntimeApi,
  setTheme,
  themeRuntimeApi,
} from "./theme-runtime";
import { ROOT_INSTANCE_ID } from "./instances-utils";
import { getStyleDeclKey, type StyleDecl } from "./schema/styles";

const createFakeElement = () => {
  const attrs = new Map<string, string>();
  return {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value);
    },
    removeAttribute: (name: string) => {
      attrs.delete(name);
    },
  } as unknown as Element;
};

describe("theme-runtime", () => {
  test("gets, sets, and clears data-theme on an explicit section element", () => {
    const el = createFakeElement();
    expect(getTheme(el)).toBeUndefined();

    expect(setTheme("dark", el)).toBe("dark");
    expect(el.getAttribute(THEME_ATTRIBUTE_NAME)).toBe("dark");
    expect(getTheme(el)).toBe("dark");

    // Passing null clears the attribute
    expect(setTheme(null, el)).toBeUndefined();
    expect(el.getAttribute(THEME_ATTRIBUTE_NAME)).toBeNull();
    expect(getTheme(el)).toBeUndefined();

    setTheme("high-contrast", el);
    clearTheme(el);
    expect(getTheme(el)).toBeUndefined();
  });

  test("no-ops cleanly when target is explicit null", () => {
    expect(getTheme(null)).toBeUndefined();
    expect(setTheme("dark", null)).toBe("dark");
    expect(() => clearTheme(null)).not.toThrow();
  });

  test("rejects unsafe data-theme values with RangeError", () => {
    const el = createFakeElement();
    expect(() => setTheme('dark"]', el)).toThrow(RangeError);
    expect(() => setTheme("   ", el)).toThrow(RangeError);
    expect(() => createThemeAction('bad"name', el)).toThrow(RangeError);
  });

  test("createThemeAction resolves lazy targets and registerThemeRuntimeApi exposes WebstudioTheme", () => {
    const el = createFakeElement();
    const action = createThemeAction("sunset", () => el);
    expect(action()).toBe("sunset");
    expect(getTheme(el)).toBe("sunset");

    const host: { WebstudioTheme?: typeof themeRuntimeApi } = {};
    const api = registerThemeRuntimeApi(
      host as unknown as typeof globalThis & {
        WebstudioTheme?: typeof themeRuntimeApi;
      }
    );
    expect(api).toBe(themeRuntimeApi);
    expect(host.WebstudioTheme).toBe(themeRuntimeApi);
  });

  test("createThemeAction only falls back to document root when target argument is omitted", () => {
    const rootEl = createFakeElement();
    const globalWithDocument = globalThis as unknown as {
      document?: { documentElement: Element };
    };
    const previousDocument = globalWithDocument.document;
    globalWithDocument.document = { documentElement: rootEl };
    try {
      // Explicit target resolver returning undefined must NOT target document root
      createThemeAction("dark", () => undefined)();
      expect(rootEl.getAttribute(THEME_ATTRIBUTE_NAME)).toBeNull();

      // Explicit undefined target argument must NOT target document root
      createThemeAction("dark", undefined)();
      expect(rootEl.getAttribute(THEME_ATTRIBUTE_NAME)).toBeNull();

      // Omitted target argument DOES target document root
      createThemeAction("dark")();
      expect(rootEl.getAttribute(THEME_ATTRIBUTE_NAME)).toBe("dark");

      // Explicit target resolver returning undefined must NOT clear document root
      createThemeAction(null, () => undefined)();
      expect(rootEl.getAttribute(THEME_ATTRIBUTE_NAME)).toBe("dark");
    } finally {
      if (previousDocument === undefined) {
        delete globalWithDocument.document;
      } else {
        globalWithDocument.document = previousDocument;
      }
    }
  });
});

describe("styleManager schema and CSS compilation", () => {
  test("parses missing/null styleManager compatibly as empty", () => {
    expect(parseStyleManagerData(undefined)).toEqual({
      groups: [],
      themes: [],
    });
    expect(parseStyleManagerData(null)).toEqual({
      groups: [],
      themes: [],
    });
  });

  test("compiles [data-theme] rules after :root and before instance rules, skipping empty themes", () => {
    const rootDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--accent" as const,
      type: "color" as const,
      value: { type: "rgb" as const, r: 0, g: 0, b: 255, alpha: 1 },
    };
    const darkDecl = {
      styleSourceId: "tok-dark",
      breakpointId: "base",
      property: "--accent" as const,
      type: "color" as const,
      value: { type: "rgb" as const, r: 255, g: 255, b: 0, alpha: 1 },
    };
    const boxDecl = {
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "color" as const,
      value: { type: "var" as const, value: "accent" },
    };

    const cssConfig = {
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styles: new Map<string, StyleDecl>([
        [getStyleDeclKey(rootDecl), rootDecl],
        [getStyleDeclKey(darkDecl), darkDecl],
        [getStyleDeclKey(boxDecl), boxDecl],
      ]),
      styleSources: new Map([
        ["root-local", { id: "root-local", type: "local" as const }],
        ["tok-dark", { id: "tok-dark", type: "token" as const, name: "Dark" }],
        ["box-local", { id: "box-local", type: "local" as const }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box-1", { instanceId: "box-1", values: ["box-local"] }],
      ]),
      styleManager: {
        groups: [],
        themes: [
          { id: "theme-empty", name: "light", tokenIds: [] },
          { id: "theme-dark", name: "dark", tokenIds: ["tok-dark"] },
        ],
        activeThemeId: "theme-dark",
      },
      instances: new Map([
        [
          "box-1",
          {
            type: "instance" as const,
            id: "box-1",
            component: "Box",
            children: [],
          },
        ],
      ]),
      props: new Map(),
      assets: new Map(),
      componentMetas: new Map([
        ["Box", { type: "container" as const, label: "Box" }],
      ]),
      assetBaseUrl: "/",
    };

    for (const atomic of [false, true]) {
      const { cssText } = generateCss({ ...cssConfig, atomic });
      const rootIndex = cssText.indexOf(":root");
      const themeIndex = cssText.indexOf('[data-theme="dark"]');
      const boxIndex = cssText.indexOf("color: var(--accent)");

      expect(
        rootIndex,
        `atomic=${atomic} css:\n${cssText}`
      ).toBeGreaterThanOrEqual(0);
      expect(themeIndex, `atomic=${atomic} css:\n${cssText}`).toBeGreaterThan(
        rootIndex
      );
      expect(boxIndex, `atomic=${atomic} css:\n${cssText}`).toBeGreaterThan(
        themeIndex
      );
      expect(cssText).not.toContain('[data-theme="light"]');
    }
  });
});
