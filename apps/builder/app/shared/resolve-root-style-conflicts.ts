import equal from "fast-deep-equal";
import {
  buildFragmentInsertionBreakpointIds,
  isBaseWidthBreakpoint,
  type FragmentRootStyleConflictResolution,
  type RootStyleConflict,
  type RootStyleConflictResolution,
} from "@webstudio-is/project-build/runtime";
import type { Asset, Breakpoint, WebstudioData } from "@webstudio-is/sdk";
import { builderApi } from "./builder-api";
import type {
  RootStyleConflictDialogConflict,
  RootStyleConflictDialogSource,
} from "./root-style-conflict-dialog";

type DetectedRootStyleConflicts = {
  conflicts: RootStyleConflict[];
  incomingBreakpoints: readonly Breakpoint[];
  incomingAssets: readonly Asset[];
};

const getBreakpointLabel = (
  breakpoint: Breakpoint | undefined,
  fallbackId: string
) =>
  breakpoint?.label ||
  (breakpoint !== undefined && isBaseWidthBreakpoint(breakpoint)
    ? "Base"
    : fallbackId);

const toDialogConflicts = (
  conflicts: readonly RootStyleConflict[],
  targetData: WebstudioData,
  { incomingBreakpoints, incomingAssets }: DetectedRootStyleConflicts
): RootStyleConflictDialogConflict[] => {
  const mergedBreakpointIds = buildFragmentInsertionBreakpointIds({
    fragmentBreakpoints: incomingBreakpoints,
    targetBreakpoints: targetData.breakpoints,
  });
  const incomingBreakpointsById = new Map(
    incomingBreakpoints.map((breakpoint) => [breakpoint.id, breakpoint])
  );
  const incomingAssetNames =
    incomingAssets.length > 0
      ? new Map(incomingAssets.map((asset) => [asset.id, asset.name]))
      : undefined;
  return conflicts.map((conflict) => {
    const breakpointLabel = getBreakpointLabel(
      targetData.breakpoints.get(conflict.existingStyle.breakpointId),
      conflict.existingStyle.breakpointId
    );
    const mappedIncomingBreakpointId =
      mergedBreakpointIds.get(conflict.incomingStyle.breakpointId) ??
      conflict.incomingStyle.breakpointId;
    const incomingBreakpointLabel =
      mappedIncomingBreakpointId !== conflict.existingStyle.breakpointId
        ? getBreakpointLabel(
            targetData.breakpoints.get(mappedIncomingBreakpointId) ??
              incomingBreakpointsById.get(conflict.incomingStyle.breakpointId),
            conflict.incomingStyle.breakpointId
          )
        : undefined;
    return {
      existingStyle: conflict.existingStyle,
      incomingStyle: conflict.incomingStyle,
      breakpointLabel,
      ...(incomingBreakpointLabel === undefined
        ? {}
        : { incomingBreakpointLabel }),
      ...(incomingAssetNames === undefined ? {} : { incomingAssetNames }),
    };
  });
};

type PromptStableRootStyleConflictsOptions = {
  initialData: WebstudioData;
  getLatestData: () => WebstudioData | undefined;
  detectConflicts: (targetData: WebstudioData) => DetectedRootStyleConflicts;
  source?: RootStyleConflictDialogSource;
};

type PromptStableRootStyleConflictsResult<Resolution> =
  | {
      status: "proceed";
      resolution: Resolution | undefined;
      targetData: WebstudioData;
      conflicts: RootStyleConflict[];
    }
  | { status: "abort" };

export async function promptStableRootStyleConflicts(
  options: PromptStableRootStyleConflictsOptions & { allowKeepBoth: false }
): Promise<PromptStableRootStyleConflictsResult<RootStyleConflictResolution>>;
export async function promptStableRootStyleConflicts(
  options: PromptStableRootStyleConflictsOptions & { allowKeepBoth?: boolean }
): Promise<
  PromptStableRootStyleConflictsResult<FragmentRootStyleConflictResolution>
>;
export async function promptStableRootStyleConflicts({
  initialData,
  getLatestData,
  detectConflicts,
  allowKeepBoth = true,
  source,
}: PromptStableRootStyleConflictsOptions & {
  allowKeepBoth?: boolean;
}): Promise<
  PromptStableRootStyleConflictsResult<FragmentRootStyleConflictResolution>
> {
  let targetData = initialData;
  let detected = detectConflicts(targetData);
  let { conflicts } = detected;

  while (conflicts.length > 0) {
    const dialogConflicts = toDialogConflicts(conflicts, targetData, detected);
    const dialogOptions =
      allowKeepBoth || source !== undefined
        ? { allowKeepBoth, ...(source === undefined ? {} : { source }) }
        : undefined;
    const resolution =
      dialogOptions === undefined
        ? await builderApi.showRootStyleConflictDialog(dialogConflicts)
        : await builderApi.showRootStyleConflictDialog(
            dialogConflicts,
            dialogOptions
          );
    if (resolution === "cancel" || resolution == null) {
      return { status: "abort" };
    }
    const normalizedResolution: FragmentRootStyleConflictResolution =
      allowKeepBoth === false && resolution === "keepBoth"
        ? "ours"
        : resolution;
    const latestData = getLatestData();
    if (latestData === undefined) {
      return { status: "abort" };
    }
    const latestDetected = detectConflicts(latestData);
    const latestConflicts = latestDetected.conflicts;
    if (latestConflicts.length > 0 && equal(conflicts, latestConflicts)) {
      return {
        status: "proceed",
        resolution: normalizedResolution,
        targetData: latestData,
        conflicts: latestConflicts,
      };
    }
    targetData = latestData;
    detected = latestDetected;
    conflicts = latestConflicts;
  }

  return {
    status: "proceed",
    resolution: undefined,
    targetData,
    conflicts,
  };
}
