import { calcKeyframeOffsets } from "@webstudio-is/css-engine/runtime";

export const getInitialAnimationProgress = (
  direction:
    | "normal"
    | "reverse"
    | "alternate"
    | "alternate-reverse" = "normal",
  iterationStart = 0
): number => {
  const safeStart =
    Number.isFinite(iterationStart) && iterationStart >= 0 ? iterationStart : 0;
  const iteration = Math.floor(safeStart);
  const iterationProgress = safeStart - iteration;
  const isReversed =
    direction === "reverse" ||
    (direction === "alternate" && iteration % 2 === 1) ||
    (direction === "alternate-reverse" && iteration % 2 === 0);
  return isReversed ? 1 - iterationProgress : iterationProgress;
};

export const findKeyframeStylesAtOffset = <T>(
  keyframes: {
    offset?: number | undefined;
    styles: Record<string, T | undefined>;
  }[],
  targetOffset: number
): Record<string, T | undefined> | undefined => {
  const offsets = calcKeyframeOffsets(keyframes);

  if (offsets.length === 0) {
    return;
  }

  let matchedStyles: Record<string, T | undefined> = {};

  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] === targetOffset) {
      const keyframe = keyframes[i];
      matchedStyles = { ...matchedStyles, ...keyframe.styles };
    }
  }

  if (Object.keys(matchedStyles).length === 0) {
    return;
  }

  return matchedStyles;
};

export const findKeyframeStylesWithZeroOffset = <T>(
  keyframes: {
    offset?: number | undefined;
    styles: Record<string, T | undefined>;
  }[]
): Record<string, T | undefined> | undefined =>
  findKeyframeStylesAtOffset(keyframes, 0);
