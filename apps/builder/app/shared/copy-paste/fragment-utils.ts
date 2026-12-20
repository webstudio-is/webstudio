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
  promptRootStyleConflicts,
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

const getKeyframeConflicts = (conflicts: readonly RootStyleConflict[]) =>
  conflicts.filter(({ incomingStyle }) => isKeyframesDecl(incomingStyle));

const getKeyframeTargetSnapshots = (
  data: Parameters<typeof getRootKeyframesSnapshot>[0],
  keyframeNames: ReadonlySet<string>
) =>
  new Map(
    Array.from(keyframeNames, (name) => [
      name,
      getRootKeyframesSnapshot(data, new Set([name])),
    ])
  );

const getFragmentRootKeyframesSnapshot = (
  fragment: WebstudioFragment,
  keyframeNames: ReadonlySet<string>
) => {
  const rootLocalIds = getFragmentRootLocalStyleSourceIds(fragment);
  const entries: Array<readonly [string, StyleDecl["value"]]> = [];
  for (const style of fragment.styles) {
    if (
      rootLocalIds.has(style.styleSourceId) &&
      isKeyframesDecl(style) &&
      keyframeNames.has(getKeyframesName(style.property))
    ) {
      entries.push([getStyleDeclKey(style), style.value] as const);
    }
  }
  return entries.sort(([left], [right]) => left.localeCompare(right));
};

const isExpectedIncomingKeyframes = ({
  fragment,
  session,
  keyframeNames,
  importedAssets,
}: {
  fragment: WebstudioFragment;
  session: RootStyleConflictResolutionSession;
  keyframeNames: ReadonlySet<string>;
  importedAssets?: ReadonlyMap<Asset["id"], Asset>;
}): boolean => {
  let expectedFragment = session.fragment;
  if (fragment !== session.fragment) {
    if (
      session.fragment.assets.length === 0 ||
      importedAssets === undefined ||
      session.fragment.assets.every((asset) => importedAssets.has(asset.id)) ===
        false
    ) {
      return false;
    }
    expectedFragment = remapFragmentAssets(session.fragment, importedAssets);
  }
  return equal(
    getFragmentRootKeyframesSnapshot(fragment, keyframeNames),
    getFragmentRootKeyframesSnapshot(expectedFragment, keyframeNames)
  );
};

const getKeepBothBaseNameBySuffixedName = ({
  beforeFragment,
  afterFragment,
  previousBaseNames,
}: {
  beforeFragment: WebstudioFragment;
  afterFragment: WebstudioFragment;
  previousBaseNames?: ReadonlyMap<string, string>;
}): Map<string, string> => {
  const beforeRootIds = getFragmentRootLocalStyleSourceIds(beforeFragment);
  const beforeNames: string[] = [];
  for (const style of beforeFragment.styles) {
    if (beforeRootIds.has(style.styleSourceId) && isKeyframesDecl(style)) {
      beforeNames.push(getKeyframesName(style.property));
    }
  }
  const afterRootIds = getFragmentRootLocalStyleSourceIds(afterFragment);
  const afterNames: string[] = [];
  for (const style of afterFragment.styles) {
    if (afterRootIds.has(style.styleSourceId) && isKeyframesDecl(style)) {
      afterNames.push(getKeyframesName(style.property));
    }
  }
  const baseNameBySuffixedName = new Map<string, string>();
  if (beforeNames.length !== afterNames.length) {
    return baseNameBySuffixedName;
  }
  for (let index = 0; index < beforeNames.length; index += 1) {
    const beforeName = beforeNames[index];
    const afterName = afterNames[index];
    if (beforeName !== afterName) {
      baseNameBySuffixedName.set(
        afterName,
        previousBaseNames?.get(beforeName) ?? beforeName
      );
    }
  }
  return baseNameBySuffixedName;
};

export type RootStyleConflictResolutionSession = {
  fragment: WebstudioFragment;
  initialProjectId: string | undefined;
  initialPageId: string | undefined;
  resolution: FragmentRootStyleConflictResolution | undefined;
  approvedKeyframeTargets: ReadonlyMap<
    string,
    ReturnType<typeof getRootKeyframesSnapshot>
  >;
  keepBothBaseNameBySuffixedName: ReadonlyMap<string, string>;
};

export const resolveFragmentRootStyleConflictsSession = async (
  fragment: WebstudioFragment,
  options?: { keyframeBaseNames?: ReadonlyMap<string, string> }
): Promise<RootStyleConflictResolutionSession | undefined> => {
  const initialProjectId = $project.get()?.id;
  const initialPageId = $selectedPage.get()?.id;
  if (hasFragmentRootStyles(fragment) === false) {
    return {
      fragment,
      initialProjectId,
      initialPageId,
      resolution: undefined,
      approvedKeyframeTargets: new Map(),
      keepBothBaseNameBySuffixedName: new Map(),
    };
  }
  let targetData = getWebstudioData();
  let conflicts = detectFragmentRootStyleConflicts({ fragment, targetData });

  while (conflicts.length > 0) {
    const shownKeyframesSnapshot = getRootKeyframesSnapshot(
      targetData,
      getConflictKeyframeNames(conflicts)
    );
    const rootStyleConflictResolution = await promptRootStyleConflicts({
      conflicts,
      breakpoints: targetData.breakpoints,
      allowKeepBoth: true,
    });
    if (
      rootStyleConflictResolution === "cancel" ||
      rootStyleConflictResolution === undefined
    ) {
      return undefined;
    }
    if (
      $project.get()?.id !== initialProjectId ||
      $selectedPage.get()?.id !== initialPageId
    ) {
      return undefined;
    }
    const latestData = getWebstudioData();
    const latestConflicts = detectFragmentRootStyleConflicts({
      fragment,
      targetData: latestData,
    });
    if (latestConflicts.length === 0) {
      return {
        fragment,
        initialProjectId,
        initialPageId,
        resolution: undefined,
        approvedKeyframeTargets: new Map(),
        keepBothBaseNameBySuffixedName: new Map(),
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
      const resolvedFragment = resolveFragmentRootStyleConflicts({
        fragment,
        targetData: latestData,
        resolution: rootStyleConflictResolution,
        keyframeBaseNames: options?.keyframeBaseNames,
      });
      const approvedKeyframeTargets =
        rootStyleConflictResolution === "theirs"
          ? getKeyframeTargetSnapshots(
              latestData,
              getConflictKeyframeNames(latestConflicts)
            )
          : new Map();
      return {
        fragment: resolvedFragment,
        initialProjectId,
        initialPageId,
        resolution: rootStyleConflictResolution,
        approvedKeyframeTargets,
        keepBothBaseNameBySuffixedName:
          rootStyleConflictResolution === "keepBoth"
            ? getKeepBothBaseNameBySuffixedName({
                beforeFragment: fragment,
                afterFragment: resolvedFragment,
                previousBaseNames: options?.keyframeBaseNames,
              })
            : new Map(),
      };
    }
    targetData = latestData;
    conflicts = latestConflicts;
  }

  return {
    fragment,
    initialProjectId,
    initialPageId,
    resolution: undefined,
    approvedKeyframeTargets: new Map(),
    keepBothBaseNameBySuffixedName: new Map(),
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
  const latestKeyframeConflicts = getKeyframeConflicts(latestConflicts);
  if (latestKeyframeConflicts.length === 0) {
    return fragment;
  }
  const latestConflictKeyframeNames = getConflictKeyframeNames(
    latestKeyframeConflicts
  );
  if (
    session.resolution === "theirs" &&
    Array.from(latestConflictKeyframeNames).every((name) => {
      const approvedTargetSnapshot = session.approvedKeyframeTargets.get(name);
      if (approvedTargetSnapshot === undefined) {
        return false;
      }
      return equal(
        getRootKeyframesSnapshot(latestData, new Set([name])),
        approvedTargetSnapshot
      );
    }) &&
    isExpectedIncomingKeyframes({
      fragment,
      session,
      keyframeNames: latestConflictKeyframeNames,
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
    latestKeyframeConflicts.length > 0 &&
    latestConflicts.length === latestKeyframeConflicts.length &&
    latestKeyframeConflicts.every(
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

export const resolveFragmentRootStyleConflictsInteractive = async (
  fragment: WebstudioFragment
): Promise<WebstudioFragment | undefined> => {
  const session = await resolveFragmentRootStyleConflictsSession(fragment);
  return session?.fragment;
};

export const insertFragmentWithBreakpointWarning = async (
  fragment: WebstudioFragment,
  insertable?: Insertable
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
    {
      allowContentModelWarnings: true,
      onContentModelWarnings: reportFragmentContentModelWarnings,
      onBreakpointLimitMerge: () => {
        builderApi.toast.warn(breakpointPasteLimitWarning);
      },
    }
  );
};
