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
  type RootStyleConflict,
} from "@webstudio-is/project-build/runtime";
import { builderApi } from "./builder-api";
import type {
  FragmentRootStyleConflictDialogResult,
  RootStyleConflictDialogResult,
  RootStyleConflictDialogSource,
} from "./root-style-conflict-dialog";

type PromptRootStyleConflicts = {
  (params: {
    conflicts: RootStyleConflict[];
    breakpoints: WebstudioData["breakpoints"];
    allowKeepBoth?: false;
    source?: RootStyleConflictDialogSource;
  }): Promise<RootStyleConflictDialogResult | undefined>;
  (params: {
    conflicts: RootStyleConflict[];
    breakpoints: WebstudioData["breakpoints"];
    allowKeepBoth: true;
    source?: RootStyleConflictDialogSource;
  }): Promise<FragmentRootStyleConflictDialogResult | undefined>;
};

export const promptRootStyleConflicts: PromptRootStyleConflicts = (async ({
  conflicts,
  breakpoints,
  allowKeepBoth,
  source,
}: {
  conflicts: RootStyleConflict[];
  breakpoints: WebstudioData["breakpoints"];
  allowKeepBoth?: boolean;
  source?: RootStyleConflictDialogSource;
}) => {
  if (conflicts.length === 0) {
    return;
  }
  const dialogConflicts = conflicts.map((conflict) => ({
    ...conflict,
    breakpointLabel:
      breakpoints.get(conflict.existingStyle.breakpointId)?.label ??
      conflict.existingStyle.breakpointId,
  }));
  if (allowKeepBoth === true) {
    return builderApi.showRootStyleConflictDialog(
      dialogConflicts,
      source === undefined
        ? { allowKeepBoth: true }
        : { allowKeepBoth: true, source }
    );
  }
  if (source !== undefined) {
    return builderApi.showRootStyleConflictDialog(dialogConflicts, { source });
  }
  return builderApi.showRootStyleConflictDialog(dialogConflicts);
}) as PromptRootStyleConflicts;

type ResolveRootStyleConflicts = {
  (params: {
    fragment: WebstudioFragment;
    targetData: WebstudioData;
    allowKeepBoth?: false;
    source?: RootStyleConflictDialogSource;
  }): Promise<RootStyleConflictDialogResult | undefined>;
  (params: {
    fragment: WebstudioFragment;
    targetData: WebstudioData;
    allowKeepBoth: true;
    source?: RootStyleConflictDialogSource;
  }): Promise<FragmentRootStyleConflictDialogResult | undefined>;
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

export const resolveRootStyleConflicts: ResolveRootStyleConflicts = (async ({
  fragment,
  targetData,
  allowKeepBoth,
  source,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
  allowKeepBoth?: boolean;
  source?: RootStyleConflictDialogSource;
}) => {
  const conflicts = detectFragmentRootStyleConflicts({ fragment, targetData });
  if (allowKeepBoth === true) {
    return promptRootStyleConflicts({
      conflicts,
      breakpoints: targetData.breakpoints,
      allowKeepBoth: true,
      source,
    });
  }
  return promptRootStyleConflicts({
    conflicts,
    breakpoints: targetData.breakpoints,
    source,
  });
}) as ResolveRootStyleConflicts;
