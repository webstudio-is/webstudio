export const rafInterval = (callback: () => void): (() => void) => {
  let frameId: number;

  const loop = () => {
    callback();
    frameId = requestAnimationFrame(loop);
  };

  frameId = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(frameId);
  };
};
