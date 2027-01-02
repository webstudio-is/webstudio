import type { ComponentProps } from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "@nanostores/react";
import { atom, computed } from "nanostores";
import {
  Box,
  Button,
  Checkbox,
  Combobox,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogMaximize,
  DialogTitle,
  DialogTitleActions,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Flex,
  Grid,
  IconButton,
  InputField,
  InputErrorsTooltip,
  List,
  ListItem,
  PanelContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ResettableLabel,
  SearchField,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  Separator,
  SplitView,
  SmallIconButton,
  Text,
  TreeNode,
  TreeNodeLabel,
  TreeRoot,
  getTreeExpansionFromKey,
  selectedItemBackground,
  cssVar,
  theme,
  toast,
  treeActionBoundary,
  useAutoScroll,
  useDrag,
  useDrop,
} from "@webstudio-is/design-system";
import {
  DragHandleIcon,
  EllipsesIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  ROOT_INSTANCE_ID,
  cssVariableTypes,
  type StyleManagerCollection,
  type StyleManagerGroup,
  collectionComponent,
  type CssVariableType,
  type StyleSourceToken,
} from "@webstudio-is/sdk";
import {
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
  type CssProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  $isStyleManagerOpen,
  $selectedBreakpoint,
  $selectedInstanceSelector,
  $selectedPage,
  $selectedPageId,
  $propValuesByInstanceSelector,
  selectInstance,
  $registeredComponentMetas,
  $virtualInstances,
  $styleManagerModes,
  $styleManagerSettings,
  $stylesIndex,
  $validSelectedModeIds,
  getInstanceKey,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $project,
  $instances,
  $pages,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  $settings,
  getSetting,
  setSetting,
} from "~/builder/shared/client-settings";
import { canvasApi } from "~/shared/canvas-api";
import { mapGroupBy } from "~/shared/shim";
import {
  createStyleObjectModel,
  getDefinedStyles,
} from "~/shared/style-model-stores";
import { getComputedStyleDecl } from "~/shared/style-object-model";
import {
  getInstanceLabel,
  InstanceIcon,
} from "~/builder/shared/instance-label";
import {
  executeDataMutation,
  executeRuntimeMutation,
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  DeleteStyleSourceDialog,
  $styleSourceUsages,
  RenameStyleSourceDialog,
  deleteStyleSource,
  setStyleSourceLocked,
} from "~/builder/shared/style-source-actions";
import {
  DeleteCssVariableDialog,
  RenameCssVariableDialog,
  deleteCssVariable,
} from "~/builder/shared/css-variable-utils";
import {
  CollapsibleProvider,
  CollapsibleSectionRoot,
} from "~/builder/shared/collapsible-section";
import { BreakpointsContainer } from "~/builder/features/breakpoints/breakpoints-container";
import {
  CSS_VARIABLE_TYPE_LABELS,
  STYLE_MANAGER_COPY,
} from "./style-manager-copy";
import {
  buildAvailableVariableOptions,
  comparePropertyNames,
  getSelectionState,
  getLocalStyleTree,
  getStyledLocalSources,
  getDeclarationSections,
  resolveDeclarationDraft,
  resolveStyleSourceEntries,
  resolveVariablePreviewValue,
  type ResolvedStyleManagerEntry,
  type TokenInstanceTarget,
} from "./style-manager-state";
import { StyleManagerValueControl } from "./style-value-control-map";
import {
  BuilderRuntimeError,
  areInstanceSelectorsEqual,
  getApplicableBreakpointIds,
  getInstancePath,
  hasNestedHiddenStyleValue,
  inferCssVariableTypeFromValue,
  stripHiddenFromStyleValue,
  updateStyleManagerTokens,
  createDesignTokens,
  getUniqueNameWithSuffix,
  updateStyleCollection,
  createRuntimeMutationAccumulator,
  builderRuntimeContext,
} from "@webstudio-is/project-build/runtime";
import { DtcgExportDialog, DtcgImportDialog } from "./dtcg-transfer-dialogs";

const saveSidebarWidth = (width: number) =>
  setSetting("styleManagerSidebarWidth", width);

const allTokensSection = Symbol("All tokens");
type TokenSectionId = string | typeof allTokensSection;

const getNameFieldProps = (
  label: string,
  onCommit: (name: string, viaEnter: boolean) => void
): ComponentProps<typeof InputField> => ({
  autoFocus: true,
  "aria-label": label,
  placeholder: label,
  onBlur(event) {
    // Preserve the click or Tab destination when removing the draft.
    if (event.relatedTarget instanceof HTMLElement) {
      event.relatedTarget.focus();
    }
    if (event.target instanceof HTMLInputElement) {
      onCommit(event.target.value.trim(), false);
    }
  },
  onKeyDown(event) {
    if (event.key.startsWith("Arrow")) {
      event.stopPropagation();
    }
    if (event.key === "Escape") {
      onCommit("", false);
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      onCommit(event.currentTarget.value.trim(), true);
    }
  },
});

const COMMON_STATES = [
  "",
  ":hover",
  ":focus",
  ":focus-visible",
  ":active",
  ":disabled",
] as const;

const rowActions = (selecting: boolean) => ({
  "@media (hover: hover)": {
    '&:not(:hover):not(:focus-within):not(:has([data-state="open"]))': {
      "& [data-row-action]": { opacity: 0 },
      ...(!selecting && { '& > [role="checkbox"]': { opacity: 0 } }),
    },
  },
});

const cancelBatchSelection = (
  pane: HTMLElement | null,
  setSelection: (selection: Set<string>) => void
) => {
  pane
    ?.querySelector<HTMLButtonElement>(
      '[role="listitem"] > [role="checkbox"][aria-checked="true"]'
    )
    ?.focus();
  setSelection(new Set());
};

const ClearStylesItem = ({ sourceIds }: { sourceIds: string[] }) => (
  <DropdownMenuItem
    onSelect={() =>
      executeRuntimeMutationSequence(
        sourceIds.map((styleSourceId) => ({
          id: "styleSources.clearStyles" as const,
          input: { styleSourceId },
        }))
      )
    }
  >
    {STYLE_MANAGER_COPY.actions.clearStyles}
  </DropdownMenuItem>
);

type TokenRowProps = {
  token: StyleSourceToken;
  label: string;
  selected: boolean;
  checked: boolean;
  selecting: boolean;
  level: number;
  tabbable: boolean;
  collections: ReadonlyArray<{ id: string; name: string; tokenIds: string[] }>;
  targets: TokenInstanceTarget[];
  onMenuOpenChange: (open: boolean) => void;
  onShowInstance: (target: TokenInstanceTarget) => void;
  onSelect: () => void;
  onToggleChecked: (checked: boolean) => void;
  onRename: () => void;
  onDelete: () => void;
  onToggleCollection: (collectionId: string, included: boolean) => void;
};

const SidebarTokenRow = ({
  token,
  label,
  selected,
  checked,
  selecting,
  level,
  tabbable,
  collections,
  targets,
  onMenuOpenChange,
  onShowInstance,
  onSelect,
  onToggleChecked,
  onRename,
  onDelete,
  onToggleCollection,
}: TokenRowProps) => {
  return (
    <Box
      role="listitem"
      css={{
        position: "relative",
        ...rowActions(selecting),
        "& [data-list-item]": { paddingInlineEnd: theme.spacing[15] },
      }}
    >
      <Checkbox
        css={{
          position: "absolute",
          zIndex: 1,
          top: "50%",
          left: `${(level - 1) * 16 + 4}px`,
          transform: "translateY(-50%)",
        }}
        aria-label={`Select token ${label}`}
        checked={checked}
        onCheckedChange={(next) => onToggleChecked(next === true)}
      />
      <TreeNode
        level={level}
        tabbable={tabbable}
        isSelected={selected}
        scrollIntoViewOnSelect={false}
        buttonProps={{
          "data-list-item": "",
          title: label,
          onClick: onSelect,
        }}
        action={
          <DropdownMenu onOpenChange={onMenuOpenChange}>
            <DropdownMenuTrigger asChild>
              <SmallIconButton
                icon={<EllipsesIcon />}
                aria-label={`${STYLE_MANAGER_COPY.actions.settings} ${label}`}
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {targets.length > 1 ? (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {STYLE_MANAGER_COPY.actions.showInstance}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent
                    css={{
                      maxHeight:
                        "var(--radix-dropdown-menu-content-available-height)",
                      maxWidth:
                        "var(--radix-dropdown-menu-content-available-width)",
                      overflowY: "auto",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {targets.map((target) => (
                      <DropdownMenuItem
                        key={getInstanceKey([
                          target.pageId ?? "",
                          ...target.selector,
                        ])}
                        onSelect={() => onShowInstance(target)}
                      >
                        {target.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : (
                <DropdownMenuItem
                  disabled={targets.length === 0}
                  onSelect={() => onShowInstance(targets[0])}
                >
                  {STYLE_MANAGER_COPY.actions.showInstance}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={onRename}>
                {STYLE_MANAGER_COPY.actions.rename}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setStyleSourceLocked(token.id, !token.locked)}
              >
                {token.locked
                  ? STYLE_MANAGER_COPY.actions.unlock
                  : STYLE_MANAGER_COPY.actions.lock}
              </DropdownMenuItem>
              <ClearStylesItem sourceIds={[token.id]} />
              {collections.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  {collections.map((collection) => {
                    const isMember = collection.tokenIds.includes(token.id);
                    return (
                      <DropdownMenuCheckboxItem
                        key={collection.id}
                        checked={isMember}
                        onSelect={(event) => {
                          event.preventDefault();
                          onToggleCollection(collection.id, !isMember);
                        }}
                      >
                        {collection.name}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={onDelete}>
                {STYLE_MANAGER_COPY.actions.delete}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      >
        <TreeNodeLabel>{label}</TreeNodeLabel>
        {token.locked && <LockIcon aria-label="Locked" />}
      </TreeNode>
    </Box>
  );
};

type StyleManagerProps = {
  styleSections: ReadonlyMap<
    string,
    { label: string; properties: readonly CssProperty[] }
  >;
};

export const StyleManagerDialog = ({ styleSections }: StyleManagerProps) => {
  return useStore($isStyleManagerOpen) ? (
    <CollapsibleProvider stickyHeaders>
      <OpenStyleManagerDialog styleSections={styleSections} />
    </CollapsibleProvider>
  ) : null;
};

// Bulk selection only changes row checkboxes. Keep the CSS editors mounted
// without rerendering their comboboxes and labels on every selection change.
const DeclarationEditor = memo(function DeclarationEditor({
  entry,
  hasActions,
  resolvedPreview,
  suggestedType,
  availableVariableOptions,
  updateDeclaration,
  resetDeclarations,
}: {
  entry: ResolvedStyleManagerEntry;
  hasActions: boolean;
  resolvedPreview: StyleValue | undefined;
  suggestedType: CssVariableType | undefined;
  availableVariableOptions: ReturnType<typeof buildAvailableVariableOptions>;
  updateDeclaration: (input: { property: string; value: StyleValue }) => void;
  resetDeclarations: (properties: readonly string[]) => void;
}) {
  // Serialized CSS omits hidden layers. A free-text replacement would lose
  // their positions and visibility, which only layer controls can preserve.
  const hiddenChildren = hasNestedHiddenStyleValue(entry.value);
  const value =
    hiddenChildren || entry.value.hidden
      ? stripHiddenFromStyleValue(entry.value)
      : entry.value;
  return (
    <>
      <Flex
        align="center"
        justify="between"
        gap="1"
        css={{ minWidth: 0, "& > :first-child": { minWidth: 0 } }}
      >
        <ResettableLabel
          color={entry.sourceColor}
          onReset={
            entry.exactDecl !== undefined
              ? () => resetDeclarations([entry.property])
              : undefined
          }
          content={
            <Flex direction="column" gap="1">
              <Text variant="monoBold">{entry.property}</Text>
              <Text variant="mono" color="moreSubtle">
                {toValue(value)}
              </Text>
              <Text color="subtle">{entry.originLabel}</Text>
            </Flex>
          }
        >
          {entry.property}
        </ResettableLabel>
        {hasActions && (
          <DropdownMenuTrigger asChild>
            <IconButton
              data-row-action
              data-declaration-actions={entry.property}
              aria-label={`${STYLE_MANAGER_COPY.actions.moreActions} ${entry.property}`}
            >
              <EllipsesIcon />
            </IconButton>
          </DropdownMenuTrigger>
        )}
      </Flex>
      {hiddenChildren ? (
        <InputField
          readOnly
          fieldSizing="content"
          variant="chromeless"
          aria-label={`Value for ${entry.property}`}
          value={toValue(value)}
        />
      ) : (
        <StyleManagerValueControl
          property={entry.property}
          type={entry.type}
          value={value}
          computedValue={resolvedPreview}
          colorPreview={
            suggestedType === "color" && resolvedPreview
              ? toValue(resolvedPreview)
              : undefined
          }
          styleSource={entry.sourceColor}
          aria-label={`Value for ${entry.property}`}
          getOptions={() => availableVariableOptions}
          onChangeComplete={(nextValue) =>
            updateDeclaration({ property: entry.property, value: nextValue })
          }
          onReset={() => resetDeclarations([entry.property])}
        />
      )}
    </>
  );
});

const DeclarationSearch = ({
  value,
  onChange,
  onEscapeKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  onEscapeKeyDown: (event: KeyboardEvent) => void;
}) => {
  const slot = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const element = slot.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < 96);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const field = (
    <SearchField
      data-search="declarations"
      value={value}
      aria-label={STYLE_MANAGER_COPY.searchPlaceholder}
      placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
      onChange={(event) => onChange(event.target.value)}
      onAbort={() => onChange("")}
    />
  );
  return (
    <Box
      ref={slot}
      css={{ width: "100%", maxWidth: theme.spacing[24], minWidth: 0 }}
    >
      {compact ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              color="ghost"
              aria-label={STYLE_MANAGER_COPY.searchPlaceholder}
              aria-description={value || undefined}
              prefix={<SearchIcon />}
              state={value ? "pressed" : undefined}
            />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            css={{ width: theme.spacing[26] }}
            onEscapeKeyDown={onEscapeKeyDown}
          >
            <PanelContent>{field}</PanelContent>
          </PopoverContent>
        </Popover>
      ) : (
        field
      )}
    </Box>
  );
};

const OpenStyleManagerDialog = ({ styleSections }: StyleManagerProps) => {
  const [opener] = useState(() => document.activeElement);
  const canvasTarget = useRef<string[]>();
  const settings = useStore($styleManagerSettings);
  const modes = useStore($styleManagerModes);
  const selectedModeIds = useStore($validSelectedModeIds);
  const breakpoints = useStore($breakpoints);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styles = useStore($styles);
  const instances = useStore($instances);
  const pages = useStore($pages);
  const styled = useMemo(
    () => getStyledLocalSources(styles, styleSources),
    [styles, styleSources]
  );
  const [selectedSourceId, setSelectedSourceId] = useState(() => {
    const selector = $selectedInstanceSelector
      .get()
      ?.filter((id) => instances.has(id));
    return selector &&
      styleSourceSelections
        .get(selector[0])
        ?.values.some((id) => styled.has(id))
      ? getInstanceKey(selector)
      : ROOT_INSTANCE_ID;
  });
  const usages = useStore($styleSourceUsages);
  const [menuTokenId, setMenuTokenId] = useState<string>();
  const tokenInstanceIds = menuTokenId ? usages.get(menuTokenId) : undefined;
  const localTree = useMemo(
    () =>
      getLocalStyleTree({
        pages,
        instances,
        styleSources,
        styleSourceSelections,
        styled,
        selectedKey: selectedSourceId,
        tokenInstanceIds,
        getLabel: getInstanceLabel,
      }),
    [
      pages,
      instances,
      styleSources,
      styleSourceSelections,
      styled,
      selectedSourceId,
      tokenInstanceIds,
    ]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [declarationQuery, setDeclarationQuery] = useState("");
  const updateSidebarSearch = (value: string) => {
    setSearchQuery(value);
    setSelectedTokenIds(new Set());
  };
  const activeLocal = localTree.targets.get(selectedSourceId);
  const [selectedState, setSelectedState] = useState<string>("");
  const [customStateInput, setCustomStateInput] = useState<string>();
  const commitState = (state: string) => {
    setSelectedState(
      state === STYLE_MANAGER_COPY.state.none ? "" : state.trimEnd()
    );
    setCustomStateInput(undefined);
  };
  const [openCollectionIds, setOpenCollectionIds] = useState<
    Set<TokenSectionId>
  >(() => new Set([allTokensSection]));
  const setCollectionOpen = (id: TokenSectionId, open: boolean) => {
    setOpenCollectionIds((previous) => {
      const next = new Set(previous);
      if (open) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };
  const [localStylesOpen, setLocalStylesOpen] = useState(false);
  const [checkedTokens, setSelectedTokenIds] = useState<Set<string>>(
    () => new Set()
  );
  const [checkedDeclarations, setSelectedDeclarations] = useState<Set<string>>(
    () => new Set()
  );
  const [collapsedGroups, setCollapsedGroups] = useState(
    () => new Set<string>()
  );
  const [collapsedSearchGroups, setCollapsedSearchGroups] = useState(
    () => new Set<string>()
  );
  const declarationPane = useRef<HTMLDivElement | null>(null);

  // Creation / inline dialogs
  const [creatingTokenIn, setCreatingTokenIn] = useState<TokenSectionId>();
  const [collectionForm, setCollectionForm] = useState<
    "opening" | "open" | { id: string }
  >();
  const draftInput = useRef<HTMLInputElement>(null);
  const draftValueInput = useRef<HTMLInputElement>(null);
  const focusDraftOnMenuClose = useRef(false);
  const [draft, setDraft] = useState<{
    variable: boolean;
    groupId?: string;
    name: string;
  }>();
  const [groupForm, setGroupForm] = useState<
    "opening" | "open" | { id: string }
  >();
  const [groupError, setGroupError] = useState<string>();
  const groupNameInput = useRef<HTMLInputElement>(null);

  // Reused confirmation/rename dialogs & DTCG dialogs
  const [tokenToDelete, setTokenToDelete] = useState<
    { id: string; name: string } | undefined
  >();
  const [tokenToRename, setTokenToRename] = useState<
    { id: string; name: string } | undefined
  >();
  const sidebarSearchInput = useRef<HTMLInputElement>(null);
  const bulkSelectionBox = useRef<HTMLButtonElement>(null);
  const bulkActionButton = useRef<HTMLButtonElement | null>(null);
  const bulkCancelButton = useRef<HTMLButtonElement>(null);
  const [bulkTokenAction, setBulkTokenAction] = useState<
    "delete" | "clearStyles"
  >();
  const [varToDelete, setVarToDelete] = useState<
    { property: string } | undefined
  >();
  const [varToRename, setVarToRename] = useState<
    { property: string } | undefined
  >();
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const allTokens = useMemo(() => {
    const tokens: StyleSourceToken[] = [];
    for (const source of styleSources.values()) {
      if (source.type === "token") {
        tokens.push(source);
      }
    }
    return tokens.sort((a, b) => a.name.localeCompare(b.name));
  }, [styleSources]);

  const tokenById = useMemo(
    () => new Map(allTokens.map((token) => [token.id, token])),
    [allTokens]
  );

  const tokenLabels = useMemo(() => {
    const labels = new Map<string, string>();
    const tokensByName = mapGroupBy(allTokens, (token) => token.name);
    for (const tokens of tokensByName.values()) {
      if (tokens.length === 1) {
        labels.set(tokens[0].id, tokens[0].name);
        continue;
      }
      const byContext = mapGroupBy(tokens, (token) => {
        const ownerId = usages.get(token.id)?.values().next().value;
        const owner = ownerId && instances.get(ownerId);
        const collection = settings.collections.find((item) =>
          item.tokenIds.includes(token.id)
        );
        return (
          collection?.name ?? (owner ? getInstanceLabel(owner) : undefined)
        );
      });
      for (const [context, matches] of byContext) {
        for (const token of matches) {
          const detail = context && matches.length === 1 ? context : token.id;
          labels.set(
            token.id,
            detail === token.name ? token.name : `${token.name} · ${detail}`
          );
        }
      }
    }
    return labels;
  }, [allTokens, usages, instances, settings.collections]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTokens = useMemo(
    () =>
      normalizedQuery
        ? allTokens.filter((token) =>
            tokenLabels.get(token.id)!.toLowerCase().includes(normalizedQuery)
          )
        : allTokens,
    [allTokens, normalizedQuery, tokenLabels]
  );
  const collections = useMemo(() => {
    const matches = new Set(filteredTokens.map((token) => token.id));
    return settings.collections.flatMap((collection) => {
      const matchName = collection.name.toLowerCase().includes(normalizedQuery);
      const tokens = collection.tokenIds.flatMap((id) => {
        const token = tokenById.get(id);
        return token && (matchName || matches.has(id)) ? [token] : [];
      });
      return !normalizedQuery || tokens.length ? [{ collection, tokens }] : [];
    });
  }, [settings.collections, filteredTokens, normalizedQuery, tokenById]);
  const showGlobalRoot = STYLE_MANAGER_COPY.sections.globalRoot
    .toLowerCase()
    .includes(normalizedQuery);
  const showAllTokens = !normalizedQuery || filteredTokens.length > 0;
  const expandAllTokens =
    openCollectionIds.has(allTokensSection) || Boolean(normalizedQuery);

  const activeSourceId =
    activeLocal?.sourceIds.at(-1) ??
    (tokenById.has(selectedSourceId) ? selectedSourceId : ROOT_INSTANCE_ID);

  const virtualInstances = useStore($virtualInstances);
  const $localVariables = useMemo(() => {
    const instancePath =
      activeLocal?.selector &&
      getInstancePath(
        [...activeLocal.selector, ROOT_INSTANCE_ID],
        instances,
        virtualInstances
      );
    if (!instancePath) {
      return atom(new Map<string, StyleValue>());
    }
    const { instanceSelector } = instancePath[0];
    const { $styleObjectModel } = createStyleObjectModel({
      $instancePath: atom(instancePath),
      $matchingBreakpoints: atom(
        selectedBreakpoint
          ? getApplicableBreakpointIds(breakpoints, selectedBreakpoint.id)
          : Array.from(breakpoints.keys())
      ),
      $matchingStates: atom(new Set<string>()),
      $matchingStatesByInstanceId: atom(
        new Map([
          [instanceSelector[0], new Set(selectedState ? [selectedState] : [])],
        ])
      ),
    });
    return computed(
      [$styleObjectModel, $registeredComponentMetas],
      (model, metas) => {
        const variables = new Map<string, StyleValue>();
        const previewModel = { ...model, preferSelectedDeclaration: false };
        for (const { property } of getDefinedStyles({
          ...model,
          instancePath,
          metas,
        })) {
          if (!property.startsWith("--") || variables.has(property)) {
            continue;
          }
          const { computedValue } = getComputedStyleDecl({
            model: previewModel,
            instanceSelector,
            property,
            state: selectedState || undefined,
          });
          if (
            computedValue.type !== "guaranteedInvalid" &&
            computedValue.type !== "invalid"
          ) {
            variables.set(property, computedValue);
          }
        }
        return variables;
      }
    );
  }, [
    activeLocal,
    instances,
    virtualInstances,
    selectedState,
    breakpoints,
    selectedBreakpoint,
  ]);
  const localVariables = useStore($localVariables);

  const {
    resolvedEntries,
    allRootAndSourceVariables,
    availableVariableOptions,
  } = useMemo(() => {
    const resolve = (styleSourceId: string) =>
      resolveStyleSourceEntries({
        styleSourceId,
        localSourceIds:
          styleSourceId === activeSourceId ? activeLocal?.sourceIds : undefined,
        styles,
        styleSources,
        styleSourceSelections,
        breakpoints,
        selectedBreakpointId: selectedBreakpoint?.id,
        selectedState: selectedState || undefined,
        selectedModeIds,
        modes,
      });
    const resolvedEntries = resolve(activeSourceId);
    const allRootAndSourceVariables = new Map(localVariables);
    if (!activeLocal) {
      if (activeSourceId !== ROOT_INSTANCE_ID) {
        for (const entry of resolve(ROOT_INSTANCE_ID).variables) {
          allRootAndSourceVariables.set(entry.property, entry.value);
        }
      }
      for (const entry of resolvedEntries.variables) {
        allRootAndSourceVariables.set(entry.property, entry.value);
      }
    }
    return {
      resolvedEntries,
      allRootAndSourceVariables,
      availableVariableOptions: buildAvailableVariableOptions(
        allRootAndSourceVariables
      ),
    };
  }, [
    activeSourceId,
    activeLocal,
    localVariables,
    styles,
    styleSources,
    styleSourceSelections,
    breakpoints,
    selectedBreakpoint?.id,
    selectedState,
    selectedModeIds,
    modes,
  ]);

  const getDeclarationSource = useMemo(() => {
    const sources = new Map<string, string>();
    if (activeLocal) {
      for (const entry of [
        ...resolvedEntries.variables,
        ...resolvedEntries.properties,
      ]) {
        sources.set(
          entry.property,
          (entry.exactDecl ?? entry.winningDecl).styleSourceId
        );
      }
    }
    return (property: string) => sources.get(property) ?? activeSourceId;
  }, [resolvedEntries, activeLocal, activeSourceId]);

  const { styleManagerPropertySort } = useStore($settings);
  const projectId = useStore($project)?.id;
  const sortKey = useCallback(
    (groupId: string | null) =>
      JSON.stringify([projectId, activeSourceId, groupId]),
    [projectId, activeSourceId]
  );
  const stylesIndex = useStore($stylesIndex);
  // Keep the initial layout virtual until the first group edit. Include every
  // condition so saving the layout in one mode preserves the others.
  const defaults = useMemo(() => {
    const groups: StyleManagerGroup[] = [];
    for (const styleSourceId of activeLocal?.sourceIds ?? [activeSourceId]) {
      if (
        settings.groups.some(
          (group) => group.styleSourceId === styleSourceId
        ) ||
        settings.emptyGroupSourceIds?.includes(styleSourceId)
      ) {
        continue;
      }
      const declarations =
        styleSourceId === ROOT_INSTANCE_ID
          ? stylesIndex.stylesByInstanceId.get(ROOT_INSTANCE_ID)
          : stylesIndex.stylesByStyleSourceId.get(styleSourceId);
      const remaining = new Set<string>();
      for (const { property, value } of declarations ?? []) {
        if (!isKeyframesProperty(property) && value.type !== "keyframes") {
          remaining.add(hyphenateProperty(property));
        }
      }
      const add = (name: string, candidates: readonly string[]) => {
        const properties = candidates.filter((property) =>
          remaining.delete(property)
        );
        if (properties.length) {
          groups.push({
            id: JSON.stringify([styleSourceId, name]),
            styleSourceId,
            name,
            properties: properties.sort(comparePropertyNames),
          });
        }
      };
      add(
        STYLE_MANAGER_COPY.sections.variables,
        [...remaining].filter((property) => property.startsWith("--"))
      );
      for (const [key, { label, properties }] of styleSections) {
        add(label, key === "advanced" ? [...remaining] : properties);
      }
    }
    return groups;
  }, [
    styleSections,
    stylesIndex,
    settings.groups,
    settings.emptyGroupSourceIds,
    activeLocal,
    activeSourceId,
  ]);
  const allGroups = useMemo(
    () => [...settings.groups, ...defaults],
    [settings.groups, defaults]
  );
  const orderedGroups = useMemo(
    () =>
      allGroups
        .filter((group) =>
          activeLocal
            ? activeLocal.sourceIds.includes(group.styleSourceId)
            : group.styleSourceId === activeSourceId
        )
        .map((group) => {
          if (
            defaults.includes(group) ||
            styleManagerPropertySort[sortKey(group.id)]
          ) {
            return group;
          }
          return {
            ...group,
            properties: [...group.properties].sort(comparePropertyNames),
          };
        }),
    [
      allGroups,
      defaults,
      activeLocal,
      activeSourceId,
      styleManagerPropertySort,
      sortKey,
    ]
  );
  const editGroups = useCallback(
    (...operations: RuntimeMutationOperation[]) =>
      executeRuntimeMutationSequence([
        ...defaults.map(({ id, name, styleSourceId, properties }) => ({
          id: "styleManager.createVariableGroup" as const,
          input: { name, styleSourceId, variables: properties },
          context: { createId: () => id },
        })),
        ...operations,
      ]),
    [defaults]
  );
  const sourceGroups = useMemo(() => {
    const visible = new Set<string>(
      [...resolvedEntries.variables, ...resolvedEntries.properties].map(
        (entry) => entry.property
      )
    );
    return orderedGroups
      .filter(
        (group) =>
          !defaults.includes(group) ||
          group.properties.some(
            (property) =>
              visible.has(property) &&
              getDeclarationSource(property) === group.styleSourceId
          )
      )
      .map((group) => ({
        ...group,
        properties: group.properties.filter(
          (property) => getDeclarationSource(property) === group.styleSourceId
        ),
      }));
  }, [orderedGroups, defaults, resolvedEntries, getDeclarationSource]);
  const groupsBySource = mapGroupBy(
    sourceGroups,
    (group) => group.styleSourceId
  );

  const editContext = JSON.stringify([
    selectedSourceId,
    activeSourceId,
    selectedBreakpoint?.id,
    selectedState,
    selectedModeIds,
  ]);
  const [selectionContext, setSelectionContext] = useState(editContext);
  if (selectionContext !== editContext) {
    setSelectionContext(editContext);
    setSelectedDeclarations(new Set());
    setDraft(undefined);
    setGroupForm(undefined);
    setDeclarationQuery("");
  }
  const updateDeclarationSearch = (query: string) => {
    setDeclarationQuery(query);
    setCollapsedSearchGroups(new Set());
    setSelectedDeclarations(new Set());
  };
  const handleSearchEscape = (event: KeyboardEvent) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.search) {
      return false;
    }
    // Radix handles Escape on the document before the field receives it.
    event.preventDefault();
    event.stopPropagation();
    if (input.value === "") {
      $isStyleManagerOpen.set(false);
    } else if (input.dataset.search === "sidebar") {
      updateSidebarSearch("");
    } else {
      updateDeclarationSearch("");
    }
    return true;
  };
  const {
    ungroupedEntries,
    ungroupedNames,
    sections,
    visibleEntries,
    searching,
    noResults,
  } = getDeclarationSections({
    entries: resolvedEntries,
    groups: sourceGroups,
    ungroupedOrder: styleManagerPropertySort[sortKey(null)]?.order,
    draftGroupId: draft?.groupId,
    query: declarationQuery,
    collapsedGroups,
    collapsedSearchGroups,
  });
  const collapsedGroupIds = searching ? collapsedSearchGroups : collapsedGroups;
  const setCollapsedGroupIds = searching
    ? setCollapsedSearchGroups
    : setCollapsedGroups;
  if (
    draft?.groupId !== undefined &&
    !sections.some(({ group }) => group.id === draft.groupId)
  ) {
    setDraft(undefined);
  }
  const visibleTokenIds = Array.from(
    new Set([
      ...(expandAllTokens ? filteredTokens.map((token) => token.id) : []),
      ...collections.flatMap(({ collection, tokens }) =>
        normalizedQuery || openCollectionIds.has(collection.id)
          ? tokens.map((token) => token.id)
          : []
      ),
    ])
  );
  const declarationIds = visibleEntries.map((entry) => entry.property);
  const selectedTokenIds = new Set(
    visibleTokenIds.filter((id) => checkedTokens.has(id))
  );
  const clearingTokenStyles = bulkTokenAction === "clearStyles";
  const selectedTokens = Array.from(
    selectedTokenIds,
    (id) => tokenById.get(id)!
  );
  const canClearTokenStyles =
    !selectedTokens.some((token) => token.locked) &&
    selectedTokens.some(({ id }) =>
      $stylesIndex.get().stylesByStyleSourceId.has(id)
    );
  const selectedDeclarations = new Set<string>(
    declarationIds.filter((id) => checkedDeclarations.has(id))
  );
  // Reopening a section must not restore a previously hidden selection.
  if (selectedTokenIds.size !== checkedTokens.size) {
    setSelectedTokenIds(selectedTokenIds);
  }
  if (
    selectionContext === editContext &&
    selectedDeclarations.size !== checkedDeclarations.size
  ) {
    setSelectedDeclarations(selectedDeclarations);
  }
  const selectedLocal = visibleEntries.filter(
    (entry) =>
      entry.exactDecl !== undefined && selectedDeclarations.has(entry.property)
  );
  // Groups belong to a single source, even on legacy multi-local instances.
  const selectedSources = new Set(
    Array.from(selectedDeclarations, getDeclarationSource)
  );
  const groupSourceId =
    selectedSources.size > 1
      ? undefined
      : (selectedSources.values().next().value ?? activeSourceId);
  const groupDestinations = groupSourceId
    ? (groupsBySource.get(groupSourceId) ?? [])
    : [];
  const canUngroup = sourceGroups.some((group) =>
    group.properties.some((name) => selectedDeclarations.has(name))
  );

  const updateDeclaration = useCallback(
    ({
      property,
      value,
      type,
      groupId,
    }: {
      property: string;
      value: StyleValue | string;
      type?: CssVariableType | null;
      groupId?: string;
    }) => {
      try {
        const source =
          groupId === undefined
            ? getDeclarationSource(property)
            : sourceGroups.find((group) => group.id === groupId)?.styleSourceId;
        if (source === undefined) {
          return;
        }
        const operations: RuntimeMutationOperation[] = [
          {
            id: "styleManager.setDeclaration",
            input: {
              styleSourceId: source,
              property,
              value,
              breakpoint: selectedBreakpoint?.id,
              state: selectedState || undefined,
              modeIds: selectedModeIds.length > 0 ? selectedModeIds : undefined,
              ...(type !== undefined ? { type } : {}),
            },
          },
        ];
        if (groupId !== undefined) {
          operations.push({
            id: "styleManager.updateVariableGroup",
            input: { groupId, addVariables: [hyphenateProperty(property)] },
          });
        }
        return groupId
          ? editGroups(...operations)
          : executeRuntimeMutationSequence(operations);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not update declaration."
        );
      }
    },
    [
      sourceGroups,
      editGroups,
      getDeclarationSource,
      selectedBreakpoint?.id,
      selectedState,
      selectedModeIds,
    ]
  );

  const resetDeclarations = useCallback(
    (properties: readonly string[]) => {
      if (properties.length === 0) {
        return;
      }
      executeRuntimeMutation({
        id: "styleManager.deleteDeclarations",
        input: {
          declarations: properties.map((property) => ({
            styleSourceId: getDeclarationSource(property),
            property,
            breakpoint: selectedBreakpoint?.id,
            state: selectedState || undefined,
            modeIds: selectedModeIds.length > 0 ? selectedModeIds : undefined,
          })),
        },
      });
    },
    [
      getDeclarationSource,
      selectedBreakpoint?.id,
      selectedState,
      selectedModeIds,
    ]
  );

  const setVariableType = (
    entry: ResolvedStyleManagerEntry,
    nextType: CssVariableType | null
  ) => {
    if ((entry.type ?? null) === nextType) {
      return;
    }
    const targetDecl = entry.exactDecl;
    if (targetDecl === undefined) {
      updateDeclaration({
        property: entry.property,
        value: entry.value,
        type: nextType,
      });
      return;
    }
    executeRuntimeMutation({
      id: "styleManager.setVariableType",
      input: {
        styleSourceId: getDeclarationSource(entry.property),
        property: entry.property,
        breakpoint: targetDecl.breakpointId,
        state: targetDecl.state,
        modeIds: targetDecl.modes,
        type: nextType,
      },
    });
  };

  const setGroupOpen = (groupId: string, open: boolean) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      if (open) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  const revealGroup = (groupId?: string) => {
    if (groupId && collapsedGroupIds.has(groupId)) {
      setGroupOpen(groupId, true);
    }
  };

  const moveDeclarationsToGroup = (
    properties: readonly string[],
    targetGroupId: string | null,
    before?: string | null
  ) => {
    if (properties.length === 0 || (before && properties.includes(before))) {
      return;
    }
    const first = properties[0];
    revealGroup(targetGroupId ?? undefined);
    // Moving a row unmounts its menu trigger. Focus the replacement after
    // Radix closes the menu, including when the destination was collapsed.
    const pane = declarationPane.current;
    requestAnimationFrame(() => {
      pane
        ?.querySelector<HTMLButtonElement>(
          `[data-declaration-actions="${CSS.escape(first)}"]`
        )
        ?.focus();
    });
    const key = sortKey(targetGroupId);
    const target =
      targetGroupId === null
        ? undefined
        : orderedGroups.find(({ id }) => id === targetGroupId);
    if (targetGroupId !== null && !target) {
      return;
    }
    let members: string[] | undefined;
    if (before !== undefined) {
      const ordered = target?.properties ?? ungroupedNames;
      members = ordered.filter((name) => !properties.includes(name));
      const index = before === null ? -1 : members.indexOf(before);
      members.splice(index === -1 ? members.length : index, 0, ...properties);
      if (
        ordered.length === members.length &&
        ordered.every((name, i) => name === members?.[i])
      ) {
        return;
      }
    }
    const updates: RuntimeMutationOperation[] = [];
    if (target) {
      updates.push({
        id: "styleManager.updateVariableGroup",
        input: {
          groupId: target.id,
          ...(members
            ? { variables: members }
            : { addVariables: [...properties] }),
        },
      });
    } else {
      // Ungroup: remove from whichever group currently holds each property
      for (const group of sourceGroups) {
        const toRemove = properties.filter((property) =>
          group.properties.includes(property)
        );
        if (toRemove.length > 0) {
          updates.push({
            id: "styleManager.updateVariableGroup",
            input: {
              groupId: group.id,
              removeVariables: toRemove,
            },
          });
        }
      }
    }
    if (updates.length && !editGroups(...updates)) {
      return;
    }
    if (members && (!target || !styleManagerPropertySort[key])) {
      setSetting("styleManagerPropertySort", {
        ...styleManagerPropertySort,
        [key]: { mode: "manual", ...(!target && { order: members }) },
      });
    }
  };

  const moveGroup = (groupId: string, targetId: string) => {
    const index = allGroups.findIndex((group) => group.id === targetId);
    if (index >= 0 && groupId !== targetId) {
      editGroups({
        id: "styleManager.updateVariableGroup",
        input: { groupId, index },
      });
    }
  };

  const orderedRows = (element: Element) => {
    if (element === declarationPane.current) {
      return element.querySelectorAll<HTMLElement>(":scope > [data-group-id]");
    }
    if (
      element.hasAttribute("data-order-group") ||
      element.hasAttribute("data-ungrouped")
    ) {
      return element.querySelectorAll<HTMLElement>("[data-property]");
    }
  };

  // Share scrolling, drop markers and cancellation across groups and declarations.
  const drag = useRef<{
    property?: string;
    groupId?: string;
    context: string;
    source: Element;
    handle: HTMLElement;
  }>();
  const destination = useRef<{
    element: Element;
    marker: Element;
    before?: string | null;
  }>();
  const [dragging, setDragging] = useState(false);
  const scroll = useAutoScroll();
  const drop = useDrop<true>({
    elementToData(element) {
      const current = drag.current;
      if (!current) {
        return false;
      }
      if (current.property === undefined) {
        return element === declarationPane.current;
      }
      const groupId =
        element.getAttribute("data-group-id") ??
        element.getAttribute("data-order-group");
      if (groupId !== null) {
        return (
          groupsBySource
            .get(getDeclarationSource(current.property))
            ?.some((group) => group.id === groupId) ?? false
        );
      }
      return element.hasAttribute("data-ungrouped");
    },
    swapDropTarget: (target) => target,
    getValidChildren: (element) => Array.from(orderedRows(element) ?? []),
    childrenOrientation: { type: "vertical", reverse: false },
    onDropTargetChange(target) {
      destination.current?.marker.removeAttribute("data-drop-target");
      destination.current = undefined;
      if (!target) {
        return;
      }
      const { element } = target;
      const rows = orderedRows(element);
      const next = rows?.[target.indexWithinChildren];
      const marker = next ?? rows?.[rows.length - 1] ?? element;
      marker.setAttribute(
        "data-drop-target",
        rows?.length ? (next ? "before" : "after") : "group"
      );
      destination.current = {
        element,
        marker,
        before: rows
          ? (next?.dataset.property ?? next?.dataset.groupId ?? null)
          : undefined,
      };
    },
  });
  const dragHandlers = useDrag({
    elementToData(element) {
      const handle = element.closest<HTMLElement>(
        "[data-declaration-handle], [data-group-handle]"
      );
      const property = handle?.dataset.declarationHandle;
      const source = handle?.closest("[data-group-id], [data-ungrouped]");
      const groupId = handle?.dataset.groupHandle;
      return handle && (property || groupId) && source
        ? { property, groupId, source, handle, context: editContext }
        : false;
    },
    onStart({ data }) {
      drag.current = data;
      // Reveal missing drop destinations before useDrag checks the pointer.
      flushSync(() => setDragging(true));
      drop.handleStart();
      scroll.setEnabled(true);
    },
    onMove(point) {
      scroll.handleMove(point);
      drop.handleMove(point);
    },
    onEnd({ isCanceled }) {
      const current = drag.current;
      const target = destination.current;
      drag.current = undefined;
      setDragging(false);
      destination.current = undefined;
      target?.marker.removeAttribute("data-drop-target");
      scroll.setEnabled(false);
      drop.handleEnd({ isCanceled });
      if (
        !isCanceled &&
        current?.context === editContext &&
        current.handle.isConnected &&
        current.source.contains(current.handle) &&
        current.handle.dataset.declarationHandle === current.property &&
        current.handle.dataset.groupHandle === current.groupId &&
        target?.element.isConnected
      ) {
        if (current.groupId !== undefined) {
          const ids = sections.map(({ group }) => group.id);
          const from = ids.indexOf(current.groupId);
          const to =
            target.before == null ? ids.length : ids.indexOf(target.before);
          if (from >= 0 && to >= 0) {
            moveGroup(ids[from], ids[to > from ? to - 1 : to]);
          }
          return;
        }
        if (!current.property) {
          return;
        }
        moveDeclarationsToGroup(
          [current.property],
          target.element.getAttribute("data-order-group") ??
            target.element.getAttribute("data-group-id"),
          target.before ?? null
        );
      }
    },
  });

  const setDeclarationPane = useCallback(
    (element: HTMLDivElement | null) => {
      declarationPane.current = element;
      dragHandlers.rootRef(element);
      drop.rootRef(element);
      scroll.targetRef(element);
    },
    [dragHandlers, drop, scroll]
  );

  const focusSelectedToken = () =>
    requestAnimationFrame(() =>
      tokenPane.current
        ?.querySelector<HTMLElement>('[data-list-item][aria-selected="true"]')
        ?.focus()
    );

  const handleCreateToken = (
    name: string,
    sectionId: TokenSectionId,
    focusCreatedToken = false
  ) => {
    if (!name) {
      setCreatingTokenIn(undefined);
      return;
    }
    try {
      const mutation = executeDataMutation((data) => {
        const created = createDesignTokens(
          data,
          { tokens: [{ name }] },
          builderRuntimeContext
        );
        if (sectionId === allTokensSection) {
          return created;
        }
        const changes = createRuntimeMutationAccumulator(data);
        const result = changes.stage(created);
        changes.stage(
          updateStyleCollection(changes.state, {
            collectionId: sectionId,
            addTokenIds: result.tokenIds,
          })
        );
        return changes.complete(result);
      });
      const tokenId = mutation?.result.tokenIds[0];
      if (tokenId) {
        updateSidebarSearch("");
        setCollectionOpen(sectionId, true);
        setSelectedSourceId(tokenId);
        if (focusCreatedToken) {
          focusSelectedToken();
        }
      }
      setCreatingTokenIn(undefined);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create token."
      );
    }
  };

  const saveCollectionName = (
    name: string,
    collection?: StyleManagerCollection,
    tokenIds = Array.from(selectedTokenIds)
  ) => {
    if (!name || name === collection?.name) {
      setCollectionForm(undefined);
      return;
    }
    try {
      if (collection) {
        executeRuntimeMutation({
          id: "styleManager.updateCollection",
          input: { collectionId: collection.id, name },
        });
        setCollectionForm(undefined);
        return;
      }
      const mutation = executeRuntimeMutation({
        id: "styleManager.createCollection",
        input: {
          name,
          tokenIds,
        },
      });
      if (mutation?.result.collectionId) {
        setCollectionOpen(mutation.result.collectionId, true);
      }
      updateSidebarSearch("");
      setCollectionForm(undefined);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create collection."
      );
    }
  };

  const beginDeclaration = (variable: boolean, groupId?: string) => {
    setDraft({ variable, groupId, name: variable ? "--" : "" });
    draftInput.current?.focus();
    revealGroup(groupId);
  };

  const candidate = draft && resolveDeclarationDraft(draft, resolvedEntries);
  const property = candidate?.property;
  const canCreate = Boolean(
    property &&
    property !== "--" &&
    (draft?.variable || !property.startsWith("--")) &&
    !candidate?.duplicate
  );
  const dragHandleStyle = {
    position: "absolute",
    insetInlineStart: 0,
    top: "50%",
    translate: "0 -50%",
    width: theme.panel.paddingInline,
    minWidth: 0,
    height: theme.sizes.controlHeight,
    "& > svg": { flexShrink: 0 },
    cursor: "grab",
    touchAction: "none",
    userSelect: "none",
    color: cssVar("--foreground-secondary"),
  } as const;
  const declarationRowStyle = {
    position: "relative",
    gridTemplateColumns: `${theme.spacing[8]} [name] min(45%, ${theme.spacing[26]}) minmax(0, max-content)`,
    paddingBlock: theme.spacing[2],
    paddingInline: theme.panel.paddingInline,
  } as const;
  const draftRow = draft && (
    <Grid
      role="listitem"
      gap="2"
      align="center"
      css={declarationRowStyle}
      key={draft.variable ? "variable" : "property"}
      data-create="declaration"
      onBlur={(event) => {
        if (
          (!property || property === "--") &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setDraft(undefined);
        }
      }}
    >
      <InputField
        autoFocus
        variant="chromeless"
        css={{ gridColumn: "name" }}
        inputRef={draftInput}
        aria-invalid={candidate?.duplicate || undefined}
        color={candidate?.duplicate ? "error" : undefined}
        aria-label={
          draft.variable ? "New CSS variable name" : "New property name"
        }
        placeholder={draft.variable ? "--token-name" : "color"}
        value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        onKeyDown={(event) => {
          if (
            canCreate &&
            (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey))
          ) {
            event.preventDefault();
            event.stopPropagation();
            draftValueInput.current?.focus();
          }
        }}
      />
      <StyleManagerValueControl
        key={property}
        property={(property || "--value") as CssProperty}
        disabled={!canCreate}
        value={undefined}
        inputProps={{
          inputRef: draftValueInput,
          modal: false,
          commitUnselectedOnBlur: true,
        }}
        getOptions={() => availableVariableOptions}
        aria-label={
          draft.variable ? "New CSS variable value" : "New property value"
        }
        placeholder={draft.variable ? "#000000" : "value"}
        onChangeComplete={(value) => {
          const css = toValue(value).trim();
          if (
            canCreate &&
            property &&
            css &&
            updateDeclaration({
              property,
              value: css,
              groupId: draft.groupId,
            })
          ) {
            setDraft(undefined);
            updateDeclarationSearch("");
          }
        }}
      />
    </Grid>
  );

  const addDeclarationMenu = (group?: { id: string; name: string }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          aria-label={
            group
              ? `${STYLE_MANAGER_COPY.actions.create} ${group.name}`
              : STYLE_MANAGER_COPY.actions.create
          }
        >
          <PlusIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (!group && groupForm === "opening") {
            event.preventDefault();
            setGroupForm("open");
          } else if (focusDraftOnMenuClose.current) {
            focusDraftOnMenuClose.current = false;
            event.preventDefault();
            draftInput.current?.focus();
          }
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            focusDraftOnMenuClose.current = true;
            beginDeclaration(true, group?.id);
          }}
        >
          {group
            ? STYLE_MANAGER_COPY.create.cssVariable
            : STYLE_MANAGER_COPY.add.variable}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            focusDraftOnMenuClose.current = true;
            beginDeclaration(false, group?.id);
          }}
        >
          {STYLE_MANAGER_COPY.add.property}
        </DropdownMenuItem>
        {!group && (
          <DropdownMenuItem
            disabled={groupSourceId === undefined}
            onSelect={() => {
              setGroupError(undefined);
              setGroupForm("opening");
            }}
          >
            {STYLE_MANAGER_COPY.add.group}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const saveGroup = (name: string) => {
    if (!name) {
      setGroupForm(undefined);
      return;
    }
    try {
      if (typeof groupForm === "object") {
        editGroups({
          id: "styleManager.updateVariableGroup",
          input: { groupId: groupForm.id, name },
        });
      } else if (groupSourceId !== undefined) {
        editGroups({
          id: "styleManager.createVariableGroup",
          input: {
            styleSourceId: groupSourceId,
            name,
            variables: Array.from(selectedDeclarations),
          },
        });
      }
      setGroupForm(undefined);
      setSelectedDeclarations(new Set());
    } catch (error) {
      if (error instanceof BuilderRuntimeError && error.code === "CONFLICT") {
        setGroupError(STYLE_MANAGER_COPY.groupAlreadyExists);
      } else {
        setGroupError(
          error instanceof Error ? error.message : "Could not create group."
        );
      }
      groupNameInput.current?.focus();
    }
  };

  const beginGroupRename = (id: string) => {
    setGroupError(undefined);
    setGroupForm({ id });
  };
  const groupNameField = (name?: string) => (
    <Box data-create="group" css={{ pointerEvents: "auto", flex: 1 }}>
      <InputErrorsTooltip
        side="bottom"
        errors={groupError ? [groupError] : undefined}
      >
        <InputField
          {...getNameFieldProps(
            name
              ? STYLE_MANAGER_COPY.actions.rename
              : STYLE_MANAGER_COPY.create.group,
            saveGroup
          )}
          inputRef={groupNameInput}
          defaultValue={name}
          onFocus={(event) => {
            if (event.target instanceof HTMLInputElement) {
              event.target.select();
            }
          }}
          aria-description={groupError}
          color={groupError ? "error" : undefined}
          aria-invalid={Boolean(groupError)}
          onChange={() => setGroupError(undefined)}
        />
      </InputErrorsTooltip>
    </Box>
  );

  const checkDeclarations = (
    entries: ResolvedStyleManagerEntry[],
    checked: boolean
  ) => {
    setSelectedDeclarations((previous) => {
      const next = new Set(previous);
      for (const { property } of entries) {
        if (checked) {
          next.add(property);
        } else {
          next.delete(property);
        }
      }
      return next;
    });
  };

  const renderDeclarationRow = (
    entry: ResolvedStyleManagerEntry,
    currentGroupId: string | null,
    index: number,
    siblings: ResolvedStyleManagerEntry[]
  ) => {
    const resolvedPreview = resolveVariablePreviewValue(
      entry.value,
      allRootAndSourceVariables
    );
    const isVariable = entry.property.startsWith("--");
    const suggestedType =
      isVariable && entry.type === undefined
        ? inferCssVariableTypeFromValue({
            value: entry.value,
            resolvedValue: resolvedPreview,
          })
        : undefined;
    const isChecked = selectedDeclarations.has(entry.property);
    const destinations =
      groupsBySource.get(getDeclarationSource(entry.property)) ?? [];
    const hasDeclarationActions = isVariable || entry.exactDecl !== undefined;
    const canMove = destinations.length > 0 || siblings.length > 1;
    return (
      <ListItem key={entry.property} index={index} asChild role="listitem">
        <Grid
          data-property={entry.property}
          align="center"
          gap="2"
          css={{
            ...rowActions(selectedDeclarations.size > 0),
            ...declarationRowStyle,
          }}
        >
          {canMove && (
            <Flex
              align="center"
              justify="center"
              data-row-action
              data-declaration-handle={entry.property}
              aria-hidden="true"
              css={dragHandleStyle}
            >
              <DragHandleIcon />
            </Flex>
          )}
          <Checkbox
            aria-label={entry.property}
            checked={isChecked}
            onCheckedChange={(checked) =>
              checkDeclarations([entry], checked === true)
            }
          />
          <DropdownMenu>
            <DeclarationEditor
              key={editContext}
              entry={entry}
              hasActions={hasDeclarationActions || canMove}
              resolvedPreview={resolvedPreview}
              suggestedType={suggestedType}
              availableVariableOptions={availableVariableOptions}
              updateDeclaration={updateDeclaration}
              resetDeclarations={resetDeclarations}
            />
            <DropdownMenuContent align="end">
              {isVariable && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {STYLE_MANAGER_COPY.typeSelector.label}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuCheckboxItem
                      checked={entry.type === undefined}
                      onSelect={() => setVariableType(entry, null)}
                    >
                      {STYLE_MANAGER_COPY.typeSelector.none}
                    </DropdownMenuCheckboxItem>
                    {cssVariableTypes.map((type) => (
                      <DropdownMenuCheckboxItem
                        key={type}
                        checked={entry.type === type}
                        onSelect={() => setVariableType(entry, type)}
                      >
                        {type === suggestedType
                          ? STYLE_MANAGER_COPY.typeSelector.suggested(
                              CSS_VARIABLE_TYPE_LABELS[type]
                            )
                          : CSS_VARIABLE_TYPE_LABELS[type]}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {isVariable && (
                <DropdownMenuItem
                  onSelect={() => setVarToRename({ property: entry.property })}
                >
                  {STYLE_MANAGER_COPY.actions.rename}
                </DropdownMenuItem>
              )}
              {entry.exactDecl !== undefined && (
                <DropdownMenuItem
                  onSelect={() => resetDeclarations([entry.property])}
                >
                  {STYLE_MANAGER_COPY.actions.reset}
                </DropdownMenuItem>
              )}
              {canMove && (
                <>
                  {hasDeclarationActions && <DropdownMenuSeparator />}
                  {destinations.map((group) => (
                    <DropdownMenuCheckboxItem
                      key={group.id}
                      checked={currentGroupId === group.id}
                      onSelect={() =>
                        moveDeclarationsToGroup([entry.property], group.id)
                      }
                    >
                      {group.name}
                    </DropdownMenuCheckboxItem>
                  ))}
                  <DropdownMenuItem
                    disabled={index === 0}
                    onSelect={() =>
                      moveDeclarationsToGroup(
                        [entry.property],
                        currentGroupId,
                        siblings[index - 1]?.property
                      )
                    }
                  >
                    {STYLE_MANAGER_COPY.modes.moveUp}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === siblings.length - 1}
                    onSelect={() =>
                      moveDeclarationsToGroup(
                        [entry.property],
                        currentGroupId,
                        siblings[index + 2]?.property ?? null
                      )
                    }
                  >
                    {STYLE_MANAGER_COPY.modes.moveDown}
                  </DropdownMenuItem>
                  {currentGroupId !== null && (
                    <DropdownMenuItem
                      onSelect={() =>
                        moveDeclarationsToGroup([entry.property], null)
                      }
                    >
                      {STYLE_MANAGER_COPY.bulk.ungroup}
                    </DropdownMenuItem>
                  )}
                </>
              )}
              {isVariable && (
                <>
                  {" "}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    destructive
                    onSelect={() =>
                      setVarToDelete({ property: entry.property })
                    }
                  >
                    {STYLE_MANAGER_COPY.actions.delete}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </Grid>
      </ListItem>
    );
  };

  const renderDeclarationList = (
    entries: ResolvedStyleManagerEntry[],
    group?: { id: string; name: string }
  ) => {
    const adding = draft !== undefined && draft.groupId === group?.id;
    if (entries.length === 0 && !adding) {
      return null;
    }
    return (
      <List asChild role="list" aria-label={group?.name}>
        <Box data-order-group={group?.id}>
          {entries.map((entry, index) =>
            renderDeclarationRow(entry, group?.id ?? null, index, entries)
          )}
          {adding && draftRow}
        </Box>
      </List>
    );
  };

  const showInstance = ({ pageId, selector }: TokenInstanceTarget) => {
    if (pageId !== undefined) {
      $selectedPageId.set(pageId);
    }
    const select = (target: string[]) => {
      canvasTarget.current = target;
      selectInstance(target);
    };
    select(selector);
    $isStyleManagerOpen.set(false);
    if (
      !selector
        .slice(1)
        .some((id) => instances.get(id)?.component === collectionComponent)
    ) {
      return;
    }
    // A Collection child has an extra selector segment for each repeated item.
    // Wait for this page’s data if it hasn’t rendered any items yet.
    const selectCollectionItem = () => {
      for (const key of $propValuesByInstanceSelector.get().keys()) {
        const rendered: string[] = JSON.parse(key);
        if (
          rendered[0] === selector[0] &&
          areInstanceSelectorsEqual(
            rendered.filter((id) => instances.has(id)),
            selector
          )
        ) {
          select(rendered);
          return true;
        }
      }
      return false;
    };
    if (!selectCollectionItem()) {
      const stopValues =
        $propValuesByInstanceSelector.listen(selectCollectionItem);
      const stopSelection = $selectedInstanceSelector.listen(() => {
        stopValues();
        stopSelection();
      });
    }
  };

  const renderToken = (
    token: StyleSourceToken,
    level: number,
    tabbable: boolean
  ) => (
    <SidebarTokenRow
      key={token.id}
      token={token}
      label={tokenLabels.get(token.id)!}
      selected={activeSourceId === token.id}
      checked={selectedTokenIds.has(token.id)}
      selecting={selectedTokenIds.size > 0}
      level={level}
      tabbable={tabbable}
      collections={settings.collections}
      targets={menuTokenId === token.id ? localTree.tokenTargets : []}
      onMenuOpenChange={(open) => setMenuTokenId(open ? token.id : undefined)}
      onShowInstance={showInstance}
      onSelect={() => {
        setSelectedSourceId(token.id);
        setSelectedDeclarations(new Set());
      }}
      onToggleChecked={(checked) => {
        setSelectedTokenIds((prev) => {
          const next = new Set(prev);
          if (checked) {
            next.add(token.id);
          } else {
            next.delete(token.id);
          }
          return next;
        });
      }}
      onRename={() => setTokenToRename({ id: token.id, name: token.name })}
      onDelete={() =>
        setTokenToDelete({ id: token.id, name: tokenLabels.get(token.id)! })
      }
      onToggleCollection={(colId, included) => {
        executeRuntimeMutation({
          id: "styleManager.updateCollection",
          input: included
            ? { collectionId: colId, addTokenIds: [token.id] }
            : { collectionId: colId, removeTokenIds: [token.id] },
        });
      }}
    />
  );

  const renderTokenSection = (
    tokens: StyleSourceToken[],
    collection?: StyleManagerCollection
  ) => {
    const id = collection?.id ?? allTokensSection;
    const label = collection?.name ?? STYLE_MANAGER_COPY.sections.allTokens;
    const renaming =
      typeof collectionForm === "object" && collectionForm.id === id;
    const isOpen = Boolean(normalizedQuery) || openCollectionIds.has(id);
    return (
      <CollapsibleSectionRoot
        key={collection ? `collection-${collection.id}` : "all"}
        fullWidth
        collapsible={!normalizedQuery}
        isOpen={isOpen}
        onOpenChange={(open) => setCollectionOpen(id, open)}
        trigger={
          <SectionTitle
            arrowFocus={false}
            data-tree-button
            onKeyDown={(event) => {
              if (event.ctrlKey || event.metaKey || normalizedQuery) {
                return;
              }
              const expanded = getTreeExpansionFromKey(event.key, isOpen);
              if (expanded !== undefined) {
                event.preventDefault();
                setCollectionOpen(id, expanded);
              }
            }}
            collapsible={!renaming}
            suffixPlaceholder={
              collection && (
                <Flex>
                  <SectionTitleButton prefix={<EllipsesIcon />} />
                  <SectionTitleButton prefix={<PlusIcon />} />
                </Flex>
              )
            }
            suffix={
              !renaming && (
                <Flex data-tree-action>
                  {collection && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <SectionTitleButton
                          aria-label={`${STYLE_MANAGER_COPY.actions.moreActions} ${collection.name}`}
                          prefix={<EllipsesIcon />}
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() =>
                            setCollectionForm({ id: collection.id })
                          }
                        >
                          {STYLE_MANAGER_COPY.actions.rename}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => {
                            const base = collection.name.toLowerCase();
                            const name = getUniqueNameWithSuffix(
                              base,
                              settings.collections.map(({ name }) =>
                                name.trim().toLowerCase()
                              ),
                              { separator: " ", start: 2 }
                            );
                            saveCollectionName(
                              collection.name + name.slice(base.length),
                              undefined,
                              collection.tokenIds
                            );
                          }}
                        >
                          {STYLE_MANAGER_COPY.actions.duplicate}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          destructive
                          onSelect={() =>
                            executeRuntimeMutation({
                              id: "styleManager.deleteCollection",
                              input: { collectionId: collection.id },
                            })
                          }
                        >
                          {STYLE_MANAGER_COPY.actions.delete}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  <SectionTitleButton
                    aria-label={STYLE_MANAGER_COPY.create.token}
                    prefix={<PlusIcon />}
                    onClick={() => {
                      setCollectionOpen(id, true);
                      setCreatingTokenIn((previous) =>
                        previous === id ? undefined : id
                      );
                    }}
                  />
                </Flex>
              )
            }
          >
            {renaming ? (
              <Box
                data-create="collection"
                css={{ flex: 1, pointerEvents: "auto" }}
              >
                <InputField
                  {...getNameFieldProps(
                    STYLE_MANAGER_COPY.actions.rename,
                    (name) => saveCollectionName(name, collection)
                  )}
                  defaultValue={label}
                  onFocus={(event) => {
                    if (event.target instanceof HTMLInputElement) {
                      event.target.select();
                    }
                  }}
                />
              </Box>
            ) : (
              <SectionTitleLabel tag="label" style={{ pointerEvents: "none" }}>
                {collection ? `${label} (${tokens.length})` : label}
              </SectionTitleLabel>
            )}
          </SectionTitle>
        }
      >
        {creatingTokenIn === id && (
          <Box data-create="token" css={{ px: theme.panel.paddingInline }}>
            <InputField
              {...getNameFieldProps(
                STYLE_MANAGER_COPY.create.token,
                (name, viaEnter) => handleCreateToken(name, id, viaEnter)
              )}
            />
          </Box>
        )}
        <Box role="list" aria-label={label} css={{ isolation: "isolate" }}>
          {tokens.map((token, index) => renderToken(token, 1, index === 0))}
        </Box>
        {tokens.length === 0 && (
          <PanelContent>
            <Text color="subtle" align="center">
              {STYLE_MANAGER_COPY.empty.tokens}
            </Text>
          </PanelContent>
        )}
      </CollapsibleSectionRoot>
    );
  };
  const tokenPane = useRef<HTMLDivElement>(null);
  const [collapsedNodes, setCollapsedNodes] = useState(() => {
    const rootId =
      $selectedInstanceSelector.get()?.at(-1) ??
      $selectedPage.get()?.rootInstanceId;
    const currentPage =
      localTree.roots.find(
        (page) => page.children[0]?.instance?.id === rootId
      ) ?? localTree.roots[0];
    return new Set(
      localTree.roots
        .filter((page) => page !== currentPage)
        .map((page) => page.key)
    );
  });
  const localNodes = useMemo(() => {
    const roots = localTree.roots;
    const filter = (nodes: typeof roots): typeof roots =>
      nodes.flatMap((node) => {
        const children = filter(node.children);
        return children.length ||
          node.name.toLowerCase().includes(normalizedQuery)
          ? [{ ...node, children }]
          : [];
      });
    return normalizedQuery ? filter(roots) : roots;
  }, [localTree, normalizedQuery]);
  const setLocalNodesExpanded = (
    nodes: typeof localTree.roots,
    expanded: boolean,
    all: boolean
  ) => {
    setCollapsedNodes((previous) => {
      const next = new Set(previous);
      const visit = (node: (typeof nodes)[number]) => {
        if (node.children.length === 0) {
          return;
        }
        if (expanded) {
          next.delete(node.key);
        } else {
          next.add(node.key);
        }
        if (all) {
          node.children.forEach(visit);
        }
      };
      nodes.forEach(visit);
      return next;
    });
  };

  const renderLocalNodes = (
    nodes: typeof localTree.roots,
    level = 1
  ): React.ReactNode =>
    nodes.map((node) => {
      const { key, instance, name, children, sourceIds } = node;
      const expanded = children.length
        ? Boolean(normalizedQuery) || !collapsedNodes.has(key)
        : undefined;
      const onExpand = (open: boolean, all: boolean) =>
        setLocalNodesExpanded([node], open, all);
      return (
        <Box key={key}>
          <TreeNode
            level={level}
            tabbable={level === 1}
            isSelected={selectedSourceId === key}
            scrollIntoViewOnSelect={!normalizedQuery}
            isExpanded={normalizedQuery ? undefined : expanded}
            onExpand={
              normalizedQuery || expanded === undefined ? undefined : onExpand
            }
            action={
              sourceIds.some((id) => styled.has(id)) ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SmallIconButton
                      icon={<EllipsesIcon />}
                      aria-label={`${STYLE_MANAGER_COPY.actions.moreActions} ${name}`}
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <ClearStylesItem sourceIds={sourceIds} />
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : undefined
            }
            buttonProps={{
              "aria-expanded": normalizedQuery ? undefined : expanded,
              title: name,
              onClick: sourceIds.length
                ? () => setSelectedSourceId(key)
                : normalizedQuery
                  ? undefined
                  : (event) => onExpand(!expanded, event.altKey),
            }}
          >
            <TreeNodeLabel
              prefix={instance && <InstanceIcon instance={instance} />}
            >
              {sourceIds.length || !instance ? (
                name
              ) : (
                <Text color="subtle" truncate>
                  {name}
                </Text>
              )}
            </TreeNodeLabel>
          </TreeNode>
          {expanded && renderLocalNodes(children, level + 1)}
        </Box>
      );
    });

  // Append missing destinations so the results stay under the pointer.
  const searchDropTargets: { name: string; groupId?: string }[] = [];
  if (dragging && drag.current?.property) {
    if (ungroupedEntries.length === 0) {
      searchDropTargets.push({
        name: STYLE_MANAGER_COPY.bulk.ungroup,
      });
    }
    const visibleGroups = new Set(sections.map(({ group }) => group.id));
    const destinations =
      groupsBySource.get(getDeclarationSource(drag.current.property)) ?? [];
    for (const group of destinations) {
      if (!visibleGroups.has(group.id)) {
        searchDropTargets.push({ name: group.name, groupId: group.id });
      }
    }
  }

  return (
    <>
      <Dialog
        open
        modal={false}
        draggable
        resize="both"
        onOpenChange={(nextOpen) => {
          $isStyleManagerOpen.set(nextOpen);
        }}
      >
        <DialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            sidebarSearchInput.current?.focus();
          }}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            if (canvasTarget.current) {
              event.preventDefault();
              canvasApi.focusInstance(canvasTarget.current);
              return;
            }
            if (opener instanceof HTMLElement && opener.isConnected) {
              event.preventDefault();
              opener.focus();
            }
          }}
          onEscapeKeyDown={(event) => {
            if (dragHandlers.cancelCurrentDrag()) {
              event.preventDefault();
              return;
            }
            if (handleSearchEscape(event)) {
              return;
            }
            const form =
              event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-create]")?.dataset
                    .create
                : undefined;
            if (form === "token") {
              setCreatingTokenIn(undefined);
            } else if (form === "collection") {
              setCollectionForm(undefined);
            } else if (form === "group") {
              setGroupForm(undefined);
            } else if (draft) {
              setDraft(undefined);
            } else {
              return;
            }
            event.preventDefault();
          }}
          defaultSize={{ width: 1024, height: 760, margin: 24 }}
          css={{ minWidth: "min(640px, calc(100vw - 48px))" }}
        >
          <DialogTitle
            maximizable
            suffix={
              <DialogTitleActions>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      aria-label={STYLE_MANAGER_COPY.actions.moreActions}
                    >
                      <EllipsesIcon />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    css={{ minWidth: theme.spacing[25] }}
                    onCloseAutoFocus={(event) => {
                      if (collectionForm === "opening") {
                        event.preventDefault();
                        setCollectionForm("open");
                      }
                    }}
                  >
                    <DropdownMenuItem
                      onSelect={() => setCollectionForm("opening")}
                    >
                      {STYLE_MANAGER_COPY.create.collection}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      {STYLE_MANAGER_COPY.actions.import}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setExportOpen(true)}>
                      {STYLE_MANAGER_COPY.actions.export}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DialogMaximize />
                <DialogClose />
              </DialogTitleActions>
            }
          >
            {STYLE_MANAGER_COPY.panelTitle}
          </DialogTitle>

          <SplitView
            separatorLabel={STYLE_MANAGER_COPY.panelTitle}
            defaultSize={{
              value: getSetting("styleManagerSidebarWidth"),
              unit: "px",
            }}
            onSizeCommit={saveSidebarWidth}
            minimumRatio={0}
            minimumStartSize={112}
            minimumEndSize={224}
            start={
              <Flex
                as="aside"
                direction="column"
                css={{
                  minWidth: 0,
                  minHeight: 0,
                  [treeActionBoundary]: "100%",
                }}
              >
                <PanelContent as={Flex} direction="column" gap="2">
                  <SearchField
                    inputRef={sidebarSearchInput}
                    data-search="sidebar"
                    value={searchQuery}
                    placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                    aria-label={[
                      STYLE_MANAGER_COPY.sections.globalRoot,
                      STYLE_MANAGER_COPY.sections.collections,
                      STYLE_MANAGER_COPY.sections.allTokens,
                      STYLE_MANAGER_COPY.sections.localStyles,
                    ].join(", ")}
                    onChange={(event) =>
                      updateSidebarSearch(event.target.value)
                    }
                    onAbort={() => updateSidebarSearch("")}
                  />
                  {/* Token bulk selection bar */}
                  {selectedTokenIds.size > 0 && (
                    <Flex align="center" wrap="wrap" gap="1">
                      <Flex
                        as="label"
                        align="center"
                        gap="1"
                        css={{ cursor: "pointer" }}
                      >
                        <Checkbox
                          ref={bulkSelectionBox}
                          aria-label={`${STYLE_MANAGER_COPY.bulk.selectAll} tokens`}
                          checked={getSelectionState(
                            visibleTokenIds,
                            selectedTokenIds
                          )}
                          onCheckedChange={(checked) => {
                            if (checked === true) {
                              setSelectedTokenIds(new Set(visibleTokenIds));
                            } else {
                              setSelectedTokenIds(new Set());
                            }
                          }}
                        />
                        <Text color="subtle">
                          {STYLE_MANAGER_COPY.bulk.selectedCount(
                            selectedTokenIds.size
                          )}
                        </Text>
                      </Flex>
                      {[true, false].map((locked) => {
                        if (
                          !selectedTokens.some(
                            (token) => Boolean(token.locked) !== locked
                          )
                        ) {
                          return null;
                        }
                        const label = locked
                          ? STYLE_MANAGER_COPY.actions.lock
                          : STYLE_MANAGER_COPY.actions.unlock;
                        return (
                          <Button
                            key={label}
                            color="ghost"
                            onClick={() => {
                              executeDataMutation((data) =>
                                updateStyleManagerTokens(
                                  data,
                                  selectedTokenIds,
                                  locked ? "lock" : "unlock"
                                )
                              );
                              bulkSelectionBox.current?.focus();
                            }}
                          >
                            {label}
                          </Button>
                        );
                      })}
                      <Button
                        color="ghost"
                        disabled={!canClearTokenStyles}
                        onClick={(event) => {
                          bulkActionButton.current = event.currentTarget;
                          setBulkTokenAction("clearStyles");
                        }}
                      >
                        {STYLE_MANAGER_COPY.actions.clearStyles}
                      </Button>
                      {settings.collections.length > 0 && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button color="ghost">
                              {STYLE_MANAGER_COPY.bulk.addToCollection}
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {settings.collections.map((collection) => (
                              <DropdownMenuItem
                                key={collection.id}
                                onSelect={() => {
                                  executeRuntimeMutation({
                                    id: "styleManager.updateCollection",
                                    input: {
                                      collectionId: collection.id,
                                      addTokenIds: Array.from(selectedTokenIds),
                                    },
                                  });
                                }}
                              >
                                {collection.name}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      <IconButton
                        aria-label="Delete selected tokens"
                        onClick={(event) => {
                          bulkActionButton.current = event.currentTarget;
                          setBulkTokenAction("delete");
                        }}
                      >
                        <TrashIcon />
                      </IconButton>
                      <Button
                        color="ghost"
                        onClick={() =>
                          cancelBatchSelection(
                            tokenPane.current,
                            setSelectedTokenIds
                          )
                        }
                      >
                        {STYLE_MANAGER_COPY.actions.cancel}
                      </Button>
                    </Flex>
                  )}
                </PanelContent>
                <Separator />

                <Box ref={tokenPane} css={{ flex: 1, overflowY: "auto" }}>
                  {showGlobalRoot && (
                    <>
                      <SectionTitle
                        collapsible={false}
                        data-state="open"
                        aria-pressed={activeSourceId === ROOT_INSTANCE_ID}
                        onClick={() => setSelectedSourceId(ROOT_INSTANCE_ID)}
                        css={{
                          "& button[aria-pressed=true]": {
                            backgroundColor: selectedItemBackground,
                          },
                          "&:hover": {
                            backgroundColor: cssVar(
                              "--overlay-interaction-hover"
                            ),
                          },
                        }}
                      >
                        <SectionTitleLabel>
                          {STYLE_MANAGER_COPY.sections.globalRoot}
                        </SectionTitleLabel>
                      </SectionTitle>
                      <Separator />
                    </>
                  )}
                  <Box css={{ px: theme.panel.paddingInline }}>
                    {collectionForm === "open" && (
                      <Box data-create="collection">
                        <InputField
                          {...getNameFieldProps(
                            STYLE_MANAGER_COPY.create.collection,
                            (name) => saveCollectionName(name)
                          )}
                        />
                      </Box>
                    )}
                  </Box>
                  <TreeRoot>
                    <Box>
                      {collections.map(({ collection, tokens }) =>
                        renderTokenSection(tokens, collection)
                      )}
                      {showAllTokens && renderTokenSection(filteredTokens)}
                    </Box>
                  </TreeRoot>
                  {localNodes.length > 0 && (
                    <CollapsibleSectionRoot
                      trigger={
                        <SectionTitle
                          onClick={
                            normalizedQuery
                              ? undefined
                              : (event) => {
                                  if (event.altKey) {
                                    setLocalNodesExpanded(
                                      localTree.roots,
                                      !localStylesOpen,
                                      true
                                    );
                                  }
                                }
                          }
                          onKeyDown={(event) => {
                            if (
                              !event.altKey ||
                              event.metaKey ||
                              event.ctrlKey ||
                              normalizedQuery
                            ) {
                              return;
                            }
                            const expanded = getTreeExpansionFromKey(
                              event.key,
                              localStylesOpen
                            );
                            if (expanded !== undefined) {
                              event.preventDefault();
                              setLocalStylesOpen(expanded);
                              setLocalNodesExpanded(
                                localTree.roots,
                                expanded,
                                true
                              );
                            }
                          }}
                        >
                          <SectionTitleLabel
                            tag="label"
                            style={{ pointerEvents: "none" }}
                          >
                            {STYLE_MANAGER_COPY.sections.localStyles}
                          </SectionTitleLabel>
                        </SectionTitle>
                      }
                      fullWidth
                      showSeparator={false}
                      collapsible={!normalizedQuery}
                      isOpen={localStylesOpen}
                      onOpenChange={setLocalStylesOpen}
                    >
                      <TreeRoot>
                        <Box css={{ minWidth: "max-content" }}>
                          {renderLocalNodes(localNodes)}
                        </Box>
                      </TreeRoot>
                    </CollapsibleSectionRoot>
                  )}
                  {!showGlobalRoot &&
                    !showAllTokens &&
                    !collections.length &&
                    !localNodes.length && (
                      <PanelContent>
                        <Text color="subtle">
                          {STYLE_MANAGER_COPY.empty.noResults}
                        </Text>
                      </PanelContent>
                    )}
                </Box>
              </Flex>
            }
            end={
              <Flex direction="column" css={{ minWidth: 0, minHeight: 0 }}>
                <Grid
                  align="center"
                  gap="2"
                  css={{
                    gridTemplateColumns:
                      "minmax(0, 1fr) auto minmax(max-content, 1fr)",
                    paddingInline: theme.panel.paddingInline,
                    minHeight: theme.spacing[15],
                    containerType: "inline-size",
                    overflowX: "auto",
                    "@media (max-width: 600px)": {
                      gap: theme.spacing[3],
                    },
                  }}
                >
                  <DeclarationSearch
                    value={declarationQuery}
                    onChange={updateDeclarationSearch}
                    onEscapeKeyDown={handleSearchEscape}
                  />
                  <BreakpointsContainer showCanvasControls={false} />
                  <Flex align="center" justify="end" gap="2">
                    <Text
                      as="label"
                      id="style-manager-state-label"
                      htmlFor="style-manager-state"
                      css={{
                        "@container (max-width: 440px)": { display: "none" },
                      }}
                      color="subtle"
                    >
                      {STYLE_MANAGER_COPY.state.label}
                    </Text>
                    <Box
                      css={{
                        width: theme.spacing[22],
                        "@container (max-width: 440px)": {
                          width: theme.spacing[20],
                        },
                        "@container (max-width: 340px)": {
                          width: theme.spacing[19],
                        },
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          customStateInput !== undefined &&
                          !event.defaultPrevented
                        ) {
                          commitState(customStateInput);
                        }
                      }}
                    >
                      <Combobox<string>
                        labelId="style-manager-state-label"
                        inputId="style-manager-state"
                        placeholder={STYLE_MANAGER_COPY.state.none}
                        getItems={() =>
                          COMMON_STATES.map(
                            (state) => state || STYLE_MANAGER_COPY.state.none
                          )
                        }
                        itemToString={(state) => state ?? ""}
                        value={customStateInput ?? selectedState}
                        onChange={setCustomStateInput}
                        onItemSelect={commitState}
                        onBlur={() => {
                          if (customStateInput !== undefined) {
                            commitState(customStateInput);
                          }
                        }}
                      />
                    </Box>
                    {addDeclarationMenu()}
                  </Flex>
                </Grid>
                <Separator />
                <PanelContent
                  as={Flex}
                  direction="column"
                  gap="2"
                  css={{ "&:empty": { display: "none" } }}
                >
                  {groupForm === "open" && groupNameField()}

                  {noResults && !draft && (
                    <Text color="subtle">
                      {STYLE_MANAGER_COPY.empty.noResults}
                    </Text>
                  )}
                  {/* Bulk declaration selection bar */}
                  {selectedDeclarations.size > 0 && (
                    <Flex align="center" justify="between" gap="2" wrap="wrap">
                      <Flex
                        as="label"
                        align="center"
                        gap="1"
                        css={{ cursor: "pointer" }}
                      >
                        <Checkbox
                          aria-label={STYLE_MANAGER_COPY.bulk.selectAll}
                          checked={getSelectionState(
                            declarationIds,
                            selectedDeclarations
                          )}
                          onCheckedChange={(checked) => {
                            if (checked === true) {
                              setSelectedDeclarations(new Set(declarationIds));
                            } else {
                              setSelectedDeclarations(new Set());
                            }
                          }}
                        />
                        <Text color="subtle">
                          {STYLE_MANAGER_COPY.bulk.selectedCount(
                            selectedDeclarations.size
                          )}
                        </Text>
                      </Flex>
                      <Flex gap="1" align="center" wrap="wrap">
                        <Button
                          color="ghost"
                          disabled={groupSourceId === undefined}
                          onClick={() => {
                            setGroupError(undefined);
                            setGroupForm("open");
                          }}
                        >
                          {STYLE_MANAGER_COPY.bulk.group}
                        </Button>
                        {(groupDestinations.length > 0 || canUngroup) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button color="ghost">
                                {STYLE_MANAGER_COPY.bulk.move}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {groupDestinations.map((group) => (
                                <DropdownMenuItem
                                  key={group.id}
                                  onSelect={() => {
                                    moveDeclarationsToGroup(
                                      Array.from(selectedDeclarations),
                                      group.id
                                    );
                                    setSelectedDeclarations(new Set());
                                  }}
                                >
                                  {group.name}
                                </DropdownMenuItem>
                              ))}
                              {groupDestinations.length > 0 && canUngroup && (
                                <DropdownMenuSeparator />
                              )}
                              {canUngroup && (
                                <DropdownMenuItem
                                  onSelect={() => {
                                    moveDeclarationsToGroup(
                                      Array.from(selectedDeclarations),
                                      null
                                    );
                                    setSelectedDeclarations(new Set());
                                  }}
                                >
                                  {STYLE_MANAGER_COPY.bulk.ungroup}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                        <Button
                          color="destructive"
                          disabled={selectedLocal.length === 0}
                          onClick={() => {
                            resetDeclarations(
                              selectedLocal.map((entry) => entry.property)
                            );
                            setSelectedDeclarations(new Set());
                          }}
                        >
                          {STYLE_MANAGER_COPY.actions.reset}
                        </Button>
                        <Button
                          color="ghost"
                          onClick={() =>
                            cancelBatchSelection(
                              declarationPane.current,
                              setSelectedDeclarations
                            )
                          }
                        >
                          {STYLE_MANAGER_COPY.actions.cancel}
                        </Button>
                      </Flex>
                    </Flex>
                  )}
                </PanelContent>
                <Box
                  ref={setDeclarationPane}
                  onScroll={drop.handleScroll}
                  css={{
                    flex: 1,
                    overflowY: "auto",
                    paddingBlock: theme.panel.paddingBlock,
                    minWidth: 0,
                    "& [data-property]:not([data-drop-target])": {
                      contentVisibility: "auto",
                      containIntrinsicSize: `auto ${theme.sizes.controlHeight}`,
                    },
                    '& [data-drop-target="before"]': {
                      boxShadow: `inset 0 2px ${cssVar("--border-focus")}`,
                    },
                    '& [data-drop-target="after"]': {
                      boxShadow: `inset 0 -2px ${cssVar("--border-focus")}`,
                    },
                    '& [data-drop-target="group"]': {
                      outline: `2px solid ${cssVar("--border-focus")}`,
                      outlineOffset: -2,
                    },
                  }}
                >
                  <Box data-ungrouped>
                    {renderDeclarationList(ungroupedEntries)}
                  </Box>
                  {sections.map(
                    ({ group, groupEntries, isGroupOpen }, index) => (
                      <Box
                        key={group.id}
                        data-group-id={group.id}
                        role="group"
                        aria-label={group.name}
                        css={{
                          "@media (hover: hover)": {
                            "&:not(:hover):not(:focus-within):not(:has([data-state=open][aria-haspopup])) [data-group-action]":
                              {
                                opacity: 0,
                              },
                          },
                        }}
                      >
                        <CollapsibleSectionRoot
                          fullWidth
                          collapsible={draft?.groupId !== group.id}
                          isOpen={isGroupOpen}
                          onOpenChange={(open) => setGroupOpen(group.id, open)}
                          trigger={
                            <SectionTitle
                              onDoubleClick={() => beginGroupRename(group.id)}
                              onKeyDown={(event) => {
                                if (event.key === "F2") {
                                  event.preventDefault();
                                  beginGroupRename(group.id);
                                }
                              }}
                              css={{
                                "& > button": {
                                  paddingInlineStart: theme.spacing[16],
                                },
                              }}
                              suffixPlaceholder={
                                <Flex gap="1">
                                  <PlusIcon />
                                  <TrashIcon />
                                </Flex>
                              }
                              suffix={
                                <Flex align="center" gap="1" data-group-action>
                                  {addDeclarationMenu(group)}
                                  <IconButton
                                    aria-label={
                                      STYLE_MANAGER_COPY.actions.delete
                                    }
                                    onClick={() => {
                                      editGroups({
                                        id: "styleManager.deleteVariableGroup",
                                        input: { groupId: group.id },
                                      });
                                    }}
                                  >
                                    <TrashIcon />
                                  </IconButton>
                                </Flex>
                              }
                            >
                              <Flex
                                align="center"
                                css={{
                                  width: theme.spacing[12],
                                  flexShrink: 0,
                                }}
                              >
                                {sections.length > 1 && (
                                  <IconButton
                                    data-group-action
                                    data-group-handle={group.id}
                                    aria-label={`${STYLE_MANAGER_COPY.bulk.move} ${group.name}`}
                                    css={{
                                      ...dragHandleStyle,
                                      pointerEvents: "auto",
                                      "&:hover, &:active": {
                                        backgroundColor: "transparent",
                                      },
                                    }}
                                    onKeyDown={(event) => {
                                      if (
                                        event.key === "ArrowUp" ||
                                        event.key === "ArrowDown"
                                      ) {
                                        event.preventDefault();
                                        const target =
                                          sections[
                                            index +
                                              (event.key === "ArrowUp" ? -1 : 1)
                                          ];
                                        if (target) {
                                          moveGroup(group.id, target.group.id);
                                        }
                                      }
                                    }}
                                  >
                                    <DragHandleIcon />
                                  </IconButton>
                                )}
                                {groupEntries.length > 0 && (
                                  <Checkbox
                                    data-group-action={
                                      selectedDeclarations.size === 0
                                        ? true
                                        : undefined
                                    }
                                    css={{
                                      pointerEvents: "auto",
                                    }}
                                    aria-label={`${STYLE_MANAGER_COPY.bulk.selectAll} ${group.name}`}
                                    checked={getSelectionState(
                                      groupEntries.map(
                                        (entry) => entry.property
                                      ),
                                      selectedDeclarations
                                    )}
                                    onCheckedChange={(checked) => {
                                      if (checked === true) {
                                        revealGroup(group.id);
                                      }
                                      checkDeclarations(
                                        groupEntries,
                                        checked === true
                                      );
                                    }}
                                  />
                                )}
                              </Flex>
                              {typeof groupForm === "object" &&
                              groupForm.id === group.id ? (
                                groupNameField(group.name)
                              ) : (
                                <SectionTitleLabel
                                  tag="label"
                                  style={{ pointerEvents: "none" }}
                                >
                                  {group.name}
                                </SectionTitleLabel>
                              )}
                            </SectionTitle>
                          }
                        >
                          {renderDeclarationList(groupEntries, group)}
                          {groupEntries.length > 0 && (
                            <Box
                              data-group-action
                              css={{ paddingInline: theme.panel.paddingInline }}
                            >
                              {addDeclarationMenu(group)}
                            </Box>
                          )}
                        </CollapsibleSectionRoot>
                      </Box>
                    )
                  )}
                  {searchDropTargets.map(({ name, groupId }) => (
                    <Box
                      key={groupId ?? "ungroup"}
                      role="group"
                      aria-label={name}
                      data-group-id={groupId}
                      data-ungrouped={groupId === undefined ? true : undefined}
                    >
                      <SectionTitle collapsible={false}>
                        <SectionTitleLabel tag="label">
                          {name}
                        </SectionTitleLabel>
                      </SectionTitle>
                    </Box>
                  ))}
                </Box>
              </Flex>
            }
          />
        </DialogContent>
      </Dialog>

      {/* Reused Webstudio token & CSS variable dialogs */}
      <DeleteStyleSourceDialog
        styleSource={tokenToDelete}
        onClose={() => setTokenToDelete(undefined)}
        onConfirm={(id) => {
          deleteStyleSource(id);
          if (selectedSourceId === id) {
            setSelectedSourceId(ROOT_INSTANCE_ID);
          }
          setSelectedTokenIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }}
      />
      <RenameStyleSourceDialog
        styleSource={tokenToRename}
        onClose={() => setTokenToRename(undefined)}
        onConfirm={() => setTokenToRename(undefined)}
      />
      <DeleteCssVariableDialog
        cssVariable={varToDelete}
        onClose={() => setVarToDelete(undefined)}
        onConfirm={(property) => deleteCssVariable(property)}
      />
      <RenameCssVariableDialog
        cssVariable={varToRename}
        onClose={() => setVarToRename(undefined)}
        onConfirm={() => setVarToRename(undefined)}
      />

      <Dialog
        open={bulkTokenAction !== undefined}
        onOpenChange={() => setBulkTokenAction(undefined)}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const opener = bulkActionButton.current;
            if (opener?.isConnected && !opener.disabled) {
              opener.focus();
            } else {
              (bulkSelectionBox.current ?? sidebarSearchInput.current)?.focus();
            }
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            bulkCancelButton.current?.focus();
          }}
        >
          <DialogTitle>
            {clearingTokenStyles
              ? STYLE_MANAGER_COPY.actions.clearStyles
              : "Delete confirmation"}
          </DialogTitle>
          <PanelContent>
            {clearingTokenStyles ? (
              <>
                <Text>
                  {STYLE_MANAGER_COPY.bulk.selectedCount(selectedTokens.length)}
                </Text>
                <Text
                  css={{
                    maxHeight: theme.spacing[26],
                    overflowY: "auto",
                    overflowWrap: "anywhere",
                  }}
                >
                  {selectedTokens
                    .map(({ id }) => tokenLabels.get(id))
                    .join(", ")}
                </Text>
              </>
            ) : (
              <Text>
                Delete {selectedTokenIds.size}{" "}
                {selectedTokenIds.size === 1 ? "token" : "tokens"} from the
                project including all of their styles?
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button
              color="destructive"
              onClick={() => {
                if (clearingTokenStyles) {
                  executeDataMutation((data) =>
                    updateStyleManagerTokens(
                      data,
                      selectedTokenIds,
                      "clearStyles"
                    )
                  );
                  setBulkTokenAction(undefined);
                  return;
                }
                const ids = Array.from(selectedTokenIds);
                executeRuntimeMutation({
                  id: "styleSources.delete",
                  input: { styleSourceIds: ids },
                });
                if (ids.includes(selectedSourceId)) {
                  setSelectedSourceId(ROOT_INSTANCE_ID);
                }
                setSelectedTokenIds(new Set());
                setBulkTokenAction(undefined);
              }}
              disabled={clearingTokenStyles && !canClearTokenStyles}
            >
              {clearingTokenStyles
                ? STYLE_MANAGER_COPY.actions.clearStyles
                : STYLE_MANAGER_COPY.actions.delete}
            </Button>
            <DialogClose>
              <Button ref={bulkCancelButton} color="ghost">
                {STYLE_MANAGER_COPY.actions.cancel}
              </Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      <DtcgImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <DtcgExportDialog open={exportOpen} onOpenChange={setExportOpen} />
    </>
  );
};
