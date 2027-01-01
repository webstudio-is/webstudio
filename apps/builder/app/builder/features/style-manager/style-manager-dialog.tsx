import { memo, useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Checkbox,
  Collapsible,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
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
  InteractiveListArrowFocus,
  PanelContent,
  ResettableLabel,
  SearchField,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  Select,
  Separator,
  Text,
  cssVar,
  theme,
  toast,
  useAutoScroll,
  useDrag,
  useDrop,
} from "@webstudio-is/design-system";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  DragHandleIcon,
  EllipsesIcon,
  FolderIcon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  ROOT_INSTANCE_ID,
  cssVariableTypes,
  type CssVariableType,
  type StyleSourceToken,
} from "@webstudio-is/sdk";
import {
  hyphenateProperty,
  toValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  $isStyleManagerOpen,
  $selectedBreakpoint,
  $styleManagerModes,
  $styleManagerSettings,
  $validSelectedModeIds,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { mapGroupBy } from "~/shared/shim";
import {
  executeRuntimeMutation,
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  DeleteStyleSourceDialog,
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
import { BreakpointsSelector } from "~/builder/features/breakpoints/breakpoints-selector";
import { ModesControl } from "~/builder/features/breakpoints/modes-control";
import {
  CSS_VARIABLE_TYPE_LABELS,
  STYLE_MANAGER_COPY,
} from "./style-manager-copy";
import {
  buildAvailableVariableOptions,
  getSelectionState,
  getDeclarationSections,
  resolveDeclarationDraft,
  resolveStyleSourceEntries,
  resolveVariablePreviewValue,
  type ResolvedStyleManagerEntry,
} from "./style-manager-state";
import { StyleManagerValueControl } from "./style-value-control-map";
import { inferCssVariableTypeFromValue } from "@webstudio-is/project-build/runtime";
import { DtcgExportDialog, DtcgImportDialog } from "./dtcg-transfer-dialogs";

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
      "& > [data-row-action]": { opacity: 0 },
      ...(!selecting && { '& > [role="checkbox"]': { opacity: 0 } }),
    },
  },
});

type TokenRowProps = {
  token: StyleSourceToken;
  label: string;
  selected: boolean;
  checked: boolean;
  selecting: boolean;
  collections: ReadonlyArray<{ id: string; name: string; tokenIds: string[] }>;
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
  collections,
  onSelect,
  onToggleChecked,
  onRename,
  onDelete,
  onToggleCollection,
}: TokenRowProps) => {
  return (
    <Flex
      role="listitem"
      align="center"
      gap="1"
      css={{
        ...rowActions(selecting),
        paddingBlock: theme.spacing[2],
        paddingInline: theme.spacing[3],
        borderRadius: theme.borderRadius[4],
        backgroundColor: selected
          ? cssVar("--background-secondary")
          : "transparent",
        "&:hover": {
          backgroundColor: selected
            ? cssVar("--background-secondary")
            : cssVar("--overlay-interaction-hover"),
        },
      }}
    >
      <Checkbox
        aria-label={`Select token ${label}`}
        checked={checked}
        onCheckedChange={(next) => onToggleChecked(next === true)}
      />
      <Button
        type="button"
        color="ghost"
        data-list-item
        aria-current={selected}
        onClick={onSelect}
        css={{
          flex: 1,
          minWidth: 0,
          justifyContent: "flex-start",
          paddingInline: theme.spacing[2],
        }}
      >
        <Text truncate title={label}>
          {label}
        </Text>
      </Button>
      {token.locked && <LockIcon aria-label="Locked" />}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            data-row-action
            aria-label={`${STYLE_MANAGER_COPY.actions.settings} ${label}`}
          >
            <EllipsesIcon />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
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
          <DropdownMenuItem
            onSelect={() => {
              executeRuntimeMutation({
                id: "styleSources.clearStyles",
                input: { styleSourceId: token.id },
              });
            }}
          >
            {STYLE_MANAGER_COPY.actions.clearStyles}
          </DropdownMenuItem>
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
    </Flex>
  );
};

export const StyleManagerDialog = () => {
  return useStore($isStyleManagerOpen) ? (
    <CollapsibleProvider stickyHeaders>
      <OpenStyleManagerDialog />
    </CollapsibleProvider>
  ) : null;
};

// Bulk selection only changes row checkboxes. Keep the CSS editors mounted
// without rerendering their comboboxes and labels on every selection change.
const DeclarationEditor = memo(function DeclarationEditor({
  entry,
  resolvedPreview,
  suggestedType,
  availableVariableOptions,
  updateDeclaration,
  resetDeclarations,
}: {
  entry: ResolvedStyleManagerEntry;
  resolvedPreview: StyleValue | undefined;
  suggestedType: CssVariableType | undefined;
  availableVariableOptions: ReturnType<typeof buildAvailableVariableOptions>;
  updateDeclaration: (input: { property: string; value: StyleValue }) => void;
  resetDeclarations: (properties: readonly string[]) => void;
}) {
  return (
    <>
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
              {toValue(entry.value)}
            </Text>
            <Text color="subtle">{entry.originLabel}</Text>
          </Flex>
        }
      >
        {entry.property}
      </ResettableLabel>
      <StyleManagerValueControl
        property={entry.property}
        type={entry.type}
        value={entry.value}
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
    </>
  );
});

const OpenStyleManagerDialog = () => {
  const settings = useStore($styleManagerSettings);
  const modes = useStore($styleManagerModes);
  const selectedModeIds = useStore($validSelectedModeIds);
  const breakpoints = useStore($breakpoints);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styles = useStore($styles);

  const [searchQuery, setSearchQuery] = useState("");
  const [declarationQuery, setDeclarationQuery] = useState("");
  const updateTokenSearch = (value: string) => {
    setSearchQuery(value);
    setSelectedTokenIds(new Set());
  };
  const [selectedSourceId, setSelectedSourceId] =
    useState<string>(ROOT_INSTANCE_ID);
  const [selectedState, setSelectedState] = useState<string>("");
  const [customStateInput, setCustomStateInput] = useState<string>();
  const commitCustomState = () => {
    // An untouched field must leave a preset selected. Clearing an edited
    // field explicitly returns to the default state.
    if (customStateInput !== undefined) {
      setSelectedState(customStateInput.trim());
    }
  };
  const [openCollectionIds, setOpenCollectionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [checkedTokens, setSelectedTokenIds] = useState<Set<string>>(
    () => new Set()
  );
  const [checkedDeclarations, setSelectedDeclarations] = useState<Set<string>>(
    () => new Set()
  );
  const [variablesSectionOpen, setVariablesSectionOpen] = useState(true);
  const [propertiesSectionOpen, setPropertiesSectionOpen] = useState(true);
  const [collapsedVariableGroupIds, setCollapsedVariableGroupIds] = useState<
    Set<string>
  >(() => new Set());
  const declarationPane = useRef<HTMLDivElement | null>(null);

  // Creation / inline dialogs
  const [creatingToken, setCreatingToken] = useState(false);
  const [newTokenName, setNewTokenName] = useState("");
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const draftInput = useRef<HTMLInputElement>(null);
  const focusDraftOnMenuClose = useRef(false);
  const [draft, setDraft] = useState<{
    variable: boolean;
    groupId?: string;
    name: string;
    value: string;
  }>();
  const [creatingVarGroup, setCreatingVarGroup] = useState(false);
  const [newVarGroupName, setNewVarGroupName] = useState("");

  // Reused confirmation/rename dialogs & DTCG dialogs
  const [tokenToDelete, setTokenToDelete] = useState<
    { id: string; name: string } | undefined
  >();
  const [tokenToRename, setTokenToRename] = useState<
    { id: string; name: string } | undefined
  >();
  const [bulkDeleteTokensOpen, setBulkDeleteTokensOpen] = useState(false);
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
      tokens.forEach((token, index) => {
        labels.set(
          token.id,
          tokens.length > 1 ? `#${index + 1} ${token.name}` : token.name
        );
      });
    }
    return labels;
  }, [allTokens]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTokens = useMemo(() => {
    if (!normalizedQuery) {
      return allTokens;
    }
    return allTokens.filter((token) =>
      token.name.toLowerCase().includes(normalizedQuery)
    );
  }, [allTokens, normalizedQuery]);

  const tokenIdsInAnyCollection = useMemo(() => {
    const set = new Set<string>();
    for (const collection of settings.collections) {
      for (const tokenId of collection.tokenIds) {
        if (tokenById.has(tokenId)) {
          set.add(tokenId);
        }
      }
    }
    return set;
  }, [settings.collections, tokenById]);

  const ungroupedTokens = useMemo(
    () =>
      filteredTokens.filter(
        (token) => tokenIdsInAnyCollection.has(token.id) === false
      ),
    [filteredTokens, tokenIdsInAnyCollection]
  );

  const activeSourceId =
    selectedSourceId === ROOT_INSTANCE_ID || tokenById.has(selectedSourceId)
      ? selectedSourceId
      : ROOT_INSTANCE_ID;

  const {
    resolvedEntries,
    allRootAndSourceVariables,
    availableVariableOptions,
  } = useMemo(() => {
    const resolve = (styleSourceId: string) =>
      resolveStyleSourceEntries({
        styleSourceId,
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
    const allRootAndSourceVariables = new Map<string, StyleValue>();
    if (activeSourceId !== ROOT_INSTANCE_ID) {
      for (const entry of resolve(ROOT_INSTANCE_ID).variables) {
        allRootAndSourceVariables.set(entry.property, entry.value);
      }
    }
    for (const entry of resolvedEntries.variables) {
      allRootAndSourceVariables.set(entry.property, entry.value);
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
    styles,
    styleSources,
    styleSourceSelections,
    breakpoints,
    selectedBreakpoint?.id,
    selectedState,
    selectedModeIds,
    modes,
  ]);

  const sourceVariableGroups = useMemo(
    () =>
      settings.variableGroups.filter(
        (group) => group.styleSourceId === activeSourceId
      ),
    [settings.variableGroups, activeSourceId]
  );

  const editContext = JSON.stringify([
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
    setCreatingVarGroup(false);
    setDeclarationQuery("");
  }
  const updateDeclarationSearch = (query: string) => {
    setDeclarationQuery(query);
    setSelectedDeclarations(new Set());
  };
  const {
    variables,
    properties,
    sections,
    visibleEntries,
    searching,
    noResults,
  } = getDeclarationSections({
    entries: resolvedEntries,
    groups: sourceVariableGroups,
    query: declarationQuery,
    variablesOpen: variablesSectionOpen,
    propertiesOpen: propertiesSectionOpen,
    collapsedGroups: collapsedVariableGroupIds,
  });
  const expandedTokens = new Set(
    settings.collections.flatMap((collection) =>
      openCollectionIds.has(collection.id) ? collection.tokenIds : []
    )
  );
  const visibleTokenIds = filteredTokens
    .filter(
      (token) =>
        normalizedQuery ||
        !tokenIdsInAnyCollection.has(token.id) ||
        expandedTokens.has(token.id)
    )
    .map((token) => token.id);
  const declarationIds = visibleEntries.map((entry) => entry.property);
  const selectedTokenIds = new Set(
    visibleTokenIds.filter((id) => checkedTokens.has(id))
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
        const operations: RuntimeMutationOperation[] = [
          {
            id: "styleManager.setDeclaration",
            input: {
              styleSourceId: activeSourceId,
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
        return executeRuntimeMutationSequence(operations);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not update declaration."
        );
      }
    },
    [activeSourceId, selectedBreakpoint?.id, selectedState, selectedModeIds]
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
            styleSourceId: activeSourceId,
            property,
            breakpoint: selectedBreakpoint?.id,
            state: selectedState || undefined,
            modeIds: selectedModeIds.length > 0 ? selectedModeIds : undefined,
          })),
        },
      });
    },
    [activeSourceId, selectedBreakpoint?.id, selectedState, selectedModeIds]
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
        styleSourceId: activeSourceId,
        property: entry.property,
        breakpoint: targetDecl.breakpointId,
        state: targetDecl.state,
        modeIds: targetDecl.modes,
        type: nextType,
      },
    });
  };

  const revealSection = (variable: boolean, groupId?: string) => {
    if (searching) {
      return;
    }
    if (groupId !== undefined) {
      setCollapsedVariableGroupIds((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    } else if (variable) {
      setVariablesSectionOpen(true);
    } else {
      setPropertiesSectionOpen(true);
    }
  };

  const moveDeclarationsToGroup = (
    variables: readonly string[],
    targetGroupId: string | null
  ) => {
    if (variables.length === 0) {
      return;
    }
    const first = variables[0];
    const isVariable = first.startsWith("--");
    revealSection(isVariable, targetGroupId ?? undefined);
    if (
      targetGroupId === null &&
      variables.some((name) => name.startsWith("--") !== isVariable)
    ) {
      revealSection(!isVariable);
    }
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
    if (targetGroupId !== null) {
      executeRuntimeMutation({
        id: "styleManager.updateVariableGroup",
        input: {
          groupId: targetGroupId,
          addVariables: [...variables],
        },
      });
      return;
    }
    // Ungroup: remove from whichever group currently holds each variable
    for (const group of sourceVariableGroups) {
      const toRemove = variables.filter((v) => group.variables.includes(v));
      if (toRemove.length > 0) {
        executeRuntimeMutation({
          id: "styleManager.updateVariableGroup",
          input: {
            groupId: group.id,
            removeVariables: toRemove,
          },
        });
      }
    }
  };

  // Groups accept membership, not a row position. A single drag surface
  // lets a declaration move even when its destination is empty or closed.
  const drag = useRef<{
    property: string;
    context: string;
    source: Element;
    handle: HTMLElement;
  }>();
  const destination = useRef<Element>();
  const [searchDragKind, setSearchDragKind] = useState<
    "variables" | "properties"
  >();
  const scroll = useAutoScroll();
  const drop = useDrop<true>({
    elementToData(element) {
      const current = drag.current;
      if (!current || element === current.source) {
        return false;
      }
      return (
        element.hasAttribute("data-group-id") ||
        element.getAttribute("data-ungrouped") ===
          (current.property.startsWith("--") ? "variables" : "properties")
      );
    },
    swapDropTarget: (target) => target,
    getValidChildren: () => [],
    childrenOrientation: { type: "vertical", reverse: false },
    onDropTargetChange(target) {
      destination.current?.removeAttribute("data-drop-target");
      destination.current = target?.element;
      destination.current?.setAttribute("data-drop-target", "");
    },
  });
  const dragHandlers = useDrag({
    elementToData(element) {
      const handle = element.closest<HTMLElement>("[data-declaration-handle]");
      const property = handle?.dataset.declarationHandle;
      const source = handle?.closest("[data-group-id], [data-ungrouped]");
      return handle && property && source
        ? { property, source, handle, context: editContext }
        : false;
    },
    onStart({ data }) {
      drag.current = data;
      if (searching) {
        // useDrag checks the first pointer position immediately after onStart.
        flushSync(() =>
          setSearchDragKind(
            data.property.startsWith("--") ? "variables" : "properties"
          )
        );
      }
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
      setSearchDragKind(undefined);
      destination.current = undefined;
      target?.removeAttribute("data-drop-target");
      scroll.setEnabled(false);
      drop.handleEnd({ isCanceled });
      if (
        !isCanceled &&
        current?.context === editContext &&
        current.handle.isConnected &&
        current.source.contains(current.handle) &&
        current.handle.dataset.declarationHandle === current.property &&
        target?.isConnected
      ) {
        moveDeclarationsToGroup(
          [current.property],
          target.getAttribute("data-group-id")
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

  const handleCreateToken = () => {
    const trimmed = newTokenName.trim();
    if (!trimmed) {
      return;
    }
    try {
      const mutation = executeRuntimeMutation({
        id: "designTokens.create",
        input: { tokens: [{ name: trimmed }] },
      });
      const createdId = mutation?.result.tokenIds?.[0];
      if (typeof createdId === "string") {
        updateTokenSearch("");
        setSelectedSourceId(createdId);
      }
      setNewTokenName("");
      setCreatingToken(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create token."
      );
    }
  };

  const handleCreateCollection = () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed) {
      return;
    }
    try {
      const mutation = executeRuntimeMutation({
        id: "styleManager.createCollection",
        input: {
          name: trimmed,
          tokenIds: Array.from(selectedTokenIds),
        },
      });
      if (mutation?.result.collectionId) {
        setOpenCollectionIds((prev) =>
          new Set(prev).add(mutation.result.collectionId)
        );
      }
      setNewCollectionName("");
      setCreatingCollection(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create collection."
      );
    }
  };

  const beginDeclaration = (variable: boolean, groupId?: string) => {
    setDraft({ variable, groupId, name: variable ? "--" : "", value: "" });
    revealSection(variable, groupId);
  };

  const candidate = draft && resolveDeclarationDraft(draft, resolvedEntries);
  const createDeclaration = () => {
    if (!draft || !candidate || candidate.duplicate) {
      return;
    }
    const { property } = candidate;
    const value = draft.value.trim();
    if (
      !value ||
      !property ||
      property === "--" ||
      (!draft.variable && property.startsWith("--"))
    ) {
      return;
    }
    if (updateDeclaration({ property, value, groupId: draft.groupId })) {
      setDraft(undefined);
      updateDeclarationSearch("");
    }
  };

  const declarationForm = draft && (
    <Flex
      gap="2"
      align="center"
      key={draft.variable ? "variable" : "property"}
      data-create="declaration"
    >
      <InputField
        autoFocus
        inputRef={draftInput}
        aria-invalid={candidate?.duplicate || undefined}
        color={candidate?.duplicate ? "error" : undefined}
        aria-label={
          draft.variable ? "New CSS variable name" : "New property name"
        }
        placeholder={draft.variable ? "--token-name" : "color"}
        value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
      />
      <InputField
        aria-label={
          draft.variable ? "New CSS variable value" : "New property value"
        }
        placeholder={draft.variable ? "#000000" : "value"}
        value={draft.value}
        onChange={(event) => setDraft({ ...draft, value: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            createDeclaration();
          }
        }}
      />
      <Button
        color="primary"
        disabled={candidate?.duplicate}
        onClick={createDeclaration}
      >
        {STYLE_MANAGER_COPY.actions.create}
      </Button>
      <Button color="ghost" onClick={() => setDraft(undefined)}>
        {STYLE_MANAGER_COPY.actions.cancel}
      </Button>
    </Flex>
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
          if (focusDraftOnMenuClose.current) {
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
          {STYLE_MANAGER_COPY.create.cssVariable}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            focusDraftOnMenuClose.current = true;
            beginDeclaration(false, group?.id);
          }}
        >
          {STYLE_MANAGER_COPY.create.property}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const handleCreateVariableGroup = (initialVariables: string[] = []) => {
    const trimmed = newVarGroupName.trim();
    if (!trimmed) {
      return;
    }
    try {
      executeRuntimeMutation({
        id: "styleManager.createVariableGroup",
        input: {
          styleSourceId: activeSourceId,
          name: trimmed,
          variables: initialVariables,
        },
      });
      setNewVarGroupName("");
      setCreatingVarGroup(false);
      setSelectedDeclarations(new Set());
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create group."
      );
    }
  };

  const renderDeclarationRow = (
    entry: ResolvedStyleManagerEntry,
    currentGroupId: string | null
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
    const hasDeclarationActions = isVariable || entry.exactDecl !== undefined;
    return (
      <Grid
        key={entry.property}
        role="listitem"
        align="center"
        gap="2"
        css={{
          ...rowActions(selectedDeclarations.size > 0),
          gridTemplateColumns:
            sourceVariableGroups.length > 0
              ? "auto auto minmax(0, 1fr) minmax(120px, 1.4fr) auto"
              : "auto minmax(0, 1fr) minmax(120px, 1.4fr) auto",
          paddingBlock: theme.spacing[1],
          paddingInline: theme.spacing[3],
          borderBottom: `1px solid ${cssVar("--border-default")}`,
        }}
      >
        <Checkbox
          aria-label={entry.property}
          checked={isChecked}
          onCheckedChange={(checked) => {
            setSelectedDeclarations((prev) => {
              const next = new Set(prev);
              if (checked === true) {
                next.add(entry.property);
              } else {
                next.delete(entry.property);
              }
              return next;
            });
          }}
        />
        {sourceVariableGroups.length > 0 && (
          <Box
            data-row-action
            data-declaration-handle={entry.property}
            aria-hidden="true"
            css={{
              cursor: "grab",
              touchAction: "none",
              userSelect: "none",
              color: cssVar("--foreground-secondary"),
            }}
          >
            <DragHandleIcon />
          </Box>
        )}
        <DeclarationEditor
          entry={entry}
          resolvedPreview={resolvedPreview}
          suggestedType={suggestedType}
          availableVariableOptions={availableVariableOptions}
          updateDeclaration={updateDeclaration}
          resetDeclarations={resetDeclarations}
        />
        <DropdownMenu>
          {hasDeclarationActions || sourceVariableGroups.length > 0 ? (
            <DropdownMenuTrigger asChild>
              <IconButton
                data-row-action
                data-declaration-actions={entry.property}
                aria-label={`${STYLE_MANAGER_COPY.actions.moreActions} ${entry.property}`}
              >
                <EllipsesIcon />
              </IconButton>
            </DropdownMenuTrigger>
          ) : (
            <Box css={{ width: theme.sizes.controlHeight }} />
          )}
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
            {sourceVariableGroups.length > 0 && (
              <>
                {hasDeclarationActions && <DropdownMenuSeparator />}
                {sourceVariableGroups.map((group) => (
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
                  onSelect={() => setVarToDelete({ property: entry.property })}
                >
                  {STYLE_MANAGER_COPY.actions.delete}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </Grid>
    );
  };

  const renderToken = (token: StyleSourceToken) => (
    <SidebarTokenRow
      key={token.id}
      token={token}
      label={tokenLabels.get(token.id)!}
      selected={activeSourceId === token.id}
      checked={selectedTokenIds.has(token.id)}
      selecting={selectedTokenIds.size > 0}
      collections={settings.collections}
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

  const renderTokenList = (label: string, tokens: StyleSourceToken[]) => (
    <InteractiveListArrowFocus>
      <Box role="list" aria-label={label}>
        {tokens.map(renderToken)}
      </Box>
    </InteractiveListArrowFocus>
  );
  const tokenListLabel = normalizedQuery
    ? STYLE_MANAGER_COPY.sections.allTokens
    : STYLE_MANAGER_COPY.sections.ungrouped;
  const noTokenResults =
    normalizedQuery.length > 0 && filteredTokens.length === 0;

  const activeLabel = tokenLabels.get(activeSourceId);

  // Append missing destinations so the results stay under the pointer.
  const searchDropTargets: { name: string; groupId?: string }[] = [];
  if (searching && searchDragKind) {
    const entries = searchDragKind === "variables" ? variables : properties;
    if (entries.length === 0) {
      searchDropTargets.push({
        name: STYLE_MANAGER_COPY.sections[searchDragKind],
      });
    }
    const visibleGroups = new Set(sections.map(({ group }) => group.id));
    for (const group of sourceVariableGroups) {
      if (!visibleGroups.has(group.id)) {
        searchDropTargets.push({ name: group.name, groupId: group.id });
      }
    }
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(nextOpen) => {
          $isStyleManagerOpen.set(nextOpen);
        }}
      >
        <DialogContent
          onEscapeKeyDown={(event) => {
            if (dragHandlers.cancelCurrentDrag()) {
              event.preventDefault();
              return;
            }
            const form =
              event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-create]")?.dataset
                    .create
                : undefined;
            if (form === "token") {
              setCreatingToken(false);
            } else if (form === "collection") {
              setCreatingCollection(false);
            } else if (form === "group") {
              setCreatingVarGroup(false);
            } else if (draft) {
              setDraft(undefined);
            } else {
              return;
            }
            event.preventDefault();
          }}
          css={{
            width: "min(1120px, calc(100vw - 48px))",
            maxWidth: "none",
            height: "min(760px, calc(100vh - 48px))",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <DialogTitle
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
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      {STYLE_MANAGER_COPY.actions.import}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setExportOpen(true)}>
                      {STYLE_MANAGER_COPY.actions.export}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DialogClose />
              </DialogTitleActions>
            }
          >
            {STYLE_MANAGER_COPY.panelTitle}
          </DialogTitle>

          {/* Shared Global Conditions bar: Breakpoints + Modes + separate Token State */}
          <Flex
            align="center"
            justify="between"
            gap="3"
            wrap="wrap"
            css={{
              paddingInline: theme.spacing[5],
              paddingBlock: theme.spacing[2],
              borderBottom: `1px solid ${cssVar("--border-default")}`,
            }}
          >
            <Flex align="center" gap="3" wrap="wrap">
              <BreakpointsSelector />
              <Separator orientation="vertical" css={{ height: 18 }} />
              <ModesControl />
            </Flex>
            <Flex align="center" gap="2">
              <Text color="subtle">{STYLE_MANAGER_COPY.state.label}</Text>
              <Select<string>
                aria-label={STYLE_MANAGER_COPY.state.label}
                options={[...new Set([...COMMON_STATES, selectedState])]}
                getValue={(state) => state || "default"}
                getLabel={(state) =>
                  state === "" ? STYLE_MANAGER_COPY.state.none : state
                }
                value={selectedState}
                css={{ maxWidth: theme.spacing[25] }}
                onChange={(next) => {
                  setSelectedState(next);
                  setCustomStateInput(undefined);
                }}
              />
              <InputField
                aria-label="Custom state selector"
                placeholder={STYLE_MANAGER_COPY.state.placeholder}
                value={customStateInput ?? ""}
                css={{ width: theme.spacing[22] }}
                onChange={(event) => setCustomStateInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    commitCustomState();
                  }
                }}
                onBlur={commitCustomState}
              />
            </Flex>
          </Flex>

          {/* Main 2-column layout: Searchable Collections Sidebar + Right Design-System Sections */}
          <Flex css={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
            {/* Left Sidebar */}
            <Flex
              direction="column"
              css={{
                width: 280,
                flexShrink: 0,
                borderRight: `1px solid ${cssVar("--border-default")}`,
                minHeight: 0,
              }}
            >
              {/* Sticky Search + Creation actions */}
              <Flex
                direction="column"
                gap="2"
                css={{
                  padding: theme.spacing[3],
                  borderBottom: `1px solid ${cssVar("--border-default")}`,
                }}
              >
                <Flex gap="1" align="center">
                  <Box css={{ flex: 1 }}>
                    <SearchField
                      value={searchQuery}
                      placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                      aria-label={STYLE_MANAGER_COPY.sections.allTokens}
                      onChange={(event) =>
                        updateTokenSearch(event.target.value)
                      }
                      onAbort={() => updateTokenSearch("")}
                    />
                  </Box>
                  <IconButton
                    aria-label={STYLE_MANAGER_COPY.create.token}
                    onClick={() => setCreatingToken((v) => !v)}
                  >
                    <PlusIcon />
                  </IconButton>
                </Flex>

                {creatingToken && (
                  <Flex data-create="token" gap="1">
                    <InputField
                      autoFocus
                      aria-label={STYLE_MANAGER_COPY.create.token}
                      placeholder={STYLE_MANAGER_COPY.create.token}
                      value={newTokenName}
                      onChange={(event) => setNewTokenName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          handleCreateToken();
                        }
                      }}
                    />
                    <Button color="primary" onClick={handleCreateToken}>
                      {STYLE_MANAGER_COPY.actions.create}
                    </Button>
                  </Flex>
                )}

                {/* Token bulk selection bar */}
                {visibleTokenIds.length > 0 && (
                  <Flex align="center" justify="between" gap="1">
                    <Flex
                      as="label"
                      align="center"
                      gap="1"
                      css={{ cursor: "pointer" }}
                    >
                      <Checkbox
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
                        {selectedTokenIds.size > 0
                          ? STYLE_MANAGER_COPY.bulk.selectedCount(
                              selectedTokenIds.size
                            )
                          : STYLE_MANAGER_COPY.bulk.selectAll}
                      </Text>
                    </Flex>
                    {selectedTokenIds.size > 0 && (
                      <Flex gap="1">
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
                                        addTokenIds:
                                          Array.from(selectedTokenIds),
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
                          onClick={() => setBulkDeleteTokensOpen(true)}
                        >
                          <TrashIcon />
                        </IconButton>
                      </Flex>
                    )}
                  </Flex>
                )}
                <Flex gap="2" align="center">
                  <Button
                    type="button"
                    color="ghost"
                    state={
                      activeSourceId === ROOT_INSTANCE_ID ? "pressed" : "auto"
                    }
                    onClick={() => {
                      setSelectedSourceId(ROOT_INSTANCE_ID);
                      setSelectedDeclarations(new Set());
                    }}
                    css={{ flexShrink: 0 }}
                  >
                    <Text variant="monoBold">
                      {STYLE_MANAGER_COPY.sections.globalRoot}
                    </Text>
                  </Button>
                  {activeLabel !== undefined &&
                    (visibleTokenIds.includes(activeSourceId) ? (
                      <Text truncate title={activeLabel}>
                        {activeLabel}
                      </Text>
                    ) : (
                      <Button
                        state="pressed"
                        color="ghost"
                        css={{ justifyContent: "flex-start" }}
                        onClick={() => {
                          updateTokenSearch("");
                          const collection = settings.collections.find((item) =>
                            item.tokenIds.includes(activeSourceId)
                          );
                          if (collection) {
                            setOpenCollectionIds((prev) =>
                              new Set(prev).add(collection.id)
                            );
                          }
                        }}
                      >
                        <Text truncate title={activeLabel}>
                          {activeLabel}
                        </Text>
                      </Button>
                    ))}
                </Flex>
              </Flex>

              {/* Scrollable Collections + Ungrouped tokens */}
              <Flex
                direction="column"
                gap="2"
                css={{ flex: 1, overflowY: "auto", padding: theme.spacing[3] }}
              >
                <Flex align="center" justify="between">
                  {noTokenResults ? (
                    <Text color="subtle">
                      {STYLE_MANAGER_COPY.empty.noResults}
                    </Text>
                  ) : (
                    <Text variant="titles" color="subtle">
                      {normalizedQuery
                        ? tokenListLabel
                        : STYLE_MANAGER_COPY.sections.collections}
                    </Text>
                  )}
                  <IconButton
                    aria-label={STYLE_MANAGER_COPY.create.collection}
                    onClick={() => setCreatingCollection((v) => !v)}
                  >
                    <PlusIcon />
                  </IconButton>
                </Flex>

                {creatingCollection && (
                  <Flex data-create="collection" gap="1">
                    <InputField
                      autoFocus
                      aria-label={STYLE_MANAGER_COPY.create.collection}
                      placeholder={STYLE_MANAGER_COPY.create.collection}
                      value={newCollectionName}
                      onChange={(event) =>
                        setNewCollectionName(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          handleCreateCollection();
                        }
                      }}
                    />
                    <Button color="primary" onClick={handleCreateCollection}>
                      {STYLE_MANAGER_COPY.actions.create}
                    </Button>
                  </Flex>
                )}

                {!normalizedQuery &&
                  settings.collections.map((collection) => {
                    const isExpanded = openCollectionIds.has(collection.id);
                    const collectionTokens = collection.tokenIds
                      .map((id) => tokenById.get(id))
                      .filter(
                        (token): token is StyleSourceToken =>
                          token !== undefined
                      );
                    return (
                      <Collapsible.Root
                        key={collection.id}
                        open={isExpanded}
                        onOpenChange={(nextOpen) => {
                          setOpenCollectionIds((prev) => {
                            const next = new Set(prev);
                            if (nextOpen) {
                              next.add(collection.id);
                            } else {
                              next.delete(collection.id);
                            }
                            return next;
                          });
                        }}
                      >
                        <Flex align="center" justify="between" gap="1">
                          <Collapsible.Trigger asChild>
                            <Button
                              type="button"
                              color="ghost"
                              prefix={
                                isExpanded ? (
                                  <ChevronDownIcon />
                                ) : (
                                  <ChevronRightIcon />
                                )
                              }
                              css={{ flex: 1, justifyContent: "flex-start" }}
                            >
                              <Flex align="center" gap="1">
                                <FolderIcon />
                                <Text truncate>{collection.name}</Text>
                                <Text color="subtle">
                                  ({collectionTokens.length})
                                </Text>
                              </Flex>
                            </Button>
                          </Collapsible.Trigger>
                          <IconButton
                            aria-label={`Delete collection ${collection.name}`}
                            onClick={() => {
                              executeRuntimeMutation({
                                id: "styleManager.deleteCollection",
                                input: { collectionId: collection.id },
                              });
                            }}
                          >
                            <TrashIcon />
                          </IconButton>
                        </Flex>
                        <Collapsible.Content>
                          <Box css={{ paddingLeft: theme.spacing[4] }}>
                            {renderTokenList(collection.name, collectionTokens)}
                          </Box>
                        </Collapsible.Content>
                      </Collapsible.Root>
                    );
                  })}

                {!normalizedQuery && (
                  <>
                    <Separator />
                    <Text variant="titles" color="subtle">
                      {tokenListLabel}
                    </Text>
                  </>
                )}
                {!noTokenResults &&
                  renderTokenList(
                    tokenListLabel,
                    normalizedQuery ? filteredTokens : ungroupedTokens
                  )}
                {!normalizedQuery && filteredTokens.length === 0 && (
                  <Text color="subtle">{STYLE_MANAGER_COPY.empty.tokens}</Text>
                )}
              </Flex>
            </Flex>

            {/* Right Pane: Design-system Variables & Properties sections (no repeated token heading, no permanent collection selector) */}
            <Flex direction="column" css={{ flex: 1, minWidth: 0 }}>
              <Flex
                direction="column"
                gap="2"
                css={{ padding: theme.spacing[3] }}
              >
                <Flex gap="2" align="center">
                  <Box css={{ flex: 1, minWidth: 0 }}>
                    <SearchField
                      value={declarationQuery}
                      aria-label={STYLE_MANAGER_COPY.searchPlaceholder}
                      placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                      onChange={(event) =>
                        updateDeclarationSearch(event.target.value)
                      }
                      onAbort={() => updateDeclarationSearch("")}
                    />
                  </Box>
                  {addDeclarationMenu()}
                </Flex>
                {draft?.groupId === undefined && declarationForm}
                {/* Inline create variable group */}
                {creatingVarGroup && (
                  <Flex data-create="group" gap="2" align="center">
                    <InputField
                      autoFocus
                      aria-label={STYLE_MANAGER_COPY.create.variableGroup}
                      placeholder={STYLE_MANAGER_COPY.create.variableGroup}
                      value={newVarGroupName}
                      onChange={(event) =>
                        setNewVarGroupName(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          handleCreateVariableGroup(
                            Array.from(selectedDeclarations)
                          );
                        }
                      }}
                    />
                    <Button
                      color="primary"
                      onClick={() =>
                        handleCreateVariableGroup(
                          Array.from(selectedDeclarations)
                        )
                      }
                    >
                      {STYLE_MANAGER_COPY.actions.create}
                    </Button>
                    <Button
                      color="ghost"
                      onClick={() => setCreatingVarGroup(false)}
                    >
                      {STYLE_MANAGER_COPY.actions.cancel}
                    </Button>
                  </Flex>
                )}

                {noResults && (
                  <Text color="subtle">
                    {STYLE_MANAGER_COPY.empty.noResults}
                  </Text>
                )}
                {/* Bulk declaration selection bar */}
                {visibleEntries.length > 0 && (
                  <Flex align="center" justify="between" gap="2">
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
                        {selectedDeclarations.size > 0
                          ? STYLE_MANAGER_COPY.bulk.selectedCount(
                              selectedDeclarations.size
                            )
                          : STYLE_MANAGER_COPY.bulk.selectAll}
                      </Text>
                    </Flex>
                    {selectedDeclarations.size > 0 && (
                      <Flex gap="1" align="center">
                        <Button
                          color="ghost"
                          onClick={() => setCreatingVarGroup(true)}
                        >
                          {STYLE_MANAGER_COPY.bulk.group}
                        </Button>
                        {sourceVariableGroups.length > 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button color="ghost">
                                {STYLE_MANAGER_COPY.bulk.move}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {sourceVariableGroups.map((group) => (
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
                              <DropdownMenuSeparator />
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
                      </Flex>
                    )}
                  </Flex>
                )}
              </Flex>
              <Box
                ref={setDeclarationPane}
                onScroll={drop.handleScroll}
                css={{
                  flex: 1,
                  overflowY: "auto",
                  minWidth: 0,
                  "& > [data-drop-target]": {
                    outline: `2px solid ${cssVar("--border-focus")}`,
                    outlineOffset: -2,
                  },
                }}
              >
                {(["variables", "properties"] as const).map((kind) => {
                  const isVariable = kind === "variables";
                  const entries = isVariable ? variables : properties;
                  if (searching && entries.length === 0) {
                    return null;
                  }
                  const title = STYLE_MANAGER_COPY.sections[kind];
                  return (
                    <Box key={kind} data-ungrouped={kind}>
                      <CollapsibleSectionRoot
                        collapsible={!searching}
                        fullWidth
                        isOpen={
                          isVariable
                            ? variablesSectionOpen
                            : propertiesSectionOpen
                        }
                        onOpenChange={
                          isVariable
                            ? setVariablesSectionOpen
                            : setPropertiesSectionOpen
                        }
                        trigger={
                          <SectionTitle
                            suffix={
                              <Flex align="center" gap="1">
                                {isVariable && (
                                  <SectionTitleButton
                                    aria-label={
                                      STYLE_MANAGER_COPY.create.variableGroup
                                    }
                                    prefix={<FolderIcon />}
                                    onClick={() => {
                                      revealSection(true);
                                      setCreatingVarGroup((v) => !v);
                                    }}
                                  />
                                )}
                                <SectionTitleButton
                                  aria-label={
                                    isVariable
                                      ? STYLE_MANAGER_COPY.create.cssVariable
                                      : STYLE_MANAGER_COPY.create.property
                                  }
                                  prefix={<PlusIcon />}
                                  onClick={() => beginDeclaration(isVariable)}
                                />
                              </Flex>
                            }
                          >
                            <SectionTitleLabel
                              tag="label"
                              style={{ pointerEvents: "none" }}
                            >
                              {title}
                            </SectionTitleLabel>
                          </SectionTitle>
                        }
                      >
                        <Box role="list" aria-label={title}>
                          {entries.map((entry) =>
                            renderDeclarationRow(entry, null)
                          )}
                        </Box>
                      </CollapsibleSectionRoot>
                    </Box>
                  );
                })}
                {sections.map(({ group, groupEntries, isGroupOpen }) => (
                  <Box
                    key={group.id}
                    data-group-id={group.id}
                    role="group"
                    aria-label={group.name}
                  >
                    <CollapsibleSectionRoot
                      fullWidth
                      collapsible={!searching}
                      isOpen={isGroupOpen}
                      onOpenChange={(open) => {
                        setCollapsedVariableGroupIds((prev) => {
                          const next = new Set(prev);
                          if (open) {
                            next.delete(group.id);
                          } else {
                            next.add(group.id);
                          }
                          return next;
                        });
                      }}
                      trigger={
                        <SectionTitle
                          suffixPlaceholder={
                            <Flex gap="1">
                              <PlusIcon />
                              <TrashIcon />
                            </Flex>
                          }
                          suffix={
                            <Flex align="center" gap="1">
                              {addDeclarationMenu(group)}
                              <IconButton
                                aria-label={STYLE_MANAGER_COPY.actions.delete}
                                onClick={() => {
                                  executeRuntimeMutation({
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
                          <SectionTitleLabel
                            tag="label"
                            style={{ pointerEvents: "none" }}
                          >
                            {group.name}
                          </SectionTitleLabel>
                        </SectionTitle>
                      }
                    >
                      {draft?.groupId === group.id && declarationForm}
                      {[true, false].map((isVariable) => {
                        const entries = groupEntries.filter(
                          (entry) =>
                            entry.property.startsWith("--") === isVariable
                        );
                        if (entries.length === 0) {
                          return null;
                        }
                        const title = isVariable
                          ? STYLE_MANAGER_COPY.sections.variables
                          : STYLE_MANAGER_COPY.sections.properties;
                        return (
                          <Box key={title}>
                            <Text
                              color="subtle"
                              css={{ paddingInline: theme.spacing[3] }}
                            >
                              {title}
                            </Text>
                            <Box role="list" aria-label={title}>
                              {entries.map((entry) =>
                                renderDeclarationRow(entry, group.id)
                              )}
                            </Box>
                          </Box>
                        );
                      })}
                    </CollapsibleSectionRoot>
                  </Box>
                ))}
                {searchDropTargets.map(({ name, groupId }) => (
                  <Box
                    key={groupId ?? searchDragKind}
                    role="group"
                    aria-label={name}
                    data-group-id={groupId}
                    data-ungrouped={
                      groupId === undefined ? searchDragKind : undefined
                    }
                  >
                    <SectionTitle collapsible={false}>
                      <SectionTitleLabel tag="label">{name}</SectionTitleLabel>
                    </SectionTitle>
                  </Box>
                ))}
              </Box>
            </Flex>
          </Flex>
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

      {/* Bulk token delete confirmation */}
      <Dialog
        open={bulkDeleteTokensOpen}
        onOpenChange={setBulkDeleteTokensOpen}
      >
        <DialogContent>
          <DialogTitle>Delete confirmation</DialogTitle>
          <PanelContent>
            <Text>
              Delete {selectedTokenIds.size}{" "}
              {selectedTokenIds.size === 1 ? "token" : "tokens"} from the
              project including all of their styles?
            </Text>
          </PanelContent>
          <DialogActions>
            <Button
              color="destructive"
              onClick={() => {
                const ids = Array.from(selectedTokenIds);
                executeRuntimeMutation({
                  id: "styleSources.delete",
                  input: { styleSourceIds: ids },
                });
                if (ids.includes(selectedSourceId)) {
                  setSelectedSourceId(ROOT_INSTANCE_ID);
                }
                setSelectedTokenIds(new Set());
                setBulkDeleteTokensOpen(false);
              }}
            >
              {STYLE_MANAGER_COPY.actions.delete}
            </Button>
            <DialogClose>
              <Button autoFocus color="ghost">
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
