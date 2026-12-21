import equal from "fast-deep-equal";
import { getKeyframesName } from "@webstudio-is/css-engine";
import {
  buildMergedBreakpointIds,
  detectFragmentRootStyleConflicts,
  getRootLocalStyleSourceIds,
  isKeyframesDecl,
  type FragmentRootStyleConflictResolution,
  type RootStyleConflict,
} from "@webstudio-is/project-build/runtime";
import {
  getStyleDeclKey,
  type Asset,
  type Breakpoint,
  type WebstudioFragment,
  type WebstudioData,
} from "@webstudio-is/sdk";
import { builderApi } from "./builder-api";
import type {
  RootStyleConflictDialogResult,
  RootStyleConflictDialogSource,
} from "./root-style-conflict-dialog";

const getBreakpointLabel = (
  breakpoint: Breakpoint | undefined,
  fallbackId: string
) => {
  if (breakpoint?.label) {
    return breakpoint.label;
  }
  if (
    breakpoint !== undefined &&
    breakpoint.minWidth === undefined &&
    breakpoint.maxWidth === undefined &&
    breakpoint.condition === undefined
  ) {
    return "Base";
  }
  return fallbackId;
};

const toDialogConflicts = (
  conflicts: readonly RootStyleConflict[],
  breakpoints: WebstudioData["breakpoints"],
  incomingBreakpoints?: readonly Breakpoint[],
  incomingAssets?: readonly Asset[]
) => {
  const incomingBreakpointsById = new Map(
    incomingBreakpoints?.map((breakpoint) => [breakpoint.id, breakpoint]) ?? []
  );
  const mergedBreakpointIds =
    incomingBreakpoints === undefined
      ? undefined
      : buildMergedBreakpointIds([...incomingBreakpoints], breakpoints);
  const incomingAssetNames =
    incomingAssets && incomingAssets.length > 0
      ? new Map(incomingAssets.map((asset) => [asset.id, asset.name]))
      : undefined;
  return conflicts.map((conflict) => {
    const breakpointLabel = getBreakpointLabel(
      breakpoints.get(conflict.existingStyle.breakpointId),
      conflict.existingStyle.breakpointId
    );
    const mappedIncomingBreakpointId =
      mergedBreakpointIds?.get(conflict.incomingStyle.breakpointId) ??
      conflict.incomingStyle.breakpointId;
    const incomingBreakpointLabel =
      mappedIncomingBreakpointId !== conflict.existingStyle.breakpointId
        ? getBreakpointLabel(
            breakpoints.get(mappedIncomingBreakpointId) ??
              incomingBreakpointsById.get(conflict.incomingStyle.breakpointId),
            conflict.incomingStyle.breakpointId
          )
        : undefined;
    return {
      ...conflict,
      breakpointLabel,
      ...(incomingBreakpointLabel === undefined
        ? {}
        : { incomingBreakpointLabel }),
      ...(incomingAssetNames === undefined ? {} : { incomingAssetNames }),
    };
  });
};

export const getRootKeyframesSnapshot = (
  data: Pick<
    WebstudioData,
    "styles" | "styleSources" | "styleSourceSelections"
  >,
  keyframeNames: ReadonlySet<string>
) => {
  const rootLocalIds = getRootLocalStyleSourceIds({
    styleSources: data.styleSources,
    styleSourceSelections: data.styleSourceSelections,
  });
  const rootLocalOrder = new Map(
    rootLocalIds.map((id, index) => [id, index] as const)
  );
  return Array.from(data.styles.values())
    .filter(
      (style) =>
        rootLocalOrder.has(style.styleSourceId) &&
        isKeyframesDecl(style) &&
        keyframeNames.has(getKeyframesName(style.property))
    )
    .map(
      (style) =>
        [
          rootLocalOrder.get(style.styleSourceId) ?? -1,
          getStyleDeclKey(style),
          style.value,
        ] as const
    )
    .sort((left, right) => left[1].localeCompare(right[1]));
};

export const getConflictKeyframeNames = (
  conflicts: readonly RootStyleConflict[]
) =>
  new Set(
    conflicts.flatMap(({ incomingStyle }) =>
      isKeyframesDecl(incomingStyle)
        ? [getKeyframesName(incomingStyle.property)]
        : []
    )
  );

export const resolveRootStyleConflicts = async ({
  fragment,
  targetData,
  getLatestData = () => targetData,
  source,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
  getLatestData?: () => WebstudioData | undefined;
  source?: RootStyleConflictDialogSource;
}): Promise<RootStyleConflictDialogResult | undefined> => {
  const stable = await promptStableRootStyleConflicts({
    initialData: targetData,
    getLatestData,
    detectConflicts: (data) =>
      detectFragmentRootStyleConflicts({ fragment, targetData: data }),
    allowKeepBoth: false,
    source,
    incomingBreakpoints: fragment.breakpoints,
    incomingAssets: fragment.assets,
  });
  if (stable.status === "abort") {
    return "cancel";
  }
  return stable.resolution === "keepBoth" ? "ours" : stable.resolution;
};

type DetectedRootStyleConflicts =
  | RootStyleConflict[]
  | {
      conflicts: RootStyleConflict[];
      incomingBreakpoints?: readonly Breakpoint[];
      incomingAssets?: readonly Asset[];
    };

const unpackDetectedConflicts = (
  detected: DetectedRootStyleConflicts,
  fallbackBreakpoints?: readonly Breakpoint[],
  fallbackAssets?: readonly Asset[]
) =>
  Array.isArray(detected)
    ? {
        conflicts: detected,
        incomingBreakpoints: fallbackBreakpoints,
        incomingAssets: fallbackAssets,
      }
    : {
        conflicts: detected.conflicts,
        incomingBreakpoints:
          detected.incomingBreakpoints ?? fallbackBreakpoints,
        incomingAssets: detected.incomingAssets ?? fallbackAssets,
      };

export const promptStableRootStyleConflicts = async ({
  initialData,
  getLatestData,
  detectConflicts,
  allowKeepBoth = true,
  source,
  incomingBreakpoints,
  incomingAssets,
}: {
  initialData: WebstudioData;
  getLatestData: () => WebstudioData | undefined;
  detectConflicts: (targetData: WebstudioData) => DetectedRootStyleConflicts;
  allowKeepBoth?: boolean;
  source?: RootStyleConflictDialogSource;
  incomingBreakpoints?: readonly Breakpoint[];
  incomingAssets?: readonly Asset[];
}): Promise<
  | {
      status: "proceed";
      resolution: FragmentRootStyleConflictResolution | undefined;
      targetData: WebstudioData;
      conflicts: RootStyleConflict[];
    }
  | { status: "abort" }
> => {
  let targetData = initialData;
  let detected = unpackDetectedConflicts(
    detectConflicts(targetData),
    incomingBreakpoints,
    incomingAssets
  );

  while (detected.conflicts.length > 0) {
    const shownKeyframesSnapshot = getRootKeyframesSnapshot(
      targetData,
      getConflictKeyframeNames(detected.conflicts)
    );
    const dialogConflicts = toDialogConflicts(
      detected.conflicts,
      targetData.breakpoints,
      detected.incomingBreakpoints,
      detected.incomingAssets
    );
    const resolution = allowKeepBoth
      ? await builderApi.showRootStyleConflictDialog(
          dialogConflicts,
          source === undefined
            ? { allowKeepBoth: true }
            : { allowKeepBoth: true, source }
        )
      : source === undefined
        ? await builderApi.showRootStyleConflictDialog(dialogConflicts)
        : await builderApi.showRootStyleConflictDialog(dialogConflicts, {
            allowKeepBoth: false,
            source,
          });
    if (resolution === "cancel" || resolution == null) {
      return { status: "abort" };
    }
    const latestData = getLatestData();
    if (latestData === undefined) {
      return { status: "abort" };
    }
    const latestDetected = unpackDetectedConflicts(
      detectConflicts(latestData),
      incomingBreakpoints,
      incomingAssets
    );
    if (latestDetected.conflicts.length === 0) {
      return {
        status: "proceed",
        resolution: undefined,
        targetData: latestData,
        conflicts: latestDetected.conflicts,
      };
    }
    const latestKeyframesSnapshot = getRootKeyframesSnapshot(
      latestData,
      getConflictKeyframeNames(latestDetected.conflicts)
    );
    if (
      equal(detected.conflicts, latestDetected.conflicts) &&
      equal(shownKeyframesSnapshot, latestKeyframesSnapshot)
    ) {
      return {
        status: "proceed",
        resolution,
        targetData: latestData,
        conflicts: latestDetected.conflicts,
      };
    }
    targetData = latestData;
    detected = latestDetected;
  }

  return {
    status: "proceed",
    resolution: undefined,
    targetData,
    conflicts: detected.conflicts,
  };
};
