import { describe, test, expect } from "vitest";
import { calcKeyframeOffsets as calcOffsets } from "@webstudio-is/css-engine/runtime";
import type { AnimationKeyframe, GlobalKeyframesMap } from "@webstudio-is/sdk";
import { createAnimationBreakpointMatcher } from "@webstudio-is/sdk/runtime";
import { findKeyframeStylesWithZeroOffset } from "./keyframes";
import type { RuntimeBreakpoint } from "@webstudio-is/sdk/runtime";
import { getBreakpointMediaQuery } from "./breakpoints";
import { buildStylesBeforeAnimateCss } from "../animate-children";
describe("calcOffsets", () => {
  test("returns empty array for empty input", () => {
    expect(calcOffsets([])).toEqual([]);
  });

  test("returns 1 for a single keyframe with undefined offset", () => {
    const keyframes = [{ offset: undefined }];
    expect(calcOffsets(keyframes)).toEqual([1]);
  });

  test("handles array with all offsets defined", () => {
    const keyframes = [{ offset: 0 }, { offset: 0.5 }, { offset: 1 }];
    expect(calcOffsets(keyframes)).toEqual([0, 0.5, 1]);
  });

  test("adds implicit start and end offsets", () => {
    const keyframes = [
      { offset: undefined },
      { offset: 0.5 },
      { offset: undefined },
    ];
    expect(calcOffsets(keyframes)).toEqual([0, 0.5, 1]);
  });

  test("interpolates missing middle offsets", () => {
    const keyframes = [{ offset: 0 }, { offset: undefined }, { offset: 1 }];
    expect(calcOffsets(keyframes)).toEqual([0, 0.5, 1]);
  });

  test("handles multiple gaps in offsets", () => {
    const keyframes = [
      { offset: 0 },
      { offset: undefined },
      { offset: undefined },
      { offset: undefined },
      { offset: 1 },
    ];
    expect(calcOffsets(keyframes)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  test("handles multiple gaps in offsets", () => {
    const keyframes = [
      { offset: 0 },
      { offset: undefined },
      { offset: undefined },
      { offset: 0.51 },
      { offset: undefined },
      { offset: 1 },
    ];

    expect(calcOffsets(keyframes)).toEqual([0, 0.17, 0.34, 0.51, 0.755, 1]);
  });

  test("handles multiple gaps in offsets", () => {
    const keyframes = [
      { offset: 0 },
      { offset: undefined },
      { offset: undefined },
      { offset: undefined },
      { offset: undefined },
      { offset: 0.5 },
      { offset: undefined },
      { offset: undefined },
      { offset: undefined },
      { offset: undefined },
      { offset: 1 },
    ];

    expect(calcOffsets(keyframes)).toEqual([
      0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1,
    ]);
  });

  test("handles gaps in between same offsets", () => {
    const keyframes = [
      { offset: 0 },
      { offset: undefined },
      { offset: 0 },
      { offset: undefined },
      { offset: 0 },
      { offset: 0.5 },
      { offset: undefined },
      { offset: undefined },
      { offset: 0.5 },
      { offset: 1 },
    ];

    expect(calcOffsets(keyframes)).toEqual([
      0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 1,
    ]);
  });
});

describe("findKeyframeStylesWithZeroOffset", () => {
  test("returns undefined for empty keyframes array", () => {
    expect(findKeyframeStylesWithZeroOffset([])).toBeUndefined();
  });

  test("returns styles from first keyframe when offset is undefined", () => {
    const keyframes = [
      { offset: undefined, styles: { opacity: "0" } },
      { offset: 1, styles: { opacity: "1" } },
    ];
    expect(findKeyframeStylesWithZeroOffset(keyframes)).toEqual({
      opacity: "0",
    });
  });

  test("returns styles from keyframe with explicit zero offset", () => {
    const keyframes = [
      { offset: 0, styles: { opacity: "0" } },
      { offset: 0, styles: { transform: "scale" } },
      { offset: 1, styles: { opacity: "1" } },
    ];
    expect(findKeyframeStylesWithZeroOffset(keyframes)).toEqual({
      opacity: "0",
      transform: "scale",
    });
  });

  test("merges styles from multiple keyframes with zero offset", () => {
    const keyframes = [
      { offset: undefined, styles: { opacity: "0" } },
      { offset: undefined, styles: { translate: "0 0" } },
      { offset: 0, styles: { transform: "scale(0)" } },
      { offset: 1, styles: { opacity: "1", transform: "scale(1)" } },
    ];
    expect(findKeyframeStylesWithZeroOffset(keyframes)).toEqual({
      opacity: "0",
      transform: "scale(0)",
      translate: "0 0",
    });
  });

  test("returns undefined when no keyframes have zero offset", () => {
    const keyframes = [
      { offset: 0.5, styles: { opacity: "0.5" } },
      { offset: 1, styles: { opacity: "1" } },
    ];
    expect(findKeyframeStylesWithZeroOffset(keyframes)).toBeUndefined();
  });
});

describe("Global Root breakpoint keyframe resolution and pre-hydration CSS", () => {
  const breakpoints: RuntimeBreakpoint[] = [
    { id: "base" },
    { id: "coarse", condition: "(pointer: coarse)" },
    { id: "tablet", maxWidth: 991 },
    { id: "mobile", maxWidth: 767 },
    { id: "desktop", minWidth: 1280 },
  ];

  test("skips missing global names inherited from Object in initial CSS", () => {
    expect(
      buildStylesBeforeAnimateCss({
        id: "missing",
        breakpoints,
        globalKeyframes: {},
        action: {
          type: "view",
          animations: ["__proto__", "constructor", "toString"].map(
            (keyframeName) => ({
              keyframeName,
              timing: { fill: "both" },
              keyframes: [],
            })
          ),
        },
      })
    ).toBe("");
  });
  test("formats width, compound width, and custom media-condition queries", () => {
    expect(getBreakpointMediaQuery({ id: "base" })).toBeUndefined();
    expect(getBreakpointMediaQuery({ id: "mobile", maxWidth: 767 })).toBe(
      "(max-width: 767px)"
    );
    expect(getBreakpointMediaQuery({ id: "desktop", minWidth: 1280 })).toBe(
      "(min-width: 1280px)"
    );
    expect(
      getBreakpointMediaQuery({ id: "mid", minWidth: 768, maxWidth: 991 })
    ).toBe("(min-width: 768px) and (max-width: 991px)");
    expect(
      getBreakpointMediaQuery({ id: "coarse", condition: "(pointer: coarse)" })
    ).toBe("(pointer: coarse)");
  });

  test("buildStylesBeforeAnimateCss composes overlapping media-condition and width breakpoints independently via per-animation @keyframes", () => {
    const css = buildStylesBeforeAnimateCss({
      id: "anim1",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "fadeIn",
            timing: { fill: "both" },
            keyframes: [],
          },
          {
            keyframeName: "slideUp",
            timing: { fill: "both" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        fadeIn: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
          [
            "coarse",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.5 },
                },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
        ],
        slideUp: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  transform: { type: "unparsed", value: "translateY(10px)" },
                },
              },
              {
                offset: 1,
                styles: {
                  transform: { type: "unparsed", value: "translateY(0)" },
                },
              },
            ],
          ],
          [
            "mobile",
            [
              {
                offset: 0,
                styles: {
                  transform: { type: "unparsed", value: "translateY(24px)" },
                },
              },
              {
                offset: 1,
                styles: {
                  transform: { type: "unparsed", value: "translateY(0)" },
                },
              },
            ],
          ],
        ],
      },
    });

    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(css).toContain(
      "animation-name: ws-scroll-animation-anim1-0, ws-scroll-animation-anim1-1;"
    );
    expect(css).toContain("@media (pointer: coarse)");
    expect(css).toContain("opacity:0.5;");
    expect(css).toContain("@media (max-width: 767px)");
    expect(css).toContain("transform:translateY(24px);");
    // Mobile rule for slideUp must only redefine ws-scroll-animation-anim1-1 so
    // coarse's ws-scroll-animation-anim1-0 (opacity:0.5) stays intact on touch mobile.
    const mobileBlock = css.slice(
      css.indexOf("@media (max-width: 767px)"),
      css.indexOf("@media (prefers-reduced-motion: no-preference)")
    );
    expect(mobileBlock).toContain("@keyframes ws-scroll-animation-anim1-1");
    expect(mobileBlock).not.toContain("ws-scroll-animation-anim1-0");
  });

  test("buildStylesBeforeAnimateCss emits only conditional @media @keyframes when no base variant exists", () => {
    const css = buildStylesBeforeAnimateCss({
      id: "anim2",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "desktopOnly",
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        desktopOnly: [
          [
            "desktop",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
        ],
      },
    });

    expect(css).toContain("@media (min-width: 1280px)");
    expect(css).toContain("@keyframes ws-scroll-animation-anim2-0");
    expect(css).toContain("animation-name: ws-scroll-animation-anim2-0;");
    // No unconditional top-level @keyframes before @media (min-width: 1280px)
    expect(css.indexOf("@media (min-width: 1280px)")).toBeLessThan(
      css.indexOf("@keyframes ws-scroll-animation-anim2-0")
    );
  });

  test("buildStylesBeforeAnimateCss uses 100% stop for reverse/alternate-reverse and paused negative delay for fractional iterationStart", () => {
    const reverseCss = buildStylesBeforeAnimateCss({
      id: "rev",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            timing: { fill: "both", direction: "reverse" },
            keyframes: [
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
        ],
      },
    });
    expect(reverseCss).toContain("opacity:1;");
    expect(reverseCss).not.toContain("opacity:0;");

    const altOddStartCss = buildStylesBeforeAnimateCss({
      id: "altOdd",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            timing: {
              fill: "both",
              direction: "alternate",
              iterationStart: 1,
            },
            keyframes: [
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
        ],
      },
    });
    expect(altOddStartCss).toContain("opacity:1;");
    expect(altOddStartCss).not.toContain("opacity:0;");

    const fractionalCss = buildStylesBeforeAnimateCss({
      id: "phase",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            timing: {
              fill: "both",
              direction: "reverse",
              iterationStart: 0.25,
              easing: "ease-in",
            },
            keyframes: [
              {
                offset: 0,
                easing: "ease-out",
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          },
        ],
      },
    });
    // reverse + iterationStart 0.25 => directed starting progress 0.75 => -0.75s of 1s
    expect(fractionalCss).toContain("0%");
    expect(fractionalCss).toContain("100%");
    expect(fractionalCss).toContain("animation-timing-function: ease-out;");
    expect(fractionalCss).toContain("animation-duration: 1s;");
    expect(fractionalCss).toContain("animation-delay: -0.75s;");
    expect(fractionalCss).toContain("animation-fill-mode: both;");
  });

  test("buildStylesBeforeAnimateCss follows breakpoints order, honors animation.enabled disablement, and skips additive composite replacement", () => {
    const orderedCss = buildStylesBeforeAnimateCss({
      id: "order",
      breakpoints: [{ id: "base" }, { id: "mobile", maxWidth: 767 }],
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "fadeIn",
            enabled: [["mobile", false]],
            timing: { fill: "both" },
            keyframes: [],
          },
          {
            timing: { fill: "both", composite: "add" },
            keyframes: [
              {
                offset: 0,
                styles: {
                  transform: { type: "unparsed", value: "translateX(20px)" },
                },
              },
              {
                offset: 1,
                styles: {
                  transform: { type: "unparsed", value: "translateX(0px)" },
                },
              },
            ],
          },
        ],
      },
      // Intentionally passed in reverse order vs breakpoints
      globalKeyframes: {
        fadeIn: [
          [
            "mobile",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.5 },
                },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
          [
            "base",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
        ],
      },
    });

    // Base rule must appear before mobile @media rule even when variants were reversed
    const baseIndex = orderedCss.indexOf("opacity:0;");
    const mobileIndex = orderedCss.indexOf("@media (max-width: 767px)");
    expect(baseIndex).toBeGreaterThan(-1);
    expect(mobileIndex).toBeGreaterThan(baseIndex);
    // Disabled on mobile => clears base opacity with empty from {} rather than emitting opacity:0.5
    expect(orderedCss).not.toContain("opacity:0.5;");
    // Additive composite animation must not emit replace-mode pre-hydration transform
    expect(orderedCss).not.toContain("translateX(20px)");
  });

  test("buildStylesBeforeAnimateCss skips additive Global Root keyframes and re-enables base variant on later enabled breakpoint", () => {
    const additiveGlobalCss = buildStylesBeforeAnimateCss({
      id: "add-global",
      breakpoints,
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "fadeIn",
            timing: { fill: "both", composite: "add" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        fadeIn: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
        ],
      },
    });
    expect(additiveGlobalCss).toBe("");

    const reEnabledCss = buildStylesBeforeAnimateCss({
      id: "re-enable",
      breakpoints: [{ id: "base" }, { id: "desktop", minWidth: 1280 }],
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "fadeIn",
            enabled: [
              ["base", false],
              ["desktop", true],
            ],
            timing: { fill: "both" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        fadeIn: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          ],
        ],
      },
    });
    expect(reEnabledCss).toContain("@media (min-width: 1280px)");
    expect(reEnabledCss).toContain("opacity:0;");
    expect(reEnabledCss.indexOf("@media (min-width: 1280px)")).toBeLessThan(
      reEnabledCss.indexOf("opacity:0;")
    );
  });

  test("buildStylesBeforeAnimateCss emits reduced-motion pre-hydration for explicit Global Root, compound, and inline alternatives while keeping unconfigured and base-disabled entries suppressed", () => {
    const rmBreakpoints: RuntimeBreakpoint[] = [
      { id: "base" },
      // Intentionally placed before width breakpoint to verify runtime ordering
      {
        id: "reduced",
        condition: "(prefers-reduced-motion: reduce)",
        reducedMotion: "unconditional",
      },
      { id: "mobile", maxWidth: 767 },
    ];

    const globalCss = buildStylesBeforeAnimateCss({
      id: "rm-global",
      breakpoints: rmBreakpoints,
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "heroReveal",
            timing: { fill: "backwards" },
            keyframes: [],
          },
          {
            // Explicit opt-out on reduce must suppress reduced-motion override
            keyframeName: "heroReveal",
            enabled: [["reduced", false]],
            timing: { fill: "backwards" },
            keyframes: [],
          },
          {
            // Unconfigured inline animation stays suppressed under reduce
            timing: { fill: "backwards" },
            keyframes: [
              {
                offset: 0,
                styles: {
                  translate: { type: "unparsed", value: "0 80px" },
                },
              },
            ],
          },
          {
            // Reduce-only inline alternative runs only under reduce
            enabled: [
              ["base", false],
              ["reduced", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.25 },
                },
              },
            ],
          },
          {
            // Base-disabled entry must not be resurrected by a shared Global Root reduce variant
            keyframeName: "heroReveal",
            enabled: [["base", false]],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        heroReveal: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  translate: { type: "unparsed", value: "0 40px" },
                },
              },
            ],
          ],
          [
            "mobile",
            [
              {
                offset: 0,
                styles: {
                  translate: { type: "unparsed", value: "0 20px" },
                },
              },
            ],
          ],
          [
            "reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0 },
                },
              },
            ],
          ],
        ],
      },
    });

    // Selector is unconditional because explicit reduced-motion entries exist
    expect(globalCss).not.toContain(
      "@media (prefers-reduced-motion: no-preference)"
    );
    // Entry 0: reduced variant emitted AFTER mobile width rule and AFTER reduce reset barrier
    const mobileIdx = globalCss.indexOf("@media (max-width: 767px)");
    const reducedFadeIdx = globalCss.indexOf("opacity:0;");
    expect(mobileIdx).toBeGreaterThan(-1);
    expect(reducedFadeIdx).toBeGreaterThan(mobileIdx);
    // Entry 1 (explicit reduced: false) gets reset barrier under reduce and no opacity:0 override
    expect(globalCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-global-1\s*\{\s*from\s*\{\s*\}\s*\}\s*\}/
    );
    expect(globalCss).not.toMatch(
      /@keyframes ws-scroll-animation-rm-global-1\s*\{\s*from\s*\{\s*opacity:0;/
    );
    // Entry 2 (unconfigured inline) gets a reduce reset barrier so translate: 0 80px is off under reduce
    expect(globalCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-global-2\s*\{\s*from\s*\{\s*\}\s*\}\s*\}/
    );
    // Entry 3 (reduce-only inline) emits only inside @media (prefers-reduced-motion: reduce)
    expect(globalCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-global-3\s*\{\s*from\s*\{\s*opacity:0\.25;/
    );
    expect(
      globalCss.indexOf("ws-scroll-animation-rm-global-3")
    ).toBeGreaterThan(
      globalCss.indexOf("@media (prefers-reduced-motion: reduce)")
    );
    // Entry 4 (base: false, no reduced: true) emits no rules at all
    expect(globalCss).not.toContain("ws-scroll-animation-rm-global-4");

    // Nested & compound reduced-motion cases:
    // 1. Compound-only variant runs under compound query and hits reduce reset barrier elsewhere
    // 2. base: false + reduced: true preserves nested mobile-reduced variant
    // 3. reduced: false + desktop-reduced: true inherits pure reduced variant instead of base
    // 4. Sibling compound breakpoints without pure reduced do not leak across each other
    const compoundBreakpoints: RuntimeBreakpoint[] = [
      { id: "base" },
      {
        id: "mobile-reduced",
        condition: "(max-width: 767px) and (prefers-reduced-motion: reduce)",
        reducedMotion: "conditional",
      },
      {
        id: "reduced",
        condition: "(prefers-reduced-motion: reduce)",
        reducedMotion: "unconditional",
      },
      {
        id: "desktop-reduced",
        condition: "(min-width: 1280px) and (prefers-reduced-motion: reduce)",
        reducedMotion: "conditional",
      },
    ];
    const compoundCss = buildStylesBeforeAnimateCss({
      id: "rm-compound",
      breakpoints: compoundBreakpoints,
      action: {
        type: "view",
        animations: [
          // 0: compound-only variant on desktop-reduced
          {
            keyframeName: "desktopOnlyRm",
            timing: { fill: "backwards" },
            keyframes: [],
          },
          // 1: base: false + reduced: true must still emit mobile-reduced variant
          {
            keyframeName: "nestedRm",
            enabled: [
              ["base", false],
              ["reduced", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
          // 2: reduced: false + desktop-reduced: true must inherit pure reduced variant (not base)
          {
            keyframeName: "inheritedPureRm",
            enabled: [
              ["reduced", false],
              ["desktop-reduced", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
          // 3: sibling compound breakpoints without pure reduced fall back to base on desktop-reduced
          {
            keyframeName: "siblingCompoundRm",
            enabled: [
              ["base", false],
              ["mobile-reduced", true],
              ["desktop-reduced", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        desktopOnlyRm: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { translate: { type: "unparsed", value: "0 40px" } },
              },
            ],
          ],
          [
            "desktop-reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.4 },
                },
              },
            ],
          ],
        ],
        nestedRm: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { translate: { type: "unparsed", value: "0 40px" } },
              },
            ],
          ],
          [
            "reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.2 },
                },
              },
            ],
          ],
          [
            "mobile-reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.6 },
                },
              },
            ],
          ],
        ],
        inheritedPureRm: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { translate: { type: "unparsed", value: "0 90px" } },
              },
            ],
          ],
          [
            "reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.3 },
                },
              },
            ],
          ],
        ],
        siblingCompoundRm: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.1 },
                },
              },
            ],
          ],
          [
            "mobile-reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.7 },
                },
              },
            ],
          ],
        ],
      },
    });

    // Entry 0: reset barrier precedes compound desktop-reduced rule
    const entry0BarrierIdx = compoundCss.indexOf(
      "ws-scroll-animation-rm-compound-0 {\n      from {\n        \n      }"
    );
    const entry0CompoundIdx = compoundCss.indexOf("opacity:0.4;");
    expect(entry0BarrierIdx).toBeGreaterThan(-1);
    expect(entry0CompoundIdx).toBeGreaterThan(entry0BarrierIdx);
    // Entry 1: pure reduced (0.2) emitted before mobile-reduced (0.6)
    const entry1PureIdx = compoundCss.indexOf("opacity:0.2;");
    const entry1MobileIdx = compoundCss.indexOf("opacity:0.6;");
    expect(entry1PureIdx).toBeGreaterThan(-1);
    expect(entry1MobileIdx).toBeGreaterThan(entry1PureIdx);
    // Entry 2: desktop-reduced inherits pure reduced opacity:0.3 instead of base translate:0 90px
    expect(compoundCss).toMatch(
      /@media \(min-width: 1280px\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-compound-2\s*\{\s*from\s*\{\s*opacity:0\.3;/
    );
    expect(compoundCss).not.toMatch(
      /@media \(min-width: 1280px\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-compound-2\s*\{\s*from\s*\{\s*translate:0 90px;/
    );
    // Entry 3: desktop-reduced falls back to base opacity:0.1 (does not inherit mobile-reduced 0.7)
    expect(compoundCss).toMatch(
      /@media \(min-width: 1280px\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-rm-compound-3\s*\{\s*from\s*\{\s*opacity:0\.1;/
    );

    // Without any reduced-motion alternatives, stays gated behind no-preference
    const suppressedCss = buildStylesBeforeAnimateCss({
      id: "rm-suppressed",
      breakpoints: rmBreakpoints,
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "heroReveal",
            enabled: [["reduced", false]],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        heroReveal: [
          [
            "base",
            [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
            ],
          ],
          [
            "reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.5 },
                },
              },
            ],
          ],
        ],
      },
    });
    expect(suppressedCss).toContain(
      "@media (prefers-reduced-motion: no-preference)"
    );
    expect(suppressedCss).not.toContain("opacity:0.5;");
  });

  test("buildStylesBeforeAnimateCss gates disabled non-reduced breakpoints, avoids leaking sibling condition variants, inherits compound reduced variants, and supports inline reduced entries without a base breakpoint", () => {
    // 1. Disabled tablet (base: false, mobile: true) must NOT emit tablet variant directly;
    //    disabled tablet (tablet: false) must NOT let mobile variant bypass emptyRule.
    const widthCascadeCss = buildStylesBeforeAnimateCss({
      id: "gated-width",
      breakpoints: [
        { id: "base" },
        { id: "tablet", maxWidth: 991 },
        { id: "mobile", maxWidth: 767 },
      ],
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "reveal",
            enabled: [
              ["base", false],
              ["mobile", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
          {
            keyframeName: "mobileVariant",
            enabled: [["tablet", false]],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        reveal: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.1 },
                },
              },
            ],
          ],
          [
            "tablet",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.2 },
                },
              },
            ],
          ],
        ],
        mobileVariant: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.3 },
                },
              },
            ],
          ],
          [
            "mobile",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.4 },
                },
              },
            ],
          ],
        ],
      },
    });
    // Entry 0: tablet's 0.2 rule must appear only nested inside @media (max-width: 767px), never standalone under @media (max-width: 991px)
    const entry0Section = widthCascadeCss.slice(
      0,
      widthCascadeCss.indexOf("ws-scroll-animation-gated-width-1")
    );
    expect(entry0Section.match(/@media \(max-width: 991px\)/g)).toHaveLength(1);
    expect(entry0Section).toMatch(
      /@media \(max-width: 767px\)\s*\{\s*@media \(max-width: 991px\)\s*\{\s*@keyframes ws-scroll-animation-gated-width-0\s*\{\s*from\s*\{\s*opacity:0\.2;/
    );
    // Entry 1: mobile's 0.4 rule must be overridden by nested @media (max-width: 991px) emptyRule
    const mobileStartIdx = widthCascadeCss.indexOf("opacity:0.4;");
    const mobileDisableIdx = widthCascadeCss.indexOf(
      "@media (max-width: 991px)",
      mobileStartIdx
    );
    expect(mobileStartIdx).toBeGreaterThan(-1);
    expect(mobileDisableIdx).toBeGreaterThan(mobileStartIdx);

    // 2. Sibling condition variant (dark) must NOT leak into light-mode mobile when base: false, mobile: true
    const siblingConditionCss = buildStylesBeforeAnimateCss({
      id: "sibling-cond",
      breakpoints: [
        { id: "base" },
        { id: "dark", condition: "(prefers-color-scheme: dark)" },
        { id: "mobile", maxWidth: 767 },
      ],
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "themed",
            enabled: [
              ["base", false],
              ["mobile", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        themed: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.1 },
                },
              },
            ],
          ],
          [
            "dark",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.9 },
                },
              },
            ],
          ],
        ],
      },
    });
    // Base (0.1) is emitted for mobile; dark (0.9) is ONLY emitted nested inside dark + mobile
    expect(siblingConditionCss).toMatch(
      /@media \(max-width: 767px\)\s*\{\s*@keyframes ws-scroll-animation-sibling-cond-0\s*\{\s*from\s*\{\s*opacity:0\.1;/
    );
    expect(siblingConditionCss).not.toMatch(
      /@media \(max-width: 767px\)\s*\{\s*@keyframes ws-scroll-animation-sibling-cond-0\s*\{\s*from\s*\{\s*opacity:0\.9;/
    );
    expect(siblingConditionCss).toMatch(
      /@media \(max-width: 767px\)\s*\{\s*@media \(prefers-color-scheme: dark\)\s*\{\s*@keyframes ws-scroll-animation-sibling-cond-0\s*\{\s*from\s*\{\s*opacity:0\.9;/
    );

    // 3. Compound reduced-motion enable (dark-reduced: true) + later matching compound variant (mobile-reduced)
    const compoundEnableCss = buildStylesBeforeAnimateCss({
      id: "compound-enable",
      breakpoints: [
        { id: "base" },
        {
          id: "dark-reduced",
          condition:
            "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
          reducedMotion: "conditional",
        },
        {
          id: "mobile-reduced",
          condition: "(max-width: 767px) and (prefers-reduced-motion: reduce)",
          reducedMotion: "conditional",
        },
      ],
      action: {
        type: "view",
        animations: [
          {
            keyframeName: "hero",
            enabled: [
              ["base", false],
              ["dark-reduced", true],
            ],
            timing: { fill: "backwards" },
            keyframes: [],
          },
        ],
      },
      globalKeyframes: {
        hero: [
          [
            "base",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.1 },
                },
              },
            ],
          ],
          [
            "mobile-reduced",
            [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.6 },
                },
              },
            ],
          ],
        ],
      },
    });
    expect(compoundEnableCss).toMatch(
      /@media \(max-width: 767px\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@media \(prefers-color-scheme: dark\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-compound-enable-0\s*\{\s*from\s*\{\s*opacity:0\.6;/
    );

    // 4. Inline animation with enabled: [["reduced", true]] works even when breakpoints has no base entry
    const noBaseInlineCss = buildStylesBeforeAnimateCss({
      id: "no-base-rm",
      breakpoints: [
        {
          id: "reduced",
          condition: "(prefers-reduced-motion: reduce)",
          reducedMotion: "unconditional",
        },
      ],
      action: {
        type: "view",
        animations: [
          {
            enabled: [["reduced", true]],
            timing: { fill: "backwards" },
            keyframes: [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.25 },
                },
              },
            ],
          },
        ],
      },
    });
    expect(noBaseInlineCss).not.toContain(
      "@media (prefers-reduced-motion: no-preference)"
    );
    expect(noBaseInlineCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-no-base-rm-0\s*\{\s*from\s*\{\s*opacity:0\.25;/
    );

    // 5. Inherited unconditional reduced-motion enable must still respect a prior conditional reduced-motion disable
    const cond1Query =
      "(max-width: 767px) and (prefers-reduced-motion: reduce)";
    const cond2Query = "(pointer: coarse) and (prefers-reduced-motion: reduce)";
    const inheritedReducedDisableBreakpoints: RuntimeBreakpoint[] = [
      { id: "base" },
      {
        id: "reduced",
        condition: "(prefers-reduced-motion: reduce)",
        reducedMotion: "unconditional",
      },
      { id: "cond1", condition: cond1Query, reducedMotion: "conditional" },
      { id: "cond2", condition: cond2Query, reducedMotion: "conditional" },
    ];
    const inheritedReducedDisableGlobalKeyframes: GlobalKeyframesMap = {
      hero: [
        [
          "base",
          [
            {
              offset: 0,
              styles: {
                opacity: { type: "unit", unit: "number", value: 0.1 },
              },
            },
          ],
        ],
        [
          "cond2",
          [
            {
              offset: 0,
              styles: {
                opacity: { type: "unit", unit: "number", value: 0.65 },
              },
            },
          ],
        ],
      ],
    };
    const inheritedReducedDisableAnimation = {
      keyframeName: "hero",
      enabled: [
        ["reduced", true],
        ["cond1", false],
      ] as [string, boolean][],
      timing: { fill: "backwards" as const },
      keyframes: [] as AnimationKeyframe[],
    };
    const inheritedReducedDisableCss = buildStylesBeforeAnimateCss({
      id: "inherited-rm-disable",
      breakpoints: inheritedReducedDisableBreakpoints,
      action: {
        type: "view",
        animations: [inheritedReducedDisableAnimation],
      },
      globalKeyframes: inheritedReducedDisableGlobalKeyframes,
    });
    const cond2OpacityIdx = inheritedReducedDisableCss.indexOf("opacity:0.65;");
    expect(cond2OpacityIdx).toBeGreaterThan(-1);
    const cond2GatedDisableMatch = inheritedReducedDisableCss
      .slice(cond2OpacityIdx)
      .match(
        /@media \(pointer: coarse\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@media \(max-width: 767px\) and \(prefers-reduced-motion: reduce\)\s*\{\s*@keyframes ws-scroll-animation-inherited-rm-disable-0\s*\{\s*from\s*\{\s*\}\s*\}\s*\}\s*\}/
      );
    expect(cond2GatedDisableMatch).not.toBeNull();

    // Runtime matcher agrees: disabled when both cond1 & cond2 match, enabled with cond2 stops when only cond2 matches
    const reducedIds = new Set(["reduced", "cond1", "cond2"]);
    const bothMatched = createAnimationBreakpointMatcher({
      matchingBreakpointIds: ["base", "reduced", "cond1", "cond2"],
      reducedMotionBreakpointIds: reducedIds,
      prefersReducedMotion: true,
    });
    expect(
      bothMatched.resolveKeyframes(
        inheritedReducedDisableAnimation,
        inheritedReducedDisableGlobalKeyframes
      )
    ).toBeUndefined();
    const onlyCond2Matched = createAnimationBreakpointMatcher({
      matchingBreakpointIds: ["base", "reduced", "cond2"],
      reducedMotionBreakpointIds: reducedIds,
      prefersReducedMotion: true,
    });
    expect(
      onlyCond2Matched.resolveKeyframes(
        inheritedReducedDisableAnimation,
        inheritedReducedDisableGlobalKeyframes
      )
    ).toEqual(inheritedReducedDisableGlobalKeyframes.hero[1][1]);
  });

  test("buildStylesBeforeAnimateCss replays matching compound reduced-motion variants on later re-enable without clobbering them", () => {
    const darkRm =
      "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)";
    const mobileRm = "(max-width: 767px) and (prefers-reduced-motion: reduce)";
    const coarseRm = "(pointer: coarse) and (prefers-reduced-motion: reduce)";
    const breakpoints: RuntimeBreakpoint[] = [
      { id: "base" },
      { id: "tablet", maxWidth: 991 },
      {
        id: "reduced",
        condition: "(prefers-reduced-motion: reduce)",
        reducedMotion: "unconditional",
      },
      { id: "dark-rm", condition: darkRm, reducedMotion: "conditional" },
      { id: "mobile-rm", condition: mobileRm, reducedMotion: "conditional" },
      { id: "coarse-rm", condition: coarseRm, reducedMotion: "conditional" },
    ];
    const reducedIds = new Set([
      "reduced",
      "dark-rm",
      "mobile-rm",
      "coarse-rm",
    ]);
    const stop = (opacity: number): AnimationKeyframe[] => [
      {
        offset: 0,
        styles: { opacity: { type: "unit", unit: "number", value: opacity } },
      },
    ];
    const resolveWaapi = (
      matching: string[],
      enabled: [string, boolean][],
      globalKeyframes: GlobalKeyframesMap
    ) =>
      createAnimationBreakpointMatcher({
        matchingBreakpointIds: matching,
        reducedMotionBreakpointIds: reducedIds,
        prefersReducedMotion: true,
      }).resolveKeyframes(
        { keyframeName: "hero", enabled, keyframes: [] },
        globalKeyframes
      );
    const renderCss = (
      id: string,
      enabled: [string, boolean][],
      globalKeyframes: GlobalKeyframesMap
    ) =>
      buildStylesBeforeAnimateCss({
        id,
        breakpoints,
        action: {
          type: "view",
          animations: [
            {
              keyframeName: "hero",
              enabled,
              timing: { fill: "backwards" },
              keyframes: [],
            },
          ],
        },
        globalKeyframes,
      });

    // 1 & 2: Re-enabling on mobile-rm/coarse-rm replays fallback (reduced 0.5 or base 0.1) followed by nested dark-rm (0.6)
    for (const { id, bpId, query, hero, fallbackOpacity } of [
      {
        id: "rm-over-reduced",
        bpId: "mobile-rm",
        query: mobileRm,
        hero: [
          ["base", stop(0.1)],
          ["reduced", stop(0.5)],
          ["dark-rm", stop(0.6)],
        ] as [string, AnimationKeyframe[]][],
        fallbackOpacity: "0.5",
      },
      {
        id: "rm-no-uncond",
        bpId: "coarse-rm",
        query: coarseRm,
        hero: [
          ["base", stop(0.1)],
          ["dark-rm", stop(0.6)],
        ] as [string, AnimationKeyframe[]][],
        fallbackOpacity: "0.1",
      },
    ]) {
      const enabled: [string, boolean][] = [[bpId, true]];
      const globalKeyframes: GlobalKeyframesMap = { hero };
      const css = renderCss(id, enabled, globalKeyframes);
      const replayIdx = css.indexOf(`@media ${query}`);
      expect(replayIdx).toBeGreaterThan(-1);
      const replay = css.slice(replayIdx);
      expect(replay).toContain(`opacity:${fallbackOpacity};`);
      expect(replay).toMatch(
        new RegExp(
          `@media ${query.replace(/[()]/g, "\\$&")}\\s*\\{\\s*@media ${darkRm.replace(/[()]/g, "\\$&")}\\s*\\{\\s*@keyframes ws-scroll-animation-${id}-0\\s*\\{\\s*from\\s*\\{\\s*opacity:0\\.6;`
        )
      );
      expect(replay.indexOf("opacity:0.6;")).toBeGreaterThan(
        replay.indexOf(`opacity:${fallbackOpacity};`)
      );
      expect(
        resolveWaapi(
          ["base", "reduced", "dark-rm", bpId],
          enabled,
          globalKeyframes
        )
      ).toEqual(hero.at(-1)![1]);
    }

    // 3: Gated (tablet: false) or disabled (dark-rm: false) compound dark-rm (0.6) is replayed when coarse-rm: true re-enables
    const darkOnly: GlobalKeyframesMap = { hero: [["dark-rm", stop(0.6)]] };
    for (const [id, enabled] of [
      [
        "rm-gated-reenable",
        [
          ["tablet", false],
          ["coarse-rm", true],
        ],
      ],
      [
        "rm-disabled-reenable",
        [
          ["dark-rm", false],
          ["coarse-rm", true],
        ],
      ],
    ] as [string, [string, boolean][]][]) {
      const css = renderCss(id, enabled, darkOnly);
      expect(css).toMatch(
        new RegExp(
          `@media ${coarseRm.replace(/[()]/g, "\\$&")}\\s*\\{\\s*@media ${darkRm.replace(/[()]/g, "\\$&")}\\s*\\{\\s*@keyframes ws-scroll-animation-${id}-0\\s*\\{\\s*from\\s*\\{\\s*opacity:0\\.6;`
        )
      );
      expect(
        resolveWaapi(
          ["base", "tablet", "reduced", "dark-rm"],
          enabled,
          darkOnly
        )
      ).toBeUndefined();
      expect(
        resolveWaapi(
          ["base", "tablet", "reduced", "dark-rm", "coarse-rm"],
          enabled,
          darkOnly
        )
      ).toEqual(darkOnly.hero[0][1]);
    }
  });
});
