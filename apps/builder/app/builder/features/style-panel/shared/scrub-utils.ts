import type { CssProperty, Unit } from "@webstudio-is/css-engine";

export const unitSteps = new Map<Unit, number>([
  ["rem", 1 / 16],
  ["em", 1 / 16],
  ["vw", 0.1],
  ["vh", 0.1],
  ["svw", 0.1],
  ["svh", 0.1],
  ["lvw", 0.1],
  ["lvh", 0.1],
  ["dvw", 0.1],
  ["dvh", 0.1],
  ["fr", 0.1],
  ["s", 0.01],
  ["turn", 0.01],
  ["rad", 0.01],
]);

// Probe both signs so unsupported syntax doesn't restrict the field.
// A unitless zero in a length field becomes pixels on the first step.
export const getScrubMinimum = (property: CssProperty, unit: Unit) => {
  if (property === "opacity") {
    return 0;
  }
  if (typeof CSS === "undefined") {
    return -Infinity;
  }
  const suffix =
    unit === "number" ? (CSS.supports(property, "1") ? "" : "px") : unit;
  if (
    !CSS.supports(property, "1" + suffix) ||
    CSS.supports(property, "-1" + suffix)
  ) {
    return -Infinity;
  }
  return CSS.supports(property, "0" + suffix) ? 0 : 1;
};
