import { describe, expect, test } from "vitest";
import {
  calcKeyframeOffsets,
  createLocalKeyframesName,
  formatKeyframeOffset,
  getLocalKeyframesCustomName,
  getKeyframesName,
  isAllowedKeyframesScope,
  isKeyframesProperty,
  isLegacyLocalKeyframesName,
  isLocalKeyframesName,
  LOCAL_KEYFRAMES_PREFIX,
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

  test("validates keyframe names, suffixed local hash helpers, and legacy ws-kf-* compatibility", () => {
    expect(LOCAL_KEYFRAMES_PREFIX).toBe("ws-kf-");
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

    // Hash-like ids are still hashed so output format does not depend on input shape.
    const hashLikeIdName = createLocalKeyframesName("a1b2c3d4");
    expect(hashLikeIdName).not.toBe("-a1b2c3d4");
    expect(hashLikeIdName).toMatch(/^-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/);
    expect(createLocalKeyframesName("a1b2c3d4", "fade-in")).toMatch(
      /^fade-in-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/
    );
    expect(isValidKeyframesName(hashLikeIdName)).toBe(true);
    expect(isLocalKeyframesName(hashLikeIdName)).toBe(true);
    expect(getLocalKeyframesCustomName(hashLikeIdName)).toBeUndefined();

    // Arbitrary ids hash deterministically via @emotion/hash to -[a-f][0-9a-f]{7} with >= 1 digit
    const localName = createLocalKeyframesName("abc-123");
    expect(localName).toBe("-cc9f1398");
    expect(localName).toMatch(/^-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/);
    expect(createLocalKeyframesName("abc-123")).toBe(localName);
    expect(createLocalKeyframesName("abcdefghijklmnop")).not.toBe(localName);
    expect(isValidKeyframesName(localName)).toBe(true);
    expect(isLocalKeyframesName(localName)).toBe(true);
    expect(getLocalKeyframesCustomName(localName)).toBeUndefined();

    const symbolIdName = createLocalKeyframesName("!!!");
    expect(symbolIdName).toBe("-b316f72c");
    expect(symbolIdName).toMatch(/^-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/);
    expect(isValidKeyframesName(symbolIdName)).toBe(true);
    expect(isLocalKeyframesName(symbolIdName)).toBe(true);

    // Covers empty id (0-padded, leading digit normalized to [a-f]) and all-letter raw hex (digit injected)
    expect(createLocalKeyframesName("")).toBe("-a0000000");
    expect(isValidKeyframesName(createLocalKeyframesName(""))).toBe(true);
    expect(isLocalKeyframesName(createLocalKeyframesName(""))).toBe(true);
    const allLetterRawHexName = createLocalKeyframesName("k4938");
    expect(allLetterRawHexName).toBe("-bdfffcb7");
    expect(isValidKeyframesName(allLetterRawHexName)).toBe(true);
    expect(isLocalKeyframesName(allLetterRawHexName)).toBe(true);

    const namedLocalName = createLocalKeyframesName("abcdefgh", "hero-fade");
    expect(namedLocalName).toBe("hero-fade-d4a7f137");
    expect(namedLocalName).toMatch(
      /^hero-fade-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/
    );
    expect(isValidKeyframesName(namedLocalName)).toBe(true);
    expect(isLocalKeyframesName(namedLocalName)).toBe(true);
    expect(getLocalKeyframesCustomName(namedLocalName)).toBe("hero-fade");
    expect(
      getLocalKeyframesCustomName(createLocalKeyframesName("abc", "hero-fade"))
    ).toBe("hero-fade");
    expect(
      getLocalKeyframesCustomName(createLocalKeyframesName("abc", "animation"))
    ).toBe("animation");
    expect(
      getLocalKeyframesCustomName(createLocalKeyframesName("abc", "--custom"))
    ).toBe("--custom");
    const newNameWithLegacyPrefix = createLocalKeyframesName(
      "a1b2c3d4",
      "ws-kf-hero"
    );
    expect(newNameWithLegacyPrefix).toMatch(
      /^ws-kf-hero-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/
    );
    expect(getLocalKeyframesCustomName(newNameWithLegacyPrefix)).toBe(
      "ws-kf-hero"
    );

    // Ordinary global names, 8-letter words, dates, and all-letter hex words are NOT local
    expect(isLocalKeyframesName("fadeIn")).toBe(false);
    expect(isLocalKeyframesName("slide-out-backward")).toBe(false);
    expect(isLocalKeyframesName("accordion-collapse")).toBe(false);
    expect(isLocalKeyframesName("hero-20250101")).toBe(false);
    expect(isLocalKeyframesName("fade-in-deadbeef")).toBe(false);
    expect(isLocalKeyframesName("fade-in-1234abcd")).toBe(false);
    expect(isLocalKeyframesName("--a1b2c3d4")).toBe(false);
    expect(isLocalKeyframesName("none-a1b2c3d4")).toBe(false);

    // Legacy ws-kf-* prefix is no longer reserved for new global names,
    // while saved legacy ws-kf-* names remain recognized for compatibility.
    expect(isLocalKeyframesName("ws-kf-custom")).toBe(false);
    expect(isLegacyLocalKeyframesName("ws-kf-custom")).toBe(true);
    expect(isAllowedKeyframesScope("ws-kf-custom", true)).toBe(true);
    expect(isAllowedKeyframesScope("ws-kf-local1", false)).toBe(true);
    expect(isAllowedKeyframesScope("fadeIn", false)).toBe(false);
    expect(isLegacyLocalKeyframesName("ws-kf-abc-123")).toBe(true);
    expect(getLocalKeyframesCustomName("ws-kf-abc-123")).toBeUndefined();
    expect(isLocalKeyframesName("ws-kf-a1b2c3d4")).toBe(true);
    expect(isLegacyLocalKeyframesName("ws-kf-a1b2c3d4")).toBe(true);
    expect(getLocalKeyframesCustomName("ws-kf-a1b2c3d4")).toBeUndefined();
    expect(isLegacyLocalKeyframesName("ws-kf-hero-fade-abcdefgh")).toBe(true);
    expect(getLocalKeyframesCustomName("ws-kf-hero-fade-abcdefgh")).toBe(
      "hero-fade"
    );
    expect(getLocalKeyframesCustomName("ws-kf---custom-abcdefgh")).toBe(
      "--custom"
    );
    expect(isLegacyLocalKeyframesName("ws-kf-bad name")).toBe(true);
    expect(isAllowedKeyframesScope("ws-kf-bad name", false)).toBe(false);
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
