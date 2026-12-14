import { describe, expect, test } from "vitest";
import {
  calcKeyframeOffsets,
  formatKeyframeOffset,
  getKeyframesCssVarName,
  getKeyframesName,
  getScopedKeyframesCssName,
  isKeyframesProperty,
  isValidKeyframesName,
  toKeyframesProperty,
} from "./keyframes";
import { createRegularStyleSheet } from "./create-style-sheet";
import { hyphenateProperty } from "./to-property";
import { toValue } from "./to-value";
import { styleValue, type KeyframesValue } from "../schema";

describe("keyframes helpers", () => {
  test("property helpers preserve authored case", () => {
    const property = toKeyframesProperty("fadeIn");
    expect(property).toBe("@keyframes fadeIn");
    expect(isKeyframesProperty(property)).toBe(true);
    expect(isKeyframesProperty("animation-name")).toBe(false);
    expect(getKeyframesName(property)).toBe("fadeIn");
    expect(hyphenateProperty(property)).toBe("@keyframes fadeIn");
  });

  test("validates keyframe names", () => {
    expect(isValidKeyframesName("fadeIn")).toBe(true);
    expect(isValidKeyframesName("slide-up_2")).toBe(true);
    expect(isValidKeyframesName("-custom")).toBe(true);
    expect(isValidKeyframesName("")).toBe(false);
    expect(isValidKeyframesName("none")).toBe(false);
    expect(isValidKeyframesName("NONE")).toBe(false);
    expect(isValidKeyframesName("initial")).toBe(false);
    expect(isValidKeyframesName("inherit")).toBe(false);
    expect(isValidKeyframesName("unset")).toBe(false);
    expect(isValidKeyframesName("fade in")).toBe(false);
    expect(isValidKeyframesName("fade;}")).toBe(false);
    expect(isValidKeyframesName("123anim")).toBe(false);
  });

  test("generates distinct scoped names per scope, breakpoint, and state", () => {
    const rootName = getScopedKeyframesCssName({
      styleSourceId: "root",
      breakpointId: "base",
      name: "fadeIn",
    });
    const cardName = getScopedKeyframesCssName({
      styleSourceId: "card",
      breakpointId: "base",
      name: "fadeIn",
    });
    const mobileName = getScopedKeyframesCssName({
      styleSourceId: "root",
      breakpointId: "mobile",
      name: "fadeIn",
    });
    const hoverName = getScopedKeyframesCssName({
      styleSourceId: "root",
      breakpointId: "base",
      state: ":hover",
      name: "fadeIn",
    });

    expect(rootName).toMatch(/^ws-kf-[a-z0-9]+-fadeIn$/);
    expect(new Set([rootName, cardName, mobileName, hoverName]).size).toBe(4);
    expect(getKeyframesCssVarName("fadeIn")).toBe("--ws-kf-fadeIn");
  });

  test("maps every accepted keyframe name injectively to a CSS custom property", () => {
    const names = [
      "é",
      "_e9_",
      "_",
      "__",
      "_é",
      "é_",
      "a_b",
      "a__b",
      "fade-in",
      "fade_in",
      "fade__in",
      "--é",
      "--_e9_",
      "café",
      "caf_e9_",
      "アニメーション",
    ];
    for (const name of names) {
      expect(isValidKeyframesName(name)).toBe(true);
    }
    const vars = names.map((name) => getKeyframesCssVarName(name));
    expect(new Set(vars).size).toBe(names.length);
    for (const cssVar of vars) {
      expect(cssVar).toMatch(/^--ws-kf-[a-zA-Z0-9_-]+$/);
    }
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
        { offset: 0.3333 },
        { offset: 1 },
      ]).map(formatKeyframeOffset)
    ).toEqual(["0%", "33.3%", "100%"]);
  });

  test("validates schema, serializes toValue, and renders KeyframesRule in StyleSheet", () => {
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

    const sheet = createRegularStyleSheet({ name: "test" });
    sheet.setKeyframesRule("k1", "ws-kf-abc-fadeIn", value);
    expect(sheet.cssText).toBe(
      `@keyframes ws-kf-abc-fadeIn {\n  0% {\n    opacity: 0\n  }\n  100% {\n    opacity: 1\n  }\n}`
    );

    sheet.deleteKeyframesRule("k1");
    expect(sheet.cssText).toBe("");
  });
});
