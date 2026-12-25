import { describe, expect, test } from "vitest";
import {
  formatMediaRuleQuery,
  parseMediaQueryCondition,
  serializeMediaFeature,
} from "./media-query";

describe("parseMediaQueryCondition", () => {
  test("parses parenthesized and bare single features", () => {
    expect(
      parseMediaQueryCondition("(prefers-reduced-motion: reduce)")
    ).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "prefers-reduced-motion",
            value: "reduce",
          },
        },
      ],
    });

    expect(parseMediaQueryCondition("prefers-reduced-motion:reduce")).toEqual({
      wrappedAsFeature: true,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "prefers-reduced-motion",
            value: "reduce",
          },
        },
      ],
    });

    expect(parseMediaQueryCondition("prefers-reduced-motion")).toEqual({
      wrappedAsFeature: true,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "prefers-reduced-motion",
            value: null,
          },
        },
      ],
    });
  });

  test("distinguishes standard media types from bare boolean feature names", () => {
    expect(parseMediaQueryCondition("screen")).toEqual({
      wrappedAsFeature: false,
      queries: [{ modifier: null, mediaType: "screen", condition: null }],
    });
    expect(
      parseMediaQueryCondition("only screen and (min-width: 768px)")
    ).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: "only",
          mediaType: "screen",
          condition: {
            type: "feature",
            name: "min-width",
            value: "768px",
          },
        },
      ],
    });
  });

  test("parses logical conditions, nested parentheses, range features, comments, and comma lists", () => {
    expect(
      parseMediaQueryCondition(
        "/* leading */ (width >= 768px) and (not (prefers-reduced-motion: no-preference)), screen and ((hover: hover) or (pointer: fine))"
      )
    ).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "logical",
            operator: "and",
            operands: [
              { type: "raw", text: "(width >= 768px)" },
              {
                type: "not",
                operand: {
                  type: "feature",
                  name: "prefers-reduced-motion",
                  value: "no-preference",
                },
              },
            ],
          },
        },
        {
          modifier: null,
          mediaType: "screen",
          condition: {
            type: "logical",
            operator: "or",
            operands: [
              { type: "feature", name: "hover", value: "hover" },
              { type: "feature", name: "pointer", value: "fine" },
            ],
          },
        },
      ],
    });
  });

  test("parses comments between not and parentheses at top level and when nested", () => {
    expect(
      parseMediaQueryCondition(
        "not /* comment */ (prefers-reduced-motion: reduce)"
      )
    ).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "not",
            operand: {
              type: "feature",
              name: "prefers-reduced-motion",
              value: "reduce",
            },
          },
        },
      ],
    });

    expect(
      parseMediaQueryCondition(
        "(not /* comment */ (prefers-reduced-motion: no-preference))"
      )
    ).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "not",
            operand: {
              type: "feature",
              name: "prefers-reduced-motion",
              value: "no-preference",
            },
          },
        },
      ],
    });
  });

  test("rejects malformed queries, mixed top-level operators, and unclosed tokens", () => {
    for (const invalid of [
      undefined,
      "",
      "   ",
      "()",
      ":::",
      "(prefers-color-scheme:)",
      "(prefers-reduced-motion: reduce",
      "(a: 1) and (b: 2) or (c: 3)",
      "(a: 1) and(b: 2)",
      "not(prefers-reduced-motion: reduce)",
      "screen and (a: 1) or (b: 2)",
      "(a: 1),",
      ",(a: 1)",
      "/* unclosed comment (a: 1)",
      '(content: "unclosed)',
    ]) {
      expect(parseMediaQueryCondition(invalid)).toBeUndefined();
    }
  });

  test("checks nested delimiters without treating function arguments as separate features", () => {
    const input =
      'width: max(10px, /* comment */ 20px) and (content: "[a:  b]")';
    expect(formatMediaRuleQuery(input)).toBe(
      '(width:max(10px, 20px)) and (content:"[a:  b]")'
    );
    for (const invalid of [
      "(a: f(]x[))",
      "(a: f([x))",
      "(a: f(x;))",
      "width: 1:2",
      "(width: 10px, 20px)",
    ]) {
      expect(parseMediaQueryCondition(invalid), invalid).toBeUndefined();
    }
  });

  test("serializes media features consistently", () => {
    expect(serializeMediaFeature("prefers-reduced-motion", null)).toBe(
      "(prefers-reduced-motion)"
    );
    expect(serializeMediaFeature("min-width", "768px")).toBe(
      "(min-width:768px)"
    );
  });

  test("parses legacy bare and-separated media features for backward compatibility", () => {
    expect(
      parseMediaQueryCondition(
        "prefers-color-scheme:dark and prefers-reduced-motion:reduce"
      )
    ).toEqual({
      wrappedAsFeature: true,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "logical",
            operator: "and",
            operands: [
              {
                type: "feature",
                name: "prefers-color-scheme",
                value: "dark",
              },
              {
                type: "feature",
                name: "prefers-reduced-motion",
                value: "reduce",
              },
            ],
          },
        },
      ],
    });
    expect(parseMediaQueryCondition("not and hover:hover")).toBeUndefined();
    expect(parseMediaQueryCondition("and hover:hover")).toBeUndefined();
    expect(
      parseMediaQueryCondition("orientation:portrait and hover:hover and")
    ).toBeUndefined();
  });

  test("formats non-all mediaType with standalone and comma-list conditions into valid CSS", () => {
    expect(formatMediaRuleQuery("(a: 1), (b: 2)", "screen")).toBe(
      "screen and (a:1), screen and (b:2)"
    );
    expect(
      formatMediaRuleQuery("screen and (min-width: 768px)", "screen")
    ).toBe("screen and (min-width: 768px)");
    expect(
      formatMediaRuleQuery("(prefers-reduced-motion: reduce)", "screen")
    ).toBe("screen and (prefers-reduced-motion: reduce)");
    expect(
      formatMediaRuleQuery("(prefers-reduced-motion: reduce)", "not all")
    ).toBe("not all");
    expect(
      formatMediaRuleQuery("not (prefers-reduced-motion: reduce)", "screen")
    ).toBe("screen and (not (prefers-reduced-motion: reduce))");
    expect(formatMediaRuleQuery("(a: 1) or (b: 2)", "screen")).toBe(
      "screen and ((a:1) or (b:2))"
    );
    expect(formatMediaRuleQuery("print", "screen")).toBe("not all");
  });

  test("preserves negation and nested logical semantics for non-default mediaType", () => {
    const cases: Array<[string, string, string]> = [
      [
        "not all and (prefers-reduced-motion: reduce)",
        "screen",
        "screen and (not (prefers-reduced-motion:reduce))",
      ],
      ["not all", "screen", "not all"],
      ["not screen", "screen", "not all"],
      ["not print and (color)", "screen", "screen"],
      [
        "not screen and ((hover: hover) and (pointer: fine))",
        "screen",
        "screen and (not ((hover:hover) and (pointer:fine)))",
      ],
      [
        "not screen and (hover: hover) and (pointer: fine)",
        "screen",
        "screen and (not ((hover:hover) and (pointer:fine)))",
      ],
      [
        "not all and ((hover: hover) and (pointer: fine))",
        "screen",
        "screen and (not ((hover:hover) and (pointer:fine)))",
      ],
      [
        "((hover: hover) and (pointer: fine)) or (min-width: 768px)",
        "screen",
        "screen and (((hover:hover) and (pointer:fine)) or (min-width:768px))",
      ],
      [
        "all and ((hover: hover) or (pointer: fine))",
        "screen",
        "screen and ((hover:hover) or (pointer:fine))",
      ],
      [
        "not screen and ((hover: hover) and (pointer: fine))",
        "  screen  ",
        "screen and (not ((hover:hover) and (pointer:fine)))",
      ],
      [
        "not (prefers-reduced-motion: reduce)",
        "  screen  ",
        "screen and (not (prefers-reduced-motion: reduce))",
      ],
      ["(a: 1), (b: 2)", "  screen  ", "screen and (a:1), screen and (b:2)"],
      [
        "not screen and (color), (b: 2)",
        "  screen  ",
        "screen and (not (color)), screen and (b:2)",
      ],
    ];

    for (const [condition, mediaType, expected] of cases) {
      const formatted = formatMediaRuleQuery(condition, mediaType);
      expect(formatted, `${mediaType} + ${condition}`).toBe(expected);
      expect(parseMediaQueryCondition(formatted), formatted).toBeDefined();
    }
  });

  test("ignores delimiter characters inside quoted CSS strings and supports backslash-newline continuations", () => {
    expect(parseMediaQueryCondition('(content: "a;b{c}[d],:)=")')).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "content",
            value: '"a;b{c}[d],:)="',
          },
        },
      ],
    });

    expect(parseMediaQueryCondition('(content: "line1\\\nline2")')).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "content",
            value: '"line1\\\nline2"',
          },
        },
      ],
    });

    expect(parseMediaQueryCondition('(content: "line1\\\r\nline2")')).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "content",
            value: '"line1\\\r\nline2"',
          },
        },
      ],
    });

    expect(parseMediaQueryCondition("(content: 'line1\\\fline2')")).toEqual({
      wrappedAsFeature: false,
      queries: [
        {
          modifier: null,
          mediaType: null,
          condition: {
            type: "feature",
            name: "content",
            value: "'line1\\\fline2'",
          },
        },
      ],
    });

    expect(parseMediaQueryCondition('("a=b")')).toBeUndefined();
    expect(
      parseMediaQueryCondition('(content: "line1\nline2")')
    ).toBeUndefined();
    expect(parseMediaQueryCondition('(content: "unclosed\\')).toBeUndefined();
    expect(parseMediaQueryCondition("foo) and (bar")).toBeUndefined();
  });

  test("formats legacy bare and-separated features for default and non-default mediaType", () => {
    expect(
      formatMediaRuleQuery(
        "prefers-color-scheme:dark and prefers-reduced-motion:reduce"
      )
    ).toBe("(prefers-color-scheme:dark) and (prefers-reduced-motion:reduce)");
    expect(
      formatMediaRuleQuery(
        "prefers-color-scheme:dark and prefers-reduced-motion:reduce",
        "screen"
      )
    ).toBe(
      "screen and (prefers-color-scheme:dark) and (prefers-reduced-motion:reduce)"
    );
    expect(
      formatMediaRuleQuery("prefers-color-scheme:dark and (hover: hover)")
    ).toBe("(prefers-color-scheme:dark) and (hover:hover)");
  });
});
