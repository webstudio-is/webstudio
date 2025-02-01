import type {
  RangeUnit,
  RangeUnitValue,
} from "../../src/shared/animation-types";
import { isPolyfillRequired } from "./scroll-polyfill";

export const escapeCssSpecifier = (name: string) => {
  return name.replace(/[^a-zA-Z0-9-_]/g, "_");
};

type ConversionContext = {
  /** Root font size in pixels (default: 16) */
  rootFontSize?: number;
  /** Element font size in pixels (for em-based units) */
  elementFontSize?: number;
  /** Viewport width in pixels (default: window.innerWidth if available) */
  viewportWidth?: number;
  /** Viewport height in pixels (default: window.innerHeight if available) */
  viewportHeight?: number;
};

const convertToPx = (
  style: { value: number; unit: Exclude<RangeUnit, "px" | "%"> },
  context: ConversionContext = {}
): number => {
  const { value, unit } = style;

  const {
    rootFontSize = typeof window !== "undefined"
      ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16,
    elementFontSize = rootFontSize,
    viewportWidth = typeof window !== "undefined" ? window.innerWidth : 0,
    viewportHeight = typeof window !== "undefined" ? window.innerHeight : 0,
  } = context;

  switch (unit) {
    // Absolute units
    case "cm":
      return value * 37.8;
    case "mm":
      return value * 3.78;
    case "q":
      return value * 0.945;
    case "in":
      return value * 96;
    case "pt":
      return value * (96 / 72);
    case "pc":
      return value * 16;

    // Root-relative units
    case "rem":
      return value * rootFontSize;
    case "rex": // Approximated as 0.5 root em (x-height)
    case "rcap": // Approximated as 0.7 root em (cap height)
    case "rch": // Approximated as 0.5 root em (character width)
    case "rlh": {
      // Approximated as 1.2 root em (line height)
      const rootRelativeFactors: Record<string, number> = {
        rex: 0.5,
        rcap: 0.7,
        rch: 0.5,
        rlh: 1.2,
      };
      return value * rootFontSize * rootRelativeFactors[unit];
    }

    // Element-relative units
    case "em":
      return value * elementFontSize;
    case "ex":
      return value * elementFontSize * 0.5; // x-height approximation
    case "cap":
      return value * elementFontSize * 0.7; // cap height approximation
    case "ch":
      return value * elementFontSize * 0.5; // character width approximation
    case "lh":
      return value * elementFontSize * 1.2; // line height approximation

    // Viewport units
    case "vw":
    case "svw":
    case "lvw":
    case "dvw":
      return (value * viewportWidth) / 100;
    case "vh":
    case "svh":
    case "lvh":
    case "dvh":
      return (value * viewportHeight) / 100;
    case "vi":
    case "svi":
    case "lvi":
    case "dvi":
      return (value * viewportWidth) / 100; // Assuming horizontal writing mode
    case "vb":
    case "svb":
    case "lvb":
    case "dvb":
      return (value * viewportHeight) / 100; // Assuming horizontal writing mode
    case "vmin":
    case "svmin":
    case "lvmin":
    case "dvmin":
      return (value * Math.min(viewportWidth, viewportHeight)) / 100;
    case "vmax":
    case "svmax":
    case "lvmax":
    case "dvmax":
      return (value * Math.max(viewportWidth, viewportHeight)) / 100;

    default:
      unit satisfies never;
      throw new Error(`Unsupported unit: ${unit}`);
  }
};

export const convertToSupportedRangeUnit = (
  rangeValue: RangeUnitValue,
  context: ConversionContext = {}
): RangeUnitValue => {
  if (!isPolyfillRequired) {
    return rangeValue;
  }

  const { unit, value } = rangeValue;

  // Polyfill works well with % and px units do not convert
  if (unit === "px" || unit === "%") {
    return rangeValue;
  }

  const pxValue = convertToPx({ unit, value }, context);
  return { type: "unit", value: pxValue, unit: "px" };
};
