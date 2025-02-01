import type {
  AnimationKeyframe,
  KeyframeStyles,
} from "../../src/shared/animation-types";

export const findKeyframeStylesWithZeroOffset = (
  keyframes: AnimationKeyframe[]
): KeyframeStyles | undefined => {
  let zeroOffsetStyles: KeyframeStyles = {};

  if (keyframes.length === 0) {
    return undefined;
  }

  if (keyframes[0].offset === undefined) {
    zeroOffsetStyles = { ...zeroOffsetStyles, ...keyframes[0].styles };
  }

  for (const keyframe of keyframes) {
    if (keyframe.offset === 0) {
      zeroOffsetStyles = { ...zeroOffsetStyles, ...keyframe.styles };
    }
  }

  if (Object.keys(zeroOffsetStyles).length === 0) {
    return undefined;
  }

  return zeroOffsetStyles;
};
