import { describe, test, expect } from "vitest";
import { calcOffsets, findKeyframeStylesWithZeroOffset } from "./keyframes";
import { getBreakpointMediaQuery, type RuntimeBreakpoint } from "./breakpoints";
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
});
