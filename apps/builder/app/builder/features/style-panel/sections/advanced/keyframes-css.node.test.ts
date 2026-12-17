import { describe, expect, test } from "vitest";
import type { KeyframesValue } from "@webstudio-is/css-engine";
import { getStyleDeclKey, type StyleDecl } from "@webstudio-is/sdk";
import {
  formatKeyframesRule,
  getOwnedEditableKeyframes,
  getOwnedGlobalKeyframePropertiesByName,
  getOwnedLocalKeyframeProperties,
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
    const rule = formatKeyframesRule("@keyframes -a1b2c3d4", {
      ...value,
      name: "fadeIn",
    });

    expect(rule).toContain("@keyframes fadeIn {");
    expect(rule).toContain("0% {");
    expect(rule).toContain("animation-timing-function: ease-in-out;");
    expect(rule).toContain("100% {");
  });

  test("formats local keyframes using their internal ID", () => {
    const rule = formatKeyframesRule("@keyframes -a1b2c3d4", value);
    expect(rule).toContain("@keyframes -a1b2c3d4 {");
  });

  test("omits hidden keyframes", () => {
    expect(
      formatKeyframesRule("@keyframes -a1b2c3d4", {
        ...value,
        name: "fadeIn",
        hidden: true,
      })
    ).toBeUndefined();
  });

  test("formats empty stops and empty keyframes blocks", () => {
    expect(
      formatKeyframesRule("@keyframes -b1c2d3e4", {
        type: "keyframes",
        name: "emptyStops",
        value: [
          { offset: 0, styles: {} },
          { offset: 1, styles: {} },
        ],
      })
    ).toBe("@keyframes emptyStops {\n  0% {}\n  100% {}\n}");
    expect(
      formatKeyframesRule("@keyframes -c1d2e3f4", {
        type: "keyframes",
        name: "empty",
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
    const entries = Array.from(parsed.keyframes.entries());
    expect(entries).toHaveLength(1);
    const [pulseProperty, pulse] = entries[0]!;
    expect(pulseProperty).toMatch(/^@keyframes k[0-9a-z]+$/);
    expect(pulse.name).toBe("pulse");
    expect(pulse.value.map((stop) => stop.offset)).toEqual([0, 0.5, 1]);
    expect(pulse.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.2,
    });
    expect(pulse.value[0].styles["margin-top"]).toEqual({
      type: "unit",
      unit: "px",
      value: 4,
    });
    expect(pulse.value[2].styles["animation-timing-function"]).toEqual({
      type: "keyword",
      value: "ease-in-out",
    });
  });

  test("marks duplicate @keyframes rules as overridden and keeps the last definition", () => {
    const parsed = parseKeyframesBlock(
      `
        @keyframes fadeIn {
          0% { opacity: 0; }
        }
        @keyframes fadeIn {
          0% { opacity: 0.5; }
        }
      `,
      {
        globalKeyframePropertiesByName: new Map([
          ["fadeIn", "@keyframes -a1b2c3d4"],
        ]),
      }
    );

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.canDelete).toBe(true);
    expect(parsed.overriddenRanges).toHaveLength(1);
    const fadeIn = parsed.keyframes.get("@keyframes -a1b2c3d4");
    expect(fadeIn?.name).toBe("fadeIn");
    expect(fadeIn?.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.5,
    });
  });

  test("enforces scope rules for root global names vs explicit owned local keyframes", () => {
    const nonRootGlobal = parseKeyframesBlock(
      "@keyframes fadeIn { 0% { opacity: 0; } }",
      { allowGlobalNames: false }
    );
    expect(nonRootGlobal.keyframes.size).toBe(0);
    expect(nonRootGlobal.canDelete).toBe(false);
    expect(nonRootGlobal.diagnostics).toHaveLength(1);

    const nonRootUnownedHash = parseKeyframesBlock(
      "@keyframes -a1b2c3d4 { 0% { opacity: 0; } }",
      { allowGlobalNames: false }
    );
    expect(nonRootUnownedHash.keyframes.size).toBe(0);
    expect(nonRootUnownedHash.canDelete).toBe(false);
    expect(nonRootUnownedHash.diagnostics).toHaveLength(1);

    const nonRootPrefixedGlobal = parseKeyframesBlock(
      "@keyframes ws-kf-local1 { 0% { opacity: 0; } }",
      { allowGlobalNames: false }
    );
    expect(nonRootPrefixedGlobal.keyframes.size).toBe(0);
    expect(nonRootPrefixedGlobal.canDelete).toBe(false);
    expect(nonRootPrefixedGlobal.diagnostics).toHaveLength(1);

    const ownedLocals = new Set<
      "@keyframes -a1b2c3d4" | "@keyframes -b2c3d4e5"
    >(["@keyframes -a1b2c3d4", "@keyframes -b2c3d4e5"]);
    const nonRootLocal = parseKeyframesBlock(
      `
        @keyframes -a1b2c3d4 { 0% { opacity: 0; } 100% { opacity: 1; } }
        @keyframes -b2c3d4e5 { 0% { opacity: 0; } 100% { opacity: 1; } }
      `,
      { allowGlobalNames: false, localKeyframeProperties: ownedLocals }
    );
    expect(nonRootLocal.diagnostics).toEqual([]);
    expect(nonRootLocal.canDelete).toBe(true);
    expect(Array.from(nonRootLocal.keyframes.keys())).toEqual([
      "@keyframes -a1b2c3d4",
      "@keyframes -b2c3d4e5",
    ]);
    expect(
      nonRootLocal.keyframes.get("@keyframes -a1b2c3d4")?.name
    ).toBeUndefined();
    expect(
      nonRootLocal.keyframes.get("@keyframes -b2c3d4e5")?.name
    ).toBeUndefined();

    const rootMixed = parseKeyframesBlock(
      `
        @keyframes fadeIn { 0% { opacity: 0; } }
        @keyframes -a1b2c3d4 { 0% { opacity: 1; } }
        @keyframes hash-global-c3d4e5f6 { 0% { opacity: 1; } }
        @keyframes -c3d4e5f6 { 0% { opacity: 1; } }
        @keyframes ws-kf-root1 { 0% { opacity: 1; } }
      `,
      {
        allowGlobalNames: true,
        localKeyframeProperties: new Set(["@keyframes -a1b2c3d4"]),
        globalKeyframePropertiesByName: new Map([
          ["fadeIn", "@keyframes -f1e2d3c4"],
        ]),
      }
    );
    expect(rootMixed.diagnostics).toEqual([]);
    expect(rootMixed.canDelete).toBe(true);
    expect(rootMixed.keyframes.get("@keyframes -f1e2d3c4")?.name).toBe(
      "fadeIn"
    );
    expect(
      rootMixed.keyframes.get("@keyframes -a1b2c3d4")?.name
    ).toBeUndefined();
    const globalNames = Array.from(rootMixed.keyframes.values())
      .map((item) => item.name)
      .filter((name): name is string => name !== undefined);
    expect(globalNames).toEqual([
      "fadeIn",
      "hash-global-c3d4e5f6",
      "-c3d4e5f6",
      "ws-kf-root1",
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
    expect(
      Array.from(parsed.keyframes.values()).some((item) => item.name === "b")
    ).toBe(false);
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
        property: "@keyframes -a1b2c3d4",
        value: { ...value, name: "fadeIn" },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes -b1c2d3e4",
        value,
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes -c1d2e3f4",
        value: { ...value, name: "hash-global-b2c3d4e5" },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes -d1e2f3a4",
        value: { ...value, name: "ws-kf-root1" },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes -e1f2a3b4",
        value: { ...value, name: "hiddenGlobal", hidden: true },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        state: ":hover",
        property: "@keyframes -f1a2b3c4",
        value: { ...value, name: "hoverGlobal" },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes -a2b3c4d5",
        value: { ...value, name: "mobileOnly" },
      },
      {
        styleSourceId: "other-source",
        breakpointId: "base",
        property: "@keyframes -b2c3d4e5",
        value: { ...value, name: "otherGlobal" },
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
      "@keyframes -a1b2c3d4",
      "@keyframes -b1c2d3e4",
      "@keyframes -c1d2e3f4",
      "@keyframes -d1e2f3a4",
    ]);

    expect(
      getOwnedEditableKeyframes(styles, {
        styleSourceId: "root-local",
        breakpointId: "base",
        allowGlobalNames: false,
      }).map((item) => item.property)
    ).toEqual(["@keyframes -b1c2d3e4"]);

    expect(
      Array.from(getOwnedLocalKeyframeProperties(styles, "root-local"))
    ).toEqual(["@keyframes -b1c2d3e4"]);

    expect(
      Array.from(getOwnedGlobalKeyframePropertiesByName(styles, "root-local"))
    ).toEqual([
      ["fadeIn", "@keyframes -a1b2c3d4"],
      ["hash-global-b2c3d4e5", "@keyframes -c1d2e3f4"],
      ["ws-kf-root1", "@keyframes -d1e2f3a4"],
      ["hiddenGlobal", "@keyframes -e1f2a3b4"],
      ["mobileOnly", "@keyframes -a2b3c4d5"],
    ]);
  });
});
