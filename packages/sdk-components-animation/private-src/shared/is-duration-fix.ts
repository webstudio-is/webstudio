const isDurationSet = new WeakSet<Animation>();

export const markAnimationAsDurationEvent = (animation: Animation) => {
  if (isDurationSet.has(animation)) {
    return () => {};
  }
  isDurationSet.add(animation);

  return () => {
    isDurationSet.delete(animation);
  };
};

export const isDurationEventAnimation = (animation: Animation) => {
  return isDurationSet.has(animation);
};
