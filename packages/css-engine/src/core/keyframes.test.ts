import { describe, expect, test } from "vitest";
import {
  calcKeyframeOffsets,
  formatKeyframeOffset,
  getKeyframesName,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  toKeyframesProperty,
} from "./keyframes";
import { createRegularStyleSheet } from "./create-style-sheet";
import { hyphenateProperty } from "./to-property";
import { toValue } from "./to-value";
import { isValidKeyframesName as runtimeIsValidKeyframesName } from "../runtime";
import { styleValue, type KeyframesValue } from "../schema";

describe("keyframes helpers", () => {
  test("property helpers preserve standard CSS keyframe names", () => {
    const property = toKeyframesProperty("fadeIn");
    expect(property).toBe("@keyframes fadeIn");
    expect(isKeyframesProperty(property)).toBe(true);
    expect(isKeyframesProperty("animation-name")).toBe(false);
    expect(getKeyframesName(property)).toBe("fadeIn");
    expect(hyphenateProperty(property)).toBe(property);
    expect(isStatelessKeyframesState(undefined)).toBe(true);
    expect(isStatelessKeyframesState("")).toBe(true);
    expect(isStatelessKeyframesState(":hover")).toBe(false);
  });

  test("validates keyframe names and schema", () => {
    const value: KeyframesValue = {
      type: "keyframes",
      value: [],
    };
    expect(styleValue.safeParse(value).success).toBe(true);

    expect(runtimeIsValidKeyframesName).toBe(isValidKeyframesName);
    expect(isValidKeyframesName("fadeIn")).toBe(true);
    expect(isValidKeyframesName("slide-up_2")).toBe(true);
    expect(isValidKeyframesName("-custom")).toBe(true);
    expect(isValidKeyframesName("--custom")).toBe(true);
    expect(isValidKeyframesName("")).toBe(false);
    expect(isValidKeyframesName("none")).toBe(false);
    expect(isValidKeyframesName("NONE")).toBe(false);
    expect(isValidKeyframesName("default")).toBe(false);
    expect(isValidKeyframesName("DEFAULT")).toBe(false);
    expect(isValidKeyframesName("initial")).toBe(false);
    expect(isValidKeyframesName("inherit")).toBe(false);
    expect(isValidKeyframesName("unset")).toBe(false);
    expect(isValidKeyframesName("fade in")).toBe(false);
    expect(isValidKeyframesName("fade;}")).toBe(false);
    expect(isValidKeyframesName("123anim")).toBe(false);
  });

  test("computes and formats auto and explicit offsets", () => {
    expect(
      calcKeyframeOffsets([
        { offset: undefined },
        { offset: undefined },
        { offset: undefined },
      ]).map(formatKeyframeOffset)
    ).toEqual(["0%", "50%", "100%"]);
    expect(
      calcKeyframeOffsets([
        { offset: 0 },
        { offset: 0.3334 },
        { offset: 1 },
      ]).map(formatKeyframeOffset)
    ).toEqual(["0%", "33.34%", "100%"]);
  });

  test("validates schema and renders KeyframesRule", () => {
    const value: KeyframesValue = {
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
    };

    expect(styleValue.safeParse(value).success).toBe(true);
    expect(toValue(value)).toBe("0% { opacity: 0 } 100% { opacity: 1 }");
    expect(toValue({ ...value, hidden: true })).toBe("");

    // Nested @keyframes property keys inside a stop must be stripped in both
    // KeyframesRule.toString() and toValue() even if their value isn't type:"keyframes".
    const malformedStopValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: 0 },
            "@keyframes nested": { type: "unparsed", value: "bad" },
          },
        },
      ],
    } as unknown as KeyframesValue;
    expect(toValue(malformedStopValue)).toBe("0% { opacity: 0 }");
    const malformedSheet = createRegularStyleSheet({ name: "malformed" });
    malformedSheet.addMediaRule("base");
    malformedSheet.setKeyframesRule(
      "m1",
      "safeAnim",
      malformedStopValue,
      "base"
    );
    expect(malformedSheet.cssText).not.toContain("@keyframes nested");
    expect(malformedSheet.cssText).toContain("opacity: 0");

    const sheet = createRegularStyleSheet({ name: "test" });
    sheet.addMediaRule("base");
    sheet.addMediaRule("mobile", { maxWidth: 767 });
    sheet.setKeyframesRule("k1", "fadeIn", value, "base");
    sheet.setKeyframesRule("k2", "mobilePop", value, "mobile");
    expect(sheet.cssText).toContain(
      `@keyframes fadeIn {\n  0% {\n    opacity: 0\n  }\n  100% {\n    opacity: 1\n  }\n}`
    );
    expect(sheet.cssText).toContain(
      `@media all and (max-width: 767px) {\n  @keyframes mobilePop {`
    );

    sheet.deleteKeyframesRule("k1");
    sheet.deleteKeyframesRule("k2");
    expect(sheet.cssText).toBe("");

    // Unknown breakpoints are skipped, invalid names are omitted, and camelCase
    // stop properties are hyphenated before vendor prefixing.
    sheet.setKeyframesRule("unknownBp", "fadeIn", value, "deleted-bp");
    sheet.setKeyframesRule("invalidName", "bad name", value, "base");
    sheet.setKeyframesRule(
      "prefixed",
      "blurIn",
      {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: {
              backdropFilter: { type: "unparsed", value: "blur(4px)" },
            },
          },
        ],
      },
      "base"
    );
    expect(sheet.cssText).not.toContain("@keyframes fadeIn");
    expect(sheet.cssText).not.toContain("@keyframes bad name");
    expect(sheet.cssText).toContain("-webkit-backdrop-filter: blur(4px)");
    expect(sheet.cssText).toContain("backdrop-filter: blur(4px)");

    // Out-of-range/non-finite offsets and nested keyframes stop values are skipped.
    sheet.setKeyframesRule(
      "malformedStops",
      "safeRule",
      {
        type: "keyframes",
        value: [
          {
            offset: -0.5,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
          {
            offset: 0,
            styles: {
              opacity: { type: "unit", unit: "number", value: 0.5 },
              color: {
                type: "keyframes",
                value: [],
              },
            },
          },
          {
            offset: 2,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
      "base"
    );
    expect(sheet.cssText).toContain("@keyframes safeRule");
    expect(sheet.cssText).not.toContain("-50%");
    expect(sheet.cssText).not.toContain("200%");
    expect(sheet.cssText).not.toContain("color:");
    expect(sheet.cssText).toContain("opacity: 0.5");
  });

  test("does not anchor inferred offsets on invalid or out-of-range explicit offsets and validates consistently in toValue", () => {
    const withNaN = calcKeyframeOffsets([
      { offset: Number.NaN },
      { offset: undefined },
      { offset: 1 },
    ]);
    expect(Number.isNaN(withNaN[0])).toBe(true);
    expect(withNaN.slice(1)).toEqual([0, 1]);

    const withOutOfRange = calcKeyframeOffsets([
      { offset: -0.5 },
      { offset: undefined },
      { offset: 2 },
      { offset: 1 },
    ]);
    expect(withOutOfRange).toEqual([-0.5, 0, 2, 1]);

    const withMiddleInvalid = calcKeyframeOffsets([
      { offset: 0 },
      { offset: Number.POSITIVE_INFINITY },
      { offset: undefined },
      { offset: 1 },
    ]);
    expect(withMiddleInvalid).toEqual([0, Number.POSITIVE_INFINITY, 0.5, 1]);

    const value: KeyframesValue = {
      type: "keyframes",
      value: [
        {
          offset: Number.NaN,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          styles: {
            opacity: { type: "unit", unit: "number", value: 0.5 },
            color: { type: "keyframes", value: [] },
          },
        },
        {
          offset: 1.5,
          styles: { opacity: { type: "unit", unit: "number", value: 0.8 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };

    expect(toValue(value)).toBe("0% { opacity: 0.5 } 100% { opacity: 1 }");

    const sheet = createRegularStyleSheet({ name: "test-invalid-anchors" });
    sheet.addMediaRule("base");
    sheet.setKeyframesRule("k", "anchored", value, "base");
    expect(sheet.cssText).toBe(
      `@keyframes anchored {\n  0% {\n    opacity: 0.5\n  }\n  100% {\n    opacity: 1\n  }\n}`
    );
  });
});
