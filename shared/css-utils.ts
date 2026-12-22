import { isValidKeyframesName } from "@webstudio-is/css-engine/runtime";
import type { RangeUnit, RangeUnitValue } from "@webstudio-is/sdk";
import { isPolyfillRequired } from "./scroll-polyfill";

const RANGE_UNITS = [
  "%",
  "px",
  "cm",
  "mm",
  "q",
  "in",
  "pt",
  "pc",
  "em",
  "rem",
  "ex",
  "rex",
  "cap",
  "rcap",
  "ch",
  "rch",
  "lh",
  "rlh",
  "vw",
  "svw",
  "lvw",
  "dvw",
  "vh",
  "svh",
  "lvh",
  "dvh",
  "vi",
  "svi",
  "lvi",
  "dvi",
  "vb",
  "svb",
  "lvb",
  "dvb",
  "vmin",
  "svmin",
  "lvmin",
  "dvmin",
  "vmax",
  "svmax",
  "lvmax",
  "dvmax",
] as const;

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

const isRangeUnit = (value: unknown): value is RangeUnit => {
  return RANGE_UNITS.includes(value as RangeUnit);
};

export const convertToSupportedRangeUnit = (
  rangeValue: RangeUnitValue,
  context: ConversionContext = {}
): RangeUnitValue => {
  if (!isPolyfillRequired) {
    return rangeValue;
  }

  if (rangeValue.type === "unit") {
    const { unit, value } = rangeValue;

    // Polyfill works well with % and px units do not convert
    if (unit === "px" || unit === "%") {
      return rangeValue;
    }

    const pxValue = convertToPx({ unit, value }, context);
    return { type: "unit", value: pxValue, unit: "px" };
  }

  return {
    type: "unparsed",
    value: rangeValue.value
      .toLowerCase()
      .replace(/(\d+(?:\.\d+)?)([a-z%]+)/gi, (_match, num, unit) => {
        if (!isRangeUnit(unit)) {
          return `${num}${unit}`;
        }

        const value = convertToSupportedRangeUnit(
          {
            type: "unit",
            value: parseFloat(num),
            unit,
          },
          context
        );

        if (value.type !== "unit") {
          return `${num}${unit}`;
        }

        return `${value.value}${value.unit}`;
      }),
  };
};

const isCssIdentChar = (char: string) =>
  /[a-zA-Z0-9_-]/.test(char) || char.charCodeAt(0) >= 0x80;

export const evaluateCssExpression = (
  expr: string,
  callback: (varName: string) => string | undefined
): string | undefined => {
  // Helper to parse a var() expression from a given index
  const parseVar = (
    str: string,
    start: number
  ): { content: string; end: number } | undefined => {
    let open = 0;
    let i = start + 3;
    while (i < str.length) {
      if (str[i] === "(") {
        open++;
      } else if (str[i] === ")") {
        open--;
        if (open === 0) {
          return { content: str.slice(start + 4, i), end: i };
        }
      }
      i++;
    }

    return undefined;
  };

  // Process the string recursively
  const process = (str: string): string | undefined => {
    let result = "";
    let i = 0;

    while (i < str.length) {
      const canStartFunction = i === 0 || !isCssIdentChar(str[i - 1]);
      if (canStartFunction) {
        const siblingPrefix = str.slice(i, i + 14).toLowerCase();
        if (
          siblingPrefix === "sibling-index(" ||
          siblingPrefix === "sibling-count("
        ) {
          const closeIndex = str.indexOf(")", i + 14);
          if (
            closeIndex === -1 ||
            str.slice(i + 14, closeIndex).trim() !== ""
          ) {
            return undefined;
          }
          const value = callback(`${siblingPrefix})`);
          if (value === undefined) {
            return undefined;
          }
          result += value;
          i = closeIndex + 1;
          continue;
        }

        if (str.slice(i, i + 4).toLowerCase() === "var(") {
          const parsed = parseVar(str, i);
          if (parsed === undefined) {
            return undefined;
          }
          const { content, end } = parsed;
          let commaIndex = -1;
          let nest = 0;
          for (let j = 0; j < content.length; j++) {
            const ch = content[j];
            if (ch === "(") {
              nest++;
            } else if (ch === ")") {
              nest--;
            } else if (ch === "," && nest === 0) {
              commaIndex = j;
              break;
            }
          }
          const varName = (
            commaIndex === -1 ? content : content.slice(0, commaIndex)
          ).trim();
          const fallback =
            commaIndex === -1
              ? undefined
              : content.slice(commaIndex + 1).trim();
          const isValidCustomProperty =
            varName.startsWith("--") &&
            varName.length > 2 &&
            isValidKeyframesName(varName);
          if (!isValidCustomProperty) {
            return undefined;
          }
          let value = callback(varName);
          if (value === undefined) {
            if (fallback === undefined) {
              return undefined;
            }
            value = process(fallback);
            if (value === undefined) {
              return undefined;
            }
          }
          result += value;
          i = end + 1;
          continue;
        }
      }

      result += str[i];
      i++;
    }
    return result;
  };

  return process(expr);
};

export const splitOutsideBrackets = (
  value: string,
  splitChar: string = " "
): string[] => {
  const parts: string[] = [];
  let current = "";
  let openBrackets = 0;
  const str = value.trim();

  for (let i = 0; i < str.length; i++) {
    const char = str[i];

    if (char === "(") {
      openBrackets++;
    } else if (char === ")") {
      openBrackets--;
    }

    if (char === splitChar && openBrackets === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  if (current) {
    parts.push(current.trim());
  }

  return parts.filter(Boolean);
};
