import {
  type ButtonHTMLAttributes,
  type MutableRefObject,
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  ArrowDownIcon,
  CopyIcon,
  DotIcon,
  PlusIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  Box,
  Button,
  cssVar,
  declareCssVar,
  InfoTooltip,
  DialogClose,
  FloatingPanel,
  Flex,
  Link,
  PanelContent,
  ScrollAreaNative,
  SearchField,
  SmallIconButton,
  SplitView,
  Text,
  Tooltip,
  InputErrorsTooltip,
  theme,
} from "@webstudio-is/design-system";
import { getExpressionIdentifiers } from "@webstudio-is/expression";
import { getExpressionErrorMessages } from "@webstudio-is/project-build/runtime";
import { $isDesignMode } from "~/shared/nano-states";
import { $hasPendingResources } from "~/shared/resources";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";
import { computeExpressionWithinScope } from "@webstudio-is/project-build/runtime";
import {
  ExpressionEditor,
  formatValuePreview,
  type EditorApi,
} from "./expression-editor";
import {
  BindingVariablesTree,
  type BindingTreeRange,
  MAX_TREE_DEPTH,
  formatExpressionPath,
  getValueAtSegments,
  resolveSelectedBindingPath,
} from "./binding-data-tree";
import { ValuePreviewFrame } from "./variable-value-preview";
import { normalizeEditorValue } from "~/shared/code-editor-base";
import { useAsyncValue } from "~/shared/use-async-value";

export const evaluateExpressionWithinScope = async (
  expression: string,
  scope: Record<string, unknown>
) => computeExpressionWithinScope(expression, scope);

const panelHeaderCss = {
  paddingInline: theme.panel.paddingInline,
  paddingTop: theme.panel.paddingBlock,
  flexShrink: 0,
};

const MAX_ARRAY_INDEX = 2 ** 32 - 1;
const SEARCH_INDEX_STEPS_PER_CHUNK = 500;
const SEARCH_INDEX_CHUNK_BUDGET_MS = 8;

const isArrayIndexKey = (key: string) => {
  const index = Number(key);
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < MAX_ARRAY_INDEX &&
    String(index) === key
  );
};

const traverseScopeTerms = function* (
  rootValue: unknown,
  terms: Set<string>
): Generator<void> {
  const visited = new Set<object>();
  const visit = function* (value: unknown, depth: number): Generator<void> {
    yield;
    if (value === undefined) {
      terms.add("undefined");
      return;
    }
    if (value === null) {
      terms.add("null");
      return;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "bigint"
    ) {
      const text = String(value);
      if (text !== "") {
        terms.add(text);
      }
      return;
    }
    if (
      typeof value !== "object" ||
      visited.has(value) ||
      depth >= MAX_TREE_DEPTH
    ) {
      return;
    }
    visited.add(value);
    const isArray = Array.isArray(value);
    for (const key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key) === false) {
        continue;
      }
      terms.add(isArray && isArrayIndexKey(key) ? `[${key}]` : key);
      try {
        yield* visit((value as Record<string, unknown>)[key], depth + 1);
      } catch {
        // Ignore properties whose getters throw during search indexing.
      }
    }
  };
  yield* visit(rootValue, 0);
};

const useScopeSearchIndex = (
  scopeEntries: ReadonlyArray<[string, unknown]>,
  aliases: Map<string, string>,
  enabled: boolean
) => {
  const [indexState, setIndexState] = useState<{
    scopeEntries: ReadonlyArray<[string, unknown]>;
    aliases: Map<string, string>;
    termsByIndex: Array<string[] | undefined>;
    isComplete: boolean;
  }>(() => ({
    scopeEntries,
    aliases,
    termsByIndex: [],
    isComplete: scopeEntries.length === 0,
  }));

  const iteratorRef = useRef<{
    scopeEntries: ReadonlyArray<[string, unknown]>;
    aliases: Map<string, string>;
    entryIndex: number;
    terms: Set<string>;
    iter: Generator<void>;
    termsByIndex: Array<string[] | undefined>;
    isComplete: boolean;
  }>();

  useEffect(() => {
    if (
      iteratorRef.current?.scopeEntries !== scopeEntries ||
      iteratorRef.current?.aliases !== aliases
    ) {
      const terms = new Set<string>();
      iteratorRef.current = {
        scopeEntries,
        aliases,
        entryIndex: 0,
        terms,
        iter:
          scopeEntries.length > 0
            ? traverseScopeTerms(scopeEntries[0][1], terms)
            : (function* () {})(),
        termsByIndex: [],
        isComplete: scopeEntries.length === 0,
      };
      setIndexState({
        scopeEntries,
        aliases,
        termsByIndex: [],
        isComplete: scopeEntries.length === 0,
      });
    }

    const state = iteratorRef.current;
    if (enabled === false || state.isComplete) {
      return;
    }

    let timerId: ReturnType<typeof setTimeout> | undefined;
    const runChunk = () => {
      const startTime = performance.now();
      let steps = 0;
      let updated = false;
      while (
        state.isComplete === false &&
        steps < SEARCH_INDEX_STEPS_PER_CHUNK &&
        (steps === 0 ||
          performance.now() - startTime < SEARCH_INDEX_CHUNK_BUDGET_MS)
      ) {
        steps += 1;
        if (state.iter.next().done) {
          state.termsByIndex[state.entryIndex] = Array.from(state.terms);
          updated = true;
          state.entryIndex += 1;
          if (state.entryIndex >= state.scopeEntries.length) {
            state.isComplete = true;
            break;
          }
          state.terms = new Set<string>();
          state.iter = traverseScopeTerms(
            state.scopeEntries[state.entryIndex][1],
            state.terms
          );
        }
      }
      if (updated || state.isComplete) {
        setIndexState({
          scopeEntries,
          aliases,
          termsByIndex: state.termsByIndex.slice(),
          isComplete: state.isComplete,
        });
      }
      if (state.isComplete === false) {
        timerId = setTimeout(runChunk, 0);
      }
    };

    timerId = setTimeout(runChunk, 0);
    return () => {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    };
  }, [scopeEntries, aliases, enabled]);

  const isCurrent =
    indexState.scopeEntries === scopeEntries && indexState.aliases === aliases;
  const isComplete =
    scopeEntries.length === 0 || (isCurrent && indexState.isComplete);
  const searchableScopeEntries = useMemo(
    () =>
      scopeEntries.map((entry, index) => ({
        entry,
        name: aliases.get(entry[0]) ?? entry[0],
        terms: isCurrent ? (indexState.termsByIndex[index] ?? []) : [],
      })),
    [scopeEntries, aliases, isCurrent, indexState.termsByIndex]
  );

  return {
    searchableScopeEntries,
    isIndexing: enabled && isComplete === false,
  };
};

type PreviewTarget = {
  variableId: string;
  segments: Array<string | number>;
};

const resolveExpressionTarget = ({
  expression,
  scopeEntries,
  aliases,
}: {
  expression: string;
  scopeEntries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
}): PreviewTarget | undefined => {
  for (const [identifier, value] of scopeEntries) {
    const resolved = resolveSelectedBindingPath({
      expression,
      variableId: identifier,
      aliases,
      value,
    });
    if (resolved !== undefined) {
      return {
        variableId: identifier,
        segments: JSON.parse(resolved.nodeId) as Array<string | number>,
      };
    }
  }
  return undefined;
};

const resolveInitialPreviewTarget = ({
  expression,
  scopeEntries,
  aliases,
  usedIdentifiers,
}: {
  expression: string;
  scopeEntries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
  usedIdentifiers: ReadonlySet<string>;
}): PreviewTarget | undefined => {
  const fromExpression = resolveExpressionTarget({
    expression,
    scopeEntries,
    aliases,
  });
  if (fromExpression !== undefined) {
    return fromExpression;
  }
  for (const [identifier] of scopeEntries) {
    if (usedIdentifiers.has(identifier)) {
      return { variableId: identifier, segments: [] };
    }
  }
  for (const usedIdentifier of usedIdentifiers) {
    const usedName = aliases.get(usedIdentifier);
    if (usedName === undefined) {
      continue;
    }
    const matchingEntry = scopeEntries.find(
      ([identifier]) => (aliases.get(identifier) ?? identifier) === usedName
    );
    if (matchingEntry !== undefined) {
      return { variableId: matchingEntry[0], segments: [] };
    }
  }
  const firstId = scopeEntries[0]?.[0];
  return firstId !== undefined
    ? { variableId: firstId, segments: [] }
    : undefined;
};

const BindingPanel = ({
  scope,
  aliases,
  valueError,
  value,
  savePendingChangesRef,
  onChange,
  onSave,
}: {
  scope: Record<string, unknown>;
  aliases: Map<string, string>;
  valueError?: string;
  value?: string;
  savePendingChangesRef?: MutableRefObject<(() => void) | undefined>;
  onChange: () => void;
  onSave: (value: string, invalid: boolean) => void;
}) => {
  const editorApiRef = useRef<undefined | EditorApi>(undefined);
  const variablesPanelRef = useRef<HTMLDivElement>(null);
  const normalizedValue = normalizeEditorValue(value);
  const [search, setSearch] = useState("");
  const [expression, setExpression] = useState(normalizedValue);
  const latestExpressionRef = useRef(expression);
  const usedIdentifiers = useMemo(
    () => getExpressionIdentifiers(normalizedValue),
    [normalizedValue]
  );
  const [errorsCount, setErrorsCount] = useState<number>(0);
  const [touched, setTouched] = useState(false);
  const hasPendingResources = useStore($hasPendingResources);
  // Match ExpressionEditor's shadowing behavior when multiple scope entries
  // share the same display alias (e.g. global system and a page/user system).
  const scopeEntries = useMemo(() => {
    const entriesByName = new Map<string, [string, unknown]>();
    for (const entry of Object.entries(scope)) {
      const name = aliases.get(entry[0]) ?? entry[0];
      entriesByName.set(name, entry);
    }
    return Array.from(entriesByName.values());
  }, [scope, aliases]);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | undefined>(
    () =>
      resolveInitialPreviewTarget({
        expression: normalizedValue,
        scopeEntries,
        aliases,
        usedIdentifiers,
      })
  );

  const expressionTarget = useMemo(
    () =>
      resolveExpressionTarget({
        expression,
        scopeEntries,
        aliases,
      }),
    [expression, scopeEntries, aliases]
  );

  useEffect(() => {
    if (expressionTarget === undefined) {
      return;
    }
    setPreviewTarget(expressionTarget);
  }, [expressionTarget]);

  const normalizedSearch = search.trim();
  const { searchableScopeEntries, isIndexing } = useScopeSearchIndex(
    scopeEntries,
    aliases,
    normalizedSearch !== ""
  );

  const filteredScopeEntries = useMemo(() => {
    if (normalizedSearch === "") {
      return scopeEntries;
    }
    return matchSorter(searchableScopeEntries, normalizedSearch, {
      keys: ["name", "terms"],
    }).map((item) => item.entry);
  }, [scopeEntries, searchableScopeEntries, normalizedSearch]);

  const activeTarget = useMemo<PreviewTarget | undefined>(() => {
    if (
      previewTarget !== undefined &&
      scopeEntries.some(
        ([identifier]) => identifier === previewTarget.variableId
      )
    ) {
      return previewTarget;
    }
    const firstId = scopeEntries[0]?.[0];
    return firstId !== undefined
      ? { variableId: firstId, segments: [] }
      : undefined;
  }, [previewTarget, scopeEntries]);

  const activeVariableId = activeTarget?.variableId;
  const activeVariableName =
    activeVariableId !== undefined
      ? (aliases.get(activeVariableId) ?? activeVariableId)
      : undefined;
  const activeSegments = useMemo(
    () => activeTarget?.segments ?? [],
    [activeTarget]
  );
  const activeVariableValue =
    activeVariableId !== undefined
      ? getValueAtSegments(scope[activeVariableId], activeSegments)
      : undefined;

  const leftSelectionState = useMemo(() => {
    if (activeVariableId === undefined || activeVariableName === undefined) {
      return undefined;
    }
    const resolved = resolveSelectedBindingPath({
      expression: formatExpressionPath(activeVariableName, activeSegments),
      variableId: activeVariableId,
      aliases,
      value: scope[activeVariableId],
    });
    if (resolved === undefined) {
      return undefined;
    }
    const ancestorIds = resolved.ancestorIds.map((ancestorId) =>
      JSON.stringify([
        activeVariableId,
        ...(JSON.parse(ancestorId) as Array<string | number>),
      ])
    );
    const visibleRanges = new Map<string, BindingTreeRange>();
    for (const [rangeKey, range] of resolved.visibleRanges) {
      visibleRanges.set(
        JSON.stringify([
          activeVariableId,
          ...(JSON.parse(rangeKey) as Array<string | number>),
        ]),
        range
      );
    }
    return { ancestorIds, visibleRanges };
  }, [activeVariableId, activeVariableName, activeSegments, aliases, scope]);

  const validate = (expression: string) => {
    const errors = getExpressionErrorMessages({
      expression,
      availableVariables: new Set(aliases.keys()),
    });
    setErrorsCount(errors.length);
    return errors.length > 0;
  };

  const updateExpression = (newExpression: string) => {
    latestExpressionRef.current = newExpression;
    setExpression(newExpression);
    onChange();
    validate(newExpression);
  };

  if (savePendingChangesRef) {
    savePendingChangesRef.current = () => {
      const current = latestExpressionRef.current;
      onSave(current, validate(current));
      setTouched(true);
    };
  }

  return (
    <SplitView
      defaultSize={{ value: 240, unit: "px" }}
      minimumStartSize={180}
      minimumEndSize={280}
      separatorLabel="Resize panels"
      start={
        <Flex
          ref={variablesPanelRef}
          data-panel="variables"
          direction="column"
          css={{
            width: "100%",
            height: "100%",
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <Box css={panelHeaderCss}>
            <Text variant="labels">Variables</Text>
          </Box>
          {scopeEntries.length > 0 && (
            <PanelContent css={{ flexShrink: 0 }}>
              <SearchField
                aria-label="Search variables"
                placeholder="Search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
                onAbort={() => {
                  setSearch("");
                }}
              />
            </PanelContent>
          )}
          {scopeEntries.length === 0 || filteredScopeEntries.length === 0 ? (
            <Flex
              justify="center"
              align="center"
              css={{ flex: "1 1 0%", padding: theme.spacing[5] }}
            >
              <Text variant="labels" color="subtle" align="center">
                {scopeEntries.length === 0
                  ? "No variables available"
                  : isIndexing
                    ? "Loading..."
                    : "No matching variables"}
              </Text>
            </Flex>
          ) : (
            <BindingVariablesTree
              entries={filteredScopeEntries}
              aliases={aliases}
              selectedTarget={activeTarget}
              selectedPathAncestors={leftSelectionState?.ancestorIds}
              selectedPathRanges={leftSelectionState?.visibleRanges}
              onSelectNode={(target) => {
                setPreviewTarget(target);
              }}
              onInsertPath={(path) => {
                editorApiRef.current?.replaceSelection(path);
              }}
            />
          )}
        </Flex>
      }
      end={
        <Flex direction="column" css={{ height: "100%", minHeight: 0 }}>
          <Flex
            data-panel="explorer"
            direction="column"
            css={{ flex: "1 1 0%", minHeight: 0 }}
          >
            {scopeEntries.length === 0 || activeVariableName === undefined ? (
              <Flex
                justify="center"
                align="center"
                css={{
                  flexGrow: 1,
                  padding: theme.spacing[5],
                  textAlign: "center",
                }}
              >
                <Text variant="labels" color="subtle">
                  No variables available
                </Text>
              </Flex>
            ) : (
              <>
                {activeVariableValue === undefined ? (
                  <Flex
                    justify="center"
                    align="center"
                    css={{
                      flexGrow: 1,
                      padding: theme.spacing[5],
                      textAlign: "center",
                    }}
                  >
                    <Text variant="labels" color="subtle">
                      {hasPendingResources
                        ? "Loading..."
                        : "No value available"}
                    </Text>
                  </Flex>
                ) : typeof activeVariableValue === "object" &&
                  activeVariableValue !== null ? (
                  <Box
                    css={{
                      flexGrow: 1,
                      minHeight: 0,
                      paddingTop: theme.panel.paddingBlock,
                    }}
                  >
                    <ValuePreviewFrame value={activeVariableValue} />
                  </Box>
                ) : (
                  <ScrollAreaNative
                    css={{
                      flexGrow: 1,
                      minHeight: 0,
                    }}
                  >
                    <Box
                      css={{
                        paddingInline: theme.panel.paddingInline,
                        paddingTop: theme.panel.paddingBlock,
                        paddingBottom: theme.spacing[5],
                      }}
                    >
                      <Text
                        variant="mono"
                        userSelect="text"
                        css={{
                          overflowWrap: "anywhere",
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {typeof activeVariableValue === "string"
                          ? activeVariableValue
                          : formatValuePreview(activeVariableValue)}
                      </Text>
                    </Box>
                  </ScrollAreaNative>
                )}
                <Flex
                  data-explorer-actions=""
                  justify="end"
                  align="center"
                  gap="1"
                  css={{
                    flexShrink: 0,
                    paddingInline: theme.panel.paddingInline,
                    paddingBlock: theme.spacing[2],
                  }}
                >
                  <CopyToClipboard
                    text={formatExpressionPath(
                      activeVariableName,
                      activeSegments
                    )}
                    copyText="Copy path"
                  >
                    <SmallIconButton
                      aria-label="Copy path"
                      icon={<CopyIcon />}
                      onPointerDown={(event) => {
                        // Keep focus and text selection in the expression editor.
                        event.preventDefault();
                      }}
                    />
                  </CopyToClipboard>
                  <Tooltip content="Insert" openOnFocus>
                    <SmallIconButton
                      aria-label="Insert"
                      icon={<ArrowDownIcon />}
                      onPointerDown={(event) => {
                        // Keep focus and text selection in the expression editor.
                        event.preventDefault();
                      }}
                      onClick={() => {
                        editorApiRef.current?.replaceSelection(
                          formatExpressionPath(
                            activeVariableName,
                            activeSegments
                          )
                        );
                      }}
                    />
                  </Tooltip>
                </Flex>
              </>
            )}
          </Flex>
          <Box
            css={{
              flex: "0 0 30%",
              minHeight: theme.spacing[20],
              borderTop: `1px solid ${cssVar("--border-default")}`,
              padding: theme.panel.padding,
              boxSizing: "border-box",
              display: "grid",
              gridTemplateRows: "auto minmax(0, 1fr)",
              rowGap: theme.spacing[3],
              "& > div": { height: "100%", minHeight: 0 },
            }}
          >
            <Flex align="center" gap="1">
              <Text variant="labels">Expression editor</Text>
              <InfoTooltip
                label="About the expression editor"
                content={
                  <Text>
                    <Link
                      href="https://docs.webstudio.is/university/foundations/expression-editor"
                      target="_blank"
                      rel="noreferrer"
                      color="inherit"
                      variant="inherit"
                    >
                      Use JavaScript syntax to access variables along with
                      comparison and arithmetic operators.
                    </Link>
                    <br />
                    Use the dot notation to access nested object values:
                    <Text variant="mono">Variable.nested.value</Text>
                  </Text>
                }
              />
            </Flex>
            <InputErrorsTooltip
              errors={valueError === undefined ? undefined : [valueError]}
            >
              <ExpressionEditor
                editorApiRef={editorApiRef}
                scope={scope}
                aliases={aliases}
                size="full"
                maximizable={false}
                color={
                  (touched && errorsCount > 0) || valueError !== undefined
                    ? "error"
                    : undefined
                }
                autoFocus={true}
                value={expression}
                onChange={(value) => {
                  updateExpression(value);
                  setTouched(false);
                }}
                onChangeComplete={(value, event) => {
                  // Keep editing state intact when moving focus to the Variables panel to search or preview data.
                  if (
                    event?.relatedTarget instanceof Node &&
                    variablesPanelRef.current?.contains(event.relatedTarget)
                  ) {
                    return;
                  }
                  onSave(value, validate(value));
                  setTouched(true);
                }}
              />
            </InputErrorsTooltip>
          </Box>
        </Flex>
      }
    />
  );
};

const bindingOpacityProperty = declareCssVar("--binding-opacity");
const dotDisplay = declareCssVar("--dot-display");
const plusDisplay = declareCssVar("--plus-display");

export const BindingControl = ({ children }: { children: ReactNode }) => {
  return (
    <Box
      css={{
        position: "relative",
        isolation: "isolate",
        "&:hover": { [bindingOpacityProperty]: 1 },
      }}
    >
      {children}
    </Box>
  );
};

export type BindingVariant = "default" | "bound";

const BindingButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant: BindingVariant;
    error?: string;
  }
>(({ variant, error, ...props }, ref) => {
  const expanded = props["aria-expanded"];
  return (
    // prevent giving content to tooltip when popover is open
    // to avoid button remounting and popover flickering
    // when switch between valid and error value
    <Tooltip content={expanded ? undefined : error} delayDuration={0}>
      <SmallIconButton
        ref={ref}
        data-variant={variant}
        bleed={false}
        css={{
          // hide by default
          opacity: cssVar(bindingOpacityProperty, "0"),
          position: "absolute",
          top: 0,
          left: 0,
          boxSizing: "border-box",
          padding: 2,
          // Because of the InputErrorsTooltip, we need to set zIndex to 1 (as InputErrorsTooltip needs an additional position relative wrapper)
          zIndex: 1,
          transform: "translate(-50%, -50%) scale(1)",
          transition: "transform 60ms, opacity 0ms 60ms",
          // https://easings.net/#easeInOutSine
          transitionTimingFunction: "cubic-bezier(0.37, 0, 0.63, 1)",
          [dotDisplay]: "block",
          [plusDisplay]: "none",
          "&[data-variant=bound]": {
            opacity: 1,
          },
          "&:hover, &:focus-visible, &[aria-expanded=true]": {
            // always show when interacted with
            opacity: 1,
            transform: `translate(-50%, -50%) scale(1.5)`,
            [dotDisplay]: "none",
            [plusDisplay]: "block",
          },
          "&:disabled": {
            display: "none",
          },
        }}
        {...props}
        icon={
          <Box
            css={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              backgroundColor: cssVar("--background-accent"),
              color: cssVar("--foreground-on-accent"),
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              "&[data-variant=bound]": {
                backgroundColor: cssVar("--background-accent"),
              },
              "&[data-variant=error]": {
                backgroundColor: cssVar("--background-negative"),
                color: cssVar("--foreground-on-negative"),
              },
            }}
            data-variant={error ? "error" : variant}
          >
            <DotIcon
              size={7}
              style={{
                display: cssVar(dotDisplay),
                color: "currentColor",
              }}
            />
            <PlusIcon
              size={8}
              style={{
                display: cssVar(plusDisplay),
                color: "currentColor",
              }}
            />
          </Box>
        }
      />
    </Tooltip>
  );
});
BindingButton.displayName = "BindingButton";

export const BindingPopover = ({
  scope,
  aliases,
  variant,
  validate,
  value,
  onChange,
  onRemove,
}: {
  scope: Record<string, unknown>;
  aliases: Map<string, string>;
  variant: BindingVariant;
  validate?: (value: unknown) => undefined | string;
  value?: string;
  onChange: (newValue: string) => void;
  onRemove?: (evaluatedValue: unknown) => void;
}) => {
  const [isOpen, onOpenChange] = useState(false);
  const hasUnsavedChange = useRef<boolean>(false);
  const preventedClosing = useRef<boolean>(false);
  const savePendingChangesRef = useRef<(() => void) | undefined>(undefined);
  const isDesignMode = useStore($isDesignMode);
  const normalizedValue = normalizeEditorValue(value);
  const evaluatedValue = useAsyncValue(
    () => evaluateExpressionWithinScope(normalizedValue, scope),
    [normalizedValue, scope],
    undefined
  );
  const valueError = validate?.(evaluatedValue);
  if (!isDesignMode) {
    return;
  }
  return (
    <FloatingPanel
      maximizable
      resize="both"
      placement="center"
      width={740}
      height={560}
      open={isOpen}
      onOpenChange={(newOpen) => {
        // handle special case for popover close
        if (newOpen === false) {
          // prevent saving when changes are not saved or validated
          if (hasUnsavedChange.current) {
            // schedule closing after saving
            preventedClosing.current = true;
            savePendingChangesRef.current?.();
            return;
          }
          preventedClosing.current = false;
        }
        onOpenChange(newOpen);
      }}
      title="Binding"
      titleSuffix={
        <Tooltip content="Reset binding" side="bottom">
          {/* automatically close popover when remove expression */}
          <DialogClose>
            <Button
              aria-label="Reset binding"
              prefix={<TrashIcon />}
              color="ghost"
              disabled={variant === "default" || onRemove === undefined}
              onClick={async (event) => {
                event.preventDefault();
                if (onRemove === undefined) {
                  return;
                }
                // inline variables and close dialog
                const evaluatedValue = await evaluateExpressionWithinScope(
                  normalizedValue,
                  scope
                );

                onRemove(evaluatedValue);
                preventedClosing.current = false;
                hasUnsavedChange.current = false;
                onOpenChange(false);
              }}
            />
          </DialogClose>
        </Tooltip>
      }
      content={
        <BindingPanel
          scope={scope}
          aliases={aliases}
          valueError={valueError}
          value={normalizedValue}
          savePendingChangesRef={savePendingChangesRef}
          onChange={() => {
            hasUnsavedChange.current = true;
          }}
          onSave={(value, invalid) => {
            // avoid saving without changes
            if (hasUnsavedChange.current === false) {
              return;
            }
            // let user see the error and let close popover after
            hasUnsavedChange.current = false;
            if (invalid) {
              return;
            }
            // save value and close popover
            onChange(value);
            if (preventedClosing.current) {
              preventedClosing.current = false;
              onOpenChange(false);
            }
          }}
        />
      }
    >
      <BindingButton variant={variant} error={valueError} />
    </FloatingPanel>
  );
};
