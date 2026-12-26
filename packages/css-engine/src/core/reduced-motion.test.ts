import { describe, expect, test } from "vitest";
import {
  evaluateReducedMotionMediaCondition,
  getSimulatedReducedMotionMode,
  hasActiveAnimationValue,
  hasAnyAnimationValue,
  isAnimationMotionProperty,
  isAnimationProperty,
  isReducedMotionMediaCondition,
  orderReducedMotionBreakpoints,
  simulateMediaFeatureCondition,
  simulateReducedMotionMediaCondition,
} from "./reduced-motion";

describe("reduced-motion helpers", () => {
  test("identifies animation motion properties and active/any values", () => {
    expect(isAnimationMotionProperty("animationName")).toBe(true);
    expect(isAnimationMotionProperty("animation-name")).toBe(true);
    expect(isAnimationMotionProperty("animation")).toBe(true);
    expect(isAnimationMotionProperty("animationDuration")).toBe(false);
    expect(isAnimationMotionProperty("@keyframes fadeIn")).toBe(false);
    expect(isAnimationProperty("animationDuration")).toBe(true);
    expect(isAnimationProperty("@keyframes fadeIn")).toBe(false);
    expect(isAnimationProperty("--animation-name")).toBe(false);

    expect(
      hasActiveAnimationValue({ type: "unparsed", value: "fade-in" })
    ).toBe(true);
    expect(
      hasActiveAnimationValue({
        type: "layers",
        value: [
          { type: "keyword", value: "none" },
          { type: "unparsed", value: "slide-in" },
        ],
      })
    ).toBe(true);
    expect(hasActiveAnimationValue({ type: "keyword", value: "none" })).toBe(
      false
    );
    expect(
      hasActiveAnimationValue({
        type: "layers",
        value: [{ type: "unparsed", value: "fade-in", hidden: true }],
      })
    ).toBe(false);
    expect(hasAnyAnimationValue({ type: "keyword", value: "none" })).toBe(true);
    expect(
      hasAnyAnimationValue({ type: "keyword", value: "none", hidden: true })
    ).toBe(false);
  });

  test("classifies boolean, compound, negated, and comma-list media conditions via CSS AST", () => {
    // Unconditional reduced-motion conditions
    for (const condition of [
      "prefers-reduced-motion:reduce",
      "(prefers-reduced-motion: reduce)",
      "(prefers-reduced-motion)",
      "prefers-reduced-motion",
      "not (prefers-reduced-motion: no-preference)",
      "not all and (prefers-reduced-motion: no-preference)",
      "not (not (prefers-reduced-motion: reduce))",
      "((prefers-reduced-motion: reduce))",
      "(prefers-reduced-motion: reduce), (prefers-reduced-motion)",
      "(prefers-reduced-motion: reduce), (min-width: 768px) and (prefers-reduced-motion: reduce)",
    ]) {
      expect(evaluateReducedMotionMediaCondition(condition).kind).toBe(
        "reduce-unconditional"
      );
      expect(isReducedMotionMediaCondition(condition)).toBe(true);
    }

    // Conditional pure reduced-motion conditions (never match under no-preference,
    // but only match under reduce when extra conditions hold)
    for (const condition of [
      "(min-width: 768px) and (prefers-reduced-motion: reduce)",
      "(prefers-reduced-motion: reduce) and (min-width: 768px)",
      "screen and (prefers-reduced-motion: reduce)",
      "print and (prefers-reduced-motion: reduce)",
      "(min-width: 768px) and (prefers-reduced-motion: reduce), (hover: none) and (prefers-reduced-motion: reduce)",
    ]) {
      expect(evaluateReducedMotionMediaCondition(condition).kind).toBe(
        "reduce-conditional"
      );
      expect(isReducedMotionMediaCondition(condition)).toBe(true);
    }

    // No-preference / never-matches-under-reduce conditions
    for (const condition of [
      "prefers-reduced-motion:no-preference",
      "(prefers-reduced-motion: no-preference)",
      "not (prefers-reduced-motion: reduce)",
      "not (prefers-reduced-motion)",
      "not all and (prefers-reduced-motion: reduce)",
      "(min-width: 768px) and (prefers-reduced-motion: no-preference)",
      "(min-width: 768px) and (not (prefers-reduced-motion: reduce))",
      "(prefers-reduced-motion: reduce) and (prefers-reduced-motion: no-preference)",
    ]) {
      expect(evaluateReducedMotionMediaCondition(condition).kind).toBe(
        "no-preference"
      );
      expect(isReducedMotionMediaCondition(condition)).toBe(false);
    }

    // Mixed comma-list, `or`, and De-Morgan negated compound conditions:
    // can match under both reduce and no-preference
    for (const condition of [
      "(prefers-reduced-motion: reduce), (min-width: 768px)",
      "(prefers-reduced-motion: reduce) or (min-width: 768px)",
      "(prefers-reduced-motion: no-preference), (min-width: 768px)",
      "not ((prefers-reduced-motion: reduce) and (min-width: 768px))",
      "not (prefers-reduced-motion: reduce), (min-width: 768px)",
      "(prefers-reduced-motion: reduce), (prefers-reduced-motion: no-preference)",
    ]) {
      expect(evaluateReducedMotionMediaCondition(condition).kind).toBe("mixed");
      expect(isReducedMotionMediaCondition(condition)).toBe(false);
    }

    // Non-reduced-motion conditions
    for (const condition of [
      "prefers-color-scheme:dark",
      "(min-width: 768px)",
      undefined,
      "",
    ]) {
      expect(evaluateReducedMotionMediaCondition(condition).kind).toBe("none");
      expect(isReducedMotionMediaCondition(condition)).toBe(false);
    }
  });

  test("simulates boolean, negated, compound, and comma-list reduced-motion media conditions", () => {
    expect(getSimulatedReducedMotionMode("(prefers-reduced-motion)")).toBe(
      "reduce"
    );
    expect(getSimulatedReducedMotionMode("prefers-reduced-motion")).toBe(
      "reduce"
    );
    expect(
      getSimulatedReducedMotionMode(
        "not (prefers-reduced-motion: no-preference)"
      )
    ).toBe("reduce");
    expect(
      getSimulatedReducedMotionMode(
        "(min-width: 768px) and (prefers-reduced-motion: reduce)"
      )
    ).toBe("reduce");
    expect(
      getSimulatedReducedMotionMode("not (prefers-reduced-motion: reduce)")
    ).toBe("no-preference");
    expect(getSimulatedReducedMotionMode("not (prefers-reduced-motion)")).toBe(
      "no-preference"
    );
    expect(
      getSimulatedReducedMotionMode(
        "not all and (prefers-reduced-motion: reduce)"
      )
    ).toBe("no-preference");
    expect(
      getSimulatedReducedMotionMode(
        "(prefers-reduced-motion: reduce) and (prefers-reduced-motion: no-preference)"
      )
    ).toBeUndefined();
    expect(
      getSimulatedReducedMotionMode(
        "(prefers-reduced-motion: reduce), (min-width: 768px)"
      )
    ).toBeUndefined();

    expect(
      simulateReducedMotionMediaCondition(
        "(min-width: 768px) and (prefers-reduced-motion: reduce)",
        "reduce"
      )
    ).toEqual({
      condition: "(min-width:768px)",
      sortCondition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "(min-width: 768px) and (prefers-reduced-motion: reduce)",
        "no-preference"
      )
    ).toEqual({
      mediaType: "not all",
      sortCondition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "not (prefers-reduced-motion: reduce)",
        "reduce"
      )
    ).toEqual({
      mediaType: "not all",
      sortCondition: "not (prefers-reduced-motion: reduce)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "not (prefers-reduced-motion: reduce)",
        "no-preference"
      )
    ).toEqual({
      mediaType: "all",
      sortCondition: "not (prefers-reduced-motion: reduce)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "not (prefers-reduced-motion: no-preference)",
        "reduce"
      )
    ).toEqual({
      mediaType: "all",
      sortCondition: "not (prefers-reduced-motion: no-preference)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "(prefers-reduced-motion: reduce), (min-width: 768px)",
        "reduce"
      )
    ).toEqual({
      mediaType: "all",
      sortCondition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "(prefers-reduced-motion: reduce), (min-width: 768px)",
        "no-preference"
      )
    ).toEqual({
      condition: "(min-width:768px)",
      sortCondition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
    });
  });

  test("detects reduced motion even when an earlier query matches unconditionally", () => {
    const condition = "all, (prefers-reduced-motion)";
    expect(evaluateReducedMotionMediaCondition(condition)).toEqual({
      mentionsReducedMotion: true,
      whenReduce: true,
      whenNoPreference: true,
      kind: "mixed",
    });
    expect(
      simulateReducedMotionMediaCondition(condition, "no-preference")
    ).toEqual({ mediaType: "all", sortCondition: condition });
  });

  test("preserves nested conditions and negates the whole media query", () => {
    const condition =
      "not screen and (prefers-reduced-motion) and ((hover: hover) or (width > 800px))";
    expect(simulateReducedMotionMediaCondition(condition, "reduce")).toEqual({
      condition: "not screen and ((hover:hover) or (width > 800px))",
      sortCondition: condition,
    });
    expect(
      simulateReducedMotionMediaCondition(condition, "no-preference")
    ).toEqual({ mediaType: "all", sortCondition: condition });
  });

  test("leaves a bare feature unresolved when simulating a generic keyword", () => {
    const condition = "(hover) and (hover: hover)";
    expect(
      simulateMediaFeatureCondition(condition, " HOVER ", " HOVER ")
    ).toEqual({ condition: "(hover)", sortCondition: condition });
  });

  test("simulates non-reduced-motion feature conditions without collapsing mixed/compound reduced-motion queries", () => {
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: dark)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      mediaType: "all",
      sortCondition: "(prefers-color-scheme: dark)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      mediaType: "not all",
      sortCondition: "(prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: dark) and (prefers-reduced-motion)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion)",
      sortCondition:
        "(prefers-color-scheme: dark) and (prefers-reduced-motion)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: no-preference))",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "not (prefers-reduced-motion:no-preference)",
      sortCondition:
        "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: no-preference))",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: reduce))",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "not (prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: reduce))",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      mediaType: "not all",
      sortCondition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      mediaType: "all",
      sortCondition:
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion), (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion)",
      sortCondition: "(prefers-reduced-motion), (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "not (prefers-reduced-motion: no-preference), (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "not (prefers-reduced-motion:no-preference)",
      sortCondition:
        "not (prefers-reduced-motion: no-preference), (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce) or (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-reduced-motion: reduce) or (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px) and (prefers-color-scheme: light)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce)",
      sortCondition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px) and (prefers-color-scheme: light)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-reduced-motion:reduce), (min-width:768px)",
      sortCondition:
        "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px)",
    });
    expect(
      simulateMediaFeatureCondition(
        "(prefers-reduced-motion: reduce)",
        "prefers-color-scheme",
        "dark"
      )
    ).toBeUndefined();
    expect(
      simulateMediaFeatureCondition(
        "(prefers-color-scheme)",
        "prefers-color-scheme",
        "dark"
      )
    ).toEqual({
      condition: "(prefers-color-scheme)",
      sortCondition: "(prefers-color-scheme)",
    });
    expect(
      simulateReducedMotionMediaCondition(
        "only /* keep */ screen /* and */ and /* ws */ (prefers-reduced-motion: reduce)",
        "reduce"
      )
    ).toEqual({
      condition: "only screen",
      sortCondition:
        "only /* keep */ screen /* and */ and /* ws */ (prefers-reduced-motion: reduce)",
    });
    expect(
      evaluateReducedMotionMediaCondition("(prefers-reduced-motion: custom)")
    ).toEqual({
      mentionsReducedMotion: true,
      whenReduce: false,
      whenNoPreference: false,
      kind: "no-preference",
    });
  });

  test("treats initial, unset, and commented or escaped none as inactive animation values", () => {
    expect(hasActiveAnimationValue({ type: "keyword", value: "initial" })).toBe(
      false
    );
    expect(hasActiveAnimationValue({ type: "keyword", value: "unset" })).toBe(
      false
    );
    expect(
      hasActiveAnimationValue({ type: "unparsed", value: "none /* off */" })
    ).toBe(false);
    expect(
      hasActiveAnimationValue({ type: "unparsed", value: "\\6e one" })
    ).toBe(false);
    expect(
      hasActiveAnimationValue({
        type: "unparsed",
        value: "/* reset */ initial",
      })
    ).toBe(false);
    expect(
      hasActiveAnimationValue({ type: "unparsed", value: "none, fadeIn" })
    ).toBe(true);
  });

  test("orderReducedMotionBreakpoints places unconditional then conditional reduced-motion breakpoints after non-reduced breakpoints while preserving bucket order", () => {
    const ordered = orderReducedMotionBreakpoints([
      { id: "base" },
      {
        id: "mobile-reduced",
        condition: "(max-width: 767px) and (prefers-reduced-motion: reduce)",
      },
      { id: "dark", condition: "(prefers-color-scheme: dark)" },
      { id: "reduced", condition: "prefers-reduced-motion:reduce" },
      {
        id: "mixed",
        condition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
      },
      { id: "mobile", condition: undefined },
      {
        id: "desktop-reduced",
        condition: "(min-width: 1280px) and (prefers-reduced-motion: reduce)",
      },
    ]);
    expect(ordered.map((bp) => bp.id)).toEqual([
      "base",
      "dark",
      "mixed",
      "mobile",
      "reduced",
      "mobile-reduced",
      "desktop-reduced",
    ]);
  });
});
