import { describe, expect, test } from "vitest";
import type { KeyframesValue } from "@webstudio-is/css-engine";
import { getStyleDeclKey, type StyleDecl } from "@webstudio-is/sdk";
import {
  formatKeyframesRule,
  getOwnedEditableKeyframes,
  parseKeyframesBlock,
} from "./keyframes-css";

const value: KeyframesValue = {
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: {
        opacity: { type: "unit", unit: "number", value: 0 },
        animationTimingFunction: {
          type: "layers",
          value: [{ type: "keyword", value: "ease-in-out" }],
        },
      },
    },
    {
      offset: 1,
      styles: {
        opacity: { type: "unit", unit: "number", value: 1 },
      },
    },
  ],
};

describe("formatKeyframesRule", () => {
  test("formats keyframe stops and their animation timing functions as CSS", () => {
    const rule = formatKeyframesRule("@keyframes fadeIn", value);

    expect(rule).toContain("@keyframes fadeIn {");
    expect(rule).toContain("0% {");
    expect(rule).toContain("animation-timing-function: ease-in-out;");
    expect(rule).toContain("100% {");
  });

  test("omits hidden keyframes", () => {
    expect(
      formatKeyframesRule("@keyframes fadeIn", { ...value, hidden: true })
    ).toBeUndefined();
  });

  test("formats empty stops and empty keyframes blocks", () => {
    expect(
      formatKeyframesRule("@keyframes emptyStops", {
        type: "keyframes",
        value: [
          { offset: 0, styles: {} },
          { offset: 1, styles: {} },
        ],
      })
    ).toBe("@keyframes emptyStops {\n  0% {}\n  100% {}\n}");
    expect(
      formatKeyframesRule("@keyframes empty", {
        type: "keyframes",
        value: [],
      })
    ).toBe("@keyframes empty {}");
  });
});

describe("parseKeyframesBlock", () => {
  test("parses from/to, percentages, comma-separated stops, quoted names, and shorthands", () => {
    const parsed = parseKeyframesBlock(`
      @keyframes "pulse" {
        from, 50% {
          opacity: 0.2;
          margin: 4px;
        }
        to {
          opacity: 1;
          animation-timing-function: ease-in-out;
        }
      }
    `);

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.canDelete).toBe(true);
    expect(Array.from(parsed.keyframes.keys())).toEqual(["@keyframes pulse"]);
    const pulse = parsed.keyframes.get("@keyframes pulse");
    expect(pulse?.value.map((stop) => stop.offset)).toEqual([0, 0.5, 1]);
    expect(pulse?.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.2,
    });
    expect(pulse?.value[0].styles["margin-top"]).toEqual({
      type: "unit",
      unit: "px",
      value: 4,
    });
    expect(pulse?.value[2].styles["animation-timing-function"]).toEqual({
      type: "keyword",
      value: "ease-in-out",
    });
  });

  test("marks duplicate @keyframes rules as overridden and keeps the last definition", () => {
    const parsed = parseKeyframesBlock(`
      @keyframes fadeIn {
        0% { opacity: 0; }
      }
      @keyframes fadeIn {
        0% { opacity: 0.5; }
      }
    `);

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.canDelete).toBe(true);
    expect(parsed.overriddenRanges).toHaveLength(1);
    expect(
      parsed.keyframes.get("@keyframes fadeIn")?.value[0].styles.opacity
    ).toEqual({
      type: "unit",
      unit: "number",
      value: 0.5,
    });
  });

  test("enforces scope rules for root global names vs non-root suffixed and legacy ws-kf-* local names", () => {
    const nonRootGlobal = parseKeyframesBlock(
      "@keyframes fadeIn { 0% { opacity: 0; } }",
      { allowGlobalNames: false }
    );
    expect(nonRootGlobal.keyframes.size).toBe(0);
    expect(nonRootGlobal.canDelete).toBe(false);
    expect(nonRootGlobal.diagnostics).toHaveLength(1);

    const nonRootLocal = parseKeyframesBlock(
      `
        @keyframes fade-in-a1b2c3d4 { 0% { opacity: 0; } 100% { opacity: 1; } }
        @keyframes -b2c3d4e5 { 0% { opacity: 0; } 100% { opacity: 1; } }
        @keyframes ws-kf-local1 { 0% { opacity: 0; } 100% { opacity: 1; } }
      `,
      { allowGlobalNames: false }
    );
    expect(nonRootLocal.diagnostics).toEqual([]);
    expect(nonRootLocal.canDelete).toBe(true);
    expect(Array.from(nonRootLocal.keyframes.keys())).toEqual([
      "@keyframes fade-in-a1b2c3d4",
      "@keyframes -b2c3d4e5",
      "@keyframes ws-kf-local1",
    ]);

    const rootMixed = parseKeyframesBlock(
      `
        @keyframes fadeIn { 0% { opacity: 0; } }
        @keyframes fade-in-a1b2c3d4 { 0% { opacity: 1; } }
        @keyframes ws-kf-root1 { 0% { opacity: 1; } }
      `,
      { allowGlobalNames: true }
    );
    expect(rootMixed.diagnostics).toEqual([]);
    expect(rootMixed.canDelete).toBe(true);
    expect(Array.from(rootMixed.keyframes.keys())).toEqual([
      "@keyframes fadeIn",
      "@keyframes fade-in-a1b2c3d4",
      "@keyframes ws-kf-root1",
    ]);
  });

  test("blocks deletion and emits diagnostics for malformed syntax, invalid stops, and invalid declarations", () => {
    for (const input of [
      "@keyframes fadeIn { 0% { opacity: 0;",
      "@keyframes none { 0% { opacity: 0; } }",
      "@keyframes fadeIn { 150% { opacity: 0; } }",
      "@keyframes fadeIn { 0% 50% { opacity: 0; } }",
      "@keyframes fadeIn { 0% { opacity: invalid; } }",
      "@keyframes fadeIn { 0% { opacity: 0\n scale: 1; } }",
      "@media (max-width: 767px) { @keyframes fadeIn { 0% { opacity: 0; } } }",
      "color: red;",
      "@keyframes fadeIn { 0% { @keyframes nested { 0% { opacity: 0; } } } }",
    ]) {
      const parsed = parseKeyframesBlock(input);
      expect(parsed.canDelete, input).toBe(false);
      expect(parsed.diagnostics.length, input).toBeGreaterThan(0);
      expect(parsed.keyframes.size, input).toBe(0);
    }
  });

  test("allows deleting all definitions when the block is empty or comments only", () => {
    expect(parseKeyframesBlock("").canDelete).toBe(true);
    expect(parseKeyframesBlock("  /* empty */  ").canDelete).toBe(true);
  });

  test("reports a diagnostic on an unclosed-brace @keyframes rule even after an earlier parse error", () => {
    const source = `@keyframes a { 0% { broken } }\n@keyframes b { 0% { opacity: 0;`;
    const parsed = parseKeyframesBlock(source);
    expect(parsed.canDelete).toBe(false);
    expect(parsed.keyframes.has("@keyframes b")).toBe(false);
    const secondRuleStart = source.indexOf("@keyframes b");
    expect(
      parsed.diagnostics.some(
        (diagnostic) => diagnostic.from >= secondRuleStart
      )
    ).toBe(true);
  });
});

describe("getOwnedEditableKeyframes", () => {
  test("returns only stateless, visible, scope-eligible keyframes owned by the selected style source and breakpoint", () => {
    const entries: StyleDecl[] = [
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
        value,
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fade-in-a1b2c3d4",
        value,
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes ws-kf-root1",
        value,
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes hiddenGlobal",
        value: { ...value, hidden: true },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        state: ":hover",
        property: "@keyframes hoverGlobal",
        value,
      },
      {
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes mobileOnly",
        value,
      },
      {
        styleSourceId: "other-source",
        breakpointId: "base",
        property: "@keyframes otherGlobal",
        value,
      },
    ];
    const styles = new Map(
      entries.map((entry) => [getStyleDeclKey(entry), entry])
    );

    expect(
      getOwnedEditableKeyframes(styles, {
        styleSourceId: "root-local",
        breakpointId: "base",
        allowGlobalNames: true,
      }).map((item) => item.property)
    ).toEqual([
      "@keyframes fadeIn",
      "@keyframes fade-in-a1b2c3d4",
      "@keyframes ws-kf-root1",
    ]);

    expect(
      getOwnedEditableKeyframes(styles, {
        styleSourceId: "root-local",
        breakpointId: "base",
        allowGlobalNames: false,
      }).map((item) => item.property)
    ).toEqual(["@keyframes fade-in-a1b2c3d4", "@keyframes ws-kf-root1"]);
  });
});
