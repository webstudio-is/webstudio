import equal from "fast-deep-equal";
import { getKeyframesName } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  type Asset,
  type StyleDecl,
  type WebstudioData,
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
  type RootStyleConflictResolution,
} from "@webstudio-is/project-build/runtime";
import {
  getFragmentInsertTarget,
  insertWebstudioFragmentAt,
  type Insertable,
} from "../instance-utils/insert";
import {
  canCommitWebstudioData,
  getWebstudioData,
} from "../instance-utils/data";
import { builderApi } from "../builder-api";
import { $selectedPage } from "../nano-states";
import { $project } from "../sync/data-stores";
import { resolveFragmentTokenConflicts } from "../resolve-token-conflicts";
import { promptStableRootStyleConflicts } from "../resolve-root-style-conflicts";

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

const getApprovedExistingStyles = (conflicts: readonly RootStyleConflict[]) =>
  new Map(
    conflicts.map(({ existingStyle }) => [
      getStyleDeclKey(existingStyle),
      existingStyle.value,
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
  const keyframeNames = new Set(
    conflicts.flatMap(({ incomingStyle }) =>
      isKeyframesDecl(incomingStyle)
        ? [getKeyframesName(incomingStyle.property)]
        : []
    )
  );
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

export type RootStyleConflictResolutionSession<
  Resolution extends FragmentRootStyleConflictResolution =
    FragmentRootStyleConflictResolution,
> = {
  fragment: WebstudioFragment;
  initialProjectId: string | undefined;
  initialPageId: string | undefined;
  allowKeepBoth: boolean;
  requireSelectedPage: boolean;
  applyResolutionToFragment: boolean;
  resolution: Resolution | undefined;
  approvedExistingStyles: ReadonlyMap<string, StyleDecl["value"]>;
  keepBothBaseNameBySuffixedName: ReadonlyMap<string, string>;
};

export function resolveFragmentRootStyleConflictsSession(
  fragment: WebstudioFragment,
  options: {
    keyframeBaseNames?: ReadonlyMap<string, string>;
    allowKeepBoth: false;
    requireSelectedPage?: boolean;
    applyResolutionToFragment?: boolean;
  }
): Promise<
  RootStyleConflictResolutionSession<RootStyleConflictResolution> | undefined
>;
export function resolveFragmentRootStyleConflictsSession(
  fragment: WebstudioFragment,
  options?: {
    keyframeBaseNames?: ReadonlyMap<string, string>;
    allowKeepBoth?: boolean;
    requireSelectedPage?: boolean;
    applyResolutionToFragment?: boolean;
  }
): Promise<RootStyleConflictResolutionSession | undefined>;
export async function resolveFragmentRootStyleConflictsSession(
  fragment: WebstudioFragment,
  options?: {
    keyframeBaseNames?: ReadonlyMap<string, string>;
    allowKeepBoth?: boolean;
    requireSelectedPage?: boolean;
    applyResolutionToFragment?: boolean;
  }
): Promise<RootStyleConflictResolutionSession | undefined> {
  const initialProjectId = $project.get()?.id;
  const initialPageId = $selectedPage.get()?.id;
  const allowKeepBoth = options?.allowKeepBoth ?? true;
  const requireSelectedPage = options?.requireSelectedPage ?? true;
  const applyResolutionToFragment = options?.applyResolutionToFragment ?? true;
  const emptySession = (): RootStyleConflictResolutionSession => ({
    fragment,
    initialProjectId,
    initialPageId,
    allowKeepBoth,
    requireSelectedPage,
    applyResolutionToFragment,
    resolution: undefined,
    approvedExistingStyles: new Map(),
    keepBothBaseNameBySuffixedName: new Map(),
  });
  if (hasFragmentRootStyles(fragment) === false) {
    return emptySession();
  }
  if (canCommitWebstudioData() === false) {
    return undefined;
  }
  const promptParams = {
    initialData: getWebstudioData(),
    getLatestData: () =>
      canCommitWebstudioData() &&
      $project.get()?.id === initialProjectId &&
      (requireSelectedPage === false ||
        $selectedPage.get()?.id === initialPageId)
        ? getWebstudioData()
        : undefined,
    detectConflicts: (targetData: WebstudioData) => ({
      conflicts: detectFragmentRootStyleConflicts({ fragment, targetData }),
      incomingBreakpoints: fragment.breakpoints,
      incomingAssets: fragment.assets,
    }),
  };
  const stable = allowKeepBoth
    ? await promptStableRootStyleConflicts({
        ...promptParams,
        allowKeepBoth: true,
      })
    : await promptStableRootStyleConflicts({
        ...promptParams,
        allowKeepBoth: false,
      });
  if (stable.status === "abort") {
    return undefined;
  }
  if (stable.resolution === undefined) {
    return emptySession();
  }
  const keepBothBaseNameBySuffixedName = new Map<string, string>();
  const resolvedFragment = applyResolutionToFragment
    ? resolveFragmentRootStyleConflicts({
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
      })
    : fragment;
  return {
    fragment: resolvedFragment,
    initialProjectId,
    initialPageId,
    allowKeepBoth,
    requireSelectedPage,
    applyResolutionToFragment,
    resolution: stable.resolution,
    approvedExistingStyles:
      stable.resolution === "theirs" || applyResolutionToFragment === false
        ? getApprovedExistingStyles(stable.conflicts)
        : new Map(),
    keepBothBaseNameBySuffixedName,
  };
}

export function revalidateFragmentRootStyleConflictsBeforeInsert<
  Resolution extends FragmentRootStyleConflictResolution =
    FragmentRootStyleConflictResolution,
>(params: {
  fragment: WebstudioFragment;
  session: RootStyleConflictResolutionSession<Resolution>;
  importedAssets?: ReadonlyMap<Asset["id"], Asset>;
}): Promise<
  | {
      fragment: WebstudioFragment;
      resolution: Resolution | undefined;
    }
  | undefined
>;
export async function revalidateFragmentRootStyleConflictsBeforeInsert({
  fragment,
  session,
  importedAssets,
}: {
  fragment: WebstudioFragment;
  session: RootStyleConflictResolutionSession;
  importedAssets?: ReadonlyMap<Asset["id"], Asset>;
}): Promise<
  | {
      fragment: WebstudioFragment;
      resolution: FragmentRootStyleConflictResolution | undefined;
    }
  | undefined
> {
  if (hasFragmentRootStyles(fragment) === false) {
    return { fragment, resolution: undefined };
  }
  if (
    canCommitWebstudioData() === false ||
    $project.get()?.id !== session.initialProjectId ||
    (session.requireSelectedPage &&
      $selectedPage.get()?.id !== session.initialPageId)
  ) {
    return undefined;
  }
  const latestData = getWebstudioData();
  const latestConflicts = detectFragmentRootStyleConflicts({
    fragment,
    targetData: latestData,
  });
  if (latestConflicts.length === 0) {
    return { fragment, resolution: undefined };
  }
  if (
    (session.resolution === "theirs" ||
      (session.applyResolutionToFragment === false &&
        session.resolution === "ours")) &&
    latestConflicts.every(({ existingStyle }) => {
      const approvedValue = session.approvedExistingStyles.get(
        getStyleDeclKey(existingStyle)
      );
      return (
        approvedValue !== undefined && equal(existingStyle.value, approvedValue)
      );
    }) &&
    isExpectedIncomingRootStyles({
      fragment,
      session,
      conflicts: latestConflicts,
      importedAssets,
    })
  ) {
    return { fragment, resolution: session.resolution };
  }

  // If the user already chose Keep Both and any previously generated suffixed
  // keyframe names collided during a later async step, re-suffix those
  // keyframes against current state first so we neither drop them nor prompt
  // about them again; only re-prompt if genuinely new conflicts remain.
  let candidateFragment = fragment;
  const keepBothBaseNameBySuffixedName = new Map(
    session.keepBothBaseNameBySuffixedName
  );
  if (
    session.resolution === "keepBoth" &&
    keepBothBaseNameBySuffixedName.size > 0
  ) {
    const collidingSuffixedNames = new Set(
      latestConflicts
        .flatMap(({ incomingStyle }) =>
          isKeyframesDecl(incomingStyle)
            ? [getKeyframesName(incomingStyle.property)]
            : []
        )
        .filter((name) => keepBothBaseNameBySuffixedName.has(name))
    );
    if (collidingSuffixedNames.size > 0) {
      candidateFragment = resolveFragmentRootStyleConflicts({
        fragment: candidateFragment,
        targetData: latestData,
        resolution: "keepBoth",
        onlyKeyframeNames: collidingSuffixedNames,
        keyframeBaseNames: keepBothBaseNameBySuffixedName,
        onKeyframeRename: (oldName, newName) => {
          const baseName =
            keepBothBaseNameBySuffixedName.get(oldName) ?? oldName;
          keepBothBaseNameBySuffixedName.delete(oldName);
          keepBothBaseNameBySuffixedName.set(newName, baseName);
        },
      });
      const remainingConflicts = detectFragmentRootStyleConflicts({
        fragment: candidateFragment,
        targetData: latestData,
      });
      if (remainingConflicts.length === 0) {
        return { fragment: candidateFragment, resolution: undefined };
      }
    }
  }

  const nextSession = await resolveFragmentRootStyleConflictsSession(
    candidateFragment,
    {
      keyframeBaseNames: keepBothBaseNameBySuffixedName,
      allowKeepBoth: session.allowKeepBoth,
      requireSelectedPage: session.requireSelectedPage,
      applyResolutionToFragment: session.applyResolutionToFragment,
    }
  );
  if (nextSession === undefined) {
    return undefined;
  }
  return {
    fragment: nextSession.fragment,
    resolution: nextSession.resolution,
  };
}

export const insertFragmentWithConflictResolution = async (
  fragment: WebstudioFragment,
  insertable?: Insertable,
  options?: Parameters<typeof insertWebstudioFragmentAt>[3]
) => {
  if (
    canCommitWebstudioData() === false ||
    hasFragmentData(fragment) === false
  ) {
    return false;
  }
  if (
    fragment.children.length > 0 &&
    getFragmentInsertTarget(fragment, insertable, options) === undefined
  ) {
    return false;
  }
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
  const revalidated = await revalidateFragmentRootStyleConflictsBeforeInsert({
    fragment: rootStyleSession.fragment,
    session: rootStyleSession,
  });
  if (revalidated === undefined) {
    return false;
  }
  return insertWebstudioFragmentAt(
    revalidated.fragment,
    insertable,
    conflictResolution,
    {
      ...options,
      ...(revalidated.resolution === undefined
        ? {}
        : { rootStyleConflictResolution: revalidated.resolution }),
    }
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
