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

/**
 * Fixed set of DTCG 2025.10 value types for CSS variable definitions in the
 * Webstudio Style Manager. Backed by `@webstudio-is/sdk`'s `cssVariableTypes`.
 *
 * Type metadata is optional and belongs on each CSS variable definition
 * (`StyleDecl.type` on `--*` custom properties), never on a token, group, or
 * theme. When unset (`undefined`), callers resolve the generic Style Value
 * Input (`CssValueInputContainer`).
 */
export const styleManagerTokenTypes = cssVariableTypes;

export type StyleManagerTokenType = CssVariableType;

export type OptionalStyleManagerTokenType = CssVariableType | undefined;

export const isStyleManagerTokenType = (
  value: unknown
): value is StyleManagerTokenType =>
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

export type TokenTypeEditorInventoryEntry = {
  type: StyleManagerTokenType;
  category: "primitive" | "composite";
  /**
   * "specialized": Style Manager exposes a dedicated standalone control today.
   * "fallback": Uses generic Style Value Input until a standalone specialized editor is extracted/built.
   */
  controlStatus: "specialized" | "fallback";
  /**
   * Representative CSS property used when validating/parsing typed CSS values
   * outside a concrete declaration context (e.g. a typed CSS custom property).
   */
  validationProperty: CssProperty;
  /**
   * Existing Webstudio Builder / Design System controls or primitives on this
   * branch, noting whether they are standalone or coupled to Style Panel
   * instance selection (`useComputedStyleDecl` / `setProperty`).
   */
  existingControls: readonly string[];
  /**
   * Remaining specialized editor work for this type, if any.
   */
  missingEditor?: string;
};

/**
 * TODO(#6749): Token type, existing control, and missing specialized editor inventory.
 *
 * Keep this inventory synchronized with `tokenTypeControlMap` in
 * `style-value-control-map.tsx` as standalone editors are extracted or added.
 *
 * Summary of current gaps:
 * - Standalone controls available now:
 *   `color` (ColorPickerControl), `dimension`, `duration`, `number`
 *   (configured CssValueInputContainer), `fontFamily` (Combobox + font assets),
 *   `fontWeight` (Select + @webstudio-is/fonts),
 *   `strokeStyle` (configured CssValueInputContainer with CSS keywords; SVG object form falls back),
 *   `cubicBezier` (configured CssValueInputContainer with easing keywords; visual curve editor missing).
 * - Existing Style Panel controls coupled to `$selectedInstance` / `$selectedStyleSource`
 *   that need standalone value/onChange extraction:
 *   `shadow` (ShadowContent still reads useReadonly/resetEphemeralStyles; multi-shadow list in BoxShadows),
 *   `gradient` (BackgroundGradient wraps standalone Design System GradientPicker),
 *   `border` (BorderColor/BorderWidth/BorderStyle write separate longhands),
 *   `transition` (TransitionContent writes 5 repeated longhands),
 *   `typography` (Typography section writes separate font/text properties).
 * - Missing specialized editors (no visual editor exists yet in Builder or Design System):
 *   `cubicBezier` (no visual curve editor; TransitionContent uses text/keyword CssValueInput),
 *   `strokeStyle` SVG object form (`{ dashArray, lineCap }`),
 *   standalone composite editors for `border`, `transition`, `shadow` (multi-layer), `gradient`, and `typography`.
 */
export const STYLE_MANAGER_TOKEN_TYPE_INVENTORY: Readonly<
  Record<StyleManagerTokenType, TokenTypeEditorInventoryEntry>
> = {
  color: {
    type: "color",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "color",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/shared/color-picker.tsx (ColorPickerControl - standalone)",
      "packages/design-system/src/components/color-picker.tsx (ColorPicker - standalone)",
      "apps/builder/app/builder/features/style-panel/controls/color/color-control.tsx (ColorControl - coupled to selected instance)",
    ],
  },
  dimension: {
    type: "dimension",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "margin-top",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/shared/css-value-input/css-value-input-container.tsx (CssValueInputContainer - standalone)",
      "apps/builder/app/builder/features/style-panel/shared/css-value-input/unit-select-options.ts (length unit options)",
    ],
  },
  fontFamily: {
    type: "fontFamily",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "font-family",
    existingControls: [
      "apps/builder/app/builder/shared/fonts-manager/fonts-manager.tsx (FontsManager - standalone)",
      "apps/builder/app/builder/features/style-panel/controls/font-family/font-family-control.tsx (FontFamilyControl - coupled to useComputedStyleDecl/setProperty)",
    ],
    missingEditor:
      "Standalone FontFamilyValueControl supports project fonts and fallback keywords; attach FontsManager upload trigger once UI copy/icons are approved.",
  },
  fontWeight: {
    type: "fontWeight",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "font-weight",
    existingControls: [
      "packages/fonts/src/font-weights.ts (fontWeights, fontWeightNames)",
      "apps/builder/app/builder/features/style-panel/controls/font-weight/font-weight-control.tsx (FontWeightControl - coupled to useComputedStyles and canvasApi.detectSupportedFontWeights)",
    ],
  },
  duration: {
    type: "duration",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "transition-duration",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/shared/css-value-input/css-value-input-container.tsx (CssValueInputContainer - standalone)",
      "apps/builder/app/builder/features/style-panel/sections/transitions/transition-content.tsx (uses CssValueInputContainer for transition-duration/delay)",
    ],
  },
  cubicBezier: {
    type: "cubicBezier",
    category: "primitive",
    controlStatus: "fallback",
    validationProperty: "transition-timing-function",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/sections/transitions/transition-content.tsx (CssValueInputContainer with easing keyword presets)",
    ],
    missingEditor:
      "No visual cubic-bezier curve editor exists in Builder or Design System; currently uses generic Style Value Input with timing-function keywords.",
  },
  number: {
    type: "number",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "--number",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/shared/css-value-input/css-value-input-container.tsx (CssValueInputContainer - standalone)",
    ],
  },
  strokeStyle: {
    type: "strokeStyle",
    category: "primitive",
    controlStatus: "specialized",
    validationProperty: "border-top-style",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/sections/borders/border-style.tsx (BorderStyle - coupled ToggleGroupControl with 4 CSS keywords)",
    ],
    missingEditor:
      "CSS keyword stroke styles are supported; DTCG SVG object form ({ dashArray, lineCap }) has no dedicated editor and falls back to generic Style Value Input.",
  },
  border: {
    type: "border",
    category: "composite",
    controlStatus: "fallback",
    validationProperty: "--border",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/sections/borders/borders.tsx (coupled to border-*-width/style/color longhands)",
    ],
    missingEditor:
      "No standalone composite border editor ({ color, width, style }) decoupled from instance longhand properties.",
  },
  transition: {
    type: "transition",
    category: "composite",
    controlStatus: "fallback",
    validationProperty: "--transition",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/sections/transitions/transition-content.tsx (coupled to repeated longhand transition-* properties)",
    ],
    missingEditor:
      "No standalone composite transition editor ({ duration, delay, timingFunction }) decoupled from instance repeated styles.",
  },
  shadow: {
    type: "shadow",
    category: "composite",
    controlStatus: "fallback",
    validationProperty: "box-shadow",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/shared/shadow-content.tsx (ShadowContent - partially standalone, still uses useReadonly and resetEphemeralStyles)",
      "apps/builder/app/builder/features/style-panel/sections/box-shadows/box-shadows.tsx (BoxShadows - coupled multi-layer list)",
    ],
    missingEditor:
      "Decouple ShadowContent from useReadonly/resetEphemeralStyles and add standalone multi-shadow list support.",
  },
  gradient: {
    type: "gradient",
    category: "composite",
    controlStatus: "fallback",
    validationProperty: "background-image",
    existingControls: [
      "packages/design-system/src/components/gradient-picker.tsx (GradientPicker - standalone)",
      "apps/builder/app/builder/features/style-panel/sections/backgrounds/background-gradient.tsx (BackgroundGradient - coupled to background-image repeated-style)",
    ],
    missingEditor:
      "Extract a standalone gradient stop editor around Design System GradientPicker decoupled from background-image repeated layers.",
  },
  typography: {
    type: "typography",
    category: "composite",
    controlStatus: "fallback",
    validationProperty: "--typography",
    existingControls: [
      "apps/builder/app/builder/features/style-panel/sections/typography/typography.tsx (coupled to separate font-* / line-height / letter-spacing controls)",
    ],
    missingEditor:
      "No standalone composite typography editor ({ fontFamily, fontSize, fontWeight, letterSpacing, lineHeight }).",
  },
};
