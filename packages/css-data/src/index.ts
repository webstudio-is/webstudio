import type { KeyframesProperty } from "@webstudio-is/css-engine";
import { keywordValues as generatedKeywordValues } from "./__generated__/keyword-values";
import { properties as generatedProperties } from "./__generated__/properties";

export { html } from "./__generated__/html";
export * from "./html-elements";
export const keywordValues: typeof generatedKeywordValues &
  Record<KeyframesProperty, undefined> =
  generatedKeywordValues as typeof generatedKeywordValues &
    Record<KeyframesProperty, undefined>;
export * from "./__generated__/units";
export {
  properties as propertyDescriptions,
  declarations as declarationDescriptions,
  propertySyntaxesGenerated as propertySyntaxes,
} from "./__generated__/property-value-descriptions";
export * from "./__generated__/animatable-properties";
export * from "./__generated__/property-statuses";
export * from "./__generated__/pseudo-elements";
export * from "./__generated__/pseudo-classes";
export {
  pseudoClassDescriptions,
  pseudoElementDescriptions,
} from "./__generated__/pseudo-selector-descriptions";
export * from "./property-parsers";

// shorthand property parsers
export * from "./parse-css-value";
export * from "./parse-css";
export * from "./easing-validation";
export * from "./keyframes";
export * from "./shorthands";
export * from "./media-condition-simulator";
export { shorthandProperties } from "./__generated__/shorthand-properties";

export const propertiesData: typeof generatedProperties &
  Record<KeyframesProperty, undefined> =
  generatedProperties as typeof generatedProperties &
    Record<KeyframesProperty, undefined>;

// Utility functions
import { pseudoElements } from "./__generated__/pseudo-elements";
import { isLegacySingleColonPseudoElement } from "./selector-validation";

/**
 * Check if a state string represents a pseudo-element (e.g., "::before", "::after")
 * rather than a pseudo-class (e.g., ":hover", ":focus")
 */
export const isPseudoElement = (state: string): boolean => {
  if (!state) {
    return false;
  }

  // Pseudo-elements start with :: (or single : for legacy CSS1/2 syntax)
  if (state.startsWith("::")) {
    return (pseudoElements as readonly string[]).includes(state.slice(2));
  }
  if (state.startsWith(":")) {
    return isLegacySingleColonPseudoElement(state.slice(1));
  }
  return false;
};

export {
  validateSelector,
  type SelectorValidationResult,
} from "./selector-validation";
