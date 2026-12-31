import { colord } from "colord";

export const parsePlayerColor = (value: unknown) => {
  if (typeof value === "string") {
    const parsed = colord(value);
    if (parsed.isValid()) {
      return parsed.toRgb();
    }
  }
};
