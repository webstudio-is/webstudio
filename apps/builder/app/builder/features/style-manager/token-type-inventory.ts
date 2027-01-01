import type { CssProperty } from "@webstudio-is/css-engine";
import type { CssVariableType } from "@webstudio-is/sdk";

/**
 * Fixed CSS variable type-to-control inventory for Style Manager (#6749).
 *
 * Specialized editors wired:
 * - color -> ColorPickerControl (existing Style Panel color picker)
 * - fontFamily -> Combobox with uploaded + system fonts
 * - fontWeight -> Select with standard font weights
 * - dimension -> CssValueInputContainer with length/% units
 * - duration -> CssValueInputContainer with ms/s units
 * - number -> CssValueInputContainer with unitless number
 * - cubicBezier -> CssValueInputContainer with timing-function keywords
 * - strokeStyle -> CssValueInputContainer with border-style keywords
 *
 * Composite types without standalone single-value controls yet (fallback to
 * generic CssValueInputContainer without restricting ordinary CSS):
 * - border (longhand controls in Style Panel need single-value adapter)
 * - transition (TransitionContent depends on Style Panel layer state)
 * - shadow (ShadowContent/BoxShadows depend on Style Panel layer state)
 * - gradient (BackgroundGradient wraps GradientPicker with layer state)
 * - typography (Typography section edits separate longhands)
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

export const colorCssProperties = new Set<string>([
  "color",
  "background-color",
  "border-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "text-decoration-color",
  "fill",
  "stroke",
  "caret-color",
  "accent-color",
]);
