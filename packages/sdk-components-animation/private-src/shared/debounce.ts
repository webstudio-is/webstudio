export const createDebounce = () => {
  let frameId: number;

  const debounce = (callback: () => void) => {
    cancelAnimationFrame(frameId);

    frameId = requestAnimationFrame(() => {
      callback();
    });
  };

  const cancel = () => {
    cancelAnimationFrame(frameId);
  };

  return [debounce, cancel] as const;
};
