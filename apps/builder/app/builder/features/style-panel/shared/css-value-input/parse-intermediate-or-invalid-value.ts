import { kebabCase } from "change-case";
import type {
  StyleValue,
  InvalidValue,
  Unit,
  CssProperty,
} from "@webstudio-is/css-engine";
import {
  units,
  parseCssValue,
  cssTryParseValue,
  propertiesData,
} from "@webstudio-is/css-data";
import type { IntermediateStyleValue } from "./css-value-input";
import { evaluateMath } from "./evaluate-math";

const unitsList = Object.values(units).flat();

const isAsciiLetter = (code: number) =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

const isAsciiAlphanumeric = (code: number) =>
  isAsciiLetter(code) || (code >= 48 && code <= 57);

const canNormalizeKeywordInput = (value: string): boolean => {
  if (
    value.length === 0 ||
    isAsciiLetter(value.charCodeAt(0)) === false ||
    isAsciiAlphanumeric(value.charCodeAt(value.length - 1)) === false
  ) {
    return false;
  }
  let previousWasSeparator = false;
  for (let index = 1; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (isAsciiAlphanumeric(code)) {
      previousWasSeparator = false;
      continue;
    }
    if (code === 32 || code === 45) {
      if (
        (code === 45 && previousWasSeparator) ||
        (code === 32 && value.charCodeAt(index - 1) === 45)
      ) {
        return false;
      }
      previousWasSeparator = true;
      continue;
    }
    return false;
  }
  return true;
};

const getDefaultUnit = (property: CssProperty): Unit => {
  const unitGroups = propertiesData[property]?.unitGroups ?? [];

  for (const unitGroup of unitGroups) {
    if (unitGroup === "number") {
      continue;
    }

    if (unitGroup === "length") {
      return "px";
    }

    return units[unitGroup][0]!;
  }

  if (unitGroups.includes("number" as never)) {
    return "number";
  }

  return "px";
};

export const parseIntermediateOrInvalidValue = (
  property: CssProperty,
  styleValue: IntermediateStyleValue | InvalidValue,
  defaultUnit: Unit = getDefaultUnit(property),
  originalValue?: string
): StyleValue => {
  let value = styleValue.value.trim();
  if (value.endsWith(";")) {
    value = value.slice(0, -1);
  }

  // Round values for properties that require integers when unit is "number"
  if ("unit" in styleValue && styleValue.unit === "number") {
    const numericValue = Number(value);
    if (!Number.isNaN(numericValue) && !Number.isInteger(numericValue)) {
      // Only round if the decimal value is not valid for this property
      // (e.g. z-index requires integers, but line-height accepts decimals)
      const decimalTest = parseCssValue(property, value);
      if (decimalTest.type === "invalid") {
        value = String(Math.round(numericValue));
      }
    }
  }

  // When user enters a number, we don't know if its a valid unit value,
  // so we are going to parse it with a unit and if its not invalid - we take it.
  const ast = cssTryParseValue(value);

  if (ast === undefined) {
    return {
      type: "invalid",
      value: originalValue ?? value,
    };
  }

  const node =
    "children" in ast && ast.children?.size === 1
      ? ast.children.first
      : undefined;

  if (node?.type === "Number") {
    const unit = "unit" in styleValue ? styleValue.unit : undefined;

    // Use number as a fallback for custom properties
    const fallbackUnitAsString = property.startsWith("--")
      ? ""
      : defaultUnit === "number"
        ? ""
        : defaultUnit;

    const testUnit = unit === "number" ? "" : (unit ?? fallbackUnitAsString);

    const styleInput = parseCssValue(property, `${value}${testUnit}`);

    if (styleInput.type !== "invalid") {
      return styleInput;
    }
  }

  // Probably value is already valid, use it
  let styleInput = parseCssValue(property, value);

  if (styleInput.type !== "invalid") {
    return styleInput;
  }

  if (property.startsWith("--")) {
    return {
      type: "invalid",
      value: originalValue ?? value,
    };
  }

  if ("unit" in styleValue && styleValue.unit === "number") {
    // when unit is number some properties supports only integer
    // for example z-index
    styleInput = parseCssValue(property, value);
    if (styleInput.type !== "invalid") {
      return styleInput;
    }

    // Most css props supports 0 as unitless value, but not other numbers.
    // Its possible that we had { value: 0, unit: "number" } and value has changed
    // Lets try to parse it as px value
    styleInput = parseCssValue(property, `${value}px`);

    if (styleInput.type !== "invalid") {
      return styleInput;
    }
  }

  // Probably in kebab-case value will be valid (only for plain letter-led words,
  // spaces, and hyphens so malformed CSS punctuation is not stripped into keywords).
  if (canNormalizeKeywordInput(value)) {
    styleInput = parseCssValue(property, kebabCase(value));

    if (styleInput.type !== "invalid") {
      return styleInput;
    }
  }

  // Try evaluate something like 10px + 4 or 13 + 4em
  // Try to extract/remove anything similar to unit value
  const unitRegex = new RegExp(`(?:${unitsList.join("|")})`, "g");
  let matchedUnit = value.match(unitRegex)?.[0];

  let unitlessValue = value.replace(unitRegex, "");

  // If value ends with "-" it is probably a unitless value i.e. unit = number
  if (unitlessValue.endsWith("-")) {
    unitlessValue = unitlessValue.slice(0, -1).trim();
    // If we have matched unit, use it, otherwise try unitless value
    matchedUnit = matchedUnit === undefined ? "" : matchedUnit;
  }

  // Try to evaluate math expression if possible
  const mathResult = evaluateMath(unitlessValue);

  if (mathResult != null) {
    const unit =
      matchedUnit ?? ("unit" in styleValue ? (styleValue.unit ?? "px") : "px");
    styleInput = parseCssValue(property, `${String(mathResult)}${unit}`);

    if (styleInput.type !== "invalid") {
      return styleInput;
    }

    // If math expression is valid, use it as a value
    styleInput = parseCssValue(property, String(mathResult));

    if (styleInput.type !== "invalid") {
      return styleInput;
    }
  }

  // Last chance probably it's a color without #
  styleInput = parseCssValue(property, `#${value}`);

  if (styleInput.type !== "invalid") {
    return styleInput;
  }

  // Users often mistype comma instead of dot and we want to be tolerant to that.
  // We need to try replace comma with dot and then try all parsing options again.
  if (value.includes(",")) {
    return parseIntermediateOrInvalidValue(
      property,
      {
        ...styleValue,
        value: value.replace(/,/g, "."),
      },
      defaultUnit,
      originalValue ?? value
    );
  }

  // If we are here it means that value can be Valid but our parseCssValue can't handle it
  // or value is invalid
  return {
    type: "invalid",
    value: originalValue ?? value,
  };
};
