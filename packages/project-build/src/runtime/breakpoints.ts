import {
  normalizeMediaCondition,
  normalizeMediaOptions,
} from "@webstudio-is/css-data";
import {
  compareMedia,
  equalMedia,
  evaluateReducedMotionMediaCondition,
  isReducedMotionMediaCondition,
} from "@webstudio-is/css-engine";
import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";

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

export const doesBreakpointApplyTo = (
  defBreakpointId: string,
  targetBreakpointId: string,
  breakpoints: ReadonlyMap<string, Breakpoint>
): boolean => {
  if (defBreakpointId === targetBreakpointId) {
    return true;
  }
  const defBp = breakpoints.get(defBreakpointId);
  if (defBp === undefined) {
    return false;
  }
  if (isBaseWidthBreakpoint(defBp)) {
    return true;
  }
  const targetBp = breakpoints.get(targetBreakpointId);
  if (targetBp === undefined) {
    return false;
  }
  if (defBp.condition !== undefined) {
    if (targetBp.condition === undefined) {
      return false;
    }
    if (
      normalizeMediaCondition(defBp.condition) ===
      normalizeMediaCondition(targetBp.condition)
    ) {
      return true;
    }
    return (
      evaluateReducedMotionMediaCondition(defBp.condition).kind ===
        "reduce-unconditional" &&
      isReducedMotionMediaCondition(targetBp.condition)
    );
  }
  if (targetBp.condition !== undefined) {
    return false;
  }
  if (
    defBp.minWidth !== undefined &&
    (targetBp.minWidth === undefined || targetBp.minWidth < defBp.minWidth)
  ) {
    return false;
  }
  if (
    defBp.maxWidth !== undefined &&
    (targetBp.maxWidth === undefined || targetBp.maxWidth > defBp.maxWidth)
  ) {
    return false;
  }
  return true;
};

export const getApplicableBreakpointIds = (
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>,
  targetBreakpointId: Breakpoint["id"]
): Breakpoint["id"][] => {
  if (breakpoints.has(targetBreakpointId) === false) {
    return [];
  }
  const sortedBreakpoints = Array.from(breakpoints.values()).sort(compareMedia);
  const applicableBreakpointIds: Breakpoint["id"][] = [];
  for (const breakpoint of sortedBreakpoints) {
    if (doesBreakpointApplyTo(breakpoint.id, targetBreakpointId, breakpoints)) {
      applicableBreakpointIds.push(breakpoint.id);
    }
    if (breakpoint.id === targetBreakpointId) {
      break;
    }
  }
  return applicableBreakpointIds;
};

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
  const maxs = sorted.filter(
    (breakpoint) =>
      breakpoint.maxWidth !== undefined && breakpoint.minWidth === undefined
  );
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
 * Breakpoints are merged by normalized media, regardless of label.
 * Note: minWidth/maxWidth and condition are mutually exclusive.
 *
 * @param fragmentBreakpoints - Breakpoints from the fragment being inserted
 * @param existingBreakpoints - Existing breakpoints in the project
 * @param options.maxBreakpointCount - When provided, overflow fragment breakpoints are merged into the closest existing breakpoint.
 * @returns Map of fragment breakpoint IDs to existing breakpoint IDs
 */
export const buildMergedBreakpointIds = (
  fragmentBreakpoints: Breakpoint[],
  existingBreakpoints: Breakpoints,
  options?: {
    maxBreakpointCount?: number;
    onBreakpointMergedDueToLimit?: () => void;
    insertBreakpoint?: (breakpoint: Breakpoint) => string;
  }
): Map<Breakpoint["id"], Breakpoint["id"]> => {
  const mergedBreakpointIds = new Map<Breakpoint["id"], Breakpoint["id"]>();
  const acceptedBreakpoints = Array.from(existingBreakpoints.values());
  const normalizedAccepted = acceptedBreakpoints.map(normalizeMediaOptions);

  for (const newBreakpoint of fragmentBreakpoints) {
    const normalizedNew = normalizeMediaOptions(newBreakpoint);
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

    // Resolve collisions before subsequent declarations can reuse this ID.
    const id = options?.insertBreakpoint?.(newBreakpoint) ?? newBreakpoint.id;
    if (id !== newBreakpoint.id) {
      mergedBreakpointIds.set(newBreakpoint.id, id);
    }
    acceptedBreakpoints.push({ ...newBreakpoint, id });
    normalizedAccepted.push(normalizedNew);
  }
  return mergedBreakpointIds;
};
