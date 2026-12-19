import type { CssProperty } from "../schema";
import { isKeyframesProperty } from "./keyframes";

/**
 * Hyphenates a camelcased CSS property name
 */
export const hyphenateProperty = (property: string): CssProperty => {
  if (property.startsWith("--") || isKeyframesProperty(property)) {
    return property as CssProperty;
  }
  return property.replace(
    /[A-Z]/g,
    (match) => "-" + match.toLowerCase()
  ) as CssProperty;
};
