import { colord } from "colord";

export const parsePlayerColor = (value: unknown) => {
  if (typeof value === "string") {
    const parsed = colord(value);
    if (parsed.isValid()) {
      return parsed.toRgb();
    }
  }
};

export const colorRange = (
  start: unknown,
  end: unknown,
  write: (r: number, g: number, b: number, a: number) => void
) => {
  const from = parsePlayerColor(start);
  const to = start === end ? from : parsePlayerColor(end);
  if (!from || !to) {
    return;
  }
  return (progress: number) => {
    const channel = (key: keyof typeof from) =>
      from[key] + (to[key] - from[key]) * progress;
    write(
      Math.round(channel("r")),
      Math.round(channel("g")),
      Math.round(channel("b")),
      channel("a")
    );
  };
};

export const numberRange = (
  start: unknown,
  end: unknown,
  write: (value: number) => void
) => {
  if (
    typeof start === "number" &&
    Number.isFinite(start) &&
    typeof end === "number" &&
    Number.isFinite(end)
  ) {
    return (progress: number) => write(start + progress * (end - start));
  }
};
