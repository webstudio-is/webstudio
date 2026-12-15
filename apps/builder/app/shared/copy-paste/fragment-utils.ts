import { ROOT_INSTANCE_ID, type WebstudioFragment } from "@webstudio-is/sdk";
import {
  breakpointPasteLimitWarning,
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

const hasFragmentRootLocalStyles = (fragment: WebstudioFragment) => {
  const rootSelection = fragment.styleSourceSelections.find(
    (selection) => selection.instanceId === ROOT_INSTANCE_ID
  );
  if (rootSelection === undefined || rootSelection.values.length === 0) {
    return false;
  }
  const localStyleSourceIds = new Set(
    fragment.styleSources
      .filter((styleSource) => styleSource.type === "local")
      .map((styleSource) => styleSource.id)
  );
  const rootLocalStyleSourceIds = new Set(
    rootSelection.values.filter((id) => localStyleSourceIds.has(id))
  );
  if (rootLocalStyleSourceIds.size === 0) {
    return false;
  }
  return fragment.styles.some((style) =>
    rootLocalStyleSourceIds.has(style.styleSourceId)
  );
};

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
  const conflictResolution = await resolveFragmentTokenConflicts(fragment);
  if (conflictResolution === "cancel") {
    return false;
  }
  let resolvedFragment = fragment;
  if (hasFragmentRootLocalStyles(fragment)) {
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
