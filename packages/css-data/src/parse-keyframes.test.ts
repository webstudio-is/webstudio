import { describe, expect, test } from "vitest";
import {
  analyzeCssKeyframes,
  camelCaseProperty,
  extractCssCustomProperties,
  getSupportedKeyframesName,
  hasUnsupportedCssTemplateRules,
  isExtractableCssRuleMediaPrelude,
  normalizeSupportedMediaPrelude,
  parseCss,
  parseCssAst,
  parseCssKeyframes,
  parseKeyframeStopDeclarations,
  parseMediaQuery,
  validateKeyframesName,
} from "./parse-css";

describe("parseCssKeyframes", () => {
  test("camelCaseProperty preserves @keyframes property case", () => {
    expect(camelCaseProperty("@keyframes fadeIn")).toBe("@keyframes fadeIn");
  });

  test("parses from/to and percentage keyframes", () => {
    const rules = parseCssKeyframes(`
      @keyframes fadeIn {
        from { opacity: 0; }
        50% { opacity: 0.5; }
        to { opacity: 1; }
      }
    `);
    expect(rules).toEqual([
      {
        name: "fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0 } },
            },
            {
              offset: 0.5,
              styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
    ]);
  });

  test("expands comma-separated selectors including from/to/comments, merges duplicate offsets, and unquotes names", () => {
    const rules = parseCssKeyframes(`
      @keyframes "pulse" {
        from /* start */, 25.5%, to { opacity: 1; }
        50% { opacity: 0.4; }
        100% { scale: 1.1; }
      }
    `);
    expect(rules).toHaveLength(1);
    expect(rules[0].name).toBe("pulse");
    expect(rules[0].value.value.map((stop) => stop.offset)).toEqual([
      0, 0.255, 0.5, 1,
    ]);
    expect(rules[0].value.value[1].styles).toEqual({
      opacity: { type: "unit", unit: "number", value: 1 },
    });
    expect(Object.keys(rules[0].value.value[3].styles).sort()).toEqual([
      "opacity",
      "scale",
    ]);
  });

  test("parses @keyframes inside supported @media and skips @media print or range syntax", () => {
    const rules = parseCssKeyframes(`
      @media (prefers-reduced-motion: reduce) {
        @keyframes fadeIn {
          from { opacity: 1; }
          to { opacity: 1; }
        }
      }
      @media print {
        @keyframes printAnim {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      }
      @media (width > 600px) {
        @keyframes rangeAnim {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      }
    `);
    expect(rules).toHaveLength(1);
    expect(rules[0].name).toBe("fadeIn");
    expect(rules[0].breakpoint).toBe("(prefers-reduced-motion:reduce)");
  });

  test("skips invalid keyframe names and invalid stop selectors", () => {
    expect(
      parseCssKeyframes(`
        @keyframes none { from { opacity: 0; } to { opacity: 1; } }
        @keyframes default { from { opacity: 0; } to { opacity: 1; } }
        @keyframes badStop { 150% { opacity: 0; } }
        @keyframes negStop { -10% { opacity: 0; } }
        @keyframes compoundStop { 0% 50% { opacity: 0; } }
        @keyframes trailingComma { 0%, { opacity: 0; } }
      `)
    ).toEqual([]);
  });

  test("collects @keyframes names that appear inside unsupported at-rules or unrepresentable @media", () => {
    const { unextractableNames: unextractable } = analyzeCssKeyframes(`
      @keyframes clean { from { opacity: 0; } to { opacity: 1; } }
      @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
      @supports (display: grid) {
        @keyframes pulse { from { opacity: 0.2; } to { opacity: 0.8; } }
      }
      @media (width > 600px) {
        @keyframes rangeOnly { from { opacity: 0; } to { opacity: 1; } }
      }
      @media (min-width: 768px) {
        @supports (color: red) {
          @keyframes nestedSupports { from { opacity: 0; } to { opacity: 1; } }
        }
      }
    `);
    expect(Array.from(unextractable).sort()).toEqual([
      "nestedSupports",
      "pulse",
      "rangeOnly",
    ]);
  });

  test("ignores !important declarations, rejects nested rules in stops, and handles uppercase @media features/units", () => {
    expect(
      parseCssKeyframes(`
        @keyframes importantOnly {
          from { opacity: 0 !important; color: red; }
          to { opacity: 1; }
        }
        @keyframes withNested {
          from { opacity: 0; @media (min-width: 1px) { color: red; } }
        }
        @media (MIN-WIDTH: 50rem) {
          @keyframes remMedia { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (min-width: 500px) {
          @keyframes upperPx { from { opacity: 0.2; } to { opacity: 0.8; } }
        }
        @media (MIN-WIDTH: 500PX) {
          @keyframes upperPx { from { ; opacity: 0;; } to { opacity: 1;; } }
        }
        @media (min-width: 500px) and (max-width: 800px) {
          @keyframes upperAnd { from { opacity: 0.2; } to { opacity: 0.8; } }
        }
        @media (MIN-WIDTH: 500PX) AND (MAX-WIDTH: 800PX) {
          @keyframes upperAnd { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes upperKeyword { from { opacity: 0.2; } to { opacity: 0.8; } }
        }
        @media (PREFERS-REDUCED-MOTION: REDUCE) {
          @keyframes upperKeyword { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (min-width: 768px) and (min-width: 50%) {
          @keyframes generalEnclosed { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (min-width: calc(100px + 200px)) {
          @keyframes calcWidth { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (min-width: 0) and (max-width: 768px) {
          @keyframes unitlessWidth { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (min-width: 500px) foo {
          @keyframes badIdent { from { opacity: 0; } to { opacity: 1; } }
        }
      `)
    ).toEqual([
      {
        name: "importantOnly",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                color: { type: "keyword", value: "red" },
              },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      {
        name: "upperPx",
        breakpoint: "(min-width:500px)",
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
        name: "upperAnd",
        breakpoint: "(min-width:500px) and (max-width:800px)",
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
        name: "upperKeyword",
        breakpoint: "(prefers-reduced-motion:reduce)",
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
    ]);
  });

  test("parses @keyframes nested inside rule blocks when includeNestedRules is enabled", () => {
    const nestedCss = `
      .styles {
        animation-name: fade-in;
        @keyframes fade-in {
          0% { opacity: 0; }
          100% { opacity: 1; }
        }
      }
    `;
    expect(parseCssKeyframes(nestedCss)).toEqual([]);
    expect(
      parseCssKeyframes(nestedCss, new Map(), { includeNestedRules: true })
    ).toEqual([
      {
        name: "fade-in",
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
    ]);
  });

  test("validateKeyframesName reuses the CSS engine identifier validator and rejects invalid or escaped names", () => {
    expect(validateKeyframesName("fadeIn")).toEqual({ success: true });
    expect(validateKeyframesName("hero-a1b2c3d4")).toEqual({ success: true });
    expect(validateKeyframesName("-custom")).toEqual({ success: true });
    expect(validateKeyframesName("--custom")).toEqual({ success: true });

    for (const invalid of [
      "",
      "none",
      "NONE",
      "default",
      "inherit",
      "initial",
      "unset",
      "fade in",
      "fade;}",
      "123anim",
      "-123",
      '"fadeIn"',
      "a\\62",
      "fadeIn {} @keyframes evil",
      "/* comment */ fadeIn",
    ]) {
      expect(validateKeyframesName(invalid).success, invalid).toBe(false);
    }
  });

  test("reuses parsed stylesheet AST across parseCss and parseCssKeyframes and excludes rules with stop validation errors", () => {
    const css = `
      .styles {
        @media only screen and (MAX-WIDTH: 767PX) {
          color: blue;
          @keyframes validFade {
            from { --op: 0.25; opacity: var(--op); }
            to { opacity: 1; }
          }
          @keyframes fadeIn {
            from { --op: 0.25; opacity: var(--op); }
            to { opacity: not-a-number; }
          }
        }
      }
    `;
    const ast = parseCssAst(css);
    expect(ast).toBeDefined();
    const parsedStyles = parseCss(css, new Map(), ast);
    const analyzedKeyframes = analyzeCssKeyframes(
      css,
      new Map(),
      { includeNestedRules: true },
      ast
    );
    expect(parsedStyles.styles).toEqual([
      {
        breakpoint: "(max-width:767px)",
        selector: ".styles",
        property: "color",
        value: { type: "keyword", value: "blue" },
      },
    ]);
    expect(analyzedKeyframes.keyframes).toEqual([
      {
        breakpoint: "(max-width:767px)",
        name: "validFade",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                "--op": { type: "unit", unit: "number", value: 0.25 },
                opacity: { type: "var", value: "op" },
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
    ]);
    expect(analyzedKeyframes.unextractableNames.has("fadeIn")).toBe(true);
    expect(analyzedKeyframes.errors).toEqual([
      'Invalid CSS value for property "opacity" in @keyframes',
    ]);
    expect(
      parseCssKeyframes(css, new Map(), { includeNestedRules: true }, ast)
    ).toEqual(analyzedKeyframes.keyframes);
  });

  test("getSupportedKeyframesName validates structure without rejecting stop values", () => {
    const validAst = parseCssAst(
      "@keyframes fadeIn { from { opacity: not-a-number; } to { opacity: 1 !important; } }"
    );
    const invalidStopAst = parseCssAst(
      "@keyframes bad { .nested { opacity: 0; } }"
    );
    expect(validAst?.type).toBe("StyleSheet");
    expect(invalidStopAst?.type).toBe("StyleSheet");
    if (validAst?.type === "StyleSheet") {
      const rule = validAst.children.first;
      expect(rule?.type).toBe("Atrule");
      if (rule?.type === "Atrule") {
        expect(getSupportedKeyframesName(rule)).toBe("fadeIn");
      }
    }
    if (invalidStopAst?.type === "StyleSheet") {
      const rule = invalidStopAst.children.first;
      expect(rule?.type).toBe("Atrule");
      if (rule?.type === "Atrule") {
        expect(getSupportedKeyframesName(rule)).toBeUndefined();
      }
    }
  });

  test("hasUnsupportedCssTemplateRules reuses a pre-parsed wrapped stylesheet AST", () => {
    const validSource = `
      color: red;
      @media (max-width: 767px) {
        opacity: 0.5;
      }
      @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
    `;
    const validAst = parseCssAst(`.styles{ ${validSource} }`);
    expect(hasUnsupportedCssTemplateRules(validSource, validAst)).toBe(false);

    const unsupportedSupports = `@supports (display: grid) { display: grid; }`;
    const supportsAst = parseCssAst(`.styles{ ${unsupportedSupports} }`);
    expect(
      hasUnsupportedCssTemplateRules(unsupportedSupports, supportsAst)
    ).toBe(true);

    const breakoutSource = `color: red; } .evil { color: blue;`;
    const breakoutAst = parseCssAst(`.styles{ ${breakoutSource} }`);
    expect(hasUnsupportedCssTemplateRules(breakoutSource, breakoutAst)).toBe(
      true
    );

    const redundantSemicolon = `color: red;; @media (min-width: 768px) { opacity: 0.5;; }`;
    const redundantAst = parseCssAst(`.styles{ ${redundantSemicolon} }`);
    expect(hasUnsupportedCssTemplateRules(redundantSemicolon)).toBe(false);
    expect(
      hasUnsupportedCssTemplateRules(redundantSemicolon, redundantAst)
    ).toBe(false);
  });

  test("rejects compound or contradictory @media queries during strict keyframes extraction", () => {
    for (const css of [
      `@media (min-width: 768px) and (prefers-reduced-motion: reduce) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (min-width: 900px) and (max-width: 500px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (min-width: 1024px) and (min-width: 768px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
    ]) {
      const analysis = analyzeCssKeyframes(css);
      expect(analysis.keyframes, css).toEqual([]);
      expect(analysis.unextractableNames.has("a"), css).toBe(true);
    }
  });

  test("preserves single non-pixel width @media queries only when preserveNonPixelWidth is enabled", () => {
    const emCss = `@media (min-width: 40em) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`;
    const remCss = `@media screen and (max-width: 60rem) { @keyframes fade { from { opacity: 1; } to { opacity: 0; } } }`;

    const defaultAnalysis = analyzeCssKeyframes(emCss);
    expect(defaultAnalysis.keyframes).toEqual([]);
    expect(defaultAnalysis.unextractableNames.has("pulse")).toBe(true);

    const preservedEm = analyzeCssKeyframes(emCss, new Map(), {
      preserveNonPixelWidth: true,
    });
    expect(preservedEm.errors).toEqual([]);
    expect(preservedEm.unextractableNames.size).toBe(0);
    expect(preservedEm.keyframes).toEqual([
      expect.objectContaining({
        breakpoint: "(min-width:40em)",
        name: "pulse",
      }),
    ]);

    const preservedRem = analyzeCssKeyframes(remCss, new Map(), {
      preserveNonPixelWidth: true,
    });
    expect(preservedRem.errors).toEqual([]);
    expect(preservedRem.unextractableNames.size).toBe(0);
    expect(preservedRem.keyframes).toEqual([
      expect.objectContaining({
        breakpoint: "(max-width:60rem)",
        name: "fade",
      }),
    ]);

    for (const unsupportedCss of [
      `@media (min-width: 40em) and (prefers-reduced-motion: reduce) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (min-width: 40em) and (max-width: 60em) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (min-width: 40em) and (max-width: 768px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (width >= 40em) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media not (min-width: 40em) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
      `@media (min-width: 40em) or (max-width: 20em) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } }`,
    ]) {
      const analysis = analyzeCssKeyframes(unsupportedCss, new Map(), {
        preserveNonPixelWidth: true,
      });
      expect(analysis.keyframes, unsupportedCss).toEqual([]);
      expect(analysis.unextractableNames.has("a"), unsupportedCss).toBe(true);
    }
  });

  test("accepts compound, negated, and range-syntax @media queries only when strictMedia is false", () => {
    const cases = [
      {
        css: `@media (min-width: 40em) and (prefers-reduced-motion: reduce) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
        breakpoint: "(min-width:40em) and (prefers-reduced-motion:reduce)",
      },
      {
        css: `@media not (prefers-reduced-motion: reduce) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
        breakpoint: "not (prefers-reduced-motion:reduce)",
      },
      {
        css: `@media (width >= 600px) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
        breakpoint: "(width>=600px)",
      },
      {
        css: `@media (min-width: 600px) or (max-width: 400px) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
        breakpoint: "(min-width:600px) or (max-width:400px)",
      },
    ];

    for (const { css, breakpoint } of cases) {
      // Default strict validation rejects these conditions
      const strictAnalysis = analyzeCssKeyframes(css, new Map(), {
        preserveNonPixelWidth: true,
      });
      expect(strictAnalysis.keyframes, css).toEqual([]);
      expect(strictAnalysis.unextractableNames.has("pulse"), css).toBe(true);

      // Non-strict mode matches parseCss media handling
      const nonStrictAnalysis = analyzeCssKeyframes(css, new Map(), {
        preserveNonPixelWidth: true,
        strictMedia: false,
      });
      expect(nonStrictAnalysis.errors, css).toEqual([]);
      expect(nonStrictAnalysis.unextractableNames.size, css).toBe(0);
      expect(nonStrictAnalysis.keyframes, css).toEqual([
        expect.objectContaining({
          breakpoint,
          name: "pulse",
        }),
      ]);
    }

    // Print media and unsupported at-rules stay rejected even when strictMedia is false
    for (const rejectedCss of [
      `@media print { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
      `@supports (display: grid) { @keyframes pulse { from { opacity: 0; } to { opacity: 1; } } }`,
    ]) {
      const analysis = analyzeCssKeyframes(rejectedCss, new Map(), {
        preserveNonPixelWidth: true,
        strictMedia: false,
      });
      expect(analysis.keyframes, rejectedCss).toEqual([]);
      expect(analysis.unextractableNames.has("pulse"), rejectedCss).toBe(true);
    }
  });

  test("extractCssCustomProperties skips custom properties inside @keyframes stops", () => {
    const css = `
      :root { --accent: blue; }
      @keyframes flash {
        from { --accent: red; --only-in-kf: 10px; }
        to { --accent: green; }
      }
      @media (max-width: 767px) {
        :root { --mobile-accent: purple; }
      }
      @supports (color: red) {
        :root { --supports-accent: orange; }
      }
    `;
    const vars = extractCssCustomProperties(css);
    expect(vars.get("--accent")).toBe("blue");
    expect(vars.get("--mobile-accent")).toBe("purple");
    expect(vars.has("--only-in-kf")).toBe(false);
    expect(vars.has("--supports-accent")).toBe(false);
  });

  test("analyzeCssKeyframes preserves shorthand var() when enabled and marks errored stops unextractable", () => {
    const varShorthandCss = `
      @keyframes borderPulse {
        from { opacity: 0; border: 1px solid var(--border-color); }
        to { opacity: 1; }
      }
    `;
    const preserved = analyzeCssKeyframes(varShorthandCss, new Map(), {
      preserveShorthandVariables: true,
    });
    expect(preserved.errors).toEqual([]);
    expect(preserved.unextractableNames.size).toBe(0);
    expect(preserved.keyframes[0]?.value.value[0]?.styles).toEqual({
      opacity: { type: "unit", value: 0, unit: "number" },
      "border-top-width": { type: "unit", value: 1, unit: "px" },
      "border-right-width": { type: "unit", value: 1, unit: "px" },
      "border-bottom-width": { type: "unit", value: 1, unit: "px" },
      "border-left-width": { type: "unit", value: 1, unit: "px" },
      "border-top-style": { type: "keyword", value: "solid" },
      "border-right-style": { type: "keyword", value: "solid" },
      "border-bottom-style": { type: "keyword", value: "solid" },
      "border-left-style": { type: "keyword", value: "solid" },
      "border-top-color": { type: "var", value: "border-color" },
      "border-right-color": { type: "var", value: "border-color" },
      "border-bottom-color": { type: "var", value: "border-color" },
      "border-left-color": { type: "var", value: "border-color" },
    });

    const unpreserved = analyzeCssKeyframes(varShorthandCss, new Map(), {
      preserveShorthandVariables: false,
    });
    expect(unpreserved.errors.length).toBeGreaterThan(0);
    expect(unpreserved.unextractableNames.has("borderPulse")).toBe(true);
    expect(unpreserved.keyframes).toEqual([]);

    // Nested var() fallback in shorthand preserves width, style, and full var() fallback
    const nestedVarCss = `
      @keyframes nestedVarBorder {
        from { border: 1px solid var(--primary, var(--fallback)); }
        to { opacity: 1; }
      }
    `;
    const nestedVarAnalysis = analyzeCssKeyframes(nestedVarCss);
    expect(nestedVarAnalysis.errors).toEqual([]);
    expect(nestedVarAnalysis.unextractableNames.size).toBe(0);
    expect(
      nestedVarAnalysis.keyframes[0]?.value.value[0]?.styles
    ).toMatchObject({
      "border-top-width": { type: "unit", value: 1, unit: "px" },
      "border-top-style": { type: "keyword", value: "solid" },
      "border-top-color": {
        type: "var",
        value: "primary",
        fallback: { type: "unparsed", value: "var(--fallback)" },
      },
    });
    expect(parseCssKeyframes(nestedVarCss)).toEqual(
      nestedVarAnalysis.keyframes
    );

    const invalidStopCss = `
      @keyframes broken {
        from { color: not-a-real-color-123; }
        to { color: red; }
      }
    `;
    const invalidAnalysis = analyzeCssKeyframes(invalidStopCss);
    expect(invalidAnalysis.errors.length).toBeGreaterThan(0);
    expect(invalidAnalysis.unextractableNames.has("broken")).toBe(true);
    expect(invalidAnalysis.keyframes).toEqual([]);
    expect(parseCssKeyframes(invalidStopCss)).toEqual([]);
    expect(parseCssKeyframes(varShorthandCss)).toEqual(preserved.keyframes);
  });

  test("preserves shorthand var() stops for stop-local, external, gradient, multi-var, and keyword cases", () => {
    const css = `
      @keyframes borderVars {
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
    `;
    const analysis = analyzeCssKeyframes(css);
    expect(analysis.errors).toEqual([]);
    expect(analysis.unextractableNames.size).toBe(0);
    expect(analysis.keyframes).toHaveLength(1);
    expect(parseCssKeyframes(css)).toEqual(analysis.keyframes);

    const [fromStop, midStop, toStop] = analysis.keyframes[0].value.value;
    expect(fromStop.styles["--w"]).toEqual({
      type: "unit",
      value: 2,
      unit: "px",
    });
    expect(fromStop.styles["--c"]).toEqual({ type: "unparsed", value: "red" });
    expect(fromStop.styles.border).toEqual({
      type: "unparsed",
      value: "var(--w) solid var(--c)",
    });
    expect(fromStop.styles.background).toEqual({
      type: "unparsed",
      value: "linear-gradient(var(--a),var(--b)) no-repeat",
    });
    expect(fromStop.styles["background-image"]).toBeUndefined();

    expect(midStop.styles["margin-top"]).toEqual({ type: "var", value: "y" });
    expect(midStop.styles["margin-right"]).toEqual({
      type: "keyword",
      value: "auto",
    });
    expect(midStop.styles["border-top-left-radius"]).toEqual({
      type: "tuple",
      value: [
        { type: "var", value: "rx" },
        { type: "var", value: "ry" },
      ],
    });

    for (const side of ["top", "right", "bottom", "left"]) {
      expect(toStop.styles[`border-${side}-width`]).toEqual({
        type: "unit",
        value: 1,
        unit: "px",
      });
      expect(toStop.styles[`border-${side}-style`]).toEqual({
        type: "keyword",
        value: "solid",
      });
      expect(toStop.styles[`border-${side}-color`]).toEqual({
        type: "var",
        value: "c",
        fallback: { type: "unparsed", value: "var(--fallback)" },
      });
    }

    // External unresolved multi-var shorthand keeps the original shorthand safely
    const externalMultiVarCss = `
      @keyframes externalBorder {
        from { border: var(--w) solid var(--c); }
        to { opacity: 1; }
      }
    `;
    const externalAnalysis = analyzeCssKeyframes(externalMultiVarCss);
    expect(externalAnalysis.errors).toEqual([]);
    expect(externalAnalysis.unextractableNames.size).toBe(0);
    expect(externalAnalysis.keyframes[0]?.value.value[0]?.styles).toEqual({
      border: { type: "unparsed", value: "var(--w) solid var(--c)" },
    });
  });

  test("preserves keyframe stop shorthands when top-level var() resolves to zero, multiple, or slash tokens", () => {
    const css = `
      @keyframes varShorthands {
        from {
          --pair: 10px 20px;
          --empty: ;
          padding: var(--pair) 30px;
          margin: var(--empty) 10px;
        }
        50% {
          --slash: /;
          border-radius: 4px var(--slash) 8px;
          padding: VAR(--missing, 10px 20px) 30px;
        }
        to {
          border-radius: 4px var(--missing, / 8px);
          margin: VAR(--ext-pair) 5px;
        }
      }
    `;
    const cssVars = new Map([["--ext-pair", "6px 12px"]]);
    const analysis = analyzeCssKeyframes(css, cssVars);
    expect(analysis.errors).toEqual([]);
    expect(analysis.unextractableNames.size).toBe(0);
    expect(analysis.keyframes).toHaveLength(1);

    const [fromStop, midStop, toStop] = analysis.keyframes[0].value.value;
    expect(fromStop.styles.padding).toEqual({
      type: "unparsed",
      value: "var(--pair) 30px",
    });
    expect(fromStop.styles["padding-top"]).toBeUndefined();
    expect(fromStop.styles.margin).toEqual({
      type: "unparsed",
      value: "var(--empty) 10px",
    });
    expect(fromStop.styles["margin-top"]).toBeUndefined();

    expect(midStop.styles["border-radius"]).toEqual({
      type: "unparsed",
      value: "4px var(--slash) 8px",
    });
    expect(midStop.styles["border-top-left-radius"]).toBeUndefined();
    expect(midStop.styles.padding).toEqual({
      type: "unparsed",
      value: "VAR(--missing, 10px 20px) 30px",
    });

    expect(toStop.styles["border-radius"]).toEqual({
      type: "unparsed",
      value: "4px var(--missing, / 8px)",
    });
    expect(toStop.styles.margin).toEqual({
      type: "unparsed",
      value: "VAR(--ext-pair) 5px",
    });
    expect(parseCssKeyframes(css, cssVars)).toEqual(analysis.keyframes);
  });

  test("preserves keyframe stop shorthands when top-level var() aliases partially resolve with unresolved vars while still expanding simple unknown external vars", () => {
    const css = `
      @keyframes partialVarAliases {
        0% {
          --a: 10px var(--missing);
          padding: var(--a);
        }
        25% {
          --a: var(--missing) 20px;
          padding: var(--a) 30px;
        }
        50% {
          --a: var(--missing) / 20px;
          border-radius: 4px var(--a);
        }
        75% {
          --a: 10px var(--missing);
          padding: var(--outer, var(--a)) 30px;
        }
        100% {
          padding: var(--missing);
        }
      }
    `;
    const analysis = analyzeCssKeyframes(css);
    expect(analysis.errors).toEqual([]);
    expect(analysis.unextractableNames.size).toBe(0);
    expect(analysis.keyframes).toHaveLength(1);

    const [stop0, stop25, stop50, stop75, stop100] =
      analysis.keyframes[0].value.value;

    expect(stop0.styles.padding).toEqual({
      type: "unparsed",
      value: "var(--a)",
    });
    expect(stop0.styles["padding-top"]).toBeUndefined();

    expect(stop25.styles.padding).toEqual({
      type: "unparsed",
      value: "var(--a) 30px",
    });
    expect(stop25.styles["padding-top"]).toBeUndefined();

    expect(stop50.styles["border-radius"]).toEqual({
      type: "unparsed",
      value: "4px var(--a)",
    });
    expect(stop50.styles["border-top-left-radius"]).toBeUndefined();

    expect(stop75.styles.padding).toEqual({
      type: "unparsed",
      value: "var(--outer, var(--a)) 30px",
    });
    expect(stop75.styles["padding-top"]).toBeUndefined();

    expect(stop100.styles.padding).toBeUndefined();
    for (const side of ["top", "right", "bottom", "left"]) {
      expect(stop100.styles[`padding-${side}`]).toEqual({
        type: "var",
        value: "missing",
      });
    }
    expect(parseCssKeyframes(css)).toEqual(analysis.keyframes);
  });

  test("rejects duplicate-token border side and outline shorthands in analyzeCssKeyframes and parseCssKeyframes", () => {
    for (const [property, value] of [
      ["border-top", "1px 2px solid red"],
      ["border-top", "1px solid dashed red"],
      ["border-top", "1px solid red blue"],
      ["outline", "1px 2px solid red"],
    ] as const) {
      const css = `@keyframes badLine { from { ${property}: ${value}; } to { opacity: 1; } }`;
      const analysis = analyzeCssKeyframes(css);
      expect(analysis.keyframes, `${property}: ${value}`).toEqual([]);
      expect(
        analysis.unextractableNames.has("badLine"),
        `${property}: ${value}`
      ).toBe(true);
      expect(analysis.errors, `${property}: ${value}`).toEqual([
        `Invalid CSS value for property "${property}" in @keyframes`,
      ]);
      expect(parseCssKeyframes(css), `${property}: ${value}`).toEqual([]);
    }
  });

  test("decodes CSS escapes in from and to keyframe stop selectors", () => {
    const css = `@keyframes escapedStops { \\66 rom { opacity: 0; } \\74 o { opacity: 1; } }`;
    const analysis = analyzeCssKeyframes(css);
    expect(analysis.errors).toEqual([]);
    expect(analysis.unextractableNames.size).toBe(0);
    expect(analysis.keyframes).toEqual([
      {
        name: "escapedStops",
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
    ]);
    expect(parseCssKeyframes(css)).toEqual(analysis.keyframes);
  });

  test("parseKeyframeStopDeclarations parses stop declarations with stop-local/external vars and reports per-declaration errors", () => {
    const css = `
      @keyframes testStop {
        from {
          --c: red;
          border: 1px solid var(--c);
          padding: 4px var(--ext-space);
          opacity: not-a-number;
          --bad: );
        }
      }
    `;
    const ast = parseCssAst(css);
    expect(ast?.type).toBe("StyleSheet");
    const atrule = ast?.type === "StyleSheet" ? ast.children.first : undefined;
    expect(atrule?.type).toBe("Atrule");
    const rule =
      atrule?.type === "Atrule" ? atrule.block?.children.first : undefined;
    expect(rule?.type).toBe("Rule");
    const declarations =
      rule?.type === "Rule"
        ? rule.block.children
            .toArray()
            .filter((node) => node.type === "Declaration")
        : [];

    const errors: Array<{
      node: unknown;
      property: string;
      message?: string;
    }> = [];
    const styles = parseKeyframeStopDeclarations(
      declarations,
      new Map([["--ext-space", "8px"]]),
      {
        css,
        preserveShorthandVariables: true,
        onError: (error) => errors.push(error),
      }
    );
    expect(styles["border-top-color"]).toEqual({
      type: "var",
      value: "c",
    });
    expect(styles["padding-top"]).toEqual({
      type: "unit",
      value: 4,
      unit: "px",
    });
    expect(styles["padding-right"]).toEqual({
      type: "var",
      value: "ext-space",
    });
    expect(errors).toEqual([
      { node: declarations[3], property: "opacity" },
      {
        node: declarations[4],
        property: "--bad",
        message: '"--bad" was not applied because its value is invalid',
      },
    ]);
  });

  test("rejects keyframe stop declarations that produce an empty shorthand expansion", () => {
    const css = `
      @keyframes emptyExpansion {
        from { border-radius: /; }
        to { opacity: 1; }
      }
    `;
    const analysis = analyzeCssKeyframes(css);
    expect(analysis.keyframes).toEqual([]);
    expect(analysis.unextractableNames.has("emptyExpansion")).toBe(true);
    expect(analysis.errors).toEqual([
      'Invalid CSS value for property "border-radius" in @keyframes',
    ]);
    expect(parseCssKeyframes(css)).toEqual([]);
  });

  test("normalizes ASCII case for keyframe stop properties and shorthands while preserving custom property case and rejecting invalid shorthands", () => {
    const css = `
      @keyframes mixedCase {
        from {
          --MyGap: 8px;
          OPACITY: 0;
          PADDING: var(--MyGap) 12px;
          -WEBKIT-TRANSFORM: translateX(0px);
        }
        to {
          Opacity: 1;
        }
      }
    `;
    const analysis = analyzeCssKeyframes(css);
    expect(analysis.errors).toEqual([]);
    expect(analysis.unextractableNames.size).toBe(0);
    expect(analysis.keyframes).toEqual([
      {
        name: "mixedCase",
        value: {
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
                transform: {
                  type: "tuple",
                  value: [
                    {
                      type: "function",
                      name: "translateX",
                      args: {
                        type: "layers",
                        value: [{ type: "unit", value: 0, unit: "px" }],
                      },
                    },
                  ],
                },
              },
            },
            {
              offset: 1,
              styles: {
                opacity: { type: "unit", value: 1, unit: "number" },
              },
            },
          ],
        },
      },
    ]);

    const invalidShorthand = analyzeCssKeyframes(`
      @keyframes badShorthand {
        from { MARGIN: 1px 2px 3px 4px 5px; }
        to { opacity: 1; }
      }
    `);
    expect(invalidShorthand.keyframes).toEqual([]);
    expect(invalidShorthand.unextractableNames.has("badShorthand")).toBe(true);
    expect(invalidShorthand.errors).toEqual([
      'Invalid CSS value for property "margin" in @keyframes',
    ]);

    const emptyDeclarations = analyzeCssKeyframes(`
      @keyframes emptyDecls {
        from { margin: ; opacity: ; }
        to { opacity: 1; }
      }
    `);
    expect(emptyDeclarations.keyframes).toEqual([]);
    expect(emptyDeclarations.unextractableNames.has("emptyDecls")).toBe(true);
    expect(emptyDeclarations.errors).toEqual([
      'Invalid CSS value for property "margin" in @keyframes',
      'Invalid CSS value for property "opacity" in @keyframes',
    ]);

    const emptyCustomProp = analyzeCssKeyframes(`
      @keyframes customProp {
        from { --token: ; opacity: 0; }
        to { opacity: 1; }
      }
    `);
    expect(emptyCustomProp.errors).toEqual([]);
    expect(emptyCustomProp.keyframes).toHaveLength(1);
    expect(
      emptyCustomProp.keyframes[0]?.value.value[0]?.styles["--token"]
    ).toEqual({
      type: "unparsed",
      value: "",
    });
  });

  test("preserves strict nested @media breakpoint validation vs ordinary parseMediaQuery contracts", () => {
    // Valid nested min-width + max-width combines cleanly in strict mode
    const validNested = analyzeCssKeyframes(`
      @media (min-width: 768px) {
        @media (max-width: 1024px) {
          @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
        }
      }
    `);
    expect(validNested.unextractableNames.size).toBe(0);
    expect(validNested.keyframes).toEqual([
      expect.objectContaining({
        name: "fade",
        breakpoint: "(min-width:768px) and (max-width:1024px)",
      }),
    ]);

    // Invalid nested combinations are rejected in strict mode even though each individual rule is valid
    for (const css of [
      `@media (min-width: 900px) { @media (max-width: 500px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (min-width: 768px) { @media (max-width: 768px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (min-width: 600px) { @media (min-width: 800px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (max-width: 900px) { @media (max-width: 600px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (min-width: 768px) { @media (prefers-reduced-motion: reduce) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (prefers-color-scheme: dark) { @media (prefers-reduced-motion: reduce) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (min-width: 40em) { @media (max-width: 768px) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
      `@media (min-width: 40em) { @media (max-width: 60em) { @keyframes a { from { opacity: 0; } to { opacity: 1; } } } }`,
    ]) {
      const analysis = analyzeCssKeyframes(css, new Map(), {
        preserveNonPixelWidth: true,
      });
      expect(analysis.keyframes, css).toEqual([]);
      expect(analysis.unextractableNames.has("a"), css).toBe(true);
    }

    // Ordinary parseMediaQuery and non-strict extractability still support duplicate/compound queries
    expect(
      parseMediaQuery("(min-width: 600px) and (min-width: 800px)")
    ).toEqual({ minWidth: 800 });
    expect(
      parseMediaQuery("(max-width: 900px) and (max-width: 600px)")
    ).toEqual({ maxWidth: 600 });
    expect(
      parseMediaQuery("(min-width: 768px) and (prefers-reduced-motion: reduce)")
    ).toEqual({
      minWidth: 768,
      condition: "prefers-reduced-motion:reduce",
    });

    const getPrelude = (css: string) => {
      const ast = parseCssAst(css);
      const node = ast?.type === "StyleSheet" ? ast.children.first : undefined;
      return node?.type === "Atrule" ? node.prelude : null;
    };
    const duplicateWidthPrelude = getPrelude(
      "@media (min-width: 600px) and (min-width: 800px) { .a { color: red; } }"
    );
    expect(normalizeSupportedMediaPrelude(duplicateWidthPrelude)).toEqual({
      valid: false,
    });
    expect(isExtractableCssRuleMediaPrelude(duplicateWidthPrelude)).toBe(true);

    const compoundPrelude = getPrelude(
      "@media (min-width: 768px) and (prefers-reduced-motion: reduce) { .a { color: red; } }"
    );
    expect(normalizeSupportedMediaPrelude(compoundPrelude)).toEqual({
      valid: false,
    });
    expect(isExtractableCssRuleMediaPrelude(compoundPrelude)).toBe(true);
  });
});
