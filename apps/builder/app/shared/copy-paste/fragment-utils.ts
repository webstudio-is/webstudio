import type { WebstudioFragment } from "@webstudio-is/sdk";
import {
  breakpointPasteLimitWarning,
  hasFragmentRootStyles,
  resolveFragmentRootStyleConflicts,
  type FragmentContentModelWarning,
} from "@webstudio-is/project-build/runtime";
import {
  insertWebstudioFragmentAt,
  type Insertable,
} from "../instance-utils/insert";
import { getWebstudioData } from "../instance-utils/data";
import { builderApi } from "../builder-api";
import { resolveFragmentTokenConflicts } from "../resolve-token-conflicts";
import { resolveRootStyleConflicts } from "../resolve-root-style-conflicts";

export const hasFragmentData = (fragment: WebstudioFragment) =>
  fragment.children.length > 0 || fragment.styleSources.length > 0;

export const reportFragmentContentModelWarnings = (
  warnings: FragmentContentModelWarning[]
) => {
  const [firstWarning] = warnings;
  if (firstWarning === undefined) {
    return;
  }
  const remainingCount = warnings.length - 1;
  const suffix =
    remainingCount === 0
      ? ""
      : ` (${remainingCount} more validation ${remainingCount === 1 ? "warning" : "warnings"})`;
  builderApi.toast.warn(
    `Pasted with warning: ${firstWarning.message}${suffix}`
  );
};

export const insertFragmentWithBreakpointWarning = async (
  fragment: WebstudioFragment,
  insertable?: Insertable
) => {
  let resolvedFragment = fragment;
  if (hasFragmentRootStyles(fragment)) {
    const targetData = getWebstudioData();
    const rootStyleConflictResolution = await resolveRootStyleConflicts({
      fragment,
      targetData,
      allowKeepBoth: true,
    });
    if (rootStyleConflictResolution === "cancel") {
      return false;
    }
    resolvedFragment = resolveFragmentRootStyleConflicts({
      fragment,
      targetData,
      resolution: rootStyleConflictResolution,
    });
  }
  const conflictResolution =
    await resolveFragmentTokenConflicts(resolvedFragment);
  if (conflictResolution === "cancel") {
    return false;
  }
  return insertWebstudioFragmentAt(
    resolvedFragment,
    insertable,
    conflictResolution,
    {
      allowContentModelWarnings: true,
      onContentModelWarnings: reportFragmentContentModelWarnings,
      onBreakpointLimitMerge: () => {
        builderApi.toast.warn(breakpointPasteLimitWarning);
      },
    }
  );
};
