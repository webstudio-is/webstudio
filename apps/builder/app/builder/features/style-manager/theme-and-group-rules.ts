import { validateSelector } from "@webstudio-is/css-data";
import {
  THEME_ATTRIBUTE_NAME,
  getThemeAttributeSelector,
  isSafeThemeAttributeValue,
  type Prop,
  type StyleManagerGroup,
  type StyleManagerTheme,
  type StyleSource,
} from "@webstudio-is/sdk";
import type { StyleManagerTokenEntry } from "./style-manager-state";

export { THEME_ATTRIBUTE_NAME, getThemeAttributeSelector };

/**
 * Storage-agnostic structural contract for an organizational token group.
 * Groups are organizational only (a token may belong to multiple groups) and
 * never affect CSS cascade, application, or rendering.
 */
export type StyleManagerGroupRecord = Pick<StyleManagerGroup, "id" | "name"> & {
  tokenIds: ReadonlyArray<StyleSource["id"]>;
};

/**
 * Storage-agnostic structural contract for a Style Manager theme.
 * A theme bundles 0..N existing Webstudio tokens without duplicating token
 * declarations or creating a second rendering model.
 */
export type StyleManagerThemeRecord = Pick<StyleManagerTheme, "id" | "name"> & {
  tokenIds: ReadonlyArray<StyleSource["id"]>;
};

export type ThemeNameValidationError =
  | { type: "required" }
  | { type: "invalid" }
  | { type: "duplicate"; conflictingThemeId: string };

export type GroupNameValidationError =
  | { type: "required" }
  | { type: "duplicate"; conflictingGroupId: string };

export const isValidThemeAttributeValue = (value: string): boolean => {
  if (isSafeThemeAttributeValue(value) === false) {
    return false;
  }
  const selectorValidation = validateSelector(
    getThemeAttributeSelector(value),
    { allowDescendants: false }
  );
  return (
    selectorValidation.success === true &&
    selectorValidation.type === "attribute"
  );
};

/**
 * Validate a theme name for creation or rename:
 * - non-empty
 * - produces a valid `[data-theme="..."]` selector
 * - unique across existing themes (case-insensitive, excluding `currentThemeId`)
 */
export const validateThemeName = ({
  name,
  currentThemeId,
  themes,
}: {
  name: string;
  currentThemeId?: string;
  themes: ReadonlyArray<Pick<StyleManagerThemeRecord, "id" | "name">>;
}): ThemeNameValidationError | undefined => {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { type: "required" };
  }
  if (isValidThemeAttributeValue(trimmed) === false) {
    return { type: "invalid" };
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = themes.find(
    (theme) =>
      theme.id !== currentThemeId &&
      theme.name.trim().toLowerCase() === normalized
  );
  if (duplicate !== undefined) {
    return { type: "duplicate", conflictingThemeId: duplicate.id };
  }
};

export type SharedThemeTokenInfo = {
  tokenId: StyleSource["id"];
  otherThemeIds: string[];
  otherThemeNames: string[];
};

export type ThemeDeletionImpact = {
  themeId: string;
  themeName: string;
  tokenIds: StyleSource["id"][];
  exclusiveTokenIds: StyleSource["id"][];
  sharedTokens: SharedThemeTokenInfo[];
  instanceUsageCountByTokenId: ReadonlyMap<StyleSource["id"], number>;
};

/**
 * Compute the impact of deleting a theme, distinguishing tokens exclusive to
 * the deleted theme from tokens shared with other themes and reporting current
 * canvas instance usage counts when token entries are provided.
 */
export const analyzeThemeDeletion = ({
  themeId,
  themes,
  tokens,
}: {
  themeId: string;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
  tokens?: ReadonlyArray<Pick<StyleManagerTokenEntry, "id" | "usageCount">>;
}): ThemeDeletionImpact | undefined => {
  const targetTheme = themes.find((theme) => theme.id === themeId);
  if (targetTheme === undefined) {
    return;
  }

  const uniqueTokenIds = Array.from(new Set(targetTheme.tokenIds));
  const otherThemes = themes.filter((theme) => theme.id !== themeId);
  const usageByTokenId = new Map<StyleSource["id"], number>();
  if (tokens !== undefined) {
    for (const token of tokens) {
      usageByTokenId.set(token.id, token.usageCount);
    }
  }

  const exclusiveTokenIds: StyleSource["id"][] = [];
  const sharedTokens: SharedThemeTokenInfo[] = [];
  const instanceUsageCountByTokenId = new Map<StyleSource["id"], number>();

  for (const tokenId of uniqueTokenIds) {
    const otherMatches = otherThemes.filter((theme) =>
      theme.tokenIds.includes(tokenId)
    );
    if (otherMatches.length > 0) {
      sharedTokens.push({
        tokenId,
        otherThemeIds: otherMatches.map((theme) => theme.id),
        otherThemeNames: otherMatches.map((theme) => theme.name),
      });
    } else {
      exclusiveTokenIds.push(tokenId);
    }
    instanceUsageCountByTokenId.set(tokenId, usageByTokenId.get(tokenId) ?? 0);
  }

  return {
    themeId: targetTheme.id,
    themeName: targetTheme.name,
    tokenIds: uniqueTokenIds,
    exclusiveTokenIds,
    sharedTokens,
    instanceUsageCountByTokenId,
  };
};

export const validateGroupName = ({
  name,
  currentGroupId,
  groups,
}: {
  name: string;
  currentGroupId?: string;
  groups: ReadonlyArray<Pick<StyleManagerGroupRecord, "id" | "name">>;
}): GroupNameValidationError | undefined => {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { type: "required" };
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = groups.find(
    (group) =>
      group.id !== currentGroupId &&
      group.name.trim().toLowerCase() === normalized
  );
  if (duplicate !== undefined) {
    return { type: "duplicate", conflictingGroupId: duplicate.id };
  }
};

export const getTokenGroups = (
  tokenId: StyleSource["id"],
  groups: ReadonlyArray<StyleManagerGroupRecord>
): StyleManagerGroupRecord[] =>
  groups.filter((group) => group.tokenIds.includes(tokenId));

export const getGroupMembershipMap = (
  groups: ReadonlyArray<StyleManagerGroupRecord>
): Map<StyleSource["id"], StyleManagerGroupRecord[]> => {
  const map = new Map<StyleSource["id"], StyleManagerGroupRecord[]>();
  for (const group of groups) {
    for (const tokenId of new Set(group.tokenIds)) {
      const list = map.get(tokenId) ?? [];
      list.push(group);
      map.set(tokenId, list);
    }
  }
  return map;
};

export const getTokensInGroup = (
  groupId: string,
  groups: ReadonlyArray<StyleManagerGroupRecord>,
  tokens: ReadonlyArray<StyleManagerTokenEntry>
): StyleManagerTokenEntry[] => {
  const group = groups.find((entry) => entry.id === groupId);
  if (group === undefined) {
    return [];
  }
  const memberSet = new Set(group.tokenIds);
  return tokens.filter((token) => memberSet.has(token.id));
};

export const getUngroupedTokens = (
  groups: ReadonlyArray<StyleManagerGroupRecord>,
  tokens: ReadonlyArray<StyleManagerTokenEntry>
): StyleManagerTokenEntry[] => {
  const groupedTokenIds = new Set<StyleSource["id"]>();
  for (const group of groups) {
    for (const tokenId of group.tokenIds) {
      groupedTokenIds.add(tokenId);
    }
  }
  return tokens.filter((token) => groupedTokenIds.has(token.id) === false);
};

export const toggleTokenGroupMembership = (
  group: StyleManagerGroupRecord,
  tokenId: StyleSource["id"]
): StyleSource["id"][] => {
  if (group.tokenIds.includes(tokenId)) {
    return group.tokenIds.filter((id) => id !== tokenId);
  }
  return [...group.tokenIds, tokenId];
};

export const pruneDeletedTokensFromGroups = <
  Group extends StyleManagerGroupRecord,
>(
  groups: ReadonlyArray<Group>,
  deletedTokenIds: ReadonlySet<StyleSource["id"]>
): Group[] =>
  groups.map((group) => {
    const nextTokenIds = group.tokenIds.filter(
      (tokenId) => deletedTokenIds.has(tokenId) === false
    );
    if (nextTokenIds.length === group.tokenIds.length) {
      return group;
    }
    return {
      ...group,
      tokenIds: nextTokenIds,
    };
  });

export const pruneDeletedTokensFromThemes = <
  Theme extends StyleManagerThemeRecord,
>(
  themes: ReadonlyArray<Theme>,
  deletedTokenIds: ReadonlySet<StyleSource["id"]>
): Theme[] =>
  themes.map((theme) => {
    const nextTokenIds = theme.tokenIds.filter(
      (tokenId) => deletedTokenIds.has(tokenId) === false
    );
    if (nextTokenIds.length === theme.tokenIds.length) {
      return theme;
    }
    return {
      ...theme,
      tokenIds: nextTokenIds,
    };
  });

export const getThemeReferencedTokenIds = (
  themes: ReadonlyArray<StyleManagerThemeRecord>
): Set<StyleSource["id"]> => {
  const tokenIds = new Set<StyleSource["id"]>();
  for (const theme of themes) {
    for (const tokenId of theme.tokenIds) {
      tokenIds.add(tokenId);
    }
  }
  return tokenIds;
};

export const getThemesForToken = (
  tokenId: StyleSource["id"],
  themes: ReadonlyArray<StyleManagerThemeRecord>
): StyleManagerThemeRecord[] =>
  themes.filter((theme) => theme.tokenIds.includes(tokenId));

export const getThemeMembershipMap = (
  themes: ReadonlyArray<StyleManagerThemeRecord>
): Map<StyleSource["id"], StyleManagerThemeRecord[]> => {
  const map = new Map<StyleSource["id"], StyleManagerThemeRecord[]>();
  for (const theme of themes) {
    for (const tokenId of new Set(theme.tokenIds)) {
      const list = map.get(tokenId) ?? [];
      list.push(theme);
      map.set(tokenId, list);
    }
  }
  return map;
};

/**
 * Determine whether a token is unused in rendering:
 * neither attached to any instance nor bundled in any theme.
 * Organizational groups intentionally do not mark a token as used.
 */
export const isTokenUnusedInProject = ({
  token,
  themes,
}: {
  token: Pick<StyleManagerTokenEntry, "id" | "usageCount">;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
}): boolean => {
  if (token.usageCount > 0) {
    return false;
  }
  return themes.some((theme) => theme.tokenIds.includes(token.id)) === false;
};

export type ThemeCssRuleSpec = {
  themeId: string;
  themeName: string;
  selector: string;
  tokenIds: StyleSource["id"][];
};

/**
 * Derive ordered `[data-theme="..."]` CSS nesting rule plans from themes.
 * Each theme applies its existing token IDs as mixins without duplicating
 * declarations or introducing a second cascade model.
 */
export const getThemeCssRuleSpecs = (
  themes: ReadonlyArray<StyleManagerThemeRecord>
): ThemeCssRuleSpec[] => {
  const specs: ThemeCssRuleSpec[] = [];
  for (const theme of themes) {
    const trimmedName = theme.name.trim();
    if (
      isValidThemeAttributeValue(trimmedName) === false ||
      theme.tokenIds.length === 0
    ) {
      continue;
    }
    specs.push({
      themeId: theme.id,
      themeName: trimmedName,
      selector: getThemeAttributeSelector(trimmedName),
      tokenIds: Array.from(new Set(theme.tokenIds)),
    });
  }
  return specs;
};

/**
 * Find static `data-theme` string props whose value matches an existing theme
 * attribute value so renaming a theme can update matching instance attributes
 * in the same atomic transaction.
 */
export const findThemeAttributePropsToRename = ({
  oldThemeValue,
  props,
}: {
  oldThemeValue: string;
  props: Iterable<Prop>;
}): Array<Extract<Prop, { type: "string" }>> => {
  const matches: Array<Extract<Prop, { type: "string" }>> = [];
  for (const prop of props) {
    if (
      prop.type === "string" &&
      prop.name === THEME_ATTRIBUTE_NAME &&
      prop.value === oldThemeValue
    ) {
      matches.push(prop);
    }
  }
  return matches;
};
