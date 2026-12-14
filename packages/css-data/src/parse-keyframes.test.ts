import { describe, expect, test } from "vitest";
import {
  camelCaseProperty,
  collectUnextractableKeyframeNames,
  parseCssKeyframes,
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
        @keyframes badStop { 150% { opacity: 0; } }
        @keyframes negStop { -10% { opacity: 0; } }
        @keyframes compoundStop { 0% 50% { opacity: 0; } }
        @keyframes trailingComma { 0%, { opacity: 0; } }
      `)
    ).toEqual([]);
  });

  test("collects @keyframes names that appear inside unsupported at-rules or unrepresentable @media", () => {
    const unextractable = collectUnextractableKeyframeNames(`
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
});
