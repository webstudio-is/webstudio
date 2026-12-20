import { describe, expect, test } from "vitest";
import { parseMediaQueryCondition, serializeMediaFeature } from "./media-query";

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

  test("serializes media features consistently", () => {
    expect(serializeMediaFeature("prefers-reduced-motion", null)).toBe(
      "(prefers-reduced-motion)"
    );
    expect(serializeMediaFeature("min-width", "768px")).toBe(
      "(min-width:768px)"
    );
  });
});
