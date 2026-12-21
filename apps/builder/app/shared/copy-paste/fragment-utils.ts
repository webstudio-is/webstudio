import equal from "fast-deep-equal";
import { getKeyframesName } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  type Asset,
  type StyleDecl,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import {
  breakpointPasteLimitWarning,
  detectFragmentRootStyleConflicts,
  getFragmentRootLocalStyleSourceIds,
  hasFragmentRootStyles,
  isKeyframesDecl,
  remapFragmentAssets,
  resolveFragmentRootStyleConflicts,
  type FragmentContentModelWarning,
  type FragmentRootStyleConflictResolution,
  type RootStyleConflict,
} from "@webstudio-is/project-build/runtime";
import {
  insertWebstudioFragmentAt,
  type Insertable,
} from "../instance-utils/insert";
import { getWebstudioData } from "../instance-utils/data";
import { builderApi } from "../builder-api";
import { $selectedPage } from "../nano-states";
import { $project } from "../sync/data-stores";
import { resolveFragmentTokenConflicts } from "../resolve-token-conflicts";
import {
  getConflictKeyframeNames,
  getRootKeyframesSnapshot,
  promptStableRootStyleConflicts,
} from "../resolve-root-style-conflicts";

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

const getRootConflictTargetKey = ({
  existingStyle,
  incomingStyle,
}: RootStyleConflict) =>
  isKeyframesDecl(incomingStyle)
    ? `kf\0${getKeyframesName(incomingStyle.property)}`
    : `decl\0${existingStyle.breakpointId}\0${existingStyle.state ?? ""}\0${existingStyle.property}`;

const getRootConflictTargetSnapshot = (
  data: Parameters<typeof getRootKeyframesSnapshot>[0],
  { existingStyle, incomingStyle }: RootStyleConflict
) =>
  isKeyframesDecl(incomingStyle)
    ? getRootKeyframesSnapshot(
        data,
        new Set([getKeyframesName(incomingStyle.property)])
      )
    : existingStyle.value;

const getRootConflictTargetSnapshots = (
  data: Parameters<typeof getRootKeyframesSnapshot>[0],
  conflicts: readonly RootStyleConflict[]
) =>
  new Map(
    conflicts.map((conflict) => [
      getRootConflictTargetKey(conflict),
      getRootConflictTargetSnapshot(data, conflict),
    ])
  );

const getFragmentRootConflictSnapshot = (
  fragment: WebstudioFragment,
  keyframeNames: ReadonlySet<string>,
  nonKeyframeDeclKeys: ReadonlySet<string>
) => {
  const rootLocalIds = getFragmentRootLocalStyleSourceIds(fragment);
  const entries: Array<readonly [string, StyleDecl["value"]]> = [];
  for (const style of fragment.styles) {
    if (rootLocalIds.has(style.styleSourceId) === false) {
      continue;
    }
    const matches = isKeyframesDecl(style)
      ? keyframeNames.has(getKeyframesName(style.property))
      : nonKeyframeDeclKeys.has(getStyleDeclKey(style));
    if (matches) {
      entries.push([getStyleDeclKey(style), style.value] as const);
    }
  }
  return entries.sort(([left], [right]) => left.localeCompare(right));
};

const isExpectedIncomingRootStyles = ({
  fragment,
  session,
  conflicts,
  importedAssets,
}: {
  fragment: WebstudioFragment;
  session: RootStyleConflictResolutionSession;
  conflicts: readonly RootStyleConflict[];
  importedAssets?: ReadonlyMap<Asset["id"], Asset>;
}): boolean => {
  if (fragment === session.fragment) {
    return true;
  }
  if (
    session.fragment.assets.length === 0 ||
    importedAssets === undefined ||
    session.fragment.assets.every((asset) => importedAssets.has(asset.id)) ===
      false
  ) {
    return false;
  }
  const expectedFragment = remapFragmentAssets(
    session.fragment,
    importedAssets
  );
  const keyframeNames = getConflictKeyframeNames(conflicts);
  const nonKeyframeDeclKeys = new Set(
    conflicts
      .filter(({ incomingStyle }) => isKeyframesDecl(incomingStyle) === false)
      .map(({ incomingStyle }) => getStyleDeclKey(incomingStyle))
  );
  return equal(
    getFragmentRootConflictSnapshot(
      fragment,
      keyframeNames,
      nonKeyframeDeclKeys
    ),
    getFragmentRootConflictSnapshot(
      expectedFragment,
      keyframeNames,
      nonKeyframeDeclKeys
    )
  );
};

export type RootStyleConflictResolutionSession = {
  fragment: WebstudioFragment;
  initialProjectId: string | undefined;
  initialPageId: string | undefined;
  resolution: FragmentRootStyleConflictResolution | undefined;
  approvedRootTargets: ReadonlyMap<
    string,
    ReturnType<typeof getRootConflictTargetSnapshot>
  >;
  keepBothBaseNameBySuffixedName: ReadonlyMap<string, string>;
};

export const resolveFragmentRootStyleConflictsSession = async (
  fragment: WebstudioFragment,
  options?: { keyframeBaseNames?: ReadonlyMap<string, string> }
): Promise<RootStyleConflictResolutionSession | undefined> => {
  const initialProjectId = $project.get()?.id;
  const initialPageId = $selectedPage.get()?.id;
  const emptySession = (): RootStyleConflictResolutionSession => ({
    fragment,
    initialProjectId,
    initialPageId,
    resolution: undefined,
    approvedRootTargets: new Map(),
    keepBothBaseNameBySuffixedName: new Map(),
  });
  if (hasFragmentRootStyles(fragment) === false) {
    return emptySession();
  }
  const stable = await promptStableRootStyleConflicts({
    initialData: getWebstudioData(),
    getLatestData: () =>
      $project.get()?.id === initialProjectId &&
      $selectedPage.get()?.id === initialPageId
        ? getWebstudioData()
        : undefined,
    detectConflicts: (targetData) =>
      detectFragmentRootStyleConflicts({ fragment, targetData }),
  });
  if (stable.status === "abort") {
    return undefined;
  }
  if (stable.resolution === undefined) {
    return emptySession();
  }
  const keepBothBaseNameBySuffixedName = new Map<string, string>();
  const resolvedFragment = resolveFragmentRootStyleConflicts({
    fragment,
    targetData: stable.targetData,
    resolution: stable.resolution,
    keyframeBaseNames: options?.keyframeBaseNames,
    onKeyframeRename: (oldName, newName) => {
      keepBothBaseNameBySuffixedName.set(
        newName,
        options?.keyframeBaseNames?.get(oldName) ?? oldName
      );
    },
  });
  return {
    fragment: resolvedFragment,
    initialProjectId,
    initialPageId,
    resolution: stable.resolution,
    approvedRootTargets:
      stable.resolution === "theirs"
        ? getRootConflictTargetSnapshots(stable.targetData, stable.conflicts)
        : new Map(),
    keepBothBaseNameBySuffixedName,
  };
};

export const revalidateFragmentRootStyleConflictsBeforeInsert = async ({
  fragment,
  session,
  importedAssets,
}: {
  fragment: WebstudioFragment;
  session: RootStyleConflictResolutionSession;
  importedAssets?: ReadonlyMap<Asset["id"], Asset>;
}): Promise<WebstudioFragment | undefined> => {
  if (hasFragmentRootStyles(fragment) === false) {
    return fragment;
  }
  if (
    $project.get()?.id !== session.initialProjectId ||
    $selectedPage.get()?.id !== session.initialPageId
  ) {
    return undefined;
  }
  const latestData = getWebstudioData();
  const latestConflicts = detectFragmentRootStyleConflicts({
    fragment,
    targetData: latestData,
  });
  if (latestConflicts.length === 0) {
    return fragment;
  }
  if (
    session.resolution === "theirs" &&
    latestConflicts.every((conflict) => {
      const approvedTarget = session.approvedRootTargets.get(
        getRootConflictTargetKey(conflict)
      );
      return (
        approvedTarget !== undefined &&
        equal(
          getRootConflictTargetSnapshot(latestData, conflict),
          approvedTarget
        )
      );
    }) &&
    isExpectedIncomingRootStyles({
      fragment,
      session,
      conflicts: latestConflicts,
      importedAssets,
    })
  ) {
    return fragment;
  }

  // If the user already chose Keep Both and only a generated suffixed keyframe
  // name collided during a later async step, re-suffix against current state
  // without showing a duplicate prompt.
  if (
    session.resolution === "keepBoth" &&
    latestConflicts.every(
      ({ incomingStyle }) =>
        isKeyframesDecl(incomingStyle) &&
        session.keepBothBaseNameBySuffixedName.has(
          getKeyframesName(incomingStyle.property)
        )
    )
  ) {
    return resolveFragmentRootStyleConflicts({
      fragment,
      targetData: latestData,
      resolution: "keepBoth",
      keyframeBaseNames: session.keepBothBaseNameBySuffixedName,
    });
  }

  const nextSession = await resolveFragmentRootStyleConflictsSession(fragment, {
    keyframeBaseNames: session.keepBothBaseNameBySuffixedName,
  });
  return nextSession?.fragment;
};

export const insertFragmentWithConflictResolution = async (
  fragment: WebstudioFragment,
  insertable?: Insertable,
  options?: Parameters<typeof insertWebstudioFragmentAt>[3]
) => {
  const rootStyleSession =
    await resolveFragmentRootStyleConflictsSession(fragment);
  if (rootStyleSession === undefined) {
    return false;
  }
  const conflictResolution = await resolveFragmentTokenConflicts(
    rootStyleSession.fragment
  );
  if (conflictResolution === "cancel") {
    return false;
  }
  const finalFragment = await revalidateFragmentRootStyleConflictsBeforeInsert({
    fragment: rootStyleSession.fragment,
    session: rootStyleSession,
  });
  if (finalFragment === undefined) {
    return false;
  }
  return insertWebstudioFragmentAt(
    finalFragment,
    insertable,
    conflictResolution,
    options
  );
};

export const insertFragmentWithBreakpointWarning = (
  fragment: WebstudioFragment,
  insertable?: Insertable
) =>
  insertFragmentWithConflictResolution(fragment, insertable, {
    allowContentModelWarnings: true,
    onContentModelWarnings: reportFragmentContentModelWarnings,
    onBreakpointLimitMerge: () => {
      builderApi.toast.warn(breakpointPasteLimitWarning);
    },
  });
