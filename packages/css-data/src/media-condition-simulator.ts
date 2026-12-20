import { parseMediaQueryCondition } from "@webstudio-is/css-engine";

/**
 * Parse a simple single-feature condition string like "prefers-color-scheme:dark"
 * or "(prefers-color-scheme: dark)" into feature and value.
 * Returns undefined for compound, negated, comma-list, or media-type-qualified queries.
 */
export const parseMediaCondition = (
  condition: string
): { feature: string; value: string } | undefined => {
  const parsed = parseMediaQueryCondition(condition);
  if (parsed === undefined || parsed.queries.length !== 1) {
    return undefined;
  }
  const [query] = parsed.queries;
  if (
    query.modifier !== null ||
    query.mediaType !== null ||
    query.condition?.type !== "feature" ||
    query.condition.value === null
  ) {
    return undefined;
  }
  const feature = query.condition.name.toLowerCase();
  const value = query.condition.value.trim().toLowerCase();
  if (value === "") {
    return undefined;
  }
  return { feature, value };
};
