const multiplier = 10000;

export const calcOffsets = (
  keyframes: { offset?: number | undefined | null }[]
): number[] => {
  if (keyframes.length === 0) {
    return [];
  }

  const offsets = keyframes.map((k) =>
    k.offset != null ? k.offset * multiplier : undefined
  );

  if (offsets.length === 1 && offsets[0] == null) {
    return [1];
  }

  if (offsets[0] == null) {
    offsets[0] = 0;
  }

  if (offsets.at(-1) == null) {
    offsets[offsets.length - 1] = 1 * multiplier;
  }

  let prev = 0;

  for (let i = 1; i < offsets.length - 1; ) {
    if (offsets[i] != null) {
      prev = i;
      i++;
      continue;
    }

    if (offsets[i] == null) {
      const next = offsets.findIndex((v, vi) => vi >= i && v != null);

      const step = (offsets[next]! - offsets[prev]!) / (next - prev);

      for (let j = prev + 1; j < next; j++) {
        offsets[j] = offsets[j - 1]! + step; // offsets[prev]! + step * (j - prev);
      }
      prev = next;

      i = next + 1;
    }
  }
  return offsets.map((v) => v! / multiplier);
};

export const findKeyframeStylesWithZeroOffset = <T>(
  keyframes: {
    offset?: number | undefined;
    styles: Record<string, T | undefined>;
  }[]
): Record<string, T | undefined> | undefined => {
  const offsets = calcOffsets(keyframes);

  if (offsets.length === 0) {
    return undefined;
  }

  let zeroOffsetStyles: Record<string, T | undefined> = {};

  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] === 0) {
      const keyframe = keyframes[i];
      zeroOffsetStyles = { ...zeroOffsetStyles, ...keyframe.styles };
    }
  }

  if (Object.keys(zeroOffsetStyles).length === 0) {
    return undefined;
  }

  return zeroOffsetStyles;
};
