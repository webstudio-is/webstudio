type Modifiers = Pick<KeyboardEvent, "altKey" | "shiftKey">;

export const getNumericInputMultiplier = ({ altKey, shiftKey }: Modifiers) =>
  shiftKey ? 10 : altKey ? 0.1 : 1;

export const handleNumericInputArrowKeys = (
  value: number,
  event: Modifiers & { key: string },
  step = getNumericInputMultiplier(event)
) => {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
    return value;
  }
  return Number((value + (event.key === "ArrowUp" ? step : -step)).toFixed(6));
};
