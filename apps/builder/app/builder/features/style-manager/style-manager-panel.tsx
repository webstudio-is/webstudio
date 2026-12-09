import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Flex,
  IconButton,
  InsetList,
  InsetListItem,
  List,
  ListItem,
  PanelTitle,
  ScrollAreaNative,
  SearchField,
  Separator,
  Text,
  Tooltip,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import { EllipsesIcon, PlusIcon } from "@webstudio-is/icons";
import {
  $selectedInstance,
  $selectedInstanceSelector,
} from "~/shared/nano-states";
import { $props } from "~/shared/sync/data-stores";
import { CssVariablesContent } from "./css-variables-tab";
import { DtcgExportDialog, DtcgImportDialog } from "./dtcg-transfer-dialogs";
import {
  createStyleManagerGroup,
  createStyleManagerTheme,
  deleteStyleManagerGroup,
  deleteStyleManagerTheme,
  setStyleManagerActiveTheme,
  updateStyleManagerGroup,
  updateStyleManagerTheme,
} from "./style-manager-actions";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";
import {
  StyleManagerSidebar,
  type StyleManagerView,
} from "./style-manager-sidebar";
import {
  filterStyleManagerTokens,
  getInheritedThemeForSelector,
} from "./style-manager-state";
import {
  THEME_ATTRIBUTE_NAME,
  getTokensInGroup,
  getUngroupedTokens,
  validateGroupName,
  validateThemeName,
  type StyleManagerGroupRecord,
  type StyleManagerThemeRecord,
} from "./theme-and-group-rules";
import {
  StyleManagerOrgDialogs,
  type GroupDialogState,
  type ThemeDialogState,
} from "./themes-tab";
import { TokensContent } from "./tokens-tab";
import { useStyleManagerController } from "./use-style-manager-controller";

export type { StyleManagerView } from "./style-manager-sidebar";
export type StyleManagerTab = "tokens" | "cssVariables" | "themes";

const COMPACT_WIDTH_THRESHOLD = 448;
const WIDE_SIDEBAR_THRESHOLD = 600;
const ALL_TOKENS_VIEW: StyleManagerView = { type: "allTokens" };

export type StyleManagerPanelProps = {
  onClose?: () => void;
  defaultTab?: StyleManagerTab;
  defaultView?: StyleManagerView;
  initialCompactSidebarOpen?: boolean;
  initialMoreMenuOpen?: boolean;
  initialSearchQuery?: string;
  initialDeleteThemeId?: string;
  initialDeleteMode?: "keep" | "delete";
  initialDialog?: "import" | "export";
  initialImportDocument?: unknown;
  initialImportDocuments?: Record<string, unknown>;
};

const getGroupValidationText = (
  error: ReturnType<typeof validateGroupName>
): string | undefined => {
  if (error === undefined) {
    return undefined;
  }
  return error.type === "required"
    ? STYLE_MANAGER_COPY.validation.groupRequired
    : STYLE_MANAGER_COPY.validation.groupDuplicate;
};

const getThemeValidationText = (
  error: ReturnType<typeof validateThemeName>
): string | undefined => {
  if (error === undefined) {
    return undefined;
  }
  if (error.type === "required") {
    return STYLE_MANAGER_COPY.validation.themeRequired;
  }
  if (error.type === "invalid") {
    return STYLE_MANAGER_COPY.validation.themeInvalid;
  }
  return STYLE_MANAGER_COPY.validation.themeDuplicate;
};

const resolveInitialView = ({
  defaultView,
  defaultTab,
  initialDeleteThemeId,
  themes,
}: {
  defaultView?: StyleManagerView;
  defaultTab: StyleManagerTab;
  initialDeleteThemeId?: string;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
}): StyleManagerView => {
  if (defaultView !== undefined) {
    return defaultView;
  }
  if (defaultTab === "cssVariables") {
    return { type: "cssVariables" };
  }
  if (defaultTab === "themes") {
    const targetThemeId = initialDeleteThemeId ?? themes[0]?.id;
    if (targetThemeId !== undefined) {
      return { type: "theme", themeId: targetThemeId };
    }
  }
  return { type: "allTokens" };
};

export const StyleManagerPanel = ({
  onClose,
  defaultTab = "tokens",
  defaultView,
  initialCompactSidebarOpen = false,
  initialMoreMenuOpen = false,
  initialSearchQuery = "",
  initialDeleteThemeId,
  initialDeleteMode = "keep",
  initialDialog,
  initialImportDocument,
  initialImportDocuments,
}: StyleManagerPanelProps) => {
  const controller = useStyleManagerController({ initialSearchQuery });
  const props = useStore($props);
  const selectedInstance = useStore($selectedInstance);
  const selectedInstanceSelector = useStore($selectedInstanceSelector);
  const selectedInstanceTheme =
    selectedInstance !== undefined
      ? controller.getInstanceActiveTheme(selectedInstance.id)
      : undefined;
  const inheritedElementTheme = useMemo(
    () =>
      selectedInstance === undefined
        ? undefined
        : getInheritedThemeForSelector({
            selector: selectedInstanceSelector,
            props,
            themes: controller.themes,
            activeThemeId: controller.activeThemeId,
          }),
    [
      selectedInstance,
      selectedInstanceSelector,
      props,
      controller.themes,
      controller.activeThemeId,
    ]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState(0);
  const [compactSidebarOpen, setCompactSidebarOpen] = useState(
    initialCompactSidebarOpen
  );

  const [activeView, setActiveView] = useState<StyleManagerView>(() =>
    resolveInitialView({
      defaultView,
      defaultTab,
      initialDeleteThemeId,
      themes: controller.themes,
    })
  );
  const [searchScope, setSearchScope] = useState<"all" | "activeView">("all");

  const [createTokenOpen, setCreateTokenOpen] = useState(false);
  const [createCssVarOpen, setCreateCssVarOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(initialMoreMenuOpen);
  const openingDialogFromMenuRef = useRef(false);
  const [importOpen, setImportOpen] = useState(initialDialog === "import");
  const [exportOpen, setExportOpen] = useState(initialDialog === "export");

  const [groupDialog, setGroupDialog] = useState<GroupDialogState>();
  const [groupNameInput, setGroupNameInput] = useState("");
  const [groupNameError, setGroupNameError] = useState<string>();

  const [themeDialog, setThemeDialog] = useState<ThemeDialogState>();
  const [themeNameInput, setThemeNameInput] = useState("");
  const [themeNameError, setThemeNameError] = useState<string>();

  const [deletingThemeId, setDeletingThemeId] = useState<string | undefined>(
    initialDeleteThemeId
  );
  const [deleteTokensMode, setDeleteTokensMode] = useState<"keep" | "delete">(
    initialDeleteMode
  );

  useEffect(() => {
    const node = containerRef.current;
    if (node === null) {
      return;
    }
    const updateWidth = () => {
      const nextWidth = node.getBoundingClientRect().width;
      if (nextWidth > 0) {
        setPanelWidth(nextWidth);
      }
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width !== undefined && width > 0) {
        setPanelWidth(width);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const isCompact = panelWidth > 0 && panelWidth < COMPACT_WIDTH_THRESHOLD;
  const sidebarWidth =
    panelWidth >= WIDE_SIDEBAR_THRESHOLD || panelWidth === 0 ? 212 : 188;

  const normalizedQuery = controller.searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const isGlobalSearchResultsActive = isSearching && searchScope === "all";

  // Resolve view safely if the active group or theme was deleted.
  const activeGroup =
    activeView.type === "group"
      ? controller.groups.find((group) => group.id === activeView.groupId)
      : undefined;
  const activeThemeRecord =
    activeView.type === "theme"
      ? controller.themes.find(
          (themeItem) => themeItem.id === activeView.themeId
        )
      : undefined;

  const resolvedView: StyleManagerView = useMemo(() => {
    if (activeView.type === "group" && activeGroup === undefined) {
      return ALL_TOKENS_VIEW;
    }
    if (activeView.type === "theme" && activeThemeRecord === undefined) {
      return ALL_TOKENS_VIEW;
    }
    return activeView;
  }, [activeView, activeGroup, activeThemeRecord]);

  const tokenIdSet = useMemo(
    () => new Set(controller.tokens.map((token) => token.id)),
    [controller.tokens]
  );

  const ungroupedTokens = useMemo(
    () => getUngroupedTokens(controller.groups, controller.tokens),
    [controller.groups, controller.tokens]
  );

  const matchingTokens = useMemo(
    () => filterStyleManagerTokens(controller.tokens, controller.searchQuery),
    [controller.tokens, controller.searchQuery]
  );

  const matchingUngroupedTokens = useMemo(
    () => filterStyleManagerTokens(ungroupedTokens, controller.searchQuery),
    [ungroupedTokens, controller.searchQuery]
  );

  const matchingGroups = useMemo(
    () =>
      isSearching
        ? controller.groups.filter((group) =>
            group.name.toLowerCase().includes(normalizedQuery)
          )
        : controller.groups,
    [controller.groups, isSearching, normalizedQuery]
  );

  const matchingThemes = useMemo(
    () =>
      isSearching
        ? controller.themes.filter((themeItem) =>
            themeItem.name.toLowerCase().includes(normalizedQuery)
          )
        : controller.themes,
    [controller.themes, isSearching, normalizedQuery]
  );

  const groupCountsById = useMemo(() => {
    const map = new Map<string, number>();
    for (const group of controller.groups) {
      map.set(
        group.id,
        group.tokenIds.filter((id) => tokenIdSet.has(id)).length
      );
    }
    return map;
  }, [controller.groups, tokenIdSet]);

  const themeCountsById = useMemo(() => {
    const map = new Map<string, number>();
    for (const themeItem of controller.themes) {
      map.set(
        themeItem.id,
        themeItem.tokenIds.filter((id) => tokenIdSet.has(id)).length
      );
    }
    return map;
  }, [controller.themes, tokenIdSet]);

  const scopedTokens = useMemo(() => {
    if (resolvedView.type === "allTokens") {
      return controller.tokens;
    }
    if (resolvedView.type === "ungrouped") {
      return ungroupedTokens;
    }
    if (resolvedView.type === "group") {
      return getTokensInGroup(
        resolvedView.groupId,
        controller.groups,
        controller.tokens
      );
    }
    if (resolvedView.type === "theme" && activeThemeRecord !== undefined) {
      const themeTokenIds = new Set(activeThemeRecord.tokenIds);
      return controller.tokens.filter((token) => themeTokenIds.has(token.id));
    }
    return controller.tokens;
  }, [
    resolvedView,
    controller.tokens,
    controller.groups,
    ungroupedTokens,
    activeThemeRecord,
  ]);

  const visibleTokens = useMemo(
    () => filterStyleManagerTokens(scopedTokens, controller.searchQuery),
    [scopedTokens, controller.searchQuery]
  );

  const totalSearchMatches =
    matchingGroups.length +
    matchingThemes.length +
    matchingTokens.length +
    controller.filteredCssVariables.length;

  const deletingImpact =
    deletingThemeId !== undefined
      ? controller.getThemeDeletionImpact(deletingThemeId)
      : undefined;

  const handleSearchQueryChange = (query: string) => {
    controller.setSearchQuery(query);
    setSearchScope("all");
  };

  const handleSelectView = (view: StyleManagerView) => {
    setActiveView(view);
    if (view.type === "group" || view.type === "theme") {
      // Jumping into a matched group or theme clears search so all its tokens are visible.
      if (isSearching) {
        controller.setSearchQuery("");
      }
      setSearchScope("all");
    } else if (isSearching) {
      // Selecting All tokens / Ungrouped / CSS variables while searching narrows to that category.
      setSearchScope("activeView");
    }
    if (isCompact) {
      setCompactSidebarOpen(false);
    }
  };

  const openCreateGroupDialog = () => {
    setGroupDialog({ mode: "create" });
    setGroupNameInput("");
    setGroupNameError(undefined);
  };

  const openRenameGroupDialog = (group: StyleManagerGroupRecord) => {
    setGroupDialog({ mode: "rename", group });
    setGroupNameInput(group.name);
    setGroupNameError(undefined);
  };

  const handleDeleteGroup = (group: StyleManagerGroupRecord) => {
    deleteStyleManagerGroup(group.id);
    if (resolvedView.type === "group" && resolvedView.groupId === group.id) {
      setActiveView({ type: "allTokens" });
    }
  };

  const handleSubmitGroupDialog = () => {
    if (groupDialog === undefined) {
      return;
    }
    const validationError = validateGroupName({
      name: groupNameInput,
      currentGroupId:
        groupDialog.mode === "rename" ? groupDialog.group.id : undefined,
      groups: controller.groups,
    });
    if (validationError !== undefined) {
      setGroupNameError(getGroupValidationText(validationError));
      return;
    }
    if (groupDialog.mode === "create") {
      const created = createStyleManagerGroup({ name: groupNameInput });
      if (created?.groupId !== undefined) {
        setActiveView({ type: "group", groupId: created.groupId });
        controller.setSearchQuery("");
        setSearchScope("all");
        if (isCompact) {
          setCompactSidebarOpen(false);
        }
      }
    } else {
      updateStyleManagerGroup({
        groupId: groupDialog.group.id,
        name: groupNameInput,
      });
    }
    setGroupDialog(undefined);
    setGroupNameInput("");
    setGroupNameError(undefined);
  };

  const openCreateThemeDialog = () => {
    setThemeDialog({ mode: "create" });
    setThemeNameInput("");
    setThemeNameError(undefined);
  };

  const openRenameThemeDialog = (themeItem: StyleManagerThemeRecord) => {
    setThemeDialog({ mode: "rename", theme: themeItem });
    setThemeNameInput(themeItem.name);
    setThemeNameError(undefined);
  };

  const openDeleteThemeDialog = (themeItem: StyleManagerThemeRecord) => {
    setDeletingThemeId(themeItem.id);
    setDeleteTokensMode("keep");
  };

  const handleSubmitThemeDialog = () => {
    if (themeDialog === undefined) {
      return;
    }
    const validationError = validateThemeName({
      name: themeNameInput,
      currentThemeId:
        themeDialog.mode === "rename" ? themeDialog.theme.id : undefined,
      themes: controller.themes,
    });
    if (validationError !== undefined) {
      setThemeNameError(getThemeValidationText(validationError));
      return;
    }
    if (themeDialog.mode === "create") {
      const created = createStyleManagerTheme({ name: themeNameInput });
      if (created?.themeId !== undefined) {
        setActiveView({ type: "theme", themeId: created.themeId });
        controller.setSearchQuery("");
        setSearchScope("all");
        if (isCompact) {
          setCompactSidebarOpen(false);
        }
      }
    } else {
      updateStyleManagerTheme({
        themeId: themeDialog.theme.id,
        name: themeNameInput,
      });
    }
    setThemeDialog(undefined);
    setThemeNameInput("");
    setThemeNameError(undefined);
  };

  const handleConfirmDeleteTheme = () => {
    if (deletingThemeId === undefined) {
      return;
    }
    const deletedId = deletingThemeId;
    deleteStyleManagerTheme({
      themeId: deletedId,
      deleteTokens: deleteTokensMode === "delete",
    });
    if (resolvedView.type === "theme" && resolvedView.themeId === deletedId) {
      setActiveView({ type: "allTokens" });
    }
    setDeletingThemeId(undefined);
    setDeleteTokensMode("keep");
  };

  const currentViewTitle = (() => {
    if (resolvedView.type === "allTokens") {
      return STYLE_MANAGER_COPY.groups.allTokens;
    }
    if (resolvedView.type === "ungrouped") {
      return STYLE_MANAGER_COPY.groups.ungrouped;
    }
    if (resolvedView.type === "cssVariables") {
      return STYLE_MANAGER_COPY.tabs.cssVariables;
    }
    if (resolvedView.type === "group" && activeGroup !== undefined) {
      return activeGroup.name;
    }
    if (resolvedView.type === "theme" && activeThemeRecord !== undefined) {
      return activeThemeRecord.name;
    }
    return STYLE_MANAGER_COPY.groups.allTokens;
  })();

  const currentViewCount =
    resolvedView.type === "cssVariables"
      ? controller.filteredCssVariables.length
      : visibleTokens.length;

  const isActiveThemeSiteActive =
    activeThemeRecord !== undefined &&
    controller.activeThemeId === activeThemeRecord.id;

  const showSidebar = isCompact === false || compactSidebarOpen;
  const showMainContent = isCompact === false || compactSidebarOpen === false;

  const headerActions = (
    <Flex align="center" gap="1" css={{ flexShrink: 0 }}>
      {activeGroup !== undefined && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              color="ghost"
              css={{
                flexShrink: 0,
                minWidth: 24,
                paddingInline: theme.spacing[2],
              }}
              aria-label={`${activeGroup.name} actions`}
            >
              ...
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => openRenameGroupDialog(activeGroup)}
            >
              {STYLE_MANAGER_COPY.actions.rename}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={() => handleDeleteGroup(activeGroup)}
            >
              {STYLE_MANAGER_COPY.actions.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {activeThemeRecord !== undefined && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              color="ghost"
              css={{
                flexShrink: 0,
                minWidth: 24,
                paddingInline: theme.spacing[2],
              }}
              aria-label={`${activeThemeRecord.name} actions`}
            >
              ...
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => openRenameThemeDialog(activeThemeRecord)}
            >
              {STYLE_MANAGER_COPY.themes.rename}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={() => openDeleteThemeDialog(activeThemeRecord)}
            >
              {STYLE_MANAGER_COPY.themes.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {resolvedView.type === "cssVariables" ? (
        <Tooltip content={STYLE_MANAGER_COPY.create.cssVariable}>
          <IconButton
            type="button"
            aria-label={STYLE_MANAGER_COPY.create.cssVariable}
            onClick={() => setCreateCssVarOpen(true)}
          >
            <PlusIcon />
          </IconButton>
        </Tooltip>
      ) : (
        <Tooltip content={STYLE_MANAGER_COPY.create.token}>
          <IconButton
            type="button"
            aria-label={STYLE_MANAGER_COPY.create.token}
            onClick={() => setCreateTokenOpen(true)}
          >
            <PlusIcon />
          </IconButton>
        </Tooltip>
      )}
    </Flex>
  );

  return (
    <Flex
      ref={containerRef}
      direction="column"
      css={{
        height: "100%",
        minHeight: 0,
        minWidth: 0,
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isCompact && compactSidebarOpen) {
          event.stopPropagation();
          setCompactSidebarOpen(false);
        }
      }}
    >
      <PanelTitle
        suffix={
          <Flex align="center" gap="1">
            <DropdownMenu open={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
              <DropdownMenuTrigger asChild>
                <IconButton
                  aria-label={STYLE_MANAGER_COPY.actions.moreActions}
                  state={moreMenuOpen ? "open" : undefined}
                >
                  <EllipsesIcon />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                collisionPadding={8}
                onCloseAutoFocus={(event) => {
                  if (openingDialogFromMenuRef.current) {
                    event.preventDefault();
                    openingDialogFromMenuRef.current = false;
                  }
                }}
              >
                <DropdownMenuItem
                  onSelect={() => {
                    openingDialogFromMenuRef.current = true;
                    setMoreMenuOpen(false);
                    setImportOpen(true);
                  }}
                >
                  {STYLE_MANAGER_COPY.dtcg.importTitle}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    openingDialogFromMenuRef.current = true;
                    setMoreMenuOpen(false);
                    setExportOpen(true);
                  }}
                >
                  {STYLE_MANAGER_COPY.dtcg.exportTitle}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {onClose !== undefined && (
              <Button color="ghost" onClick={onClose}>
                {STYLE_MANAGER_COPY.actions.close}
              </Button>
            )}
          </Flex>
        }
      >
        {STYLE_MANAGER_COPY.panelTitle}
      </PanelTitle>

      <Separator />

      {/* Narrow-width sidebar drawer header (only when compact sidebar is open) */}
      {isCompact && compactSidebarOpen && (
        <Flex
          align="center"
          justify="between"
          gap="2"
          css={{
            flexShrink: 0,
            paddingInline: theme.panel.paddingInline,
            paddingBlock: theme.spacing[3],
            borderBottom: `1px solid ${cssVar("--border-default")}`,
          }}
        >
          <Text variant="titles" truncate>
            {STYLE_MANAGER_COPY.sidebar.sectionsToggle}
          </Text>
          <Button
            color="neutral"
            aria-expanded={true}
            aria-controls="style-manager-sidebar"
            css={{ flexShrink: 0 }}
            onClick={() => setCompactSidebarOpen(false)}
          >
            {STYLE_MANAGER_COPY.actions.close}
          </Button>
        </Flex>
      )}

      {/* Two-pane body on desktop; single adaptive pane on narrow widths */}
      <Flex css={{ flexGrow: 1, minHeight: 0, minWidth: 0 }}>
        {showSidebar && (
          <StyleManagerSidebar
            id="style-manager-sidebar"
            compact={isCompact}
            width={sidebarWidth}
            searchQuery={controller.searchQuery}
            onSearchQueryChange={handleSearchQueryChange}
            isGlobalSearchResultsActive={isGlobalSearchResultsActive}
            activeView={resolvedView}
            onSelectView={handleSelectView}
            allTokensCount={
              isSearching ? matchingTokens.length : controller.tokens.length
            }
            ungroupedTokensCount={
              isSearching
                ? matchingUngroupedTokens.length
                : ungroupedTokens.length
            }
            cssVariablesCount={
              isSearching
                ? controller.filteredCssVariables.length
                : controller.cssVariables.length
            }
            groups={matchingGroups}
            totalGroupsCount={controller.groups.length}
            groupCountsById={groupCountsById}
            themes={matchingThemes}
            allThemes={controller.themes}
            themeCountsById={themeCountsById}
            activeThemeId={controller.activeThemeId}
            selectedInstance={selectedInstance}
            selectedInstanceTheme={selectedInstanceTheme}
            inheritedElementTheme={inheritedElementTheme}
            onCreateGroup={openCreateGroupDialog}
            onRenameGroup={openRenameGroupDialog}
            onDeleteGroup={handleDeleteGroup}
            onCreateTheme={openCreateThemeDialog}
            onRenameTheme={openRenameThemeDialog}
            onDeleteTheme={openDeleteThemeDialog}
            onSiteThemeChange={(themeId) =>
              setStyleManagerActiveTheme({ themeId })
            }
            onElementThemeChange={(themeId) => {
              if (selectedInstance !== undefined) {
                setStyleManagerActiveTheme({
                  themeId,
                  instanceId: selectedInstance.id,
                });
              }
            }}
          />
        )}

        {showMainContent && (
          <Flex
            as="main"
            direction="column"
            aria-label={
              isGlobalSearchResultsActive
                ? STYLE_MANAGER_COPY.panelTitle
                : currentViewTitle
            }
            css={{
              flexGrow: 1,
              minWidth: 0,
              minHeight: 0,
              backgroundColor: cssVar("--background-primary"),
            }}
          >
            {isGlobalSearchResultsActive ? (
              <>
                {isCompact && (
                  <Flex
                    direction="column"
                    gap="3"
                    css={{
                      flexShrink: 0,
                      paddingInline: theme.panel.paddingInline,
                      paddingBlock: theme.spacing[4],
                      borderBottom: `1px solid ${cssVar("--border-default")}`,
                    }}
                  >
                    <Flex align="center" justify="between" gap="2">
                      <Button
                        color="neutral"
                        aria-expanded={false}
                        aria-controls="style-manager-sidebar"
                        css={{ flexShrink: 0 }}
                        onClick={() => setCompactSidebarOpen(true)}
                      >
                        {STYLE_MANAGER_COPY.sidebar.sectionsToggle}
                      </Button>
                    </Flex>
                    <SearchField
                      placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                      value={controller.searchQuery}
                      onChange={(event) =>
                        handleSearchQueryChange(event.target.value)
                      }
                      onAbort={() => handleSearchQueryChange("")}
                    />
                  </Flex>
                )}

                <ScrollAreaNative css={{ flexGrow: 1, minHeight: 0 }}>
                  <Flex
                    direction="column"
                    gap="4"
                    css={{
                      paddingInline: theme.panel.paddingInline,
                      paddingTop: theme.spacing[4],
                      paddingBottom: theme.spacing[6],
                    }}
                  >
                    {totalSearchMatches === 0 ? (
                      <Box css={{ paddingBlock: theme.spacing[4] }}>
                        <Text color="subtle">No results</Text>
                      </Box>
                    ) : (
                      <>
                        {matchingGroups.length > 0 && (
                          <Flex direction="column" gap="2">
                            <Text variant="titles">
                              {STYLE_MANAGER_COPY.groups.label} (
                              {matchingGroups.length})
                            </Text>
                            <List
                              asChild
                              aria-label={STYLE_MANAGER_COPY.groups.label}
                            >
                              <InsetList css={{ padding: 0 }}>
                                {matchingGroups.map((group, index) => (
                                  <ListItem
                                    key={group.id}
                                    asChild
                                    index={index}
                                    onSelect={() =>
                                      handleSelectView({
                                        type: "group",
                                        groupId: group.id,
                                      })
                                    }
                                  >
                                    <InsetListItem
                                      css={{
                                        justifyContent: "space-between",
                                        paddingInline: theme.spacing[4],
                                        border: `1px solid ${cssVar("--border-default")}`,
                                      }}
                                    >
                                      <Text variant="labels" truncate>
                                        {group.name}
                                      </Text>
                                      <Text
                                        variant="tiny"
                                        color="subtle"
                                        css={{
                                          flexShrink: 0,
                                          fontVariantNumeric: "tabular-nums",
                                        }}
                                      >
                                        {groupCountsById.get(group.id) ?? 0}
                                      </Text>
                                    </InsetListItem>
                                  </ListItem>
                                ))}
                              </InsetList>
                            </List>
                          </Flex>
                        )}

                        {matchingThemes.length > 0 && (
                          <Flex direction="column" gap="2">
                            <Text variant="titles">
                              {STYLE_MANAGER_COPY.tabs.themes} (
                              {matchingThemes.length})
                            </Text>
                            <List
                              asChild
                              aria-label={STYLE_MANAGER_COPY.tabs.themes}
                            >
                              <InsetList css={{ padding: 0 }}>
                                {matchingThemes.map((themeItem, index) => {
                                  const isSiteActive =
                                    controller.activeThemeId === themeItem.id;
                                  return (
                                    <ListItem
                                      key={themeItem.id}
                                      asChild
                                      index={index}
                                      onSelect={() =>
                                        handleSelectView({
                                          type: "theme",
                                          themeId: themeItem.id,
                                        })
                                      }
                                    >
                                      <InsetListItem
                                        css={{
                                          justifyContent: "space-between",
                                          paddingInline: theme.spacing[4],
                                          paddingBlock: theme.spacing[3],
                                          border: `1px solid ${cssVar("--border-default")}`,
                                        }}
                                      >
                                        <Flex
                                          direction="column"
                                          gap="1"
                                          css={{ minWidth: 0 }}
                                        >
                                          <Flex
                                            align="center"
                                            gap="2"
                                            wrap="wrap"
                                          >
                                            <Text variant="labels" truncate>
                                              {themeItem.name}
                                            </Text>
                                            {isSiteActive && (
                                              <Chip color="green">
                                                {
                                                  STYLE_MANAGER_COPY.themes
                                                    .siteTheme
                                                }
                                              </Chip>
                                            )}
                                          </Flex>
                                          <Text
                                            variant="mono"
                                            color="subtle"
                                            truncate
                                          >
                                            {`${THEME_ATTRIBUTE_NAME}="${themeItem.name}"`}
                                          </Text>
                                        </Flex>
                                        <Text
                                          variant="tiny"
                                          color="subtle"
                                          css={{
                                            flexShrink: 0,
                                            fontVariantNumeric: "tabular-nums",
                                          }}
                                        >
                                          {themeCountsById.get(themeItem.id) ??
                                            0}
                                        </Text>
                                      </InsetListItem>
                                    </ListItem>
                                  );
                                })}
                              </InsetList>
                            </List>
                          </Flex>
                        )}

                        {matchingTokens.length > 0 && (
                          <Flex direction="column" gap="2">
                            <Text variant="titles">
                              {STYLE_MANAGER_COPY.tabs.tokens} (
                              {matchingTokens.length})
                            </Text>
                            <TokensContent
                              embedded
                              baseBreakpointId={controller.baseBreakpointId}
                              allTokens={controller.tokens}
                              filteredTokens={matchingTokens}
                              groups={controller.groups}
                              themes={controller.themes}
                              groupsByTokenId={controller.groupsByTokenId}
                              themesByTokenId={controller.themesByTokenId}
                              selectedTokenId={controller.selectedTokenId}
                              onSelectToken={controller.selectToken}
                              createTokenOpen={createTokenOpen}
                              onCreateTokenOpenChange={setCreateTokenOpen}
                            />
                          </Flex>
                        )}

                        {controller.filteredCssVariables.length > 0 && (
                          <Flex direction="column" gap="2">
                            <Text variant="titles">
                              {STYLE_MANAGER_COPY.tabs.cssVariables} (
                              {controller.filteredCssVariables.length})
                            </Text>
                            <CssVariablesContent
                              embedded
                              baseBreakpointId={controller.baseBreakpointId}
                              filteredCssVariables={
                                controller.filteredCssVariables
                              }
                              createOpen={createCssVarOpen}
                              onCreateOpenChange={setCreateCssVarOpen}
                            />
                          </Flex>
                        )}
                      </>
                    )}
                  </Flex>
                </ScrollAreaNative>
              </>
            ) : (
              <>
                {/* Main content context header */}
                <Flex
                  direction="column"
                  justify="center"
                  gap="3"
                  css={{
                    flexShrink: 0,
                    minHeight: 48,
                    paddingInline: theme.panel.paddingInline,
                    paddingBlock: theme.spacing[3],
                    borderBottom: `1px solid ${cssVar("--border-default")}`,
                  }}
                >
                  {isCompact && (
                    <Flex align="center" justify="between" gap="2">
                      <Button
                        color="neutral"
                        aria-expanded={false}
                        aria-controls="style-manager-sidebar"
                        css={{ flexShrink: 0 }}
                        onClick={() => setCompactSidebarOpen(true)}
                      >
                        {STYLE_MANAGER_COPY.sidebar.sectionsToggle}
                      </Button>
                      {headerActions}
                    </Flex>
                  )}

                  <Flex align="center" justify="between" gap="2" wrap="wrap">
                    <Flex direction="column" gap="1" css={{ minWidth: 0 }}>
                      <Flex align="center" gap="2" wrap="wrap">
                        <Text variant="titles" truncate>
                          {currentViewTitle} ({currentViewCount})
                        </Text>
                        {isActiveThemeSiteActive && (
                          <Chip color="green">
                            {STYLE_MANAGER_COPY.themes.siteTheme}
                          </Chip>
                        )}
                      </Flex>
                      {activeThemeRecord !== undefined && (
                        <Text variant="mono" color="subtle" truncate>
                          {`${THEME_ATTRIBUTE_NAME}="${activeThemeRecord.name}"`}
                        </Text>
                      )}
                    </Flex>

                    {isCompact === false && headerActions}
                  </Flex>

                  {isCompact && isSearching && (
                    <SearchField
                      placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                      value={controller.searchQuery}
                      onChange={(event) =>
                        handleSearchQueryChange(event.target.value)
                      }
                      onAbort={() => handleSearchQueryChange("")}
                    />
                  )}
                </Flex>

                {resolvedView.type === "cssVariables" ? (
                  <CssVariablesContent
                    baseBreakpointId={controller.baseBreakpointId}
                    filteredCssVariables={controller.filteredCssVariables}
                    createOpen={createCssVarOpen}
                    onCreateOpenChange={setCreateCssVarOpen}
                  />
                ) : (
                  <TokensContent
                    baseBreakpointId={controller.baseBreakpointId}
                    allTokens={controller.tokens}
                    filteredTokens={visibleTokens}
                    groups={controller.groups}
                    themes={controller.themes}
                    groupsByTokenId={controller.groupsByTokenId}
                    themesByTokenId={controller.themesByTokenId}
                    activeGroup={activeGroup}
                    activeTheme={activeThemeRecord}
                    selectedTokenId={controller.selectedTokenId}
                    onSelectToken={controller.selectToken}
                    createTokenOpen={createTokenOpen}
                    onCreateTokenOpenChange={setCreateTokenOpen}
                  />
                )}
              </>
            )}
          </Flex>
        )}
      </Flex>

      <StyleManagerOrgDialogs
        tokens={controller.tokens}
        groupDialog={groupDialog}
        groupNameInput={groupNameInput}
        groupNameError={groupNameError}
        onGroupNameChange={(value) => {
          setGroupNameInput(value);
          setGroupNameError(undefined);
        }}
        onGroupDialogClose={() => setGroupDialog(undefined)}
        onSubmitGroupDialog={handleSubmitGroupDialog}
        themeDialog={themeDialog}
        themeNameInput={themeNameInput}
        themeNameError={themeNameError}
        onThemeNameChange={(value) => {
          setThemeNameInput(value);
          setThemeNameError(undefined);
        }}
        onThemeDialogClose={() => setThemeDialog(undefined)}
        onSubmitThemeDialog={handleSubmitThemeDialog}
        deletingImpact={deletingImpact}
        deleteTokensMode={deleteTokensMode}
        onDeleteTokensModeChange={setDeleteTokensMode}
        onDeleteThemeClose={() => {
          setDeletingThemeId(undefined);
          setDeleteTokensMode("keep");
        }}
        onConfirmDeleteTheme={handleConfirmDeleteTheme}
      />

      <DtcgImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        initialDocument={initialImportDocument}
        initialDocuments={initialImportDocuments}
      />

      <DtcgExportDialog open={exportOpen} onOpenChange={setExportOpen} />
    </Flex>
  );
};
