import { describe, expect, test } from "vitest";
import type {
  KeyframesProperty,
  KeyframesValue,
} from "@webstudio-is/css-engine";
import { getStyleDeclKey, type StyleDecl } from "@webstudio-is/sdk";
import {
  applyPendingKeyframeChanges,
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
      formatKeyframesRule("@keyframes fadeIn", {
        ...value,
        hidden: true,
      })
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
    const pulse = parsed.keyframes.get("@keyframes pulse");
    expect(pulse).toBeDefined();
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
    const fadeIn = parsed.keyframes.get("@keyframes fadeIn");
    expect(fadeIn?.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.5,
    });
  });

  test("allows standard @keyframes only when allowGlobalNames is true and rejects :local()", () => {
    const nonRootGlobal = parseKeyframesBlock(
      "@keyframes fadeIn { 0% { opacity: 0; } }",
      { allowGlobalNames: false }
    );
    expect(nonRootGlobal.keyframes.size).toBe(0);
    expect(nonRootGlobal.canDelete).toBe(false);
    expect(nonRootGlobal.diagnostics).toHaveLength(1);
    expect(nonRootGlobal.diagnostics[0]?.message).toBe(
      "Global @keyframes can only be defined on Global Root."
    );

    const localSyntax = parseKeyframesBlock(
      "@keyframes :local(first) { 0% { opacity: 0; } 100% { opacity: 1; } }",
      { allowGlobalNames: true }
    );
    expect(localSyntax.keyframes.size).toBe(0);
    expect(localSyntax.canDelete).toBe(false);
    expect(localSyntax.diagnostics.length).toBeGreaterThan(0);

    const rootRules = parseKeyframesBlock(
      `
        @keyframes fadeIn { 0% { opacity: 0; } }
        @keyframes -custom-slide { 0% { opacity: 1; } }
      `,
      { allowGlobalNames: true }
    );
    expect(rootRules.diagnostics).toEqual([]);
    expect(rootRules.canDelete).toBe(true);
    expect(Array.from(rootRules.keyframes.keys())).toEqual([
      "@keyframes fadeIn",
      "@keyframes -custom-slide",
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

  test("keeps valid rules around an invalid duplicate but blocks deletion for the whole block", () => {
    const parsed = parseKeyframesBlock(`
      @keyframes fade { from { opacity: 0; } }
      @keyframes fade { from { opacity: invalid; } to { opacity: 1; } }
      @keyframes slide { to { left: 10px; } }
    `);

    expect(parsed.canDelete).toBe(false);
    expect(parsed.diagnostics).toHaveLength(1);
    expect(parsed.overriddenRanges).toEqual([]);
    expect(Array.from(parsed.keyframes.keys())).toEqual([
      "@keyframes fade",
      "@keyframes slide",
    ]);
    expect(parsed.keyframes.get("@keyframes fade")?.value).toHaveLength(1);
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

  test("aligns stop validation with analyzeCssKeyframes for external unresolved shorthand vars and stop-local custom properties", () => {
    const externalVar = parseKeyframesBlock(`
      @keyframes accentBorder {
        from { border: 1px solid var(--accent-color); }
        to { opacity: 1; }
      }
    `);
    expect(externalVar.diagnostics).toEqual([]);
    expect(externalVar.canDelete).toBe(true);
    const accentRule = externalVar.keyframes.get("@keyframes accentBorder");
    expect(accentRule).toBeDefined();
    expect(accentRule?.value[0]?.styles["border-top-width"]).toEqual({
      type: "unit",
      value: 1,
      unit: "px",
    });
    expect(accentRule?.value[0]?.styles["border-top-style"]).toEqual({
      type: "keyword",
      value: "solid",
    });
    expect(accentRule?.value[0]?.styles["border-top-color"]).toEqual({
      type: "var",
      value: "accent-color",
    });

    const stopLocalAndFallback = parseKeyframesBlock(`
      @keyframes localBorder {
        from {
          --w: 2px;
          --c: red;
          border: var(--w) solid var(--c);
          background: linear-gradient(var(--a), var(--b)) no-repeat;
        }
        50% {
          --y: auto;
          margin: var(--y) auto;
          border-radius: var(--rx) / var(--ry);
        }
        to {
          --c: red;
          border: 1px solid var(--c, var(--fallback));
        }
      }
    `);
    expect(stopLocalAndFallback.diagnostics).toEqual([]);
    expect(stopLocalAndFallback.canDelete).toBe(true);
    const localRule = stopLocalAndFallback.keyframes.get(
      "@keyframes localBorder"
    );
    expect(localRule).toBeDefined();
    expect(localRule?.value[0]?.styles.border).toEqual({
      type: "unparsed",
      value: "var(--w) solid var(--c)",
    });
    expect(localRule?.value[0]?.styles.background).toEqual({
      type: "unparsed",
      value: "linear-gradient(var(--a),var(--b)) no-repeat",
    });
    expect(localRule?.value[1]?.styles["margin-top"]).toEqual({
      type: "var",
      value: "y",
    });
    expect(localRule?.value[1]?.styles["margin-right"]).toEqual({
      type: "keyword",
      value: "auto",
    });
    expect(localRule?.value[1]?.styles["border-top-left-radius"]).toEqual({
      type: "tuple",
      value: [
        { type: "var", value: "rx" },
        { type: "var", value: "ry" },
      ],
    });
    expect(localRule?.value[2]?.styles["border-top-width"]).toEqual({
      type: "unit",
      value: 1,
      unit: "px",
    });
    expect(localRule?.value[2]?.styles["border-top-style"]).toEqual({
      type: "keyword",
      value: "solid",
    });
    expect(localRule?.value[2]?.styles["border-top-color"]).toEqual({
      type: "var",
      value: "c",
      fallback: { type: "unparsed", value: "var(--fallback)" },
    });
    const formatted = formatKeyframesRule("@keyframes localBorder", localRule!);
    expect(formatted).toContain("border: var(--w) solid var(--c);");
    expect(formatted).toContain(
      "background: linear-gradient(var(--a),var(--b)) no-repeat;"
    );

    // External multi-var and nested-fallback shorthands stay valid and preserve raw vars
    const externalMultiVar = parseKeyframesBlock(`
      @keyframes externalVars {
        from { border: var(--w) solid var(--c); }
        to { border: 1px solid var(--c, var(--fallback)); }
      }
    `);
    expect(externalMultiVar.canDelete).toBe(true);
    expect(externalMultiVar.diagnostics).toEqual([]);
    expect(
      externalMultiVar.keyframes.get("@keyframes externalVars")?.value[0]
        ?.styles
    ).toEqual({
      border: { type: "unparsed", value: "var(--w) solid var(--c)" },
    });
    expect(
      externalMultiVar.keyframes.get("@keyframes externalVars")?.value[1]
        ?.styles["border-top-color"]
    ).toEqual({
      type: "var",
      value: "c",
      fallback: { type: "unparsed", value: "var(--fallback)" },
    });
  });

  test("preserves keyframe stop shorthands with zero/multi/slash/uppercase top-level var() and rejects duplicate-token border/outline shorthands", () => {
    const validVars = parseKeyframesBlock(`
      @keyframes stopVars {
        from {
          --pair: 10px 20px;
          --empty: ;
          padding: var(--pair) 30px;
          margin: var(--empty) 10px;
        }
        to {
          --slash: /;
          border-radius: 4px var(--slash) 8px;
          padding: VAR(--missing, 10px 20px) 30px;
        }
      }
    `);
    expect(validVars.diagnostics).toEqual([]);
    expect(validVars.canDelete).toBe(true);
    const stopRule = validVars.keyframes.get("@keyframes stopVars");
    expect(stopRule?.value[0]?.styles.padding).toEqual({
      type: "unparsed",
      value: "var(--pair) 30px",
    });
    expect(stopRule?.value[0]?.styles.margin).toEqual({
      type: "unparsed",
      value: "var(--empty) 10px",
    });
    expect(stopRule?.value[1]?.styles["border-radius"]).toEqual({
      type: "unparsed",
      value: "4px var(--slash) 8px",
    });
    expect(stopRule?.value[1]?.styles.padding).toEqual({
      type: "unparsed",
      value: "VAR(--missing, 10px 20px) 30px",
    });

    for (const declaration of [
      "border-top: 1px 2px solid red;",
      "border-top: 1px solid dashed red;",
      "border-top: 1px solid red blue;",
      "outline: 1px 2px solid red;",
    ]) {
      const parsed = parseKeyframesBlock(
        `@keyframes invalidLine { from { ${declaration} } to { opacity: 1; } }`
      );
      expect(parsed.canDelete, declaration).toBe(false);
      expect(parsed.diagnostics.length, declaration).toBeGreaterThan(0);
      expect(parsed.keyframes.size, declaration).toBe(0);
    }
  });

  test("parses valid repeated empty semicolons and flags !important instead of silently discarding it", () => {
    const withEmptySemis = parseKeyframesBlock(`
      @keyframes fadeIn {
        from { ; opacity: 0;; }
        50% { ;;; }
        to { opacity: 1;;; }
      }
    `);
    expect(withEmptySemis.diagnostics).toEqual([]);
    expect(withEmptySemis.canDelete).toBe(true);
    expect(withEmptySemis.keyframes.get("@keyframes fadeIn")).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        { offset: 0.5, styles: {} },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });

    const withImportant = parseKeyframesBlock(`
      @keyframes fadeIn {
        from { opacity: 0 !important; }
        to { opacity: 1; }
      }
    `);
    expect(withImportant.canDelete).toBe(false);
    expect(withImportant.keyframes.size).toBe(0);
    expect(withImportant.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: "Invalid value for opacity.",
      }),
    ]);
  });

  test("preserves single-diagnostic shorthand errors, excludes !important custom properties from stop vars, and reports all stop errors", () => {
    const invalidShorthand = parseKeyframesBlock(`
      @keyframes badMargin {
        from { margin: 1px 2px 3px 4px 5px; }
        to { opacity: 1; }
      }
    `);
    expect(invalidShorthand.canDelete).toBe(false);
    expect(invalidShorthand.keyframes.size).toBe(0);
    expect(invalidShorthand.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: "Invalid value for margin.",
      }),
    ]);

    const importantCustomProp = parseKeyframesBlock(`
      @keyframes importantVar {
        from {
          --pair: 10px 20px !important;
          padding: var(--pair) 30px;
        }
      }
    `);
    expect(importantCustomProp.canDelete).toBe(false);
    expect(importantCustomProp.keyframes.size).toBe(0);
    expect(importantCustomProp.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: "Invalid value for --pair.",
      }),
    ]);

    const mixedInvalidStop = parseKeyframesBlock(`
      @keyframes mixedStop {
        from {
          @media (min-width: 1px) { color: red; }
          opacity: nope;
        }
      }
    `);
    expect(mixedInvalidStop.canDelete).toBe(false);
    expect(mixedInvalidStop.diagnostics.map((item) => item.message)).toEqual([
      "Only property: value declarations are supported in keyframe stops.",
      "Invalid value for opacity.",
    ]);

    const uppercaseValid = parseKeyframesBlock(`
      @keyframes mixedCase {
        from {
          --MyGap: 8px;
          OPACITY: 0;
          PADDING: var(--MyGap) 12px;
        }
        to {
          Opacity: 1;
        }
      }
    `);
    expect(uppercaseValid.diagnostics).toEqual([]);
    expect(uppercaseValid.keyframes.get("@keyframes mixedCase")).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            "--MyGap": { type: "unit", value: 8, unit: "px" },
            opacity: { type: "unit", value: 0, unit: "number" },
            "padding-top": { type: "var", value: "MyGap" },
            "padding-right": { type: "unit", value: 12, unit: "px" },
            "padding-bottom": { type: "var", value: "MyGap" },
            "padding-left": { type: "unit", value: 12, unit: "px" },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: { type: "unit", value: 1, unit: "number" },
          },
        },
      ],
    });

    const uppercaseInvalidShorthand = parseKeyframesBlock(`
      @keyframes badUpperMargin {
        from { MARGIN: 1px 2px 3px 4px 5px; }
      }
    `);
    expect(uppercaseInvalidShorthand.canDelete).toBe(false);
    expect(uppercaseInvalidShorthand.keyframes.size).toBe(0);
    expect(uppercaseInvalidShorthand.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        message: "Invalid value for MARGIN.",
      }),
    ]);
  });
});

describe("getOwnedEditableKeyframes", () => {
  test("returns only stateless, visible keyframes owned by Global Root local source and breakpoint", () => {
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
        property: "@keyframes slideUp",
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
    ).toEqual(["@keyframes fadeIn", "@keyframes slideUp"]);

    expect(
      getOwnedEditableKeyframes(styles, {
        styleSourceId: "root-local",
        breakpointId: "base",
        allowGlobalNames: false,
      })
    ).toEqual([]);
  });

  test("formatKeyframesRule skips invalid offsets and nested @keyframes stop declarations", () => {
    const malformed = {
      type: "keyframes",
      value: [
        {
          offset: Number.NaN,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1.5,
          styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
        },
        {
          offset: 1,
          styles: {
            opacity: { type: "unit", unit: "number", value: 1 },
            "@keyframes nested": { type: "unparsed", value: "bad" },
            nestedVal: { type: "keyframes", value: [] },
          },
        },
      ],
    } as unknown as KeyframesValue;

    expect(formatKeyframesRule("@keyframes safeAnim", malformed)).toBe(
      `@keyframes safeAnim {\n  100% {\n    opacity: 1;\n  }\n}`
    );
  });
});

describe("applyPendingKeyframeChanges", () => {
  const makeKeyframes = (startOpacity: number): KeyframesValue => ({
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

  const runApply = (options: {
    old: Array<[KeyframesProperty, KeyframesValue]>;
    next: Array<[KeyframesProperty, KeyframesValue]>;
    mentioned?: KeyframesProperty[];
    canDelete?: boolean;
    allRootNames?: string[];
    renameKeyframe?: (oldName: string, newName: string) => boolean;
    resolveDeletions?: (properties: KeyframesProperty[]) => KeyframesProperty[];
  }) => {
    const deleted: Array<{
      property: KeyframesProperty;
      options?: { stateless?: boolean };
    }> = [];
    const written: Array<{
      property: KeyframesProperty;
      value: KeyframesValue;
      options?: { stateless?: boolean };
    }> = [];
    const renames: Array<[string, string]> = [];
    const oldKeyframes = new Map(options.old);
    const result = applyPendingKeyframeChanges(
      {
        deleteProperty(property, deleteOptions) {
          deleted.push({ property, options: deleteOptions });
        },
        setProperty(property, setOptions) {
          return (nextValue) => {
            written.push({ property, value: nextValue, options: setOptions });
          };
        },
      },
      {
        oldKeyframes,
        initialParsedKeyframes: new Map(options.old),
        newKeyframes: new Map(options.next),
        mentionedProperties: new Set(options.mentioned),
        canDelete: options.canDelete ?? true,
      },
      {
        getAllRootKeyframeNames: () =>
          new Set(
            options.allRootNames ??
              options.old.map(([property]) =>
                property.replace(/^@keyframes /, "")
              )
          ),
        renameKeyframe:
          options.renameKeyframe ??
          ((oldName, newName) => {
            renames.push([oldName, newName]);
            return true;
          }),
        resolveDeletions:
          options.resolveDeletions ?? ((properties) => properties),
      }
    );
    return { result, deleted, written, renames };
  };

  test("keeps the original uploaded image for subsequent edits after a rename", () => {
    const original: KeyframesValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            "background-image": {
              type: "layers",
              value: [
                { type: "image", value: { type: "asset", value: "logo" } },
              ],
            },
          },
        },
      ],
    };
    const renamed = "@keyframes renamed";
    const parsed = parseKeyframesBlock(
      formatKeyframesRule(renamed, original)!
    ).keyframes.get(renamed)!;
    const { result, renames } = runApply({
      old: [["@keyframes fade", original]],
      next: [[renamed, parsed]],
    });
    expect(renames).toEqual([["fade", "renamed"]]);
    expect(result.applied.get(renamed)).toEqual(original);
  });

  test("does not infer renames for ambiguous equal bodies (2-to-1 and 1-to-2)", () => {
    const bodyA = makeKeyframes(0);

    const run1 = runApply({
      old: [
        ["@keyframes fadeA", bodyA],
        ["@keyframes fadeB", bodyA],
      ],
      next: [["@keyframes fadeC", bodyA]],
    });
    expect(run1.renames).toEqual([]);
    expect(run1.deleted).toEqual([
      { property: "@keyframes fadeA", options: { stateless: true } },
      { property: "@keyframes fadeB", options: { stateless: true } },
    ]);
    expect(run1.written).toEqual([
      {
        property: "@keyframes fadeC",
        value: bodyA,
        options: { stateless: true },
      },
    ]);
    expect(run1.result.hasBatchChanges).toBe(true);
    expect(run1.result.shouldResync).toBe(false);
    expect(Array.from(run1.result.applied.keys())).toEqual([
      "@keyframes fadeC",
    ]);

    const run2 = runApply({
      old: [["@keyframes fadeA", bodyA]],
      next: [
        ["@keyframes fadeC", bodyA],
        ["@keyframes fadeD", bodyA],
      ],
    });
    expect(run2.renames).toEqual([]);
    expect(run2.deleted).toEqual([
      { property: "@keyframes fadeA", options: { stateless: true } },
    ]);
    expect(run2.written.map((item) => item.property)).toEqual([
      "@keyframes fadeC",
      "@keyframes fadeD",
    ]);
    expect(Array.from(run2.result.applied.keys())).toEqual([
      "@keyframes fadeC",
      "@keyframes fadeD",
    ]);
  });

  test("blocks rename inference when target collides with a hidden or other-breakpoint keyframe name", () => {
    const bodyA = makeKeyframes(0);
    const bodyB = makeKeyframes(0.2);

    const run = runApply({
      old: [
        ["@keyframes fadeIn", bodyA],
        ["@keyframes slideUp", bodyB],
      ],
      next: [
        ["@keyframes hiddenGlobal", bodyA],
        ["@keyframes mobileOnly", bodyB],
      ],
      allRootNames: ["fadeIn", "slideUp", "hiddenGlobal", "mobileOnly"],
    });
    expect(run.renames).toEqual([]);
    expect(run.deleted.map((item) => item.property)).toEqual([
      "@keyframes fadeIn",
      "@keyframes slideUp",
    ]);
    expect(run.written.map((item) => item.property)).toEqual([
      "@keyframes hiddenGlobal",
      "@keyframes mobileOnly",
    ]);
    expect(run.result.hasBatchChanges).toBe(true);
    expect(run.result.shouldResync).toBe(false);
  });

  test("processes mixed rename and referenced/unreferenced deletions in order and resolves deletions after rename", () => {
    const bodyRename = makeKeyframes(0.1);
    const bodyRef = makeKeyframes(0.2);
    const bodyUnref = makeKeyframes(0.3);
    const events: string[] = [];
    const prompted: KeyframesProperty[] = [];

    const run = runApply({
      old: [
        ["@keyframes oldName", bodyRename],
        ["@keyframes keepRef", bodyRef],
        ["@keyframes dropUnref", bodyUnref],
      ],
      next: [["@keyframes newName", bodyRename]],
      renameKeyframe: (oldName, newName) => {
        events.push(`rename:${oldName}->${newName}`);
        return true;
      },
      resolveDeletions: (properties) => {
        events.push(`resolve:${properties.join(",")}`);
        prompted.push(
          ...properties.filter((prop) => prop === "@keyframes keepRef")
        );
        return properties.filter((prop) => prop !== "@keyframes keepRef");
      },
    });

    expect(events).toEqual([
      "rename:oldName->newName",
      "resolve:@keyframes keepRef,@keyframes dropUnref",
    ]);
    expect(prompted).toEqual(["@keyframes keepRef"]);
    expect(run.deleted).toEqual([
      { property: "@keyframes dropUnref", options: { stateless: true } },
    ]);
    expect(run.written).toEqual([]);
    expect(run.result.hasBatchChanges).toBe(true);
    expect(run.result.shouldResync).toBe(false);
    expect(Array.from(run.result.applied.keys())).toEqual([
      "@keyframes keepRef",
      "@keyframes newName",
    ]);
  });

  test("triggers resync on failed rename without deleting or rewriting that pair while committing a valid edit", () => {
    const bodyRename = makeKeyframes(0);
    const bodyEditBefore = makeKeyframes(0.2);
    const bodyEditAfter = makeKeyframes(0.7);
    let resolveCalled = false;

    const run = runApply({
      old: [
        ["@keyframes toRename", bodyRename],
        ["@keyframes edited", bodyEditBefore],
      ],
      next: [
        ["@keyframes renamedTarget", bodyRename],
        ["@keyframes edited", bodyEditAfter],
      ],
      renameKeyframe: () => false,
      resolveDeletions: (properties) => {
        resolveCalled = true;
        return properties;
      },
    });

    expect(resolveCalled).toBe(false);
    expect(run.result.shouldResync).toBe(true);
    expect(run.result.hasBatchChanges).toBe(true);
    expect(run.deleted).toEqual([]);
    expect(run.written).toEqual([
      {
        property: "@keyframes edited",
        value: bodyEditAfter,
        options: { stateless: true },
      },
    ]);
    expect(run.result.applied.has("@keyframes toRename")).toBe(true);
    expect(run.result.applied.has("@keyframes renamedTarget")).toBe(false);
    expect(run.result.applied.get("@keyframes edited")).toEqual(bodyEditAfter);
  });

  test("preserves malformed-input deletion guards (canDelete and mentionedProperties)", () => {
    const bodyA = makeKeyframes(0);

    const runCannotDelete = runApply({
      old: [["@keyframes fadeIn", bodyA]],
      next: [["@keyframes brandNew", bodyA]],
      canDelete: false,
    });
    expect(runCannotDelete.renames).toEqual([]);
    expect(runCannotDelete.deleted).toEqual([]);
    expect(runCannotDelete.written).toEqual([
      {
        property: "@keyframes brandNew",
        value: bodyA,
        options: { stateless: true },
      },
    ]);
    expect(runCannotDelete.result.applied.has("@keyframes fadeIn")).toBe(true);
    expect(runCannotDelete.result.applied.get("@keyframes brandNew")).toEqual(
      bodyA
    );

    const runMentioned = runApply({
      old: [["@keyframes fadeIn", bodyA]],
      next: [],
      mentioned: ["@keyframes fadeIn"],
    });
    expect(runMentioned.deleted).toEqual([]);
    expect(runMentioned.result.hasBatchChanges).toBe(false);
    expect(runMentioned.result.applied.has("@keyframes fadeIn")).toBe(true);
  });
});
