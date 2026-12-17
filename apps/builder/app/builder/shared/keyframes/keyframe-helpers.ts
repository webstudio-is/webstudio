export const invalidKeyframeNameError =
  "Use a CSS identifier, such as `fade-in`. Spaces and reserved names such as `none`, `default`, and `inherit` aren’t allowed.";

// [0, undefined, undefined, 0.5, undefined, 1]
export const findInsertionIndex = (
  keyframes: { offset?: number | undefined }[],
  currentIndex: number
) => {
  const offset = keyframes[currentIndex].offset;
  if (offset === undefined) {
    return currentIndex;
  }

  // There are 2 ways to approach this. Using calcKeyframeOffsets to find the index would be technically more correct,
  // as it would place the keyframe in the right position. However, visually placing something between "auto" keyframes
  // is not very intuitive. Let's try the "visually correct" way first.

  // Check ordering
  const minLastIndex = keyframes.findLastIndex(
    (keyframe, keyframeIndex) =>
      keyframeIndex !== currentIndex &&
      keyframe.offset !== undefined &&
      keyframe.offset < offset
  );

  const maxFirstIndex = keyframes.findIndex(
    (keyframe, keyframeIndex) =>
      keyframeIndex !== currentIndex &&
      keyframe.offset !== undefined &&
      keyframe.offset > offset
  );

  if (currentIndex < minLastIndex) {
    // [0, 0.5, 0.6, 1], currentIndex = 1, offset = 0.8
    return minLastIndex;
  }

  if (currentIndex > maxFirstIndex && maxFirstIndex !== -1) {
    // [0, 0.5, 0.6, 1], currentIndex = 2, offset = 0.4
    return maxFirstIndex;
  }

  // Do nothing if the current index is already in the right place
  return currentIndex;
};

export const moveItem = <T>(
  keyframes: T[],
  currentIndex: number,
  newIndex: number
): T[] => {
  const newKeyframes = [...keyframes];
  const [keyframe] = newKeyframes.splice(currentIndex, 1);
  newKeyframes.splice(newIndex, 0, keyframe);
  return newKeyframes;
};
