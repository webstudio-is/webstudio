import { describe, expect, test } from "vitest";
import {
  calcKeyframeOffsets,
  createKeyframesId,
  formatKeyframeOffset,
  getKeyframesCssName,
  getKeyframesId,
  isAllowedKeyframesScope,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  isLocalKeyframesValue,
  isValidKeyframesName,
  toKeyframesProperty,
} from "./keyframes";
import { createRegularStyleSheet } from "./create-style-sheet";
import { hyphenateProperty } from "./to-property";
import { toValue } from "./to-value";
import { styleValue, type KeyframesValue } from "../schema";

describe("keyframes helpers", () => {
  test("property helpers preserve stable internal IDs and resolve emitted CSS names", () => {
    const id = createKeyframesId("fadeIn");
    const property = toKeyframesProperty(id);
    expect(property).toBe(`@keyframes ${id}`);
    expect(isKeyframesProperty(property)).toBe(true);
    expect(isKeyframesProperty("animation-name")).toBe(false);
    expect(getKeyframesId(property)).toBe(id);
    expect(hyphenateProperty(property)).toBe(property);

    const localValue: KeyframesValue = { type: "keyframes", value: [] };
    const globalValue: KeyframesValue = {
      type: "keyframes",
      name: "fadeIn",
      value: [],
    };
    expect(getKeyframesCssName(property, localValue)).toBe(id);
    expect(getKeyframesCssName(property, globalValue)).toBe("fadeIn");
  });

  test("validates keyframe names, stable IDs, and name-based global vs local scope", () => {
    const localValue: KeyframesValue = { type: "keyframes", value: [] };
    const globalValue: KeyframesValue = {
      type: "keyframes",
      name: "fadeIn",
      value: [],
    };
    const hashLookingGlobalValue: KeyframesValue = {
      type: "keyframes",
      name: "hero-a1b2c3d4",
      value: [],
    };
    const dashHashGlobalValue: KeyframesValue = {
      type: "keyframes",
      name: "-a1b2c3d4",
      value: [],
    };
    expect(isGlobalKeyframesValue(globalValue)).toBe(true);
    expect(isLocalKeyframesValue(globalValue)).toBe(false);
    expect(isGlobalKeyframesValue(localValue)).toBe(false);
    expect(isLocalKeyframesValue(localValue)).toBe(true);
    expect(isLocalKeyframesValue({ type: "keyword", value: "none" })).toBe(
      false
    );
    expect(isGlobalKeyframesValue({ type: "keyword", value: "none" })).toBe(
      false
    );
    expect(styleValue.safeParse(localValue).success).toBe(true);
    expect(styleValue.safeParse(globalValue).success).toBe(true);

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

    // Hash-like seeds are still hashed so output format does not depend on input shape.
    const hashLikeId = createKeyframesId("a1b2c3d4");
    expect(hashLikeId).not.toBe("a1b2c3d4");
    expect(hashLikeId).toMatch(/^k[0-9a-z]+$/);
    expect(isValidKeyframesName(hashLikeId)).toBe(true);

    // Arbitrary seeds hash deterministically via @emotion/hash with a single-letter prefix
    const stableId = createKeyframesId("abc-123");
    expect(stableId).toMatch(/^k[0-9a-z]+$/);
    expect(createKeyframesId("abc-123")).toBe(stableId);
    expect(createKeyframesId("abcdefghijklmnop")).not.toBe(stableId);
    expect(isValidKeyframesName(stableId)).toBe(true);

    const symbolId = createKeyframesId("!!!");
    expect(symbolId).toMatch(/^k[0-9a-z]+$/);
    expect(isValidKeyframesName(symbolId)).toBe(true);

    // Empty seed hashes to "0" in @emotion/hash, prefixed with "k" so it stays a valid CSS identifier.
    expect(createKeyframesId("")).toBe("k0");
    expect(isValidKeyframesName(createKeyframesId(""))).toBe(true);

    // Scope depends strictly on authored name presence, NOT on ID/hash shape.
    expect(isAllowedKeyframesScope(stableId, globalValue, true)).toBe(true);
    expect(isAllowedKeyframesScope(stableId, globalValue, false)).toBe(false);
    expect(
      isAllowedKeyframesScope(stableId, hashLookingGlobalValue, true)
    ).toBe(true);
    expect(
      isAllowedKeyframesScope(stableId, hashLookingGlobalValue, false)
    ).toBe(false);
    expect(isAllowedKeyframesScope(stableId, dashHashGlobalValue, true)).toBe(
      true
    );
    expect(isAllowedKeyframesScope(stableId, dashHashGlobalValue, false)).toBe(
      false
    );
    expect(
      isAllowedKeyframesScope(
        stableId,
        { type: "keyframes", name: "bad name", value: [] },
        true
      )
    ).toBe(false);

    // Local definitions (no authored name) are allowed on both root and non-root.
    expect(isAllowedKeyframesScope(stableId, localValue, true)).toBe(true);
    expect(isAllowedKeyframesScope(stableId, localValue, false)).toBe(true);
    expect(isAllowedKeyframesScope("bad id", localValue, false)).toBe(false);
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
        { type: "unparsed" as const, value: "-a1b2c3d4", label: "Hero fade" },
        { type: "unparsed" as const, value: "fadeIn", label: "Card pulse" },
        { type: "keyword" as const, value: "none", label: "Disabled slot" },
        { type: "var" as const, value: "custom-anim", label: "Token anim" },
      ],
    };
    expect(styleValue.safeParse(labeledLayers).success).toBe(true);
    expect(toValue(labeledLayers)).toBe(
      "-a1b2c3d4, fadeIn, none, var(--custom-anim)"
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
