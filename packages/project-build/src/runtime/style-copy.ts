import {
  createLocalKeyframesName,
  getLocalKeyframesCustomName,
  getKeyframesName,
  isKeyframesProperty,
  isLegacyLocalKeyframesName,
  isLocalKeyframesName,
  isStatelessKeyframesState,
  toKeyframesProperty,
  toValue,
} from "@webstudio-is/css-engine";
import { renameAnimationNamesInStyleValue } from "@webstudio-is/css-data";
import {
  createId,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type Instance,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
  type StyleSourceSelections,
  type StyleSources,
  type Styles,
} from "@webstudio-is/sdk";
import { getUniqueNameWithSuffix } from "./style-utils";

const createNanoId = () => createId("nano");

export type ConflictResolution = "ours" | "theirs" | "merge";
export type RootStyleConflictResolution = "ours" | "theirs";

export type RootStyleConflict = {
  existingStyle: StyleDecl;
  incomingStyle: StyleDecl;
};

export const isGlobalKeyframesDecl = (
  style: Pick<StyleDecl, "property" | "state">
): boolean =>
  isKeyframesProperty(style.property) &&
  isLocalKeyframesName(getKeyframesName(style.property)) === false &&
  isStatelessKeyframesState(style.state);

const getLocalKeyframeName = (
  property: StyleDecl["property"]
): string | undefined => {
  if (isKeyframesProperty(property) === false) {
    return undefined;
  }
  const name = getKeyframesName(property);
  return isLocalKeyframesName(name) || isLegacyLocalKeyframesName(name)
    ? name
    : undefined;
};

const groupLocalKeyframesBySource = (
  styleDecls: Iterable<StyleDecl>,
  includeSourceId: (styleSourceId: StyleSource["id"]) => boolean
): Map<StyleSource["id"], Array<{ styleDecl: StyleDecl; name: string }>> => {
  const grouped = new Map<
    StyleSource["id"],
    Array<{ styleDecl: StyleDecl; name: string }>
  >();
  for (const styleDecl of styleDecls) {
    if (includeSourceId(styleDecl.styleSourceId) === false) {
      continue;
    }
    const name = getLocalKeyframeName(styleDecl.property);
    if (name === undefined) {
      continue;
    }
    let list = grouped.get(styleDecl.styleSourceId);
    if (list === undefined) {
      list = [];
      grouped.set(styleDecl.styleSourceId, list);
    }
    list.push({ styleDecl, name });
  }
  return grouped;
};

const getFragmentRootStyleSets = ({
  styleSources,
  styleSourceSelections,
}: {
  styleSources: StyleSource[];
  styleSourceSelections: StyleSourceSelection[];
}) => {
  const rootValues =
    styleSourceSelections.find(
      (selection) => selection.instanceId === ROOT_INSTANCE_ID
    )?.values ?? [];
  const localIds = new Set(
    styleSources
      .filter((styleSource) => styleSource.type === "local")
      .map((styleSource) => styleSource.id)
  );
  const rootSelectionIds = new Set(rootValues);
  const rootLocalIds = new Set(rootValues.filter((id) => localIds.has(id)));
  return { rootValues, rootSelectionIds, rootLocalIds };
};

const isFragmentRootStyleDecl = (
  style: Pick<StyleDecl, "styleSourceId" | "property" | "state">,
  {
    rootSelectionIds,
    rootLocalIds,
  }: {
    rootSelectionIds: ReadonlySet<StyleSource["id"]>;
    rootLocalIds: ReadonlySet<StyleSource["id"]>;
  }
): boolean =>
  isGlobalKeyframesDecl(style)
    ? rootSelectionIds.has(style.styleSourceId)
    : rootLocalIds.has(style.styleSourceId);

export const hasFragmentRootStyles = (fragment: {
  styleSources: StyleSource[];
  styleSourceSelections: StyleSourceSelection[];
  styles: StyleDecl[];
}): boolean => {
  const rootStyleSets = getFragmentRootStyleSets(fragment);
  if (rootStyleSets.rootSelectionIds.size === 0) {
    return false;
  }
  return fragment.styles.some((style) =>
    isFragmentRootStyleDecl(style, rootStyleSets)
  );
};

export const buildLocalKeyframeRenameMap = (
  styleDecls: Iterable<StyleDecl>,
  createNewId: () => string = createNanoId
): Map<string, string> => {
  const renameMap = new Map<string, string>();
  for (const styleDecl of styleDecls) {
    const name = getLocalKeyframeName(styleDecl.property);
    if (name === undefined || renameMap.has(name)) {
      continue;
    }
    renameMap.set(
      name,
      createLocalKeyframesName(createNewId(), getLocalKeyframesCustomName(name))
    );
  }
  return renameMap;
};

export const applyKeyframeRename = (
  styleDecl: StyleDecl,
  renameMap: ReadonlyMap<string, string> | undefined
): Pick<StyleDecl, "property" | "value"> => {
  if (renameMap === undefined || renameMap.size === 0) {
    return { property: styleDecl.property, value: styleDecl.value };
  }
  if (isKeyframesProperty(styleDecl.property)) {
    const renamed = renameMap.get(getKeyframesName(styleDecl.property));
    if (renamed !== undefined) {
      return { property: toKeyframesProperty(renamed), value: styleDecl.value };
    }
    return { property: styleDecl.property, value: styleDecl.value };
  }
  return {
    property: styleDecl.property,
    value: renameAnimationNamesInStyleValue(
      styleDecl.property,
      styleDecl.value,
      renameMap
    ),
  };
};

const collectWinningRootGlobalKeyframes = ({
  fragmentStyles,
  mergedBreakpointIds,
  incomingOrder,
  resolveSourceId,
}: {
  fragmentStyles: StyleDecl[];
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
  incomingOrder: readonly StyleSource["id"][];
  resolveSourceId?: (
    styleSourceId: StyleSource["id"]
  ) => StyleSource["id"] | undefined;
}) => {
  const winners = new Map<
    string,
    {
      styleDecl: StyleDecl;
      targetSourceId: StyleSource["id"];
      targetBreakpointId: Breakpoint["id"];
      orderIndex: number;
    }
  >();
  for (const styleDecl of fragmentStyles) {
    if (isGlobalKeyframesDecl(styleDecl) === false) {
      continue;
    }
    const orderIndex = incomingOrder.lastIndexOf(styleDecl.styleSourceId);
    if (orderIndex === -1) {
      continue;
    }
    const targetSourceId = resolveSourceId
      ? resolveSourceId(styleDecl.styleSourceId)
      : styleDecl.styleSourceId;
    if (targetSourceId === undefined) {
      continue;
    }
    const targetBreakpointId =
      mergedBreakpointIds.get(styleDecl.breakpointId) ?? styleDecl.breakpointId;
    const key = `${targetBreakpointId}:${styleDecl.property}`;
    const existing = winners.get(key);
    if (existing === undefined || orderIndex >= existing.orderIndex) {
      winners.set(key, {
        styleDecl,
        targetSourceId,
        targetBreakpointId,
        orderIndex,
      });
    }
  }
  return winners;
};

export const detectRootStyleConflicts = ({
  fragmentStyleSources,
  fragmentStyleSourceSelections,
  fragmentStyles,
  existingStyleSources,
  existingStyleSourceSelections,
  existingStyles,
  mergedBreakpointIds,
}: {
  fragmentStyleSources: StyleSource[];
  fragmentStyleSourceSelections: StyleSourceSelection[];
  fragmentStyles: StyleDecl[];
  existingStyleSources: StyleSources;
  existingStyleSourceSelections: StyleSourceSelections;
  existingStyles: Styles;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
}): RootStyleConflict[] => {
  const incomingRootStyleSets = getFragmentRootStyleSets({
    styleSources: fragmentStyleSources,
    styleSourceSelections: fragmentStyleSourceSelections,
  });
  const existingRootSelection =
    existingStyleSourceSelections.get(ROOT_INSTANCE_ID);
  const existingRootStyleSourceIds = existingRootSelection?.values ?? [];
  let existingStyleSourceId: StyleSource["id"] | undefined;
  for (const id of existingRootStyleSourceIds) {
    if (existingStyleSources.get(id)?.type === "local") {
      existingStyleSourceId = id;
    }
  }
  if (
    incomingRootStyleSets.rootSelectionIds.size === 0 ||
    existingRootStyleSourceIds.length === 0
  ) {
    return [];
  }

  const conflicts: RootStyleConflict[] = [];
  if (existingStyleSourceId !== undefined) {
    for (const incomingStyle of fragmentStyles) {
      if (
        isGlobalKeyframesDecl(incomingStyle) ||
        incomingRootStyleSets.rootLocalIds.has(incomingStyle.styleSourceId) ===
          false
      ) {
        continue;
      }
      const targetBreakpointId =
        mergedBreakpointIds.get(incomingStyle.breakpointId) ??
        incomingStyle.breakpointId;
      const existingStyle = existingStyles.get(
        getStyleDeclKey({
          ...incomingStyle,
          styleSourceId: existingStyleSourceId,
          breakpointId: targetBreakpointId,
        })
      );
      if (
        existingStyle !== undefined &&
        toValue(existingStyle.value) !== toValue(incomingStyle.value)
      ) {
        conflicts.push({ existingStyle, incomingStyle });
      }
    }
  }
  const incomingGlobalKeyframesWinners = collectWinningRootGlobalKeyframes({
    fragmentStyles,
    mergedBreakpointIds,
    incomingOrder: incomingRootStyleSets.rootValues,
  });
  for (const {
    styleDecl: incomingStyle,
    targetBreakpointId,
  } of incomingGlobalKeyframesWinners.values()) {
    let existingStyle: StyleDecl | undefined;
    for (
      let index = existingRootStyleSourceIds.length - 1;
      index >= 0;
      index -= 1
    ) {
      const candidate = existingStyles.get(
        getStyleDeclKey({
          ...incomingStyle,
          styleSourceId: existingRootStyleSourceIds[index],
          breakpointId: targetBreakpointId,
          state: undefined,
        })
      );
      if (candidate !== undefined) {
        existingStyle = candidate;
        break;
      }
    }
    if (
      existingStyle !== undefined &&
      toValue(existingStyle.value) !== toValue(incomingStyle.value)
    ) {
      conflicts.push({ existingStyle, incomingStyle });
    }
  }
  return conflicts;
};

export const getStyleSourceStylesSignature = (
  styleSourceId: StyleSource["id"],
  styles: StyleDecl[],
  breakpoints: Map<Breakpoint["id"], Breakpoint>,
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>
): string => {
  const tokenStyles = styles
    .filter((decl) => decl.styleSourceId === styleSourceId)
    .map((decl) => {
      // Get merged breakpoint id to ensure consistent comparison
      const breakpointId =
        mergedBreakpointIds.get(decl.breakpointId) ?? decl.breakpointId;
      const breakpoint = breakpoints.get(breakpointId);
      const breakpointKey = breakpoint
        ? JSON.stringify({ minWidth: breakpoint.minWidth })
        : "base";
      const state = decl.state ?? "";
      return `${breakpointKey}|${state}|${decl.property}:${toValue(decl.value)}`;
    })
    .sort()
    .join(";");
  return tokenStyles;
};

/**
 * Check if a token with the same name and matching styles already exists.
 * Returns the existing token if found, undefined otherwise.
 */
export const findTokenWithMatchingStyles = ({
  tokenName,
  tokenStyles,
  existingTokens,
  existingStyles,
  breakpoints,
  mergedBreakpointIds,
}: {
  tokenName: string;
  tokenStyles: StyleDecl[];
  existingTokens: StyleSource[];
  existingStyles: StyleDecl[];
  breakpoints: Map<Breakpoint["id"], Breakpoint>;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
}):
  | {
      hasConflict: false;
      matchingToken: Extract<StyleSource, { type: "token" }>;
    }
  | { hasConflict: true; matchingToken: undefined }
  | { hasConflict: false; matchingToken: undefined } => {
  // Find tokens with the same name
  const tokensWithSameName = existingTokens.filter(
    (token): token is Extract<StyleSource, { type: "token" }> =>
      token.type === "token" && token.name === tokenName
  );

  if (tokensWithSameName.length === 0) {
    return { hasConflict: false, matchingToken: undefined };
  }

  // Get the signature of the token we're checking
  // Use a temporary ID since we're just comparing styles
  const tempId = "temp";
  const signature = getStyleSourceStylesSignature(
    tempId,
    tokenStyles.map((style) => ({ ...style, styleSourceId: tempId })),
    breakpoints,
    mergedBreakpointIds
  );

  // Check if any existing token with the same name has matching styles
  for (const existing of tokensWithSameName) {
    const existingSignature = getStyleSourceStylesSignature(
      existing.id,
      existingStyles,
      breakpoints,
      mergedBreakpointIds
    );
    if (existingSignature === signature) {
      return { hasConflict: false, matchingToken: existing };
    }
  }

  // Same name but different styles = conflict
  return { hasConflict: true, matchingToken: undefined };
};

export type TokenConflict = {
  tokenName: string;
  fragmentTokenId: StyleSource["id"];
  fragmentToken: Extract<StyleSource, { type: "token" }>;
  existingToken: Extract<StyleSource, { type: "token" }>;
};

/**
 * Detect all token conflicts before insertion.
 * Returns an array of conflicts where fragment tokens have the same name but different styles than existing tokens.
 */
export const detectTokenConflicts = ({
  fragmentStyleSources,
  fragmentStyles,
  referenceTokenIds,
  existingStyleSources,
  existingStyles,
  breakpoints,
  mergedBreakpointIds,
}: {
  fragmentStyleSources: StyleSource[];
  fragmentStyles: StyleDecl[];
  referenceTokenIds?: Set<string>;
  existingStyleSources: StyleSources;
  existingStyles: Styles;
  breakpoints: Map<Breakpoint["id"], Breakpoint>;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
}): TokenConflict[] => {
  const conflicts: TokenConflict[] = [];
  const comparedTokens = Array.from(existingStyleSources.values());
  const comparedStyles = Array.from(existingStyles.values());

  for (const styleSource of fragmentStyleSources) {
    if (
      styleSource.type !== "token" ||
      referenceTokenIds?.has(styleSource.id)
    ) {
      continue;
    }

    const result = findTokenWithMatchingStyles({
      tokenName: styleSource.name,
      tokenStyles: fragmentStyles.filter(
        (decl) => decl.styleSourceId === styleSource.id
      ),
      existingTokens: comparedTokens,
      existingStyles: comparedStyles,
      breakpoints,
      mergedBreakpointIds,
    });

    if (result.hasConflict) {
      // Find the first existing token with the same name for display purposes
      const existingToken = comparedTokens.find(
        (token) => token.type === "token" && token.name === styleSource.name
      );
      if (existingToken && existingToken.type === "token") {
        conflicts.push({
          tokenName: styleSource.name,
          fragmentTokenId: styleSource.id,
          fragmentToken: styleSource,
          existingToken,
        });
      }
      continue;
    }

    if (result.matchingToken === undefined) {
      comparedTokens.push(styleSource);
      comparedStyles.push(
        ...fragmentStyles.filter(
          (declaration) => declaration.styleSourceId === styleSource.id
        )
      );
    }
  }

  return conflicts;
};

/**
 * Style Source Conflict Resolution Rules:
 *
 * When inserting a fragment with style sources (tokens), the following rules determine whether to reuse,
 * rename, or create new style sources:
 *
 * 1. Same name + Same styles → Reuse existing style source (no new style source created)
 * 2. Same name + Different styles → Add counter suffix (e.g., "myToken-1", "myToken-2") OR use existing based on onConflict
 * 3. Different name + Same styles → Insert as new style source with its own name
 * 4. Different name + Different styles → Insert as new style source normally
 * 5. Name collision safeguard → Always add counter suffix if name already exists
 * 6. Style comparison → Only compares CSS signatures when style source names match
 *
 * All new style sources receive a fresh UUID to prevent ID collisions. The styleSourceIdMap tracks
 * originalFragmentStyleSourceId → newStyleSourceId (or existingStyleSourceId if reused) to ensure all
 * references (styles, styleSourceSelections) are updated correctly.
 */
export const insertStyleSources = ({
  fragmentStyleSources,
  fragmentStyles,
  referencedTokenIds,
  existingStyleSources,
  existingStyles,
  breakpoints,
  mergedBreakpointIds,
  conflictResolution = "theirs",
  createId = createNanoId,
}: {
  fragmentStyleSources: StyleSource[];
  fragmentStyles: StyleDecl[];
  referencedTokenIds?: Map<string, string>;
  existingStyleSources: StyleSources;
  existingStyles: Styles;
  breakpoints: Map<Breakpoint["id"], Breakpoint>;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
  /** How to handle conflicts: "theirs" = add suffix (keep incoming), "ours" = use existing token, "merge" = merge styles (theirs overrides ours) */
  conflictResolution?: ConflictResolution;
  createId?: () => string;
}): {
  styleSourceIds: Set<StyleSource["id"]>;
  styleSourceIdMap: Map<StyleSource["id"], StyleSource["id"]>;
  updatedStyleSources: StyleSources;
} => {
  // Build a map of existing tokens by name
  const existingTokensByName = new Map<string, StyleSource[]>();

  for (const styleSource of existingStyleSources.values()) {
    if (styleSource.type !== "token") {
      continue;
    }
    const tokensWithName = existingTokensByName.get(styleSource.name) ?? [];
    tokensWithName.push(styleSource);
    existingTokensByName.set(styleSource.name, tokensWithName);
  }

  const styleSourceIds = new Set<StyleSource["id"]>();
  const styleSourceIdMap = new Map<StyleSource["id"], StyleSource["id"]>(); // old id -> new id
  const updatedStyleSources = new Map(existingStyleSources);
  const comparedStyles = new Map(existingStyles);

  const trackIncomingStyles = (fromId: string, toId: string) => {
    for (const declaration of fragmentStyles) {
      if (declaration.styleSourceId !== fromId) {
        continue;
      }
      const tracked = {
        ...declaration,
        styleSourceId: toId,
        breakpointId:
          mergedBreakpointIds.get(declaration.breakpointId) ??
          declaration.breakpointId,
      };
      comparedStyles.set(getStyleDeclKey(tracked), tracked);
    }
  };

  for (const styleSource of fragmentStyleSources) {
    if (styleSource.type !== "token") {
      continue;
    }

    const originalFragmentTokenId = styleSource.id;
    const referencedTokenId = referencedTokenIds?.get(originalFragmentTokenId);
    if (referencedTokenId !== undefined) {
      styleSourceIdMap.set(originalFragmentTokenId, referencedTokenId);
      continue;
    }
    const newTokenId = createId();

    // Check if there's an existing token with the same name
    const tokensWithSameName = existingTokensByName.get(styleSource.name);

    if (tokensWithSameName && tokensWithSameName.length > 0) {
      // Same name exists - compare styles to decide if we can reuse
      const result = findTokenWithMatchingStyles({
        tokenName: styleSource.name,
        tokenStyles: fragmentStyles.filter(
          (decl) => decl.styleSourceId === originalFragmentTokenId
        ),
        existingTokens: tokensWithSameName,
        existingStyles: Array.from(comparedStyles.values()),
        breakpoints,
        mergedBreakpointIds,
      });

      if (result.matchingToken) {
        // Same name AND same styles -> reuse existing token
        styleSourceIdMap.set(originalFragmentTokenId, result.matchingToken.id);
        continue; // Don't insert, reuse existing
      }

      if (result.hasConflict) {
        // Same name but different styles
        if (conflictResolution === "ours") {
          // Use the existing token instead of creating a new one
          const existingToken = tokensWithSameName[0];
          if (existingToken.type !== "token") {
            continue;
          }
          styleSourceIdMap.set(originalFragmentTokenId, existingToken.id);
          continue; // Don't insert, use existing
        } else if (conflictResolution === "merge") {
          // Merge: keep existing token name/id, but merge styles (theirs overrides ours)
          const existingToken = tokensWithSameName[0];
          if (existingToken.type !== "token") {
            continue;
          }

          // Map the fragment token to the existing token
          styleSourceIdMap.set(originalFragmentTokenId, existingToken.id);

          // Mark the existing token for style insertion
          // This will allow the fragment styles to be added/merged
          styleSourceIds.add(originalFragmentTokenId);
          trackIncomingStyles(originalFragmentTokenId, existingToken.id);
          continue;
        } else {
          // Default: add counter suffix
          const newName = getUniqueNameWithSuffix(
            styleSource.name,
            Array.from(updatedStyleSources.values())
              .filter((source) => source.type === "token")
              .map((source) => source.name)
          );
          const newStyleSource = {
            ...styleSource,
            id: newTokenId,
            name: newName,
          };
          styleSourceIds.add(originalFragmentTokenId);
          updatedStyleSources.set(newTokenId, newStyleSource);
          styleSourceIdMap.set(originalFragmentTokenId, newTokenId);
          trackIncomingStyles(originalFragmentTokenId, newTokenId);

          // Add to tracking maps
          const tokensWithNewName = existingTokensByName.get(newName) ?? [];
          tokensWithNewName.push(newStyleSource);
          existingTokensByName.set(newName, tokensWithNewName);
          continue;
        }
      }
    }

    // Different name (or no existing tokens) -> insert with new ID
    const newStyleSource = { ...styleSource, id: newTokenId };
    styleSourceIds.add(originalFragmentTokenId);
    updatedStyleSources.set(newTokenId, newStyleSource);
    styleSourceIdMap.set(originalFragmentTokenId, newTokenId);
    trackIncomingStyles(originalFragmentTokenId, newTokenId);

    // Add to tracking maps
    const tokensWithName = existingTokensByName.get(styleSource.name) ?? [];
    tokensWithName.push(newStyleSource);
    existingTokensByName.set(styleSource.name, tokensWithName);
  }

  return {
    styleSourceIds,
    styleSourceIdMap,
    updatedStyleSources,
  };
};

export const insertTokenStyleSources = ({
  fragmentStyleSources,
  fragmentStyles,
  referencedTokenIds,
  styleSources,
  styles,
  breakpoints,
  mergedBreakpointIds,
  conflictResolution = "theirs",
  createId = createNanoId,
}: {
  fragmentStyleSources: StyleSource[];
  fragmentStyles: StyleDecl[];
  referencedTokenIds?: Map<string, string>;
  styleSources: StyleSources;
  styles: Styles;
  breakpoints: Map<Breakpoint["id"], Breakpoint>;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
  conflictResolution?: ConflictResolution;
  createId?: () => string;
}) => {
  const { styleSourceIds, styleSourceIdMap, updatedStyleSources } =
    insertStyleSources({
      fragmentStyleSources,
      fragmentStyles,
      referencedTokenIds,
      existingStyleSources: styleSources,
      existingStyles: styles,
      breakpoints,
      mergedBreakpointIds,
      conflictResolution,
      createId,
    });

  for (const [id, styleSource] of updatedStyleSources) {
    styleSources.set(id, styleSource);
  }

  const localKeyframeOwners = new Map<string, Set<StyleSource["id"]>>();
  const recordLocalKeyframeOwner = (
    name: string,
    ownerId: StyleSource["id"]
  ) => {
    let owners = localKeyframeOwners.get(name);
    if (owners === undefined) {
      owners = new Set();
      localKeyframeOwners.set(name, owners);
    }
    owners.add(ownerId);
  };
  for (const styleDecl of styles.values()) {
    const name = getLocalKeyframeName(styleDecl.property);
    if (name !== undefined) {
      recordLocalKeyframeOwner(name, styleDecl.styleSourceId);
    }
  }
  const clonedTokenKeyframeRenames = new Map<string, Map<string, string>>();
  const localKeyframesByTokenSourceId = groupLocalKeyframesBySource(
    fragmentStyles,
    (styleSourceId) => styleSourceIds.has(styleSourceId)
  );
  for (const [sourceId, entries] of localKeyframesByTokenSourceId) {
    const targetId = styleSourceIdMap.get(sourceId) ?? sourceId;
    const colliding = entries
      .filter(({ name }) => {
        const owners = localKeyframeOwners.get(name);
        return owners !== undefined && owners.has(targetId) === false;
      })
      .map(({ styleDecl }) => styleDecl);
    const renameMap =
      colliding.length > 0
        ? buildLocalKeyframeRenameMap(colliding, createId)
        : undefined;
    if (renameMap !== undefined) {
      clonedTokenKeyframeRenames.set(sourceId, renameMap);
    }
    for (const { name } of entries) {
      recordLocalKeyframeOwner(renameMap?.get(name) ?? name, targetId);
    }
  }

  for (const styleDecl of fragmentStyles) {
    if (styleSourceIds.has(styleDecl.styleSourceId) === false) {
      continue;
    }
    const renamed = applyKeyframeRename(
      styleDecl,
      clonedTokenKeyframeRenames.get(styleDecl.styleSourceId)
    );
    const newStyleDecl: StyleDecl = {
      ...styleDecl,
      property: renamed.property,
      value: renamed.value,
      breakpointId:
        mergedBreakpointIds.get(styleDecl.breakpointId) ??
        styleDecl.breakpointId,
      styleSourceId:
        styleSourceIdMap.get(styleDecl.styleSourceId) ??
        styleDecl.styleSourceId,
    };
    styles.set(getStyleDeclKey(newStyleDecl), newStyleDecl);
  }

  return styleSourceIdMap;
};

/**
 * Insert local style sources for portal content without changing IDs.
 * Portal content IDs are preserved to avoid data bloat.
 */
export const insertPortalLocalStyleSources = ({
  fragmentStyleSources,
  fragmentStyleSourceSelections,
  fragmentStyles,
  instanceIds,
  styleSources,
  styleSourceSelections,
  styles,
  styleSourceIdMap,
  mergedBreakpointIds,
}: {
  fragmentStyleSources: StyleSource[];
  fragmentStyleSourceSelections: StyleSourceSelection[];
  fragmentStyles: StyleDecl[];
  instanceIds: Set<Instance["id"]>;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
  styleSourceIdMap: Map<StyleSource["id"], StyleSource["id"]>;
  mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
}): void => {
  const instanceStyleSourceIds = new Set<StyleSource["id"]>();
  for (const styleSourceSelection of fragmentStyleSourceSelections) {
    const { instanceId } = styleSourceSelection;
    if (instanceIds.has(instanceId) === false) {
      continue;
    }
    const values = styleSourceSelection.values.map(
      (styleSourceId) => styleSourceIdMap.get(styleSourceId) ?? styleSourceId
    );
    styleSourceSelections.set(instanceId, { instanceId, values });
    for (const styleSourceId of values) {
      instanceStyleSourceIds.add(styleSourceId);
    }
  }
  const localStyleSourceIds = new Set<StyleSource["id"]>();
  for (const styleSource of fragmentStyleSources) {
    if (
      styleSource.type === "local" &&
      instanceStyleSourceIds.has(styleSource.id)
    ) {
      localStyleSourceIds.add(styleSource.id);
      styleSources.set(styleSource.id, styleSource);
    }
  }
  for (const styleDecl of fragmentStyles) {
    if (localStyleSourceIds.has(styleDecl.styleSourceId)) {
      const { breakpointId } = styleDecl;
      const newStyleDecl: StyleDecl = {
        ...styleDecl,
        breakpointId: mergedBreakpointIds.get(breakpointId) ?? breakpointId,
      };
      styles.set(getStyleDeclKey(newStyleDecl), newStyleDecl);
    }
  }
};

type InsertLocalStyleSourcesWithNewIdsOptions = {
  fragmentStyleSources: StyleSource[];
  fragmentStyleSourceSelections: StyleSourceSelection[];
  fragmentStyles: StyleDecl[];
  fragmentInstanceIds: Set<Instance["id"]>;
  newInstanceIds: Map<Instance["id"], Instance["id"]>;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
  createId?: () => string;
} & (
  | {
      contentMode: true;
      breakpoints: Map<Breakpoint["id"], Breakpoint>;
      styleSourceIdMap?: Map<StyleSource["id"], StyleSource["id"]>;
      mergedBreakpointIds?: Map<Breakpoint["id"], Breakpoint["id"]>;
    }
  | {
      contentMode?: false;
      breakpoints?: Map<Breakpoint["id"], Breakpoint>;
      styleSourceIdMap: Map<StyleSource["id"], StyleSource["id"]>;
      mergedBreakpointIds: Map<Breakpoint["id"], Breakpoint["id"]>;
    }
);

/**
 * Insert local style sources for copied fragment instances.
 * Regular mode duplicates local style sources, remaps token ids, and merges
 * :root local styles. Content mode keeps only local styles that can render with
 * existing breakpoints and reuses existing token ids.
 */
export const insertLocalStyleSourcesWithNewIds = ({
  fragmentStyleSources,
  fragmentStyleSourceSelections,
  fragmentStyles,
  fragmentInstanceIds,
  newInstanceIds,
  styleSources,
  styleSourceSelections,
  styles,
  createId = createNanoId,
  contentMode = false,
  breakpoints,
  styleSourceIdMap = new Map(),
  mergedBreakpointIds = new Map(),
}: InsertLocalStyleSourcesWithNewIdsOptions): void => {
  const newLocalStyleSources = new Map<StyleSource["id"], StyleSource>();
  for (const styleSource of fragmentStyleSources) {
    if (styleSource.type === "local") {
      newLocalStyleSources.set(styleSource.id, styleSource);
    }
  }
  const newLocalStyleSourceIds = new Map<
    StyleSource["id"],
    StyleSource["id"]
  >();
  const mergedRootLocalStyleSourceIds = new Set<StyleSource["id"]>();
  let rootCascadeContext:
    | {
        finalOrder: StyleSource["id"][];
        incomingOrder: StyleSource["id"][];
        incomingSourceIdToTargetId: Map<StyleSource["id"], StyleSource["id"]>;
      }
    | undefined;
  const copyableContentModeLocalStyleSourceIds = new Set<StyleSource["id"]>();
  if (contentMode) {
    for (const styleDecl of fragmentStyles) {
      if (
        newLocalStyleSources.has(styleDecl.styleSourceId) &&
        breakpoints?.has(styleDecl.breakpointId)
      ) {
        copyableContentModeLocalStyleSourceIds.add(styleDecl.styleSourceId);
      }
    }
  }
  for (const { instanceId, values } of fragmentStyleSourceSelections) {
    if (fragmentInstanceIds.has(instanceId) === false) {
      continue;
    }
    const newInstanceId = newInstanceIds.get(instanceId);
    if (contentMode && newInstanceId === undefined) {
      continue;
    }

    const targetInstanceId = newInstanceId ?? instanceId;
    const existingStyleSourceIds =
      styleSourceSelections.get(targetInstanceId)?.values ?? [];
    let existingLocalStyleSource;
    for (const styleSourceId of existingStyleSourceIds) {
      const styleSource = styleSources.get(styleSourceId);
      if (styleSource?.type === "local") {
        existingLocalStyleSource = styleSource;
      }
    }
    const newStyleSourceIds = [];
    for (let styleSourceId of values) {
      const newLocalStyleSource = newLocalStyleSources.get(styleSourceId);
      if (newLocalStyleSource) {
        if (
          contentMode &&
          copyableContentModeLocalStyleSourceIds.has(styleSourceId) === false
        ) {
          continue;
        }
        if (contentMode) {
          const existingNewLocalStyleSourceId = newLocalStyleSourceIds.get(
            newLocalStyleSource.id
          );
          if (existingNewLocalStyleSourceId) {
            newStyleSourceIds.push(existingNewLocalStyleSourceId);
            continue;
          }
        }
        // merge only :root styles and duplicate others
        if (
          contentMode === false &&
          instanceId === ROOT_INSTANCE_ID &&
          existingLocalStyleSource
        ) {
          // write local styles into existing local style source
          styleSourceId = existingLocalStyleSource.id;
          mergedRootLocalStyleSourceIds.add(newLocalStyleSource.id);
        } else {
          // create new local styles
          const newId = createId();
          styleSources.set(newId, { ...newLocalStyleSource, id: newId });
          styleSourceId = newId;
        }
        newLocalStyleSourceIds.set(newLocalStyleSource.id, styleSourceId);
      } else {
        // Check if this is a token that was mapped to an existing token
        const mappedTokenId = styleSourceIdMap.get(styleSourceId);
        if (mappedTokenId) {
          styleSourceId = mappedTokenId;
        }
        if (contentMode) {
          const styleSource = styleSources.get(styleSourceId);
          if (styleSource?.type !== "token") {
            continue;
          }
        }
      }
      newStyleSourceIds.push(styleSourceId);
    }
    if (contentMode && newStyleSourceIds.length === 0) {
      continue;
    }
    const mergedValues =
      contentMode === false && instanceId === ROOT_INSTANCE_ID
        ? Array.from(new Set([...existingStyleSourceIds, ...newStyleSourceIds]))
        : newStyleSourceIds;
    if (contentMode === false && instanceId === ROOT_INSTANCE_ID) {
      const incomingSourceIdToTargetId = new Map<
        StyleSource["id"],
        StyleSource["id"]
      >();
      for (const sourceId of values) {
        incomingSourceIdToTargetId.set(
          sourceId,
          newLocalStyleSourceIds.get(sourceId) ??
            styleSourceIdMap.get(sourceId) ??
            sourceId
        );
      }
      rootCascadeContext = {
        finalOrder: mergedValues,
        incomingOrder: values,
        incomingSourceIdToTargetId,
      };
    }
    styleSourceSelections.set(targetInstanceId, {
      instanceId: targetInstanceId,
      // Global root is shared by every page, so importing a fragment must
      // preserve its existing tokens and their cascade order.
      values: mergedValues,
    });
  }

  const clonedLocalKeyframeRenames = new Map<
    StyleSource["id"],
    Map<string, string>
  >();
  const localKeyframesByClonedSource = groupLocalKeyframesBySource(
    fragmentStyles,
    (styleSourceId) =>
      newLocalStyleSourceIds.has(styleSourceId) &&
      mergedRootLocalStyleSourceIds.has(styleSourceId) === false
  );
  for (const [sourceId, entries] of localKeyframesByClonedSource) {
    clonedLocalKeyframeRenames.set(
      sourceId,
      buildLocalKeyframeRenameMap(
        entries.map(({ styleDecl }) => styleDecl),
        createId
      )
    );
  }

  for (const styleDecl of fragmentStyles) {
    const { breakpointId, styleSourceId } = styleDecl;
    if (newLocalStyleSourceIds.has(styleDecl.styleSourceId)) {
      const renamed = applyKeyframeRename(
        styleDecl,
        clonedLocalKeyframeRenames.get(styleSourceId)
      );
      const newStyleDecl: StyleDecl = {
        ...styleDecl,
        property: renamed.property,
        value: renamed.value,
        styleSourceId:
          newLocalStyleSourceIds.get(styleSourceId) ?? styleSourceId,
        breakpointId: contentMode
          ? breakpointId
          : (mergedBreakpointIds.get(breakpointId) ?? breakpointId),
      };
      if (
        contentMode &&
        breakpoints?.has(newStyleDecl.breakpointId) === false
      ) {
        continue;
      }
      styles.set(getStyleDeclKey(newStyleDecl), newStyleDecl);
    }
  }

  // Clear shadowed :root global @keyframes on sources ordered after the
  // winning incoming target source so accepted incoming @keyframes take effect
  // without reordering existing :root tokens.
  if (rootCascadeContext !== undefined) {
    const { finalOrder, incomingOrder, incomingSourceIdToTargetId } =
      rootCascadeContext;
    const incomingWinners = collectWinningRootGlobalKeyframes({
      fragmentStyles,
      mergedBreakpointIds,
      incomingOrder,
      resolveSourceId: (styleSourceId) =>
        incomingSourceIdToTargetId.get(styleSourceId),
    });
    for (const {
      styleDecl,
      targetSourceId,
      targetBreakpointId,
    } of incomingWinners.values()) {
      const finalIndex = finalOrder.indexOf(targetSourceId);
      if (finalIndex === -1 || finalIndex === finalOrder.length - 1) {
        continue;
      }
      const incomingValue = toValue(styleDecl.value);
      const targetDecl = styles.get(
        getStyleDeclKey({
          ...styleDecl,
          styleSourceId: targetSourceId,
          breakpointId: targetBreakpointId,
          state: undefined,
        })
      );
      if (
        targetDecl === undefined ||
        toValue(targetDecl.value) !== incomingValue
      ) {
        continue;
      }
      for (let index = finalOrder.length - 1; index > finalIndex; index -= 1) {
        const laterSourceId = finalOrder[index];
        const shadowedKey = getStyleDeclKey({
          ...styleDecl,
          styleSourceId: laterSourceId,
          breakpointId: targetBreakpointId,
          state: undefined,
        });
        const shadowed = styles.get(shadowedKey);
        if (shadowed === undefined) {
          continue;
        }
        if (toValue(shadowed.value) === incomingValue) {
          break;
        }
        styles.delete(shadowedKey);
      }
    }
  }
};

export const collectStyleSourcesFromInstances = ({
  instanceIds,
  styleSourceSelections,
  styleSources,
  styles,
}: {
  instanceIds: Set<Instance["id"]>;
  styleSourceSelections: StyleSourceSelections;
  styleSources: StyleSources;
  styles: Styles;
}): {
  styleSourceSelectionsArray: StyleSourceSelection[];
  styleSourcesMap: StyleSources;
  stylesArray: StyleDecl[];
} => {
  const styleSourceSelectionsArray: StyleSourceSelection[] = [];
  const styleSourcesMap: StyleSources = new Map();

  for (const instanceId of instanceIds) {
    const styleSourceSelection = styleSourceSelections.get(instanceId);
    if (styleSourceSelection === undefined) {
      continue;
    }
    styleSourceSelectionsArray.push(styleSourceSelection);
    for (const styleSourceId of styleSourceSelection.values) {
      if (styleSourcesMap.has(styleSourceId)) {
        continue;
      }
      const styleSource = styleSources.get(styleSourceId);
      if (styleSource !== undefined) {
        styleSourcesMap.set(styleSourceId, styleSource);
      }
    }
  }

  const stylesArray: StyleDecl[] = [];
  for (const styleDecl of styles.values()) {
    if (styleSourcesMap.has(styleDecl.styleSourceId)) {
      stylesArray.push(styleDecl);
    }
  }

  return {
    styleSourceSelectionsArray,
    styleSourcesMap,
    stylesArray,
  };
};
