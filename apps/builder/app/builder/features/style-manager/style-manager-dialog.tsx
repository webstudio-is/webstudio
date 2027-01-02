import type { ComponentProps } from "react";
import {
  memo,
  useImperativeHandle,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { useStore } from "@nanostores/react";
import { atom, computed } from "nanostores";
import {
  Box,
  Button,
  Checkbox,
  Combobox,
  Dialog,
  DialogActions,
  DialogDescription,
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
  ListPositionIndicator,
  panelBackground,
  PanelContent,
  PanelTabs,
  PanelTabsList,
  PanelTabsTrigger,
  PanelTabsContent,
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
  ChevronDownIcon,
  DragHandleIcon,
  EllipsesIcon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  ROOT_INSTANCE_ID,
  cssVariableTypes,
  getStyleDeclKey,
  type StyleManagerCollection,
  type StyleManagerGroup,
  collectionComponent,
  type CssVariableType,
  type StyleSourceToken,
} from "@webstudio-is/sdk";
import {
  hyphenateProperty,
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
  $stylesIndex,
  getInstanceKey,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $project,
  $instances,
  $pages,
  $styleSourceSelections,
  $styleManager,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  $settings,
  type Settings,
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
  renameCssVariable,
} from "~/builder/shared/css-variable-utils";
import {
  CollapsibleProvider,
  CollapsibleSectionRoot,
} from "~/builder/shared/collapsible-section";
import { BreakpointsContainer } from "~/builder/features/breakpoints/breakpoints-container";
import {
  CSS_VARIABLE_TYPE_LABELS,
  STYLE_MANAGER_COPY,
  STYLE_MANAGER_SEARCH_SCOPES,
} from "./style-manager-copy";
import {
  allSearchScopes,
  buildAvailableVariableOptions,
  comparePropertyNames,
  createDeclarationSearchMatcher,
  getSelectionState,
  getLocalStyleTree,
  isDeclaration,
  getStyledLocalSources,
  getDeclarationDisplay,
  getDeclarationSections,
  resolveDeclarationDraft,
  resolveStyleSourceEntries,
  resolveVariablePreviewValue,
  type ResolvedStyleManagerEntry,
  type LocalStyleNode,
  type TokenInstanceTarget,
} from "./style-manager-state";
import { StyleManagerValueControl } from "./style-value-control-map";
import {
  BuilderRuntimeError,
  areInstanceSelectorsEqual,
  getApplicableBreakpointIds,
  getInstancePath,
  inferCssVariableTypeFromValue,
  stripHiddenFromStyleValue,
  updateStyleManagerTokens,
  createDesignTokens,
  createRuntimeMutation,
  updateStyleDecl,
  updateVariableGroup,
  getUniqueNameWithSuffix,
  updateStyleCollection,
  createRuntimeMutationAccumulator,
  builderRuntimeContext,
} from "@webstudio-is/project-build/runtime";
import { isValidDeclaration, propertiesData } from "@webstudio-is/css-data";
import { DtcgExportDialog, DtcgImportDialog } from "./dtcg-transfer-dialogs";

const updatePreferences = (changes: Partial<Settings["styleManager"]>) =>
  setSetting("styleManager", { ...getSetting("styleManager"), ...changes });

const savePropertyWidth = (propertyWidth: number) =>
  updatePreferences({ propertyWidth });

const saveSidebarWidth = (sidebarWidth: number) =>
  updatePreferences({ sidebarWidth });

const updateMembership = <T,>(
  current: ReadonlySet<T>,
  ids: T[],
  include: boolean
) => {
  const next = new Set(current);
  for (const id of ids) {
    if (include) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
};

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

const SelectAll = ({
  ids,
  selected,
  onChange,
  label = STYLE_MANAGER_COPY.bulk.selectAll,
  checkboxRef,
}: {
  ids: string[];
  selected: Set<string>;
  onChange: (selection: Set<string>) => void;
  label?: string;
  checkboxRef?: React.Ref<HTMLButtonElement>;
}) => (
  <Flex as="label" align="center" gap="1" css={{ cursor: "pointer" }}>
    <Checkbox
      ref={checkboxRef}
      aria-label={label}
      checked={getSelectionState(ids, selected)}
      onCheckedChange={(checked) =>
        onChange(new Set(checked === true ? ids : []))
      }
    />
    <Text color="subtle">
      {STYLE_MANAGER_COPY.bulk.selectedCount(selected.size)}
    </Text>
  </Flex>
);

const CancelSelection = ({
  pane,
  onChange,
}: {
  pane: React.RefObject<HTMLElement | null>;
  onChange: (selection: Set<string>) => void;
}) => (
  <Button
    color="ghost"
    onClick={() => {
      pane.current
        ?.querySelector<HTMLButtonElement>(
          '[role="listitem"] > [role="checkbox"][aria-checked="true"]'
        )
        ?.focus();
      onChange(new Set());
    }}
  >
    {STYLE_MANAGER_COPY.actions.cancel}
  </Button>
);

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

const renameDeclaration = (
  entry: ResolvedStyleManagerEntry,
  name: string,
  groupId: string | null
) => {
  if (entry.property.startsWith("--")) {
    return renameCssVariable(entry.property, name) === undefined;
  }
  const decl = entry.exactDecl;
  const property = hyphenateProperty(name);
  if (
    !decl ||
    property.startsWith("--") ||
    (!Object.hasOwn(propertiesData, property) &&
      !CSS.supports(property, "initial")) ||
    !isValidDeclaration(
      property,
      toValue(stripHiddenFromStyleValue(decl.value))
    )
  ) {
    return false;
  }
  const renamed = updateStyleDecl(decl, { property });
  const oldKey = getStyleDeclKey(decl);
  const newKey = getStyleDeclKey(renamed);
  if ($styles.get().has(newKey) || !$styles.get().has(oldKey)) {
    return false;
  }
  return Boolean(
    executeDataMutation((data) => {
      const changes = createRuntimeMutationAccumulator(data);
      changes.stage(
        createRuntimeMutation({
          payload: [
            {
              namespace: "styles",
              patches: [
                { op: "remove", path: [oldKey] },
                { op: "add", path: [newKey], value: renamed },
              ],
            },
          ],
          result: {},
          invalidatesNamespaces: ["styles"],
        })
      );
      const groups = $styleManager.get().groups;
      const group = groups.find((item) => item.id === groupId);
      if (
        group?.properties.includes(entry.property) &&
        !groups.some(
          (item) =>
            item.styleSourceId === group.styleSourceId &&
            item.properties.includes(property)
        )
      ) {
        // A different breakpoint or state may still need the old name.
        const keepOld = $stylesIndex
          .get()
          .stylesByStyleSourceId.get(decl.styleSourceId)
          ?.some(
            (other) =>
              other.property === decl.property &&
              getStyleDeclKey(other) !== oldKey
          );
        const variables = [...group.properties];
        const index = variables.indexOf(entry.property);
        variables.splice(index, keepOld ? 0 : 1, property);
        changes.stage(
          updateVariableGroup(changes.state, { groupId: group.id, variables })
        );
      }
      return changes.complete({});
    })
  );
};

// Bulk selection only changes row checkboxes. Keep the CSS editors mounted
// without rerendering their comboboxes and labels on every selection change.
const DeclarationEditor = memo(function DeclarationEditor({
  entry,
  groupId,
  hasActions,
  resolvedPreview,
  suggestedType,
  availableVariableOptions,
  updateDeclaration,
  resetDeclarations,
}: {
  entry: ResolvedStyleManagerEntry;
  groupId: string | null;
  hasActions: boolean;
  resolvedPreview: StyleValue | undefined;
  suggestedType: CssVariableType | undefined;
  availableVariableOptions: ReturnType<typeof buildAvailableVariableOptions>;
  updateDeclaration: (input: { property: string; value: StyleValue }) => void;
  resetDeclarations: (properties: readonly string[]) => void;
}) {
  const [rename, setRename] = useState<"editing" | "invalid">();
  const beginRename = (event: React.MouseEvent | React.KeyboardEvent) => {
    if (!event.altKey && (entry.exactDecl || entry.property.startsWith("--"))) {
      event.preventDefault();
      setRename("editing");
    }
  };
  // Serialized CSS omits hidden layers. A free-text replacement would lose
  // their positions and visibility, which only layer controls can preserve.
  const { hiddenChildren, value } = getDeclarationDisplay(entry.value);
  return (
    // ListItem handles presses by focusing the row. Keep native input focus.
    <Box
      css={{ display: "contents" }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <Flex
        align="center"
        justify="between"
        gap="1"
        css={{ minWidth: 0, "& > :first-child": { minWidth: 0 } }}
      >
        {rename ? (
          <InputField
            {...getNameFieldProps(STYLE_MANAGER_COPY.actions.rename, (name) => {
              if (
                name &&
                name !== entry.property &&
                !renameDeclaration(entry, name, groupId)
              ) {
                setRename("invalid");
                return;
              }
              setRename(undefined);
            })}
            data-create="rename"
            variant="chromeless"
            defaultValue={entry.property}
            aria-invalid={rename === "invalid" || undefined}
            color={rename === "invalid" ? "error" : undefined}
            onFocus={(event) => {
              if (event.target instanceof HTMLInputElement) {
                event.target.select();
              }
            }}
            onChange={() => setRename("editing")}
          />
        ) : (
          <ResettableLabel
            onClick={beginRename}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "F2") {
                beginRename(event);
              }
            }}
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
        )}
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
          variables={availableVariableOptions}
          onChangeComplete={(nextValue) =>
            updateDeclaration({ property: entry.property, value: nextValue })
          }
          onReset={() => resetDeclarations([entry.property])}
        />
      )}
    </Box>
  );
});

// Share one observer per dialog. Prefetch a few rows above and below the pane.
const createEditorObserver = (pane: React.RefObject<HTMLElement | null>) => {
  const pending = new Map<Element, () => void>();
  let observer: IntersectionObserver | undefined;
  return (row: Element, show: () => void) => {
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) {
            pending.get(target)?.();
          }
        }
      },
      { root: pane.current, rootMargin: "200px 0px" }
    );
    pending.set(row, show);
    observer.observe(row);
    row.addEventListener("focusin", show);
    return () => {
      pending.delete(row);
      observer?.unobserve(row);
      row.removeEventListener("focusin", show);
    };
  };
};

// Keep every row in the keyboard list. Mount the editor once so scrolling
// away from a draft never discards it.
const DeferredEditor = ({
  entry,
  eager,
  observe,
  children,
}: {
  entry: ResolvedStyleManagerEntry;
  eager: boolean;
  observe: ReturnType<typeof createEditorObserver>;
  children: () => React.ReactNode;
}) => {
  const placeholder = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(eager);
  useEffect(() => {
    const row = placeholder.current?.parentElement;
    if (row) {
      return observe(row, () => setMounted(true));
    }
  }, [mounted, observe]);
  if (mounted) {
    return children();
  }
  return (
    <>
      <Text
        ref={placeholder}
        truncate
        css={{ lineHeight: theme.sizes.controlHeight }}
      >
        {entry.property}
      </Text>
      <Text truncate>{toValue(getDeclarationDisplay(entry.value).value)}</Text>
    </>
  );
};

type SourceActions = {
  cancelCurrentDrag: () => boolean;
  handleScroll: () => void;
};

type DeclarationDraft = { groupId?: string; name: string };

const SourceDeclarations = ({
  styleSections,
  savedGroups,
  activeSourceId,
  activeLocal,
  selectedState,
  selected,
  actions,
  toolbar,
  observeEditor,
  eager,
  resolvedEntries,
  rootEntries,
  searchQuery,
  searchScopes,
  showAllEntries,
  collapsedGroups,
  setCollapsedGroups,
  draft,
  setDraft,
}: StyleManagerProps & {
  savedGroups: ReadonlyMap<string, StyleManagerGroup[]>;
  activeSourceId: string;
  activeLocal?: LocalStyleNode;
  selectedState: string;
  selected: boolean;
  actions: React.RefObject<SourceActions>;
  toolbar: React.RefObject<HTMLElement>;
  observeEditor: ReturnType<typeof createEditorObserver>;
  eager: boolean;
  resolvedEntries: ReturnType<typeof resolveStyleSourceEntries>;
  rootEntries: ReturnType<typeof resolveStyleSourceEntries>;
  searchQuery: string;
  searchScopes: typeof allSearchScopes;
  showAllEntries: boolean;
  collapsedGroups: Set<string>;
  setCollapsedGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  draft?: DeclarationDraft;
  setDraft: (draft?: DeclarationDraft) => void;
}) => {
  const settings = useStore($styleManager);
  const breakpoints = useStore($breakpoints);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSources = useStore($styleSources);
  const stylesIndex = useStore($stylesIndex);
  const instances = useStore($instances);
  const [checkedDeclarations, setSelectedDeclarations] = useState<Set<string>>(
    () => new Set()
  );
  const [collapsedSearchGroups, setCollapsedSearchGroups] = useState(
    () => new Set<string>()
  );
  const declarationPane = useRef<HTMLDivElement | null>(null);
  const draftInput = useRef<HTMLInputElement>(null);
  const draftValueInput = useRef<HTMLInputElement>(null);
  const [groupForm, setGroupForm] = useState<"open" | { id: string }>();
  const [groupError, setGroupError] = useState<string>();
  const groupNameInput = useRef<HTMLInputElement>(null);
  const confirmationCancelButton = useRef<HTMLButtonElement>(null);
  const [varToDelete, setVarToDelete] = useState<
    { property: string } | undefined
  >();
  const [varToRename, setVarToRename] = useState<
    { property: string } | undefined
  >();

  const [visible, setVisible] = useState(eager);
  useEffect(() => {
    if (!visible && declarationPane.current) {
      return observeEditor(declarationPane.current, () => setVisible(true));
    }
  }, [visible, observeEditor]);
  const virtualInstances = useStore($virtualInstances);
  const $localVariables = useMemo(() => {
    const instancePath =
      visible &&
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
    visible,
    activeLocal,
    instances,
    virtualInstances,
    selectedState,
    breakpoints,
    selectedBreakpoint,
  ]);
  const localVariables = useStore($localVariables);

  const { allRootAndSourceVariables, availableVariableOptions } =
    useMemo(() => {
      const allRootAndSourceVariables = new Map(localVariables);
      if (visible && !activeLocal) {
        const addVariables = (entries: typeof resolvedEntries) => {
          for (const [name, entry] of entries) {
            if (name.startsWith("--")) {
              allRootAndSourceVariables.set(name, entry.value);
            }
          }
        };
        if (activeSourceId !== ROOT_INSTANCE_ID) {
          addVariables(rootEntries);
        }
        addVariables(resolvedEntries);
      }
      return {
        allRootAndSourceVariables,
        availableVariableOptions: buildAvailableVariableOptions(
          allRootAndSourceVariables
        ),
      };
    }, [
      activeSourceId,
      activeLocal,
      localVariables,
      visible,
      resolvedEntries,
      rootEntries,
    ]);
  const getDeclarationSource = useCallback(
    (property: string) =>
      activeLocal
        ? (resolvedEntries.get(property)?.styleSourceId ?? activeSourceId)
        : activeSourceId,
    [activeLocal, resolvedEntries, activeSourceId]
  );

  const { propertySort } = useStore($settings).styleManager;
  const projectId = useStore($project)?.id;
  const sortKey = useCallback(
    (groupId: string | null) =>
      JSON.stringify([projectId, activeSourceId, groupId]),
    [projectId, activeSourceId]
  );
  // Keep the initial layout virtual until the first group edit. Include every
  // breakpoint and state so editing the layout preserves all properties.
  const defaults = useMemo(() => {
    const groups: StyleManagerGroup[] = [];
    for (const styleSourceId of activeLocal?.sourceIds ?? [activeSourceId]) {
      if (savedGroups.has(styleSourceId)) {
        continue;
      }
      const declarations =
        styleSourceId === ROOT_INSTANCE_ID
          ? stylesIndex.stylesByInstanceId.get(ROOT_INSTANCE_ID)
          : stylesIndex.stylesByStyleSourceId.get(styleSourceId);
      const remaining = new Set<string>();
      for (const decl of declarations ?? []) {
        if (isDeclaration(decl)) {
          remaining.add(hyphenateProperty<string>(decl.property));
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
  }, [styleSections, stylesIndex, savedGroups, activeLocal, activeSourceId]);
  const orderedGroups = useMemo(() => {
    // Only legacy multi-local instances can interleave groups across sources.
    const saved =
      activeLocal && activeLocal.sourceIds.length > 1
        ? settings.groups.filter((group) =>
            activeLocal.sourceIds.includes(group.styleSourceId)
          )
        : (savedGroups.get(activeSourceId) ?? []);
    return [...saved, ...defaults].map((group) => {
      if (defaults.includes(group) || propertySort[sortKey(group.id)]) {
        return group;
      }
      return {
        ...group,
        properties: [...group.properties].sort(comparePropertyNames),
      };
    });
  }, [
    savedGroups,
    settings.groups,
    defaults,
    activeLocal,
    activeSourceId,
    propertySort,
    sortKey,
  ]);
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
  const [deleteGroupId, setDeleteGroupId] = useState<string>();
  const groupToDelete =
    deleteGroupId === undefined
      ? undefined
      : orderedGroups.find((group) => group.id === deleteGroupId);
  const declarationsToDelete = useMemo(() => {
    if (!groupToDelete) {
      return [];
    }
    const names = new Set(groupToDelete.properties);
    const root = groupToDelete.styleSourceId === ROOT_INSTANCE_ID;
    const styles = root
      ? stylesIndex.stylesByInstanceId.get(ROOT_INSTANCE_ID)
      : stylesIndex.stylesByStyleSourceId.get(groupToDelete.styleSourceId);
    // Global root displays attached tokens too. Only its local declarations belong to it.
    return (styles ?? [])
      .filter(
        (decl) =>
          (!root || styleSources.get(decl.styleSourceId)?.type === "local") &&
          isDeclaration(decl) &&
          names.has(hyphenateProperty<string>(decl.property))
      )
      .map(({ styleSourceId, property, breakpointId, state }) => ({
        styleSourceId,
        property,
        breakpoint: breakpointId,
        state,
      }));
  }, [groupToDelete, stylesIndex, styleSources]);
  const sourceGroups = useMemo(() => {
    return orderedGroups
      .filter(
        (group) =>
          !defaults.includes(group) ||
          group.properties.some(
            (property) =>
              resolvedEntries.has(property) &&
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

  const isSearching = searchQuery.trim().length > 0;
  const [previousSearch, setPreviousSearch] = useState({
    searchQuery,
    searchScopes,
  });
  const changedSearch =
    previousSearch.searchQuery !== searchQuery ||
    (isSearching && previousSearch.searchScopes !== searchScopes);
  if (changedSearch) {
    setPreviousSearch({ searchQuery, searchScopes });
    setCollapsedSearchGroups(new Set());
  }
  const {
    ungroupedEntries,
    ungroupedNames,
    sections,
    visibleEntries,
    noResults,
  } = getDeclarationSections({
    entries: resolvedEntries,
    groups: sourceGroups,
    ungroupedOrder: propertySort[sortKey(null)]?.order,
    draftGroupId: draft?.groupId,
    query: searchQuery,
    scopes: searchScopes,
    showAllEntries,
    collapsedGroups,
    collapsedSearchGroups,
  });
  const collapsedGroupIds = isSearching
    ? collapsedSearchGroups
    : collapsedGroups;
  const setCollapsedGroupIds = isSearching
    ? setCollapsedSearchGroups
    : setCollapsedGroups;

  useEffect(() => {
    if (
      draft?.groupId !== undefined &&
      !sections.some(({ group }) => group.id === draft.groupId)
    ) {
      setDraft(undefined);
    }
  }, [draft, sections, setDraft]);
  // Cover the first screen immediately, across group boundaries.
  const initialEditors = new Set(eager ? visibleEntries.slice(0, 24) : []);
  const declarationIds = visibleEntries.map((entry) => entry.property);
  const selectedDeclarations = new Set<string>(
    declarationIds.filter((id) => checkedDeclarations.has(id))
  );
  // Reopening a section must not restore a previously hidden selection.
  if ((!selected || changedSearch) && checkedDeclarations.size > 0) {
    setSelectedDeclarations(new Set());
  } else if (selectedDeclarations.size !== checkedDeclarations.size) {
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
          })),
        },
      });
    },
    [getDeclarationSource, selectedBreakpoint?.id, selectedState]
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
        type: nextType,
      },
    });
  };

  const setGroupOpen = (groupId: string, open: boolean) => {
    setCollapsedGroupIds((ids) => updateMembership(ids, [groupId], !open));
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
      const row = pane?.querySelector<HTMLElement>(
        `[data-property="${CSS.escape(first)}"]`
      );
      const menu = () =>
        row?.querySelector<HTMLButtonElement>("[data-declaration-actions]");
      const trigger = menu();
      if (trigger) {
        trigger.focus();
      } else if (row) {
        row.focus();
        requestAnimationFrame(() => {
          if (document.activeElement === row) {
            menu()?.focus();
          }
        });
      }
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
    if (members && (!target || !propertySort[key])) {
      updatePreferences({
        propertySort: {
          ...propertySort,
          [key]: { mode: "manual", ...(!target && { order: members }) },
        },
      });
    }
  };

  const moveGroup = (groupId: string, targetId: string) => {
    const index = [...settings.groups, ...defaults].findIndex(
      (group) => group.id === targetId
    );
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
    source: Element;
    handle: HTMLElement;
  }>();
  const destination = useRef<{
    element: Element;
    before: string | null;
  }>();
  const [dropLine, setDropLine] = useState<number>();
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
      destination.current?.element.removeAttribute("data-drop-target");
      destination.current = undefined;
      const pane = declarationPane.current;
      if (!target || !pane) {
        setDropLine(undefined);
        return;
      }
      const { element } = target;
      const rows = orderedRows(element);
      const next = rows?.[target.indexWithinChildren];
      destination.current = {
        element,
        before: next?.dataset.property ?? next?.dataset.groupId ?? null,
      };
      if (!rows?.length) {
        element.setAttribute("data-drop-target", "");
        setDropLine(undefined);
        return;
      }
      const rect = (next ?? rows[rows.length - 1]).getBoundingClientRect();
      setDropLine(
        (next ? rect.top : rect.bottom) -
          pane.getBoundingClientRect().top +
          pane.scrollTop
      );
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
        ? { property, groupId, source, handle }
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
      setDropLine(undefined);
      destination.current = undefined;
      target?.element.removeAttribute("data-drop-target");
      scroll.setEnabled(false);
      drop.handleEnd({ isCanceled });
      if (
        !isCanceled &&
        current &&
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
          target.before
        );
      }
    },
  });

  const setDeclarationPane = useCallback(
    (element: HTMLDivElement | null) => {
      declarationPane.current = element;
      dragHandlers.rootRef(element);
      drop.rootRef(element);
      scroll.targetRef(element?.closest("[data-declaration-pane]") ?? null);
    },
    [dragHandlers, drop, scroll]
  );

  useImperativeHandle(
    selected ? actions : null,
    () => ({
      cancelCurrentDrag: dragHandlers.cancelCurrentDrag,
      handleScroll: drop.handleScroll,
    }),
    [dragHandlers, drop]
  );
  const candidate =
    draft && resolveDeclarationDraft(draft.name, resolvedEntries);
  const property = candidate?.property;
  const canCreate = Boolean(
    property && property !== "--" && !candidate?.duplicate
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
  // Measure from the pane edge to the middle of the gap after the name.
  const nameOffset = `${theme.panel.paddingInline} + ${theme.spacing[8]} + ${theme.spacing[5]} + ${theme.spacing[3]}`;
  const declarationRowStyle = {
    position: "relative",
    gridTemplateColumns: `${theme.spacing[8]} [name] calc(var(--split-start-size) - (${nameOffset})) minmax(0, max-content)`,
    paddingBlock: theme.spacing[2],
    paddingInline: theme.panel.paddingInline,
  } as const;
  const draftRow = draft && (
    <Grid
      role="listitem"
      gap="2"
      align="center"
      css={declarationRowStyle}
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
        aria-label="New property name"
        placeholder="--brand-color"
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
        variables={availableVariableOptions}
        aria-label="New property value"
        placeholder="#000"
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
          }
        }}
      />
    </Grid>
  );

  const addDeclarationButton = (group?: StyleManagerGroup) => (
    <IconButton
      aria-label={
        group
          ? `${STYLE_MANAGER_COPY.actions.create} ${group.name}`
          : STYLE_MANAGER_COPY.actions.create
      }
      onClick={() => {
        setDraft({ groupId: group?.id, name: "" });
        draftInput.current?.focus();
        revealGroup(group?.id);
      }}
    >
      <PlusIcon />
    </IconButton>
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
    const properties = entries.map((entry) => entry.property);
    setSelectedDeclarations((ids) =>
      updateMembership(ids, properties, checked)
    );
  };

  const renderDeclarationRow = (
    entry: ResolvedStyleManagerEntry,
    currentGroupId: string | null,
    index: number,
    siblings: ResolvedStyleManagerEntry[]
  ) => {
    const isChecked = selectedDeclarations.has(entry.property);
    const destinations =
      groupsBySource.get(getDeclarationSource(entry.property)) ?? [];

    const canMove = destinations.length > 0 || siblings.length > 1;
    const renderEditor = () => {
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
      const hasDeclarationActions = isVariable || entry.exactDecl !== undefined;
      return (
        <DropdownMenu>
          <DeclarationEditor
            groupId={currentGroupId}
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
                  {STYLE_MANAGER_COPY.actions.moveUp}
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
                  {STYLE_MANAGER_COPY.actions.moveDown}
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
                  onSelect={() => setVarToDelete({ property: entry.property })}
                >
                  {STYLE_MANAGER_COPY.actions.delete}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    };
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
          <DeferredEditor
            entry={entry}
            eager={initialEditors.has(entry)}
            observe={observeEditor}
          >
            {renderEditor}
          </DeferredEditor>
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
      {toolbar.current &&
        (groupForm === "open" || selectedDeclarations.size > 0) &&
        createPortal(
          <>
            {groupForm === "open" && groupNameField()}
            {/* Bulk declaration selection bar */}
            {selectedDeclarations.size > 0 && (
              <Flex align="center" justify="between" gap="2" wrap="wrap">
                <SelectAll
                  ids={declarationIds}
                  selected={selectedDeclarations}
                  onChange={setSelectedDeclarations}
                />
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
                  <CancelSelection
                    pane={declarationPane}
                    onChange={setSelectedDeclarations}
                  />
                </Flex>
              </Flex>
            )}
          </>,
          toolbar.current
        )}
      <Box ref={setDeclarationPane} css={{ position: "relative" }}>
        {dropLine !== undefined && (
          <ListPositionIndicator x={0} y={dropLine} length="100%" />
        )}
        <Box data-ungrouped>
          {!noResults &&
            !draft &&
            groupForm !== "open" &&
            sourceGroups.length === 0 &&
            resolvedEntries.size === 0 && (
              <Box css={{ paddingInline: theme.panel.paddingInline }}>
                {addDeclarationButton()}
              </Box>
            )}
          {renderDeclarationList(ungroupedEntries)}
        </Box>
        {sections.map(({ group, groupEntries, isGroupOpen }, index) => (
          <Box
            key={group.id}
            data-group-id={group.id}
            role="group"
            aria-label={group.name}
            css={{
              "@media (hover: hover)": {
                "&:not(:hover):not(:has(:focus-visible, [aria-haspopup][data-state=open])) [data-group-action]":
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
                      <TrashIcon />
                      <PlusIcon />
                    </Flex>
                  }
                  suffix={
                    <Flex align="center" gap="1" data-group-action>
                      <IconButton
                        aria-label={STYLE_MANAGER_COPY.actions.delete}
                        onClick={() => setDeleteGroupId(group.id)}
                      >
                        <TrashIcon />
                      </IconButton>
                      {addDeclarationButton(group)}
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
                                index + (event.key === "ArrowUp" ? -1 : 1)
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
                          selectedDeclarations.size === 0 ? true : undefined
                        }
                        css={{
                          pointerEvents: "auto",
                        }}
                        aria-label={`${STYLE_MANAGER_COPY.bulk.selectAll} ${group.name}`}
                        checked={getSelectionState(
                          groupEntries.map((entry) => entry.property),
                          selectedDeclarations
                        )}
                        onCheckedChange={(checked) => {
                          if (checked === true) {
                            revealGroup(group.id);
                          }
                          checkDeclarations(groupEntries, checked === true);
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
                  css={{
                    paddingInline: theme.panel.paddingInline,
                  }}
                >
                  {addDeclarationButton(group)}
                </Box>
              )}
            </CollapsibleSectionRoot>
          </Box>
        ))}
        {searchDropTargets.map(({ name, groupId }) => (
          <Box
            key={groupId ?? "ungroup"}
            role="group"
            aria-label={name}
            data-group-id={groupId}
            data-ungrouped={groupId === undefined ? true : undefined}
          >
            <SectionTitle collapsible={false}>
              <SectionTitleLabel tag="label">{name}</SectionTitleLabel>
            </SectionTitle>
          </Box>
        ))}
      </Box>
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

      {groupToDelete && (
        <Dialog open onOpenChange={() => setDeleteGroupId(undefined)}>
          <DialogContent
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              confirmationCancelButton.current?.focus();
            }}
          >
            <DialogTitle>Delete group?</DialogTitle>
            <PanelContent>
              <DialogDescription asChild>
                <Text css={{ overflowWrap: "anywhere" }}>
                  This will delete “{groupToDelete.name}” and its{" "}
                  {declarationsToDelete.length}{" "}
                  {declarationsToDelete.length === 1
                    ? "declaration"
                    : "declarations"}{" "}
                  across all breakpoints, modes, and states.
                </Text>
              </DialogDescription>
            </PanelContent>
            <DialogActions>
              <Button
                color="destructive"
                onClick={() => {
                  const operations: RuntimeMutationOperation[] = [
                    {
                      id: "styleManager.deleteVariableGroup",
                      input: { groupId: groupToDelete.id },
                    },
                  ];
                  if (declarationsToDelete.length) {
                    operations.push({
                      id: "styleManager.deleteDeclarations",
                      input: { declarations: declarationsToDelete },
                    });
                  }
                  editGroups(...operations);
                  setDeleteGroupId(undefined);
                }}
              >
                Delete group
              </Button>
              <DialogClose>
                <Button ref={confirmationCancelButton} color="ghost">
                  {STYLE_MANAGER_COPY.actions.cancel}
                </Button>
              </DialogClose>
            </DialogActions>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
const OpenStyleManagerDialog = ({ styleSections }: StyleManagerProps) => {
  const [opener] = useState(() => document.activeElement);
  const canvasTarget = useRef<string[]>();
  const settings = useStore($styleManager);
  const breakpoints = useStore($breakpoints);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const stylesIndex = useStore($stylesIndex);
  const instances = useStore($instances);
  const pages = useStore($pages);
  const styled = useMemo(
    () =>
      getStyledLocalSources(stylesIndex.stylesByStyleSourceId, styleSources),
    [stylesIndex, styleSources]
  );
  const { tab, sidebarWidth, propertyWidth } = useStore($settings).styleManager;
  const [targets, setTargets] = useState<{
    localStyles?: string;
    tokens?: string;
  }>({});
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
        selectedKey: targets.localStyles ?? "",
        tokenInstanceIds,
        getLabel: getInstanceLabel,
      }),
    [
      pages,
      instances,
      styleSources,
      styleSourceSelections,
      styled,
      targets.localStyles,
      tokenInstanceIds,
    ]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [searchScopes, setSearchScopes] = useState(allSearchScopes);
  const searchAll = searchScopes.size === allSearchScopes.size;
  const [firstScope] = searchScopes;
  const scopeLabel = searchAll
    ? STYLE_MANAGER_COPY.searchAll
    : searchScopes.size > 1
      ? STYLE_MANAGER_COPY.searchCustom(searchScopes.size)
      : firstScope
        ? STYLE_MANAGER_SEARCH_SCOPES[firstScope]
        : STYLE_MANAGER_COPY.typeSelector.none;
  const updateSearch = (value: string, scopes = searchScopes) => {
    setSearchQuery(value);
    setSearchScopes(scopes);
    if (scopes !== searchScopes && value === searchQuery && !value.trim()) {
      return;
    }
    declarationPane.current?.scrollTo({ top: 0 });
    setSelectedTokenIds(new Set());
  };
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
    setOpenCollectionIds((ids) => updateMembership(ids, [id], open));
  };
  const [checkedTokens, setSelectedTokenIds] = useState<Set<string>>(
    () => new Set()
  );
  const [collapsedGroups, setCollapsedGroups] = useState(
    () => new Set<string>()
  );
  const declarationPane = useRef<HTMLDivElement | null>(null);

  // Creation / inline dialogs
  const [creatingTokenIn, setCreatingTokenIn] = useState<TokenSectionId>();
  const [collectionForm, setCollectionForm] = useState<
    "opening" | "open" | { id: string }
  >();

  const toolbar = useRef<HTMLElement>(null);
  const actions = useRef<SourceActions>(null);
  const [draft, setDraft] = useState<{
    context: string;
    value: DeclarationDraft;
  }>();
  // Reused confirmation/rename dialogs & DTCG dialogs
  const [tokenToDelete, setTokenToDelete] = useState<
    { id: string; name: string } | undefined
  >();
  const [tokenToRename, setTokenToRename] = useState<
    { id: string; name: string } | undefined
  >();
  const searchInput = useRef<HTMLInputElement>(null);
  const bulkSelectionBox = useRef<HTMLButtonElement>(null);
  const bulkActionButton = useRef<HTMLButtonElement | null>(null);
  const confirmationCancelButton = useRef<HTMLButtonElement>(null);
  const [bulkTokenAction, setBulkTokenAction] = useState<
    "delete" | "clearStyles"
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

  // Keep each editing target stable across tab changes, renames and reordering.
  const activeKey =
    tab === "globalRoot"
      ? ROOT_INSTANCE_ID
      : tab === "localStyles"
        ? (
            localTree.targets.get(targets.localStyles ?? "") ??
            localTree.targets.get(
              getInstanceKey($selectedInstanceSelector.get()) ?? ""
            ) ??
            localTree.targets.values().next().value
          )?.key
        : (tokenById.get(targets.tokens ?? "") ?? allTokens[0])?.id;
  if (tab !== "globalRoot" && targets[tab] !== activeKey) {
    setTargets({ ...targets, [tab]: activeKey });
  }
  const activeSourceId =
    localTree.targets.get(activeKey ?? "")?.sourceIds.at(-1) ?? activeKey;

  const selectTab = (next: typeof tab) => {
    if (tab !== next) {
      updatePreferences({ tab: next });
    }
  };
  const selectSource = (key: string) => {
    if (key === ROOT_INSTANCE_ID) {
      selectTab("globalRoot");
      return;
    }
    const next = localTree.targets.has(key) ? "localStyles" : "tokens";
    setTargets({ ...targets, [next]: key });
    selectTab(next);
  };

  const resolveEntries = useCallback(
    (styleSourceId: string, localSourceIds?: readonly string[]) =>
      resolveStyleSourceEntries({
        styleSourceId,
        localSourceIds,
        stylesBySource: stylesIndex.stylesByStyleSourceId,
        styleSources,
        styleSourceSelections,
        breakpoints,
        selectedBreakpointId: selectedBreakpoint?.id,
        selectedState: selectedState || undefined,
      }),
    [
      stylesIndex,
      styleSources,
      styleSourceSelections,
      breakpoints,
      selectedBreakpoint?.id,
      selectedState,
    ]
  );

  const rootEntries = useMemo(
    () => resolveEntries(ROOT_INSTANCE_ID),
    [resolveEntries]
  );
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const searchDeclarations =
    isSearching &&
    (searchScopes.has("properties") ||
      searchScopes.has("variables") ||
      searchScopes.has("values"));
  const searchableEntries = useMemo(() => {
    const entries = new Map<string, ReturnType<typeof resolveEntries>>();
    if (!searchDeclarations) {
      return entries;
    }
    // Resolve once per active condition. Typing only matches the displayed
    // declarations, including on legacy instances with multiple local sources.
    entries.set(ROOT_INSTANCE_ID, rootEntries);
    for (const { id } of allTokens) {
      if (stylesIndex.stylesByStyleSourceId.has(id)) {
        entries.set(id, resolveEntries(id));
      }
    }
    const byLocalSources = new Map<string, ReturnType<typeof resolveEntries>>();
    for (const [key, { sourceIds }] of localTree.targets) {
      const sourceKey = JSON.stringify(sourceIds);
      let declarations = byLocalSources.get(sourceKey);
      if (declarations === undefined) {
        declarations = resolveEntries(sourceIds.at(-1)!, sourceIds);
        byLocalSources.set(sourceKey, declarations);
      }
      entries.set(key, declarations);
    }
    return entries;
  }, [
    searchDeclarations,
    allTokens,
    localTree.targets,
    resolveEntries,
    rootEntries,
    stylesIndex,
  ]);
  const declarationMatches = useMemo(() => {
    const matches = createDeclarationSearchMatcher(
      normalizedQuery,
      searchScopes
    );
    const ids = new Set<string>();
    for (const [id, entries] of searchableEntries) {
      for (const entry of entries.values()) {
        if (matches(entry)) {
          ids.add(id);
          break;
        }
      }
    }
    return ids;
  }, [normalizedQuery, searchScopes, searchableEntries]);
  const tokenNameMatches = useMemo(
    () =>
      new Set(
        searchScopes.has("tokens") && isSearching
          ? allTokens.flatMap(({ id, name }) => {
              const label = searchAll ? tokenLabels.get(id)! : name;
              return label.toLowerCase().includes(normalizedQuery) ? [id] : [];
            })
          : []
      ),
    [
      allTokens,
      isSearching,
      normalizedQuery,
      searchAll,
      searchScopes,
      tokenLabels,
    ]
  );
  const filteredTokens = useMemo(
    () =>
      isSearching
        ? allTokens.filter(
            ({ id }) => tokenNameMatches.has(id) || declarationMatches.has(id)
          )
        : allTokens,
    [allTokens, declarationMatches, isSearching, tokenNameMatches]
  );
  const collections = useMemo(() => {
    const matches = new Set(filteredTokens.map((token) => token.id));
    return settings.collections.flatMap((collection) => {
      const matchName =
        searchAll && collection.name.toLowerCase().includes(normalizedQuery);
      const tokens = collection.tokenIds.flatMap((id) => {
        const token = tokenById.get(id);
        return token && (!isSearching || matchName || matches.has(id))
          ? [token]
          : [];
      });
      return !isSearching || tokens.length
        ? [{ collection, tokens, matchName }]
        : [];
    });
  }, [
    settings.collections,
    filteredTokens,
    isSearching,
    normalizedQuery,
    searchAll,
    tokenById,
  ]);
  const rootNameMatches =
    searchAll &&
    STYLE_MANAGER_COPY.sections.globalRoot
      .toLowerCase()
      .includes(normalizedQuery);
  const showGlobalRoot =
    !isSearching || rootNameMatches || declarationMatches.has(ROOT_INSTANCE_ID);
  const showAllTokens = !isSearching || filteredTokens.length > 0;
  const expandAllTokens =
    openCollectionIds.has(allTokensSection) || isSearching;
  const searchLocalNames = searchScopes.has("localStyles");
  const { localNodes, localMatches } = useMemo(() => {
    const roots = localTree.roots;
    const localMatches = new Map<string, boolean>();
    const filter = (nodes: typeof roots): typeof roots =>
      nodes.flatMap((node) => {
        const nameMatches =
          searchLocalNames && node.name.toLowerCase().includes(normalizedQuery);
        const match = nameMatches || declarationMatches.has(node.key);
        if (match && node.sourceIds.length) {
          localMatches.set(node.key, nameMatches);
        }
        const children = filter(node.children);
        return children.length || match
          ? [{ ...node, children, sourceIds: match ? node.sourceIds : [] }]
          : [];
      });
    return { localNodes: isSearching ? filter(roots) : roots, localMatches };
  }, [
    localTree.roots,
    normalizedQuery,
    isSearching,
    searchLocalNames,
    declarationMatches,
  ]);
  const sidebarHasResults =
    showGlobalRoot ||
    showAllTokens ||
    collections.length > 0 ||
    localNodes.length > 0;
  const showTokens = isSearching || tab === "tokens";
  const visibleTokenIds = !showTokens
    ? []
    : Array.from(
        new Set([
          ...(expandAllTokens ? filteredTokens.map((token) => token.id) : []),
          ...collections.flatMap(({ collection, tokens }) =>
            isSearching || openCollectionIds.has(collection.id)
              ? tokens.map((token) => token.id)
              : []
          ),
        ])
      );
  const observeEditor = useMemo(
    () => createEditorObserver(declarationPane),
    []
  );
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
  if (selectedTokenIds.size !== checkedTokens.size) {
    setSelectedTokenIds(selectedTokenIds);
  }

  const savedGroups = useMemo(() => {
    const bySource = mapGroupBy(
      settings.groups,
      (group) => group.styleSourceId
    );
    for (const id of settings.emptyGroupSourceIds ?? []) {
      if (!bySource.has(id)) {
        bySource.set(id, []);
      }
    }
    return bySource;
  }, [settings.groups, settings.emptyGroupSourceIds]);
  const editContext = (key: string, id: string) =>
    JSON.stringify([key, id, selectedBreakpoint?.id, selectedState]);
  if (
    draft &&
    (activeKey === undefined ||
      activeSourceId === undefined ||
      draft.context !== editContext(activeKey, activeSourceId))
  ) {
    setDraft(undefined);
  }
  const hasDraft = draft !== undefined;
  const sources = useMemo(() => {
    const matches = new Map<string, boolean>();
    if (!isSearching) {
      if (activeKey !== undefined) {
        matches.set(activeKey, true);
      }
    } else {
      if (showGlobalRoot) {
        matches.set(ROOT_INSTANCE_ID, rootNameMatches);
      }
      for (const { tokens, matchName } of collections) {
        for (const { id } of tokens) {
          matches.set(
            id,
            Boolean(matches.get(id)) || matchName || tokenNameMatches.has(id)
          );
        }
      }
      for (const { id } of filteredTokens) {
        if (!matches.has(id)) {
          matches.set(id, tokenNameMatches.has(id));
        }
      }
      for (const [key, nameMatches] of localMatches) {
        matches.set(key, nameMatches);
      }
      if (hasDraft && activeKey !== undefined && !matches.has(activeKey)) {
        matches.set(activeKey, false);
      }
    }
    let count = 0;
    return Array.from(matches, ([key, showAllEntries]) => {
      const local = localTree.targets.get(key);
      const id = local?.sourceIds.at(-1) ?? key;
      const label =
        local?.label ??
        tokenLabels.get(key) ??
        STYLE_MANAGER_COPY.sections.globalRoot;
      const entries =
        searchableEntries.get(key) ??
        (key === ROOT_INSTANCE_ID
          ? rootEntries
          : resolveEntries(id, local?.sourceIds));
      const eager = count < 24;
      count += entries.size + 1;
      return { key, id, label, local, entries, eager, showAllEntries };
    });
  }, [
    activeKey,
    collections,
    hasDraft,
    filteredTokens,
    isSearching,
    localMatches,
    localTree.targets,
    resolveEntries,
    rootEntries,
    rootNameMatches,
    searchableEntries,
    showGlobalRoot,
    tokenLabels,
    tokenNameMatches,
  ]);
  const navigateToSource = (key: string) => {
    selectSource(key);
    if (isSearching) {
      declarationPane.current
        ?.querySelector<HTMLElement>(`[data-source="${CSS.escape(key)}"]`)
        ?.scrollIntoView({ block: "start" });
    }
  };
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
        updateSearch("");
        setCollectionOpen(sectionId, true);
        selectSource(tokenId);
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
      selectTab("tokens");
      updateSearch("");
      setCollectionForm(undefined);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create collection."
      );
    }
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
      onSelect={() => navigateToSource(token.id)}
      onToggleChecked={(checked) => {
        setSelectedTokenIds((ids) =>
          updateMembership(ids, [token.id], checked)
        );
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
    const isOpen = isSearching || openCollectionIds.has(id);
    return (
      <CollapsibleSectionRoot
        key={collection ? `collection-${collection.id}` : "all"}
        fullWidth
        collapsible={!isSearching}
        isOpen={isOpen}
        onOpenChange={(open) => setCollectionOpen(id, open)}
        trigger={
          <SectionTitle
            arrowFocus={false}
            data-tree-button
            onKeyDown={(event) => {
              if (event.ctrlKey || event.metaKey || isSearching) {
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
        ? isSearching || !collapsedNodes.has(key)
        : undefined;
      const onExpand = (open: boolean, all: boolean) =>
        setLocalNodesExpanded([node], open, all);
      return (
        <Box key={key}>
          <TreeNode
            level={level}
            tabbable={level === 1}
            isSelected={sourceIds.length > 0 && activeKey === key}
            scrollIntoViewOnSelect={!isSearching}
            isExpanded={isSearching ? undefined : expanded}
            onExpand={
              isSearching || expanded === undefined ? undefined : onExpand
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
              "aria-expanded": isSearching ? undefined : expanded,
              title: name,
              onClick: sourceIds.length
                ? () => navigateToSource(key)
                : isSearching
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

  const anyPageExpanded = localTree.roots.some(
    (node) => !collapsedNodes.has(node.key)
  );
  const localRows = (isSearching || tab === "localStyles") &&
    localNodes.length > 0 && (
      <TreeRoot>
        <Box css={{ minWidth: "max-content" }}>
          {renderLocalNodes(localNodes)}
        </Box>
      </TreeRoot>
    );
  const sidebarContent = (
    <Box ref={tokenPane} css={{ flex: 1, overflowY: "auto" }}>
      {isSearching && showGlobalRoot && (
        <>
          <SectionTitle
            collapsible={false}
            data-state="open"
            aria-pressed={activeSourceId === ROOT_INSTANCE_ID}
            onClick={() => navigateToSource(ROOT_INSTANCE_ID)}
            css={{
              "& button[aria-pressed=true]": {
                backgroundColor: selectedItemBackground,
              },
              "&:hover": {
                backgroundColor: cssVar("--overlay-interaction-hover"),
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
      {showTokens && (
        <>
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
        </>
      )}
      {localRows &&
        (isSearching ? (
          <CollapsibleSectionRoot
            label={STYLE_MANAGER_COPY.sections.localStyles}
            fullWidth
            showSeparator={false}
            collapsible={false}
          >
            {localRows}
          </CollapsibleSectionRoot>
        ) : (
          localRows
        ))}
      {(!sidebarHasResults ||
        (!isSearching && tab === "localStyles" && localNodes.length === 0)) && (
        <PanelContent>
          <Text color="subtle">{STYLE_MANAGER_COPY.empty.noResults}</Text>
        </PanelContent>
      )}
    </Box>
  );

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
            searchInput.current?.focus();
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
            if (actions.current?.cancelCurrentDrag()) {
              event.preventDefault();
              return;
            }
            if (event.target === searchInput.current) {
              // Radix handles Escape before the search field receives it.
              event.preventDefault();
              event.stopPropagation();
              if (searchQuery) {
                updateSearch("");
              } else {
                $isStyleManagerOpen.set(false);
              }
              return;
            }
            const form =
              event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-create]")?.dataset
                    .create
                : undefined;
            if (form === "rename" || form === "group") {
              event.preventDefault();
              return;
            }
            if (form === "token") {
              setCreatingTokenIn(undefined);
            } else if (form === "collection") {
              setCollectionForm(undefined);
            } else if (draft) {
              setDraft(undefined);
            } else if (searchQuery) {
              updateSearch("");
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
                        selectTab("tokens");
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

          <Grid
            align="center"
            gap="2"
            css={{
              gridTemplateColumns: `minmax(${theme.spacing[26]}, 1fr) auto minmax(max-content, 1fr)`,
              paddingInline: theme.panel.paddingInline,
              minHeight: theme.spacing[15],
              containerType: "inline-size",
              flexShrink: 0,
              overflowX: "auto",
              "@media (max-width: 600px)": {
                paddingBlock: theme.panel.paddingBlock,
                gridTemplateColumns:
                  "minmax(0, 1fr) auto minmax(max-content, 1fr)",
                "& > :first-child": { gridColumn: "1 / -1" },
                "& > :nth-child(2)": { gridColumn: 2 },
              },
            }}
          >
            <Box role="search" css={{ maxWidth: theme.spacing[29] }}>
              <SearchField
                inputRef={searchInput}
                value={searchQuery}
                placeholder={STYLE_MANAGER_COPY.searchPlaceholder}
                aria-label={STYLE_MANAGER_COPY.searchPlaceholder}
                onChange={(event) => updateSearch(event.target.value)}
                onAbort={() => updateSearch("")}
                prefix={
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        title={scopeLabel}
                        suffix={<ChevronDownIcon aria-hidden="true" />}
                        css={{
                          display: "grid",
                          gap: 0,
                          height: theme.spacing[10],
                          px: theme.spacing[1],
                        }}
                      >
                        {scopeLabel}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuCheckboxItem
                        checked={searchAll}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(checked) =>
                          updateSearch(
                            searchQuery,
                            checked ? allSearchScopes : new Set()
                          )
                        }
                      >
                        {STYLE_MANAGER_COPY.searchAll}
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuSeparator />
                      {Array.from(allSearchScopes, (scope) => (
                        <DropdownMenuCheckboxItem
                          key={scope}
                          checked={searchScopes.has(scope)}
                          onSelect={(event) => event.preventDefault()}
                          onCheckedChange={(checked) =>
                            updateSearch(
                              searchQuery,
                              updateMembership(searchScopes, [scope], checked)
                            )
                          }
                        >
                          {STYLE_MANAGER_SEARCH_SCOPES[scope]}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                }
              />
            </Box>
            <BreakpointsContainer showCanvasControls={false} />
            <Flex align="center" justify="end" gap="2" css={{ gridColumn: 3 }}>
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
            </Flex>
          </Grid>
          <Separator />
          <SplitView
            separatorLabel={STYLE_MANAGER_COPY.panelTitle}
            defaultSize={{
              value: sidebarWidth,
              unit: "px",
            }}
            onSizeCommit={saveSidebarWidth}
            minimumRatio={0}
            minimumStartSize={112}
            minimumEndSize={224}
            start={
              <PanelTabs
                role="complementary"
                value={tab}
                onValueChange={(next) => selectTab(next as typeof tab)}
                css={{
                  minWidth: 0,
                  minHeight: 0,
                  [treeActionBoundary]: "100%",
                }}
              >
                {!isSearching && (
                  <PanelTabsList
                    aria-label={STYLE_MANAGER_COPY.panelTitle}
                    css={{ flexWrap: "wrap" }}
                  >
                    <PanelTabsTrigger value="globalRoot">
                      {STYLE_MANAGER_COPY.sections.globalRoot}
                    </PanelTabsTrigger>
                    <PanelTabsTrigger
                      value="localStyles"
                      onClick={(event) => {
                        if (event.altKey) {
                          setLocalNodesExpanded(
                            localTree.roots,
                            !anyPageExpanded,
                            true
                          );
                        }
                      }}
                      onKeyDown={(event) => {
                        if (!event.altKey || event.metaKey || event.ctrlKey) {
                          return;
                        }
                        const expanded = getTreeExpansionFromKey(
                          event.key,
                          anyPageExpanded
                        );
                        if (expanded !== undefined) {
                          event.preventDefault();
                          setLocalNodesExpanded(
                            localTree.roots,
                            expanded,
                            true
                          );
                        }
                      }}
                    >
                      {STYLE_MANAGER_COPY.sections.localStyles}
                    </PanelTabsTrigger>
                    <PanelTabsTrigger value="tokens">
                      {STYLE_MANAGER_COPY.sections.allTokens}
                    </PanelTabsTrigger>
                  </PanelTabsList>
                )}
                {selectedTokenIds.size > 0 && (
                  <>
                    <PanelContent as={Flex} align="center" wrap="wrap" gap="1">
                      <SelectAll
                        ids={visibleTokenIds}
                        selected={selectedTokenIds}
                        onChange={setSelectedTokenIds}
                        checkboxRef={bulkSelectionBox}
                        label={`${STYLE_MANAGER_COPY.bulk.selectAll} tokens`}
                      />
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
                      <CancelSelection
                        pane={tokenPane}
                        onChange={setSelectedTokenIds}
                      />
                    </PanelContent>
                    <Separator />
                  </>
                )}

                {isSearching ? (
                  sidebarContent
                ) : (
                  <PanelTabsContent
                    value={tab}
                    tabIndex={-1}
                    css={{ flex: 1, display: "flex", flexDirection: "column" }}
                  >
                    {sidebarContent}
                  </PanelTabsContent>
                )}
              </PanelTabs>
            }
            end={
              <Flex direction="column" css={{ minWidth: 0, minHeight: 0 }}>
                <PanelContent
                  ref={toolbar}
                  as={Flex}
                  direction="column"
                  gap="2"
                  css={{ "&:empty": { display: "none" } }}
                />
                <SplitView
                  separatorLabel={STYLE_MANAGER_COPY.sections.properties}
                  defaultSize={{
                    value: propertyWidth,
                    unit: "px",
                  }}
                  onSizeCommit={savePropertyWidth}
                  minimumStartSize={112}
                  minimumEndSize={112}
                  minimumRatio={0}
                >
                  <Box
                    ref={declarationPane}
                    data-declaration-pane
                    onScroll={() => actions.current?.handleScroll()}
                    css={{
                      overflowY: "auto",
                      paddingBlock: theme.panel.paddingBlock,
                      minWidth: 0,
                      position: "relative",
                      "& [data-property]": {
                        contentVisibility: "auto",
                        containIntrinsicSize: `auto ${theme.sizes.controlHeight}`,
                      },
                      "& [data-drop-target]": {
                        outline: `2px solid ${cssVar("--border-focus")}`,
                        outlineOffset: -2,
                      },
                    }}
                  >
                    {isSearching &&
                      sidebarHasResults &&
                      sources.length === 0 && (
                        <PanelContent>
                          <Text color="subtle">
                            {STYLE_MANAGER_COPY.empty.noResults}
                          </Text>
                        </PanelContent>
                      )}
                    {sources.map(
                      ({
                        key,
                        id,
                        local,
                        entries,
                        label,
                        eager,
                        showAllEntries,
                      }) => {
                        const selected = key === activeKey;
                        const context = editContext(key, id);
                        const activate = selected
                          ? undefined
                          : () => selectSource(key);
                        return (
                          <Box
                            key={context}
                            data-source={key}
                            role={isSearching ? "region" : undefined}
                            aria-label={isSearching ? label : undefined}
                            onPointerDownCapture={(event) => {
                              if (
                                event.target instanceof Element &&
                                event.target.closest(
                                  "[data-declaration-handle], [data-group-handle]"
                                )
                              ) {
                                activate?.();
                              }
                            }}
                            onClickCapture={activate}
                            onChangeCapture={activate}
                            onKeyDownCapture={(event) => {
                              if (
                                event.key === "Enter" ||
                                event.key === " " ||
                                event.key === "F2"
                              ) {
                                activate?.();
                              }
                            }}
                            css={
                              isSearching
                                ? {
                                    "& [data-focus-scope-start] + [data-state]":
                                      { top: theme.spacing[14] },
                                  }
                                : undefined
                            }
                          >
                            {isSearching && (
                              <Flex
                                align="center"
                                css={{
                                  position: "sticky",
                                  top: 0,
                                  zIndex: 1,
                                  height: theme.spacing[14],
                                  px: theme.panel.paddingInline,
                                  background: selected
                                    ? selectedItemBackground
                                    : panelBackground,
                                }}
                              >
                                <Text
                                  as="h3"
                                  variant="titles"
                                  truncate
                                  title={label}
                                >
                                  {label}
                                </Text>
                              </Flex>
                            )}
                            <SourceDeclarations
                              styleSections={styleSections}
                              savedGroups={savedGroups}
                              activeSourceId={id}
                              activeLocal={local}
                              selectedState={selectedState}
                              selected={selected}
                              actions={actions}
                              toolbar={toolbar}
                              observeEditor={observeEditor}
                              eager={eager}
                              resolvedEntries={entries}
                              rootEntries={rootEntries}
                              searchQuery={searchQuery}
                              searchScopes={searchScopes}
                              showAllEntries={showAllEntries}
                              collapsedGroups={collapsedGroups}
                              setCollapsedGroups={setCollapsedGroups}
                              draft={selected ? draft?.value : undefined}
                              setDraft={(value) =>
                                setDraft(value && { context, value })
                              }
                            />
                          </Box>
                        );
                      }
                    )}
                  </Box>
                </SplitView>
              </Flex>
            }
          />
        </DialogContent>
      </Dialog>

      {/* Reused Webstudio token & CSS variable dialogs */}
      <DeleteStyleSourceDialog
        styleSource={tokenToDelete}
        onClose={() => setTokenToDelete(undefined)}
        onConfirm={deleteStyleSource}
      />
      <RenameStyleSourceDialog
        styleSource={tokenToRename}
        onClose={() => setTokenToRename(undefined)}
        onConfirm={() => setTokenToRename(undefined)}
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
              (bulkSelectionBox.current ?? searchInput.current)?.focus();
            }
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            confirmationCancelButton.current?.focus();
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
              <Button ref={confirmationCancelButton} color="ghost">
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
