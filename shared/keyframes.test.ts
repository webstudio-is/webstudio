import { describe, test, expect } from "vitest";
import { calcOffsets, findKeyframeStylesWithZeroOffset } from "./keyframes";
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
