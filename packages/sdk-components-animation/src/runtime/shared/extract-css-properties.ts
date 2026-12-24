/**
 * Extracts all custom CSS properties and their values into a Map using the browser's native CSS parser.
 * @param styleElement - The <style> element containing the CSS.
 * @returns A Map where keys are custom property names and values are their corresponding values.
 */
export const extractCssProperties = (
  styleElement: HTMLStyleElement
): Set<string> => {
  // Initialize the map to store extracted properties.
  const propertiesSet = new Set<string>();

  /**
   * Recursively processes CSS rules to find custom properties.
   * @param rules - The list of CSS rules to process.
   * @param currentMediaQuery - The media query context for the current rules, if any.
   */
  const processRules = (
    rules: CSSRuleList | null, // sheet.cssRules can be null
    currentMediaQuery: string = ""
  ) => {
    // Ensure rules exist before iterating
    if (!rules) {
      return;
    }

    // Iterate through each rule in the list.
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        // Handle standard style rules (including those resulting from nesting).
        // The browser should provide the fully resolved selector text.
        const selector = rule.selectorText;
        const style = rule.style;

        for (let i = 0; i < style.length; i++) {
          const propertyName = style.item(i);
          // Check if it's a custom property (starts with '--').
          if (propertyName.startsWith("--")) {
            // Construct a unique key including media query, selector, and property name.
            // Use ":::" as a separator. Trim whitespace for consistency.
            const key = [
              currentMediaQuery,
              selector,
              propertyName,
              style.getPropertyValue(propertyName).trim(),
            ]
              .filter(Boolean)
              .join(":::");

            // Add the property and its value to the map.
            propertiesSet.add(key);
          }
        }

        // Handle nesting
        processRules(
          rule.cssRules,
          [currentMediaQuery, selector].filter(Boolean).join(":::")
        );
      } else if (rule instanceof CSSConditionRule) {
        // Handle media and container query rules (@media).

        // Construct the nested media query string.
        // Example: If inside '@media (min-width: 600px)' and encounter
        // '@media (orientation: landscape)', the new query becomes
        // '(min-width: 600px):::(orientation: landscape)'.
        const nestedMediaQuery = [currentMediaQuery, rule.conditionText]
          .filter(Boolean)
          .join(":::");

        processRules(rule.cssRules, nestedMediaQuery);
      } else if (rule instanceof CSSLayerBlockRule) {
        // Handle @layer rules (CSS Cascade Layers).
        // Process the inner rules, keeping the current media query context.
        processRules(
          rule.cssRules,
          [currentMediaQuery, rule.name].filter(Boolean).join(":::")
        );
      }
      // Note: Other rule types like CSSImportRule, CSSFontFaceRule, CSSKeyframesRule,
      // etc., are ignored as they don't directly contain style declarations
    }
  };

  try {
    // Access the stylesheet associated with the <style> element.
    const sheet = styleElement.sheet as CSSStyleSheet | null;

    // Check if the sheet and its rules are accessible.
    // Accessing cssRules can throw a SecurityError for cross-origin stylesheets,
    // though less common for inline <style> tags. It can also be null.
    if (sheet) {
      processRules(sheet.cssRules);
    }
  } catch (error) {
    // Log errors encountered during sheet access or rule parsing.
    console.error(
      "Failed to access or parse CSS rules. This might be due to browser limitations, CSS errors, or security restrictions (for cross-origin stylesheets).",
      error
    );
    // Return an empty map in case of errors to prevent downstream issues.
    return new Set<string>();
  }

  // Return the map containing all extracted custom properties.
  return propertiesSet;
};
