import type { CssProperty, KeyframesProperty, StyleProperty } from "../schema";

/**
 * Hyphenates a camelcased CSS property name
 */
export function hyphenateProperty<Property extends string>(
  property: Property & Exclude<Property, KeyframesProperty>
): Property extends Exclude<StyleProperty | CssProperty, KeyframesProperty>
  ? Exclude<CssProperty, KeyframesProperty>
  : string;
export function hyphenateProperty(property: string): string {
  if (property.startsWith("--")) {
    return property;
  }
  return property.replace(/[A-Z]/g, (match) => "-" + match.toLowerCase());
}
