import { useCallback, useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import type { CustomProperty, StyleValue } from "@webstudio-is/css-engine";
import type {
  CssVariableType,
  Instance,
  StyleDecl,
  StyleSource,
  StyleSourceToken,
} from "@webstudio-is/sdk";
import {
  clearStyleManagerTokenStyles,
  createStyleManagerGroup,
  createStyleManagerTheme,
  createStyleManagerToken,
  defineRootCssVariable,
  deleteCssVariable,
  deleteCssVariableDefinition,
  deleteStyleManagerGroup,
  deleteStyleManagerTheme,
  deleteStyleManagerTokens,
  deleteStyleSource,
  deleteUnusedCssVariables,
  deleteUnusedTokens,
  renameCssVariable,
  renameStyleSource,
  setCssVariableDefinitionType,
  setStyleManagerActiveTheme,
  setStyleSourceLocked,
  updateCssVariableDefinition,
  updateStyleManagerGroup,
  updateStyleManagerTheme,
} from "./style-manager-actions";
import { $props } from "~/shared/sync/data-stores";
import {
  $styleManagerActiveTheme,
  $styleManagerActiveThemeId,
  $styleManagerBaseBreakpointId,
  $styleManagerCssVariables,
  $styleManagerGroups,
  $styleManagerThemes,
  $styleManagerTokens,
  filterStyleManagerCssVariables,
  filterStyleManagerTokens,
  getStyleManagerCssVariableByName,
  getStyleManagerTokenById,
  getThemeForInstance,
  type StyleManagerCssVariableEntry,
  type StyleManagerTokenEntry,
} from "./style-manager-state";
import {
  analyzeThemeDeletion,
  getGroupMembershipMap,
  getThemeMembershipMap,
  getThemeReferencedTokenIds,
  getTokensInGroup,
  getUngroupedTokens,
  type StyleManagerGroupRecord,
  type StyleManagerThemeRecord,
  type ThemeDeletionImpact,
} from "./theme-and-group-rules";

export type StyleManagerTokenGroupFilter =
  | { type: "all" }
  | { type: "ungrouped" }
  | { type: "group"; groupId: string };

export type UseStyleManagerControllerInput = {
  /**
   * Optional organizational groups supplied by a future persisted contract.
   * Passing nothing preserves existing token-only behavior with zero schema changes.
   */
  groups?: ReadonlyArray<StyleManagerGroupRecord>;
  /**
   * Optional theme records supplied by a future persisted contract.
   * Used only for read-only views and deletion impact analysis.
   */
  themes?: ReadonlyArray<StyleManagerThemeRecord>;
  initialSearchQuery?: string;
};

export type UseStyleManagerControllerResult = {
  baseBreakpointId: string;
  tokens: ReadonlyArray<StyleManagerTokenEntry>;
  filteredTokens: ReadonlyArray<StyleManagerTokenEntry>;
  cssVariables: ReadonlyArray<StyleManagerCssVariableEntry>;
  filteredCssVariables: ReadonlyArray<StyleManagerCssVariableEntry>;
  groups: ReadonlyArray<StyleManagerGroupRecord>;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
  activeThemeId: string | undefined;
  activeTheme: StyleManagerThemeRecord | undefined;
  groupsByTokenId: ReadonlyMap<StyleSource["id"], StyleManagerGroupRecord[]>;
  themesByTokenId: ReadonlyMap<StyleSource["id"], StyleManagerThemeRecord[]>;
  themeReferencedTokenIds: ReadonlySet<StyleSource["id"]>;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  tokenGroupFilter: StyleManagerTokenGroupFilter;
  setTokenGroupFilter: (filter: StyleManagerTokenGroupFilter) => void;
  selectedTokenId: StyleSourceToken["id"] | undefined;
  selectedToken: StyleManagerTokenEntry | undefined;
  selectToken: (tokenId: StyleSourceToken["id"] | undefined) => void;
  selectedCssVariableProperty: CustomProperty | undefined;
  selectedCssVariable: StyleManagerCssVariableEntry | undefined;
  selectCssVariable: (property: CustomProperty | undefined) => void;
  getThemeDeletionImpact: (themeId: string) => ThemeDeletionImpact | undefined;
  getInstanceActiveTheme: (
    instanceId?: Instance["id"]
  ) => StyleManagerThemeRecord | undefined;
  actions: {
    createToken: typeof createStyleManagerToken;
    renameToken: typeof renameStyleSource;
    setTokenLocked: typeof setStyleSourceLocked;
    deleteToken: typeof deleteStyleSource;
    deleteTokens: typeof deleteStyleManagerTokens;
    clearTokenStyles: typeof clearStyleManagerTokenStyles;
    deleteUnusedTokens: typeof deleteUnusedTokens;
    defineRootCssVariable: typeof defineRootCssVariable;
    updateCssVariableDefinition: (input: {
      property: CustomProperty;
      value: StyleValue;
      type?: CssVariableType | null;
      styleSourceId?: StyleSource["id"];
      instanceId?: Instance["id"];
      breakpointId?: string;
      state?: StyleDecl["state"];
    }) => void;
    setCssVariableDefinitionType: typeof setCssVariableDefinitionType;
    renameCssVariable: typeof renameCssVariable;
    deleteCssVariable: typeof deleteCssVariable;
    deleteCssVariableDefinition: typeof deleteCssVariableDefinition;
    deleteUnusedCssVariables: typeof deleteUnusedCssVariables;
    createGroup: typeof createStyleManagerGroup;
    updateGroup: typeof updateStyleManagerGroup;
    deleteGroup: typeof deleteStyleManagerGroup;
    createTheme: typeof createStyleManagerTheme;
    updateTheme: typeof updateStyleManagerTheme;
    deleteTheme: typeof deleteStyleManagerTheme;
    setActiveTheme: typeof setStyleManagerActiveTheme;
  };
};

/**
 * Headless, copy-free UI boundary hook for the Style Manager panel.
 *
 * Binds reactive Builder stores (`$styleManager`, `$styleManagerTokens`,
 * `$styleManagerCssVariables`, `$styleManagerBaseBreakpointId`), search/filter/
 * selection state, and runtime mutation actions without embedding product copy,
 * icons, or sidebar placement.
 */
export const useStyleManagerController = ({
  groups: groupsOverride,
  themes: themesOverride,
  initialSearchQuery = "",
}: UseStyleManagerControllerInput = {}): UseStyleManagerControllerResult => {
  const tokens = useStore($styleManagerTokens);
  const cssVariables = useStore($styleManagerCssVariables);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);
  const props = useStore($props);
  const persistedGroups = useStore($styleManagerGroups);
  const persistedThemes = useStore($styleManagerThemes);
  const activeThemeId = useStore($styleManagerActiveThemeId);
  const persistedActiveTheme = useStore($styleManagerActiveTheme);

  const groups = groupsOverride ?? persistedGroups;
  const themes = themesOverride ?? persistedThemes;
  const activeTheme =
    themesOverride === undefined
      ? persistedActiveTheme
      : activeThemeId === undefined
        ? undefined
        : themesOverride.find((theme) => theme.id === activeThemeId);

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [tokenGroupFilter, setTokenGroupFilter] =
    useState<StyleManagerTokenGroupFilter>({ type: "all" });
  const [selectedTokenId, setSelectedTokenId] = useState<
    StyleSourceToken["id"] | undefined
  >();
  const [selectedCssVariableProperty, setSelectedCssVariableProperty] =
    useState<CustomProperty | undefined>();

  const groupsByTokenId = useMemo(
    () => getGroupMembershipMap(groups),
    [groups]
  );

  const themesByTokenId = useMemo(
    () => getThemeMembershipMap(themes),
    [themes]
  );

  const themeReferencedTokenIds = useMemo(
    () => getThemeReferencedTokenIds(themes),
    [themes]
  );

  const groupFilteredTokens = useMemo(() => {
    if (tokenGroupFilter.type === "all") {
      return tokens;
    }
    if (tokenGroupFilter.type === "ungrouped") {
      return getUngroupedTokens(groups, tokens);
    }
    return getTokensInGroup(tokenGroupFilter.groupId, groups, tokens);
  }, [groups, tokenGroupFilter, tokens]);

  const filteredTokens = useMemo(
    () => filterStyleManagerTokens(groupFilteredTokens, searchQuery),
    [groupFilteredTokens, searchQuery]
  );

  const filteredCssVariables = useMemo(
    () => filterStyleManagerCssVariables(cssVariables, searchQuery),
    [cssVariables, searchQuery]
  );

  const selectedToken = useMemo(
    () =>
      selectedTokenId === undefined
        ? undefined
        : getStyleManagerTokenById(tokens, selectedTokenId),
    [tokens, selectedTokenId]
  );

  const selectedCssVariable = useMemo(
    () =>
      selectedCssVariableProperty === undefined
        ? undefined
        : getStyleManagerCssVariableByName(
            cssVariables,
            selectedCssVariableProperty
          ),
    [cssVariables, selectedCssVariableProperty]
  );

  const getThemeDeletionImpact = useCallback(
    (themeId: string) =>
      analyzeThemeDeletion({
        themeId,
        themes,
        tokens,
      }),
    [themes, tokens]
  );

  const getInstanceActiveTheme = useCallback(
    (instanceId?: Instance["id"]) =>
      getThemeForInstance({
        props,
        themes,
        activeThemeId,
        instanceId,
      }),
    [props, themes, activeThemeId]
  );

  const actions = useMemo(
    () => ({
      createToken: createStyleManagerToken,
      renameToken: renameStyleSource,
      setTokenLocked: setStyleSourceLocked,
      deleteToken: deleteStyleSource,
      deleteTokens: deleteStyleManagerTokens,
      clearTokenStyles: clearStyleManagerTokenStyles,
      deleteUnusedTokens,
      defineRootCssVariable,
      updateCssVariableDefinition,
      setCssVariableDefinitionType,
      renameCssVariable,
      deleteCssVariable,
      deleteCssVariableDefinition,
      deleteUnusedCssVariables,
      createGroup: createStyleManagerGroup,
      updateGroup: updateStyleManagerGroup,
      deleteGroup: deleteStyleManagerGroup,
      createTheme: createStyleManagerTheme,
      updateTheme: updateStyleManagerTheme,
      deleteTheme: deleteStyleManagerTheme,
      setActiveTheme: setStyleManagerActiveTheme,
    }),
    []
  );

  return {
    baseBreakpointId,
    tokens,
    filteredTokens,
    cssVariables,
    filteredCssVariables,
    groups,
    themes,
    activeThemeId,
    activeTheme,
    groupsByTokenId,
    themesByTokenId,
    themeReferencedTokenIds,
    searchQuery,
    setSearchQuery,
    tokenGroupFilter,
    setTokenGroupFilter,
    selectedTokenId: selectedToken?.id,
    selectedToken,
    selectToken: setSelectedTokenId,
    selectedCssVariableProperty: selectedCssVariable?.property,
    selectedCssVariable,
    selectCssVariable: setSelectedCssVariableProperty,
    getThemeDeletionImpact,
    getInstanceActiveTheme,
    actions,
  };
};
