import equal from "fast-deep-equal";
import { getKeyframesName } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  type WebstudioFragment,
  type WebstudioData,
} from "@webstudio-is/sdk";
import {
  detectFragmentRootStyleConflicts,
  getRootLocalStyleSourceIds,
  isKeyframesDecl,
  type FragmentRootStyleConflictResolution,
  type RootStyleConflict,
} from "@webstudio-is/project-build/runtime";
import { builderApi } from "./builder-api";
import type {
  RootStyleConflictDialogResult,
  RootStyleConflictDialogSource,
} from "./root-style-conflict-dialog";

const toDialogConflicts = (
  conflicts: readonly RootStyleConflict[],
  breakpoints: WebstudioData["breakpoints"]
) =>
  conflicts.map((conflict) => ({
    ...conflict,
    breakpointLabel:
      breakpoints.get(conflict.existingStyle.breakpointId)?.label ??
      conflict.existingStyle.breakpointId,
  }));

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
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
}): Promise<RootStyleConflictDialogResult | undefined> => {
  const conflicts = detectFragmentRootStyleConflicts({ fragment, targetData });
  if (conflicts.length === 0) {
    return;
  }
  return builderApi.showRootStyleConflictDialog(
    toDialogConflicts(conflicts, targetData.breakpoints)
  );
};

export const promptStableRootStyleConflicts = async ({
  initialData,
  getLatestData,
  detectConflicts,
  source,
}: {
  initialData: WebstudioData;
  getLatestData: () => WebstudioData | undefined;
  detectConflicts: (targetData: WebstudioData) => RootStyleConflict[];
  source?: RootStyleConflictDialogSource;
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
  let conflicts = detectConflicts(targetData);

  while (conflicts.length > 0) {
    const shownKeyframesSnapshot = getRootKeyframesSnapshot(
      targetData,
      getConflictKeyframeNames(conflicts)
    );
    const resolution = await builderApi.showRootStyleConflictDialog(
      toDialogConflicts(conflicts, targetData.breakpoints),
      source === undefined
        ? { allowKeepBoth: true }
        : { allowKeepBoth: true, source }
    );
    if (resolution === "cancel" || resolution == null) {
      return { status: "abort" };
    }
    const latestData = getLatestData();
    if (latestData === undefined) {
      return { status: "abort" };
    }
    const latestConflicts = detectConflicts(latestData);
    if (latestConflicts.length === 0) {
      return {
        status: "proceed",
        resolution: undefined,
        targetData: latestData,
        conflicts: latestConflicts,
      };
    }
    const latestKeyframesSnapshot = getRootKeyframesSnapshot(
      latestData,
      getConflictKeyframeNames(latestConflicts)
    );
    if (
      equal(conflicts, latestConflicts) &&
      equal(shownKeyframesSnapshot, latestKeyframesSnapshot)
    ) {
      return {
        status: "proceed",
        resolution,
        targetData: latestData,
        conflicts: latestConflicts,
      };
    }
    targetData = latestData;
    conflicts = latestConflicts;
  }

  return {
    status: "proceed",
    resolution: undefined,
    targetData,
    conflicts,
  };
};
