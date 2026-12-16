import { describe, expect, test } from "vitest";
import {
  calcKeyframeOffsets,
  createLocalKeyframesName,
  formatKeyframeOffset,
  getLocalKeyframesCustomName,
  getKeyframesName,
  isKeyframesProperty,
  isLocalKeyframesName,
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

  test("validates keyframe names and local prefix helpers", () => {
    expect(isValidKeyframesName("fadeIn")).toBe(true);
    expect(isValidKeyframesName("slide-up_2")).toBe(true);
    expect(isValidKeyframesName("-custom")).toBe(true);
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

    const localName = createLocalKeyframesName("abc-123");
    expect(localName).toBe("ws-kf-abc-123");
    expect(createLocalKeyframesName("abcdefghijklmnop")).toBe("ws-kf-abcdefgh");
    expect(isLocalKeyframesName(localName)).toBe(true);
    expect(isLocalKeyframesName("fadeIn")).toBe(false);
    expect(createLocalKeyframesName("!!!")).toBe("ws-kf-anim");
    const namedLocalName = createLocalKeyframesName("abcdefgh", "hero-fade");
    expect(namedLocalName).toBe("ws-kf-hero-fade-abcdefgh");
    expect(isValidKeyframesName(namedLocalName)).toBe(true);
    expect(getLocalKeyframesCustomName(namedLocalName)).toBe("hero-fade");
    expect(
      getLocalKeyframesCustomName(createLocalKeyframesName("abc", "hero-fade"))
    ).toBe("hero-fade");
    expect(getLocalKeyframesCustomName(localName)).toBeUndefined();
    expect(getLocalKeyframesCustomName("ws-kf---custom-abcdefgh")).toBe(
      "--custom"
    );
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

  test("validates schema, preserves optional label metadata without emitting it to CSS, and renders KeyframesRule", () => {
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

    const labeledLayers = {
      type: "layers" as const,
      value: [
        { type: "unparsed" as const, value: "ws-kf-abc", label: "Hero fade" },
        { type: "unparsed" as const, value: "fadeIn", label: "Card pulse" },
        { type: "keyword" as const, value: "none", label: "Disabled slot" },
        { type: "var" as const, value: "custom-anim", label: "Token anim" },
      ],
    };
    expect(styleValue.safeParse(labeledLayers).success).toBe(true);
    expect(toValue(labeledLayers)).toBe(
      "ws-kf-abc, fadeIn, none, var(--custom-anim)"
    );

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
  });
});
