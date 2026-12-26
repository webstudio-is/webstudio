import { parseAuthoredMediaCondition } from "@webstudio-is/css-data";
import type { Breakpoint } from "@webstudio-is/sdk";

/**
 * Determines if a breakpoint is condition-based (has a custom media query condition).
 */
export const isConditionBasedBreakpoint = (breakpoint: {
  condition?: string;
}): boolean => {
  return (
    breakpoint.condition !== undefined && breakpoint.condition.trim() !== ""
  );
};

/**
 * Determines if a breakpoint is width-based (has minWidth or maxWidth).
 */
export const isWidthBasedBreakpoint = (breakpoint: {
  minWidth?: number;
  maxWidth?: number;
}): boolean => {
  return breakpoint.minWidth !== undefined || breakpoint.maxWidth !== undefined;
};

/**
 * Validates if a breakpoint has valid data (either condition or width).
 */
export const isValidBreakpoint = (breakpoint: {
  condition?: string;
  minWidth?: number;
  maxWidth?: number;
}): boolean => {
  return (
    isConditionBasedBreakpoint(breakpoint) || isWidthBasedBreakpoint(breakpoint)
  );
};

/**
 * Builds a breakpoint from editor state, ensuring only condition OR width is set.
 * Returns undefined if the breakpoint is invalid.
 */
export const buildBreakpointFromEditorState = (
  original: Breakpoint,
  draft: {
    label: string;
    condition: string;
    width: number;
    type: "minWidth" | "maxWidth";
    upperWidth?: number;
  }
): Breakpoint | undefined => {
  const label = draft.label.trim();
  if (!label) {
    return;
  }
  const id = original.id;
  const condition = draft.condition.trim();
  if (condition) {
    if (draft.condition === original.condition) {
      return { id, label, condition: original.condition };
    }
    if (parseAuthoredMediaCondition(condition) !== undefined) {
      return { id, label, condition };
    }
    return;
  }
  if (!Number.isFinite(draft.width) || draft.width < 0) {
    return;
  }
  if (draft.upperWidth !== undefined) {
    if (!Number.isFinite(draft.upperWidth) || draft.width >= draft.upperWidth) {
      return;
    }
    return { id, label, minWidth: draft.width, maxWidth: draft.upperWidth };
  }
  return { id, label, [draft.type]: draft.width };
};

/**
 * Detects if there are unsaved changes in the editor state compared to original breakpoint.
 */
export const hasUnsavedChanges = (
  originalBreakpoint: Breakpoint,
  label: string,
  conditionValue: string,
  widthType: "minWidth" | "maxWidth",
  widthValue: number
): boolean => {
  if (label !== originalBreakpoint.label) {
    return true;
  }

  if (conditionValue !== (originalBreakpoint.condition ?? "")) {
    return true;
  }

  // For width-based breakpoints, check if width changed
  if (originalBreakpoint.condition === undefined) {
    const originalWidth = originalBreakpoint[widthType] ?? 0;
    if (widthValue !== originalWidth) {
      return true;
    }
  }

  return false;
};
