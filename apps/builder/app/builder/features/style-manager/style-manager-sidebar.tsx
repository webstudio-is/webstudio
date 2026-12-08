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
  Label,
  List,
  ListItem,
  ScrollAreaNative,
  SearchField,
  Select,
  Separator,
  Text,
  Tooltip,
  css,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import { PlusIcon } from "@webstudio-is/icons";
import type { Instance } from "@webstudio-is/sdk";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";
import type {
  StyleManagerGroupRecord,
  StyleManagerThemeRecord,
} from "./theme-and-group-rules";

export type StyleManagerView =
  | { type: "allTokens" }
  | { type: "ungrouped" }
  | { type: "cssVariables" }
  | { type: "group"; groupId: string }
  | { type: "theme"; themeId: string };

const NONE_SITE_THEME = "__none__";
const INHERIT_ELEMENT_THEME = "__inherit__";

const sidebarNavStyle = css({
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
  minWidth: 0,
  backgroundColor: cssVar("--background-primary"),
  variants: {
    compact: {
      false: {
        borderRight: `1px solid ${cssVar("--border-default")}`,
      },
      true: {
        width: "100%",
      },
    },
  },
});

const insetRowWithActionsCss = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: theme.spacing[2],
  paddingInline: theme.spacing[4],
  "&:hover [data-row-actions], &:focus-within [data-row-actions], &[aria-current=true] [data-row-actions], &[aria-current=page] [data-row-actions]":
    {
      opacity: 1,
    },
} as const;

const countTextStyle = css({
  flexShrink: 0,
  fontVariantNumeric: "tabular-nums",
});

const rowActionsButtonStyle = css({
  flexShrink: 0,
  minWidth: 22,
  height: 22,
  paddingInline: theme.spacing[2],
  opacity: 0.45,
  color: cssVar("--foreground-secondary"),
  transition: "opacity 120ms ease",
});

const isRowActionsTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-row-actions]") !== null;

export type StyleManagerSidebarProps = {
  id?: string;
  compact: boolean;
  width?: number;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  /** When global cross-category search results are shown, no single sidebar row is highlighted as active. */
  isGlobalSearchResultsActive: boolean;
  activeView: StyleManagerView;
  onSelectView: (view: StyleManagerView) => void;
  allTokensCount: number;
  ungroupedTokensCount: number;
  cssVariablesCount: number;
  groups: ReadonlyArray<StyleManagerGroupRecord>;
  totalGroupsCount: number;
  groupCountsById: ReadonlyMap<string, number>;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
  allThemes: ReadonlyArray<StyleManagerThemeRecord>;
  themeCountsById: ReadonlyMap<string, number>;
  activeThemeId: string | undefined;
  selectedInstance: Instance | undefined;
  selectedInstanceTheme: StyleManagerThemeRecord | undefined;
  inheritedElementTheme: StyleManagerThemeRecord | undefined;
  onCreateGroup: () => void;
  onRenameGroup: (group: StyleManagerGroupRecord) => void;
  onDeleteGroup: (group: StyleManagerGroupRecord) => void;
  onCreateTheme: () => void;
  onRenameTheme: (themeItem: StyleManagerThemeRecord) => void;
  onDeleteTheme: (themeItem: StyleManagerThemeRecord) => void;
  onSiteThemeChange: (themeId: string | null) => void;
  onElementThemeChange: (themeId: string | null) => void;
};

export const StyleManagerSidebar = ({
  id,
  compact,
  width = 212,
  searchQuery,
  onSearchQueryChange,
  isGlobalSearchResultsActive,
  activeView,
  onSelectView,
  allTokensCount,
  ungroupedTokensCount,
  cssVariablesCount,
  groups,
  totalGroupsCount,
  groupCountsById,
  themes,
  allThemes,
  themeCountsById,
  activeThemeId,
  selectedInstance,
  selectedInstanceTheme,
  inheritedElementTheme,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onCreateTheme,
  onRenameTheme,
  onDeleteTheme,
  onSiteThemeChange,
  onElementThemeChange,
}: StyleManagerSidebarProps) => {
  const isSearching = searchQuery.trim().length > 0;
  const siteThemeOptions = [
    NONE_SITE_THEME,
    ...allThemes.map((item) => item.id),
  ];
  const elementThemeOptions = [
    INHERIT_ELEMENT_THEME,
    ...allThemes.map((item) => item.id),
  ];

  const getThemeSelectLabel = (value: string, emptyLabel: string) => {
    if (value === NONE_SITE_THEME || value === INHERIT_ELEMENT_THEME) {
      return emptyLabel;
    }
    return allThemes.find((item) => item.id === value)?.name ?? value;
  };

  const libraryItems: ReadonlyArray<{
    key: string;
    label: string;
    count: number;
    view: StyleManagerView;
    active: boolean;
  }> = [
    {
      key: "allTokens",
      label: STYLE_MANAGER_COPY.groups.allTokens,
      count: allTokensCount,
      view: { type: "allTokens" },
      active:
        isGlobalSearchResultsActive === false &&
        activeView.type === "allTokens",
    },
    {
      key: "ungrouped",
      label: STYLE_MANAGER_COPY.groups.ungrouped,
      count: ungroupedTokensCount,
      view: { type: "ungrouped" },
      active:
        isGlobalSearchResultsActive === false &&
        activeView.type === "ungrouped",
    },
    {
      key: "cssVariables",
      label: STYLE_MANAGER_COPY.tabs.cssVariables,
      count: cssVariablesCount,
      view: { type: "cssVariables" },
      active:
        isGlobalSearchResultsActive === false &&
        activeView.type === "cssVariables",
    },
  ];

  return (
    <nav
      id={id}
      aria-label={STYLE_MANAGER_COPY.panelTitle}
      className={sidebarNavStyle({ compact })}
      style={compact ? undefined : { width, flexShrink: 0 }}
    >
      {/* Global Style Manager search */}
      <Flex
        align="center"
        css={{
          flexShrink: 0,
          minHeight: 48,
          paddingInline: theme.spacing[4],
          paddingBlock: theme.spacing[3],
          borderBottom: `1px solid ${cssVar("--border-default")}`,
        }}
      >
        <Box css={{ width: "100%" }}>
          <SearchField
            placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            onAbort={() => onSearchQueryChange("")}
          />
        </Box>
      </Flex>

      <ScrollAreaNative css={{ flexGrow: 1, minHeight: 0 }}>
        <Flex
          direction="column"
          gap="2"
          css={{
            paddingBlock: theme.spacing[3],
          }}
        >
          {/* Top-level library views */}
          <List asChild aria-label={STYLE_MANAGER_COPY.tabs.tokens}>
            <InsetList css={{ paddingBlock: 0 }}>
              {libraryItems.map((item, index) => (
                <ListItem
                  key={item.key}
                  asChild
                  index={index}
                  current={item.active}
                  onSelect={() => onSelectView(item.view)}
                >
                  <InsetListItem
                    aria-current={item.active ? "page" : undefined}
                    css={{
                      justifyContent: "space-between",
                      paddingInline: theme.spacing[4],
                    }}
                  >
                    <Text variant="labels" truncate>
                      {item.label}
                    </Text>
                    <Text
                      variant="tiny"
                      color="subtle"
                      className={countTextStyle()}
                    >
                      {item.count}
                    </Text>
                  </InsetListItem>
                </ListItem>
              ))}
            </InsetList>
          </List>

          <Separator />

          {/* Organizational Groups section (never affects CSS/rendering) */}
          <Flex direction="column" gap="1">
            <Flex
              align="center"
              justify="between"
              gap="1"
              css={{
                paddingLeft: theme.spacing[6],
                paddingRight: theme.spacing[4],
              }}
            >
              <Text variant="labels" color="subtle">
                {STYLE_MANAGER_COPY.groups.label}
              </Text>
              <Tooltip content={STYLE_MANAGER_COPY.create.group}>
                <IconButton
                  type="button"
                  aria-label={STYLE_MANAGER_COPY.create.group}
                  onClick={onCreateGroup}
                >
                  <PlusIcon />
                </IconButton>
              </Tooltip>
            </Flex>

            {totalGroupsCount === 0 ? (
              <Box
                css={{
                  paddingInline: theme.spacing[6],
                  paddingBlock: theme.spacing[2],
                }}
              >
                <Text color="subtle">{STYLE_MANAGER_COPY.empty.groups}</Text>
              </Box>
            ) : groups.length === 0 && isSearching ? null : (
              <List asChild aria-label={STYLE_MANAGER_COPY.groups.label}>
                <InsetList css={{ paddingBlock: 0 }}>
                  {groups.map((group, index) => {
                    const isActive =
                      isGlobalSearchResultsActive === false &&
                      activeView.type === "group" &&
                      activeView.groupId === group.id;
                    const count = groupCountsById.get(group.id) ?? 0;
                    return (
                      <ListItem
                        key={group.id}
                        asChild
                        index={index}
                        current={isActive}
                        onSelect={(event) => {
                          if (isRowActionsTarget(event.target)) {
                            return;
                          }
                          onSelectView({ type: "group", groupId: group.id });
                        }}
                      >
                        <InsetListItem
                          asChild
                          aria-current={isActive ? "page" : undefined}
                          css={insetRowWithActionsCss}
                        >
                          <div>
                            <Text variant="labels" truncate>
                              {group.name}
                            </Text>
                            <Flex
                              align="center"
                              gap="1"
                              css={{ flexShrink: 0 }}
                            >
                              <Text
                                variant="tiny"
                                color="subtle"
                                className={countTextStyle()}
                              >
                                {count}
                              </Text>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    color="ghost"
                                    tabIndex={-1}
                                    data-row-actions=""
                                    className={rowActionsButtonStyle()}
                                    aria-label={`${group.name} actions`}
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => {
                                      if (
                                        event.key === "Enter" ||
                                        event.key === " "
                                      ) {
                                        event.stopPropagation();
                                      }
                                    }}
                                  >
                                    ...
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() => onRenameGroup(group)}
                                  >
                                    {STYLE_MANAGER_COPY.actions.rename}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    destructive
                                    onSelect={() => onDeleteGroup(group)}
                                  >
                                    {STYLE_MANAGER_COPY.actions.delete}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </Flex>
                          </div>
                        </InsetListItem>
                      </ListItem>
                    );
                  })}
                </InsetList>
              </List>
            )}
          </Flex>

          <Separator />

          {/* Themes section (independent bundles with fixed data-theme) */}
          <Flex direction="column" gap="1">
            <Flex
              align="center"
              justify="between"
              gap="1"
              css={{
                paddingLeft: theme.spacing[6],
                paddingRight: theme.spacing[4],
              }}
            >
              <Text variant="labels" color="subtle">
                {STYLE_MANAGER_COPY.tabs.themes}
              </Text>
              <Tooltip content={STYLE_MANAGER_COPY.create.theme}>
                <IconButton
                  type="button"
                  aria-label={STYLE_MANAGER_COPY.create.theme}
                  onClick={onCreateTheme}
                >
                  <PlusIcon />
                </IconButton>
              </Tooltip>
            </Flex>

            {allThemes.length === 0 ? (
              <Box
                css={{
                  paddingInline: theme.spacing[6],
                  paddingBlock: theme.spacing[2],
                }}
              >
                <Text color="subtle">{STYLE_MANAGER_COPY.empty.themes}</Text>
              </Box>
            ) : themes.length === 0 && isSearching ? null : (
              <List asChild aria-label={STYLE_MANAGER_COPY.tabs.themes}>
                <InsetList css={{ paddingBlock: 0 }}>
                  {themes.map((themeItem, index) => {
                    const isActive =
                      isGlobalSearchResultsActive === false &&
                      activeView.type === "theme" &&
                      activeView.themeId === themeItem.id;
                    const isSiteActive = activeThemeId === themeItem.id;
                    const count = themeCountsById.get(themeItem.id) ?? 0;
                    return (
                      <ListItem
                        key={themeItem.id}
                        asChild
                        index={index}
                        current={isActive}
                        onSelect={(event) => {
                          if (isRowActionsTarget(event.target)) {
                            return;
                          }
                          onSelectView({
                            type: "theme",
                            themeId: themeItem.id,
                          });
                        }}
                      >
                        <InsetListItem
                          asChild
                          aria-current={isActive ? "page" : undefined}
                          css={insetRowWithActionsCss}
                        >
                          <div>
                            <Flex
                              direction="column"
                              gap="1"
                              css={{ minWidth: 0, textAlign: "left" }}
                            >
                              <Text variant="labels" truncate>
                                {themeItem.name}
                              </Text>
                              {isSiteActive && (
                                <Box css={{ alignSelf: "flex-start" }}>
                                  <Chip color="green">
                                    {STYLE_MANAGER_COPY.themes.siteTheme}
                                  </Chip>
                                </Box>
                              )}
                            </Flex>
                            <Flex
                              align="center"
                              gap="1"
                              css={{ flexShrink: 0 }}
                            >
                              <Text
                                variant="tiny"
                                color="subtle"
                                className={countTextStyle()}
                              >
                                {count}
                              </Text>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    color="ghost"
                                    tabIndex={-1}
                                    data-row-actions=""
                                    className={rowActionsButtonStyle()}
                                    aria-label={`${themeItem.name} actions`}
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => {
                                      if (
                                        event.key === "Enter" ||
                                        event.key === " "
                                      ) {
                                        event.stopPropagation();
                                      }
                                    }}
                                  >
                                    ...
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() => onRenameTheme(themeItem)}
                                  >
                                    {STYLE_MANAGER_COPY.themes.rename}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    destructive
                                    onSelect={() => onDeleteTheme(themeItem)}
                                  >
                                    {STYLE_MANAGER_COPY.themes.delete}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </Flex>
                          </div>
                        </InsetListItem>
                      </ListItem>
                    );
                  })}
                </InsetList>
              </List>
            )}
          </Flex>
        </Flex>
      </ScrollAreaNative>

      {/* Pinned runtime theme picker following current Builder selection */}
      <Separator />
      <Flex
        direction="column"
        gap="2"
        css={{
          flexShrink: 0,
          paddingInline: theme.spacing[5],
          paddingBlock: theme.spacing[4],
        }}
      >
        {(() => {
          const isSiteTarget = selectedInstance === undefined;
          const inheritLabel =
            inheritedElementTheme !== undefined
              ? STYLE_MANAGER_COPY.themes.elementThemeInheritFrom(
                  inheritedElementTheme.name
                )
              : STYLE_MANAGER_COPY.themes.elementThemeInherit;
          const pickerLabel = STYLE_MANAGER_COPY.themes.pickerLabel;

          return (
            <>
              <Label>{pickerLabel}</Label>

              <Select
                fullWidth
                aria-label={pickerLabel}
                options={isSiteTarget ? siteThemeOptions : elementThemeOptions}
                value={
                  isSiteTarget
                    ? (activeThemeId ?? NONE_SITE_THEME)
                    : (selectedInstanceTheme?.id ?? INHERIT_ELEMENT_THEME)
                }
                getLabel={(value) =>
                  getThemeSelectLabel(
                    value,
                    isSiteTarget
                      ? STYLE_MANAGER_COPY.themes.siteThemeNone
                      : inheritLabel
                  )
                }
                onChange={(value) => {
                  if (isSiteTarget) {
                    onSiteThemeChange(value === NONE_SITE_THEME ? null : value);
                    return;
                  }
                  onElementThemeChange(
                    value === INHERIT_ELEMENT_THEME ? null : value
                  );
                }}
              />
            </>
          );
        })()}
      </Flex>
    </nav>
  );
};
