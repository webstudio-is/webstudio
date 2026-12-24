import type { EasingOption } from "../../src/shared/animation-options";

/** Ease-In (Quadratic):  f(t) = t^2 */
export const easeInQuad = (t: number): number => {
  return t * t;
};

/** Ease-In (Cubic): f(t) = t^3 */
export const easeInCubic = (t: number): number => {
  return t * t * t;
};

export const easeInQuart = (t: number): number => {
  return t * t * t * t;
};

/** Ease-Out (Quadratic): f(t) = 1 - (1 - t)^2 */
export const easeOutQuad = (t: number): number => {
  return 1 - (1 - t) * (1 - t);
};

/** Ease-Out (Cubic): f(t) = 1 - (1 - t)^3 */
export const easeOutCubic = (t: number): number => {
  return 1 - Math.pow(1 - t, 3);
};

export const easeOutQuart = (t: number): number => {
  return 1 - Math.pow(1 - t, 4);
};

export const easeInOutQuad = (t: number): number => {
  if (t < 0.5) {
    return 2 * t * t;
  } else {
    return 1 - 2 * (1 - t) * (1 - t);
  }
};

/** Ease-In-Out (Cubic): f(t) = 3t^2 - 2t^3 */
export const easeInOutCubic = (t: number): number => {
  return 3 * t * t - 2 * t * t * t;
};

export const easeInOutQuart = (t: number): number => {
  return t < 0.5 ? 8 * t * t * t * t : 1 - 8 * Math.pow(1 - t, 4);
};

export const linear = (t: number): number => {
  return t;
};

export const easings = {
  linear,
  easeIn: easeInQuad,
  easeInCubic,
  easeInQuart,
  easeOut: easeOutQuad,
  easeOutCubic,
  easeOutQuart,
  ease: easeInOutQuad,
  easeInOutCubic,
  easeInOutQuart,
} satisfies Record<EasingOption, (t: number) => number>;
