import { describe, expect, test } from "vitest";
import {
  analyzeCssKeyframes,
  camelCaseProperty,
  getSupportedKeyframesName,
  hasUnsupportedCssTemplateRules,
  parseCss,
  parseCssAst,
  parseCssKeyframes,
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

  test("reuses parsed stylesheet AST across parseCss and parseCssKeyframes and surfaces stop validation errors", () => {
    const css = `
      .styles {
        @media only screen and (MAX-WIDTH: 767PX) {
          color: blue;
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
        name: "fadeIn",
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
              styles: {},
            },
          ],
        },
      },
    ]);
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
});
