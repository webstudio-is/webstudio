import {
  cssTryParseValue,
  parseColor,
  parseConicGradient,
  parseCssValue,
  parseLinearGradient,
  parseRadialGradient,
  units,
} from "@webstudio-is/css-data";
import {
  cssWideKeywords,
  toValue,
  type CssProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { cssVariableTypes, type CssVariableType } from "@webstudio-is/sdk";

export const isStyleManagerTokenType = (
  value: unknown
): value is CssVariableType =>
  typeof value === "string" &&
  (cssVariableTypes as readonly string[]).includes(value);

const dimensionUnitSet = new Set<string>([
  ...units.length,
  ...units.percentage,
]);
const durationUnitSet = new Set<string>(units.time);
const colorFunctionNames = new Set<string>([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
  "light-dark",
]);
const nonStrokeStyleBorderKeywords = new Set<string>(["none", "hidden"]);
const ambiguousFontWeightKeywords = new Set<string>(["normal"]);

const inferFromUnit = (unit: string): CssVariableType | undefined => {
  if (unit === "number") {
    return "number";
  }
  if (durationUnitSet.has(unit)) {
    return "duration";
  }
  if (dimensionUnitSet.has(unit)) {
    return "dimension";
  }
};

const getSingleAstNode = (cssText: string) => {
  const ast = cssTryParseValue(cssText);
  if (ast?.type === "Value" && ast.children.size === 1) {
    return ast.children.first ?? undefined;
  }
};

const inferFromCssText = (cssText: string): CssVariableType | undefined => {
  const trimmed = cssText.trim();
  if (trimmed.length === 0) {
    return;
  }
  const singleNode = getSingleAstNode(trimmed);
  const singleFunctionName =
    singleNode?.type === "Function" ? singleNode.name.toLowerCase() : undefined;

  if (parseColor(trimmed) !== undefined) {
    return "color";
  }
  if (
    singleFunctionName !== undefined &&
    colorFunctionNames.has(singleFunctionName)
  ) {
    const parsedColor = parseCssValue("color", trimmed);
    if (parsedColor.type !== "invalid" && parsedColor.type !== "var") {
      return "color";
    }
  }
  if (
    singleFunctionName !== undefined &&
    (parseLinearGradient(trimmed) !== undefined ||
      parseRadialGradient(trimmed) !== undefined ||
      parseConicGradient(trimmed) !== undefined)
  ) {
    return "gradient";
  }
  if (singleFunctionName === "cubic-bezier") {
    const parsedTiming = parseCssValue("transition-timing-function", trimmed);
    if (
      parsedTiming.type === "layers" &&
      parsedTiming.value.length === 1 &&
      parsedTiming.value[0]?.type === "function" &&
      parsedTiming.value[0].name.toLowerCase() === "cubic-bezier"
    ) {
      return "cubicBezier";
    }
  }
  if (singleNode?.type === "Number") {
    return "number";
  }
  const parsedDimension = parseCssValue("margin-top", trimmed);
  if (parsedDimension.type === "unit") {
    return inferFromUnit(parsedDimension.unit);
  }
  const parsedDuration = parseCssValue("transition-duration", trimmed);
  if (
    parsedDuration.type === "layers" &&
    parsedDuration.value.length === 1 &&
    parsedDuration.value[0]?.type === "unit"
  ) {
    return inferFromUnit(parsedDuration.value[0].unit);
  }
  if (
    parsedDuration.type === "unit" &&
    durationUnitSet.has(parsedDuration.unit)
  ) {
    return "duration";
  }
  const parsedStrokeStyle = parseCssValue("border-top-style", trimmed);
  if (
    parsedStrokeStyle.type === "keyword" &&
    cssWideKeywords.has(parsedStrokeStyle.value) === false &&
    nonStrokeStyleBorderKeywords.has(parsedStrokeStyle.value) === false
  ) {
    return "strokeStyle";
  }
  const parsedFontWeight = parseCssValue("font-weight", trimmed);
  if (
    parsedFontWeight.type === "keyword" &&
    cssWideKeywords.has(parsedFontWeight.value) === false &&
    ambiguousFontWeightKeywords.has(parsedFontWeight.value) === false
  ) {
    return "fontWeight";
  }
  const parsedShadow = parseCssValue("box-shadow", trimmed);
  if (
    parsedShadow.type === "layers" &&
    parsedShadow.value.length > 0 &&
    parsedShadow.value.every((layer) => layer.type === "shadow")
  ) {
    return "shadow";
  }
};

/**
 * Derive a suggested default `CssVariableType` from a CSS variable's value (or
 * its resolved `var()` target). Pure suggestion only: callers must keep using
 * the generic Style Value Input when persisted `StyleDecl.type` is unset.
 */
export const inferCssVariableType = ({
  value,
  resolvedValue,
}: {
  value: StyleValue | undefined;
  resolvedValue?: StyleValue;
}): CssVariableType | undefined => {
  const candidate = resolvedValue ?? value;
  if (candidate === undefined) {
    return;
  }
  if (candidate.type === "color" || candidate.type === "rgb") {
    return "color";
  }
  if (candidate.type === "fontFamily") {
    return "fontFamily";
  }
  if (candidate.type === "shadow") {
    return "shadow";
  }
  if (
    candidate.type === "layers" &&
    candidate.value.length > 0 &&
    candidate.value.every((layer) => layer.type === "shadow")
  ) {
    return "shadow";
  }
  if (candidate.type === "unit") {
    return inferFromUnit(candidate.unit);
  }
  if (
    candidate.type === "function" &&
    candidate.name.toLowerCase() === "cubic-bezier"
  ) {
    return "cubicBezier";
  }
  if (candidate.type === "keyword" || candidate.type === "unparsed") {
    return inferFromCssText(toValue(candidate));
  }
  if (candidate.type === "var" && candidate.fallback !== undefined) {
    return inferCssVariableType({ value: candidate.fallback });
  }
};

/**
 * TODO(#6749) Keep this editor inventory in sync with tokenTypeControlMap.
 * Color uses ColorPickerControl, fontFamily uses Combobox and project fonts,
 * and fontWeight uses Select. Dimension, duration and number configure
 * CssValueInputContainer. CubicBezier and strokeStyle offer CSS keywords
 * but still need a visual curve editor and SVG dash/line-cap support.
 *
 * Composite types use the generic input until standalone controls exist.
 * ShadowContent and BoxShadows depend on the style panel. BackgroundGradient
 * wraps GradientPicker with layer state. Borders, TransitionContent and
 * Typography edit separate longhands and need single-value adapters.
 */
export const validationProperties = {
  color: "color",
  dimension: "margin-top",
  fontFamily: "font-family",
  fontWeight: "font-weight",
  duration: "transition-duration",
  cubicBezier: "transition-timing-function",
  number: "--number",
  strokeStyle: "border-top-style",
  border: "--border",
  transition: "--transition",
  shadow: "box-shadow",
  gradient: "background-image",
  typography: "--typography",
} as const satisfies Record<CssVariableType, CssProperty>;
