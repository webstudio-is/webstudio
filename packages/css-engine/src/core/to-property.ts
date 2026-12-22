import type { CssProperty, KeyframesProperty } from "../schema";

/**
 * Hyphenates a camelcased CSS property name
 */
export const hyphenateProperty = <Property extends string>(
  property: Property & Exclude<Property, KeyframesProperty>
): Exclude<CssProperty, KeyframesProperty> => {
  if (property.startsWith("--")) {
    return property as Exclude<CssProperty, KeyframesProperty>;
  }
  return property.replace(
    /[A-Z]/g,
    (match) => "-" + match.toLowerCase()
  ) as Exclude<CssProperty, KeyframesProperty>;
};
