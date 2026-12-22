import * as csstree from "css-tree";
import { parseMediaQuery } from "@webstudio-is/css-data";
import {
  compareMedia,
  equalMedia,
  parseMediaQueryCondition,
  type MediaConditionNode,
} from "@webstudio-is/css-engine";
import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";

const formatNormalizedMediaFeature = (name: string, value: string | null) =>
  value === null
    ? name.trim()
    : `${name.trim()}:${value.trim().replace(/\s*:\s*/g, ":")}`;

const collectAndMediaFeatures = (
  node: MediaConditionNode
): Array<{ name: string; value: string | null }> | undefined => {
  if (node.type === "feature") {
    return [{ name: node.name, value: node.value }];
  }
  if (node.type === "logical" && node.operator === "and") {
    const features: Array<{ name: string; value: string | null }> = [];
    for (const operand of node.operands) {
      const nested = collectAndMediaFeatures(operand);
      if (nested === undefined) {
        return undefined;
      }
      features.push(...nested);
    }
    return features;
  }
  return undefined;
};

const normalizeMediaQueryList = (queryList: string): string | undefined => {
  try {
    let syntaxError = false;
    const ast = csstree.parse(queryList, {
      context: "mediaQueryList",
      onParseError: (
        _error: { message: string },
        fallbackNode?: csstree.CssNode | null
      ) => {
        if (fallbackNode !== null) {
          syntaxError = true;
        }
      },
    });
    if (syntaxError || ast.type !== "MediaQueryList") {
      return undefined;
    }
    csstree.walk(ast, (node) => {
      if (node.type === "MediaQuery") {
        if (node.modifier !== null) {
          node.modifier = node.modifier.toLowerCase();
        }
        if (node.mediaType !== null) {
          node.mediaType = node.mediaType.toLowerCase();
          if (
            node.modifier === null &&
            node.mediaType === "all" &&
            node.condition !== null
          ) {
            node.mediaType = null;
          }
        }
      } else if (node.type === "Feature") {
        node.name = node.name.toLowerCase();
      } else if (node.type === "Dimension") {
        node.unit = node.unit.toLowerCase();
      } else if (node.type === "Identifier") {
        node.name = node.name.toLowerCase();
      }
    });
    return ast.children
      .toArray()
      .map((query) => csstree.generate(query))
      .join(", ");
  } catch {
    return undefined;
  }
};

export const normalizeMediaCondition = (
  condition: string | undefined
): string | undefined => {
  if (condition === undefined) {
    return undefined;
  }
  const trimmed = condition.trim();
  if (trimmed === "") {
    return "";
  }
  const parsed = parseMediaQueryCondition(trimmed);
  if (parsed !== undefined) {
    if (parsed.queries.length === 1) {
      const [onlyQuery] = parsed.queries;
      if (
        onlyQuery.modifier === null &&
        (onlyQuery.mediaType === null ||
          onlyQuery.mediaType.toLowerCase() === "all") &&
        onlyQuery.condition !== null
      ) {
        const features = collectAndMediaFeatures(onlyQuery.condition);
        if (features !== undefined && features.length > 0) {
          const parenthesized = features
            .map(
              ({ name, value }) =>
                `(${formatNormalizedMediaFeature(name, value)})`
            )
            .join(" and ");
          const parsedOptions =
            parseMediaQueryToBreakpointOptions(parenthesized);
          if (parsedOptions?.condition !== undefined) {
            return parsedOptions.condition;
          }
          const normalizedList = normalizeMediaQueryList(parenthesized);
          if (normalizedList !== undefined) {
            return features.length === 1 &&
              normalizedList.startsWith("(") &&
              normalizedList.endsWith(")")
              ? normalizedList.slice(1, -1)
              : normalizedList;
          }
          return features.length === 1
            ? formatNormalizedMediaFeature(features[0].name, features[0].value)
            : parenthesized;
        }
        if (onlyQuery.condition.type === "raw") {
          const normalizedRange = normalizeMediaQueryList(
            onlyQuery.condition.text
          );
          if (normalizedRange !== undefined) {
            return normalizedRange.startsWith("(") &&
              normalizedRange.endsWith(")")
              ? normalizedRange.slice(1, -1)
              : normalizedRange;
          }
        }
      }
    }
    if (parsed.wrappedAsFeature === false) {
      const normalizedQueryList = normalizeMediaQueryList(trimmed);
      if (normalizedQueryList !== undefined) {
        return normalizedQueryList;
      }
    }
  }
  return trimmed.replace(/\s*:\s*/g, ":").replace(/\s+/g, " ");
};

export const parseMediaQueryToBreakpointOptions = (
  mediaQuery: string
): Pick<Breakpoint, "minWidth" | "maxWidth" | "condition"> | undefined => {
  const parsed = parseMediaQuery(mediaQuery);
  if (parsed === undefined) {
    return undefined;
  }
  if (parsed.condition !== undefined) {
    const conditionParts: string[] = [];
    if (parsed.minWidth !== undefined) {
      conditionParts.push(`min-width:${parsed.minWidth}px`);
    }
    if (parsed.maxWidth !== undefined) {
      conditionParts.push(`max-width:${parsed.maxWidth}px`);
    }
    const normalizedCondition = parsed.condition
      .trim()
      .replace(/\s*:\s*/g, ":")
      .replace(/\s+/g, " ");
    if (conditionParts.length === 0) {
      return { condition: normalizedCondition };
    }
    const widthParts = conditionParts.map((part) => `(${part})`);
    const formattedCondition = normalizedCondition.startsWith("(")
      ? normalizedCondition
      : `(${normalizedCondition})`;
    return { condition: [...widthParts, formattedCondition].join(" and ") };
  }
  if (parsed.minWidth !== undefined || parsed.maxWidth !== undefined) {
    return {
      ...(parsed.minWidth !== undefined ? { minWidth: parsed.minWidth } : {}),
      ...(parsed.maxWidth !== undefined ? { maxWidth: parsed.maxWidth } : {}),
    };
  }
  return undefined;
};

export const maxBreakpoints = 8;

export const breakpointLimitWarning =
  "You can have up to 8 breakpoints. More breakpoints can make the project harder to maintain.";

export const breakpointPasteLimitWarning = `${breakpointLimitWarning} Pasted breakpoint styles were merged into the closest existing breakpoints.`;

export const hasReachedBreakpointLimit = (
  breakpointCount: number,
  pendingBreakpointCount = 0
) => breakpointCount + pendingBreakpointCount >= maxBreakpoints;

/**
 * Check if a breakpoint is the base breakpoint (no min or max width).
 * Note: Does not check for custom conditions.
 */
export const isBaseBreakpoint = (breakpoint: {
  minWidth?: number;
  maxWidth?: number;
}) => breakpoint.minWidth === undefined && breakpoint.maxWidth === undefined;

export const isBaseWidthBreakpoint = (breakpoint: {
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
}) => breakpoint.condition === undefined && isBaseBreakpoint(breakpoint);

/**
 * Group breakpoints into width-based and custom condition categories.
 * Width-based breakpoints are ordered: min-width (largest to smallest), base, max-width (largest to smallest).
 * Custom condition breakpoints are kept separate and not sorted.
 *
 * Note: minWidth/maxWidth and condition are mutually exclusive - a breakpoint has either
 * width-based properties OR a custom condition, never both.
 */
export const groupBreakpoints = <
  T extends { minWidth?: number; maxWidth?: number; condition?: string },
>(
  breakpoints: Array<T>
): { widthBased: Array<T>; custom: Array<T> } => {
  const custom = breakpoints.filter(
    (breakpoint) => breakpoint.condition !== undefined
  );
  const widthBased = breakpoints.filter(
    (breakpoint) => breakpoint.condition === undefined
  );

  const sorted = [...widthBased].sort(compareMedia);
  const maxs = sorted.filter((breakpoint) => breakpoint.maxWidth !== undefined);
  const mins = sorted
    .filter((breakpoint) => breakpoint.minWidth !== undefined)
    .reverse();
  const base = sorted.filter(isBaseBreakpoint);

  return {
    widthBased: [...mins, ...base, ...maxs],
    custom,
  };
};

const getBreakpointWidthValue = (breakpoint: Breakpoint) => {
  if (breakpoint.minWidth !== undefined && breakpoint.maxWidth !== undefined) {
    return (breakpoint.minWidth + breakpoint.maxWidth) / 2;
  }
  return breakpoint.minWidth ?? breakpoint.maxWidth;
};

export const findClosestBreakpoint = (
  breakpoint: Breakpoint,
  existingBreakpoints: Breakpoint[]
): Breakpoint | undefined => {
  let closestBreakpoint: Breakpoint | undefined;
  let closestDistance = Number.POSITIVE_INFINITY;
  const widthValue = getBreakpointWidthValue(breakpoint);

  if (widthValue !== undefined) {
    for (const existingBreakpoint of existingBreakpoints) {
      const existingWidthValue = getBreakpointWidthValue(existingBreakpoint);
      if (existingWidthValue === undefined) {
        continue;
      }
      const distance = Math.abs(widthValue - existingWidthValue);
      if (distance < closestDistance) {
        closestBreakpoint = existingBreakpoint;
        closestDistance = distance;
      }
    }
  }

  return (
    closestBreakpoint ??
    existingBreakpoints.find(isBaseWidthBreakpoint) ??
    existingBreakpoints[0]
  );
};

/**
 * Build a map of merged breakpoint IDs from fragment breakpoints to existing breakpoints.
 * Breakpoints are merged when they have matching minWidth, maxWidth, condition, and label.
 * Note: minWidth/maxWidth and condition are mutually exclusive.
 *
 * @param fragmentBreakpoints - Breakpoints from the fragment being inserted
 * @param existingBreakpoints - Existing breakpoints in the project
 * @param options.maxBreakpointCount - When provided, overflow fragment breakpoints are merged into the closest existing breakpoint.
 * @returns Map of fragment breakpoint IDs to existing breakpoint IDs
 */
const normalizeBreakpointForMerge = (breakpoint: Breakpoint): Breakpoint =>
  breakpoint.condition === undefined
    ? breakpoint
    : {
        ...breakpoint,
        condition: normalizeMediaCondition(breakpoint.condition),
      };

export const buildMergedBreakpointIds = (
  fragmentBreakpoints: Breakpoint[],
  existingBreakpoints: Breakpoints,
  options?: {
    maxBreakpointCount?: number;
    onBreakpointMergedDueToLimit?: () => void;
  }
): Map<Breakpoint["id"], Breakpoint["id"]> => {
  const mergedBreakpointIds = new Map<Breakpoint["id"], Breakpoint["id"]>();
  const acceptedBreakpoints = Array.from(existingBreakpoints.values());
  const normalizedAccepted = acceptedBreakpoints.map(
    normalizeBreakpointForMerge
  );

  for (const newBreakpoint of fragmentBreakpoints) {
    const normalizedNew = normalizeBreakpointForMerge(newBreakpoint);
    for (let index = 0; index < acceptedBreakpoints.length; index += 1) {
      if (equalMedia(normalizedAccepted[index], normalizedNew)) {
        mergedBreakpointIds.set(
          newBreakpoint.id,
          acceptedBreakpoints[index].id
        );
        break;
      }
    }
    if (mergedBreakpointIds.has(newBreakpoint.id)) {
      continue;
    }

    if (
      options?.maxBreakpointCount !== undefined &&
      acceptedBreakpoints.length >= options.maxBreakpointCount + 1
    ) {
      const closestBreakpoint = findClosestBreakpoint(
        newBreakpoint,
        acceptedBreakpoints
      );
      if (closestBreakpoint !== undefined) {
        mergedBreakpointIds.set(newBreakpoint.id, closestBreakpoint.id);
        options.onBreakpointMergedDueToLimit?.();
      }
      continue;
    }

    acceptedBreakpoints.push(newBreakpoint);
    normalizedAccepted.push(normalizedNew);
  }
  return mergedBreakpointIds;
};
