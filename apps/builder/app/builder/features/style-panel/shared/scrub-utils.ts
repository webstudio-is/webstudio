import type { CssProperty, Unit } from "@webstudio-is/css-engine";

export const isSpacingProperty = (property: CssProperty) =>
  property.startsWith("margin-") || property.startsWith("padding-");

export const fineScrub = { distanceThreshold: { pixels: 2 }, pixelsPerStep: 8 };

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
