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
import { DotIcon, PlusIcon, TrashIcon } from "@webstudio-is/icons";
import {
  Box,
  Button,
  cssVar,
  declareCssVar,
  InfoTooltip,
  DialogClose,
  FloatingPanel,
  Flex,
  Grid,
  IconLink,
  PanelContent,
  SearchField,
  SmallIconButton,
  SplitView,
  Text,
  Tooltip,
  InputErrorsTooltip,
  theme,
} from "@webstudio-is/design-system";
import { getVariableDescription } from "@webstudio-is/project-build/runtime";
import {
  $dataSources,
  $instances,
  $pages,
  $props,
  $resources,
} from "~/shared/sync/data-stores";
import { $isDesignMode } from "~/shared/nano-states";
import { $hasPendingResources } from "~/shared/resources";
import { ExpressionEditor, type EditorApi } from "../expression-editor";
import { BindingVariablesTree, getValueAtSegments } from "./binding-data-tree";
import {
  type BindingExpressionEvaluation,
  type PreviewTarget,
  buildScopeEntries,
  resolveBindingVariable,
  buildSearchableScopeEntries,
  deriveSelectedTreeState,
  evaluateBindingExpressionSync,
  filterSearchableScopeEntries,
  formatEvaluationError,
  getBindingValidationResult,
  getPreviewTargetKey,
  resolveActivePreviewTarget,
  resolveExpressionTarget,
  resolveInitialPreviewTarget,
  traverseScopeTerms,
} from "./binding-popover-utils";
import { computeExpressionWithinScope } from "@webstudio-is/project-build/runtime";
import { ValuePreviewFrame } from "../variable-value-preview";
import { normalizeEditorValue } from "~/shared/code-editor-base";
import { useAsyncValue } from "~/shared/use-async-value";

const SEARCH_INDEX_STEPS_PER_CHUNK = 500;
const SEARCH_INDEX_CHUNK_BUDGET_MS = 8;

const useScopeSearchIndex = (
  scopeEntries: ReadonlyArray<[string, unknown]>,
  aliases: Map<string, string>,
  enabled: boolean
) => {
  const [indexState, setIndexState] = useState<{
    scopeEntries: ReadonlyArray<[string, unknown]>;
    termsByIndex: Array<string[] | undefined>;
    isComplete: boolean;
  }>(() => ({
    scopeEntries,
    termsByIndex: [],
    isComplete: scopeEntries.length === 0,
  }));

  const iteratorRef = useRef<{
    scopeEntries: ReadonlyArray<[string, unknown]>;
    entryIndex: number;
    terms: Set<string>;
    iter: Generator<string>;
    termsByIndex: Array<string[] | undefined>;
    isComplete: boolean;
  }>();

  useEffect(() => {
    if (iteratorRef.current?.scopeEntries !== scopeEntries) {
      iteratorRef.current = {
        scopeEntries,
        entryIndex: 0,
        terms: new Set<string>(),
        iter:
          scopeEntries.length > 0
            ? traverseScopeTerms(scopeEntries[0][1])
            : (function* () {})(),
        termsByIndex: [],
        isComplete: scopeEntries.length === 0,
      };
      setIndexState({
        scopeEntries,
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
        const step = state.iter.next();
        if (step.done) {
          state.termsByIndex[state.entryIndex] = Array.from(state.terms);
          updated = true;
          state.entryIndex += 1;
          if (state.entryIndex >= state.scopeEntries.length) {
            state.isComplete = true;
            break;
          }
          state.terms = new Set<string>();
          state.iter = traverseScopeTerms(
            state.scopeEntries[state.entryIndex][1]
          );
        } else {
          state.terms.add(step.value);
        }
      }
      if (updated || state.isComplete) {
        setIndexState({
          scopeEntries,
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
  }, [scopeEntries, enabled]);

  const isCurrent = indexState.scopeEntries === scopeEntries;
  const isComplete =
    scopeEntries.length === 0 || (isCurrent && indexState.isComplete);
  const searchableScopeEntries = useMemo(
    () =>
      buildSearchableScopeEntries({
        scopeEntries,
        aliases,
        termsByIndex: isCurrent ? indexState.termsByIndex : undefined,
      }),
    [scopeEntries, aliases, isCurrent, indexState.termsByIndex]
  );

  return {
    searchableScopeEntries,
    isIndexing: enabled && isComplete === false,
  };
};

const EmptyPanelState = ({ children }: { children: string }) => (
  <Flex
    grow
    justify="center"
    align="center"
    css={{ padding: theme.spacing[5] }}
  >
    <Text variant="labels" color="subtle" align="center">
      {children}
    </Text>
  </Flex>
);

const BindingPanel = ({
  scope,
  aliases,
  valueError,
  value,
  savePendingChangesRef,
  autoFocus,
  onChange,
  onSave,
}: {
  scope: Record<string, unknown>;
  aliases: Map<string, string>;
  valueError?: string;
  value?: string;
  savePendingChangesRef?: MutableRefObject<(() => void) | undefined>;
  autoFocus: boolean;
  onChange: () => void;
  onSave: (value: string, invalid: boolean) => void;
}) => {
  const editorApiRef = useRef<undefined | EditorApi>(undefined);
  const variablesPanelRef = useRef<HTMLDivElement>(null);
  const normalizedValue = normalizeEditorValue(value);
  const [search, setSearch] = useState("");
  const [expression, setExpression] = useState(normalizedValue);
  const latestExpressionRef = useRef(expression);
  const [errorsCount, setErrorsCount] = useState<number>(0);
  const [touched, setTouched] = useState(false);
  const hasPendingResources = useStore($hasPendingResources);
  const scopeEntries = useMemo(
    () => buildScopeEntries(scope, aliases),
    [scope, aliases]
  );
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | undefined>(
    () =>
      resolveInitialPreviewTarget({
        expression: normalizedValue,
        scopeEntries,
        aliases,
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

  const expressionTargetKey = getPreviewTargetKey(expressionTarget);
  const previousExpressionTargetKeyRef = useRef(expressionTargetKey);

  useEffect(() => {
    if (previousExpressionTargetKeyRef.current === expressionTargetKey) {
      return;
    }
    previousExpressionTargetKeyRef.current = expressionTargetKey;
    if (expressionTarget === undefined) {
      return;
    }
    setPreviewTarget(expressionTarget);
  }, [expressionTarget, expressionTargetKey]);

  const normalizedSearch = search.trim();
  const { searchableScopeEntries, isIndexing } = useScopeSearchIndex(
    scopeEntries,
    aliases,
    normalizedSearch !== ""
  );

  const filteredScopeEntries = useMemo(
    () =>
      filterSearchableScopeEntries({
        scopeEntries,
        searchableScopeEntries,
        search,
      }),
    [scopeEntries, searchableScopeEntries, search]
  );

  const activeTarget = useMemo(
    () => resolveActivePreviewTarget({ previewTarget, scopeEntries }),
    [previewTarget, scopeEntries]
  );

  const activeVariableId = activeTarget?.variableId;
  const activeVariableName =
    activeVariableId !== undefined
      ? (aliases.get(activeVariableId) ?? activeVariableId)
      : undefined;
  const activeSegments = useMemo(
    () => activeTarget?.segments ?? [],
    [activeTarget]
  );
  const dataSources = useStore($dataSources);
  const instances = useStore($instances);
  const pages = useStore($pages);
  const props = useStore($props);
  const resources = useStore($resources);
  const variable = resolveBindingVariable(
    activeVariableId,
    dataSources,
    instances
  );
  const description =
    variable &&
    getVariableDescription({
      variable,
      instances,
      resources,
      props,
      pages,
      segments: activeSegments,
    });
  const activeVariableValue =
    activeVariableId !== undefined
      ? getValueAtSegments(scope[activeVariableId], activeSegments)
      : undefined;

  const leftSelectionState = useMemo(
    () =>
      deriveSelectedTreeState({
        variableId: activeVariableId,
        segments: activeSegments,
        value:
          activeVariableId !== undefined ? scope[activeVariableId] : undefined,
      }),
    [activeVariableId, activeSegments, scope]
  );

  const validate = (expression: string) => {
    const { errorsCount, isInvalid } = getBindingValidationResult({
      expression,
      aliases,
    });
    setErrorsCount(errorsCount);
    return isInvalid;
  };

  const updateExpression = (newExpression: string) => {
    latestExpressionRef.current = newExpression;
    setExpression(newExpression);
    onChange();
    validate(newExpression);
  };

  const syncEvaluation = useMemo(
    () => evaluateBindingExpressionSync({ expression, scope, aliases }),
    [expression, scope, aliases]
  );
  const [asyncResult, setAsyncResult] = useState<{
    promise: PromiseLike<unknown>;
    result: BindingExpressionEvaluation;
  }>();

  useEffect(() => {
    if (syncEvaluation.status !== "pending") {
      return;
    }
    let active = true;
    const { promise } = syncEvaluation;
    void Promise.resolve(promise).then(
      (resolvedValue) => {
        if (active) {
          setAsyncResult({
            promise,
            result: { status: "value", value: resolvedValue },
          });
        }
      },
      (error) => {
        if (active) {
          setAsyncResult({
            promise,
            result: {
              status: "error",
              message: formatEvaluationError(error, aliases),
            },
          });
        }
      }
    );
    return () => {
      active = false;
    };
  }, [syncEvaluation, aliases]);

  const resultEvaluation: BindingExpressionEvaluation | { status: "pending" } =
    syncEvaluation.status !== "pending"
      ? syncEvaluation
      : asyncResult?.promise === syncEvaluation.promise
        ? asyncResult.result
        : { status: "pending" };

  if (savePendingChangesRef) {
    savePendingChangesRef.current = () => {
      const current = latestExpressionRef.current;
      onSave(current, validate(current));
      setTouched(true);
    };
  }

  return (
    <SplitView
      defaultSize={{ value: 50, unit: "%" }}
      minimumStartSize={180}
      minimumEndSize={180}
      separatorLabel="Resize panels"
      start={
        <Flex
          direction="column"
          css={{
            width: "100%",
            height: "100%",
            minHeight: 0,
          }}
        >
          <Flex
            ref={variablesPanelRef}
            data-panel="variables"
            direction="column"
            css={{
              flex: "1 1 0%",
              width: "100%",
              minHeight: 0,
            }}
          >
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
              <EmptyPanelState>
                {scopeEntries.length === 0
                  ? "No variables available"
                  : isIndexing
                    ? "Loading..."
                    : "No matching variables"}
              </EmptyPanelState>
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
          <PanelContent
            as={Grid}
            data-panel="expression"
            gapY={1}
            css={{
              flex: "0 0 30%",
              minHeight: theme.spacing[20],
              borderTop: `1px solid ${cssVar("--border-default")}`,
              gridTemplateRows: "auto minmax(0, 1fr)",
              "& > div": { height: "100%", minHeight: 0 },
            }}
          >
            <Flex align="center" gap="1">
              <Text variant="labels">Expression editor</Text>
              <InfoTooltip
                label="About the expression editor"
                content={
                  <Flex direction="column" gap="1">
                    <Flex justify="between" align="start" gap="2">
                      <Text>
                        Use JavaScript syntax to access variables along with
                        comparison and arithmetic operators.
                      </Text>
                      <IconLink
                        aria-label="About the expression editor"
                        href="https://docs.webstudio.is/university/foundations/expression-editor"
                        target="_blank"
                        rel="noreferrer"
                        color="inherit"
                        variant="inherit"
                        size={13}
                        css={{ flexShrink: 0 }}
                      />
                    </Flex>
                    <Text>
                      Use the dot notation to access nested object values:
                      <Text variant="mono">Variable.nested.value</Text>
                    </Text>
                  </Flex>
                }
              />
            </Flex>
            <InputErrorsTooltip
              errors={valueError === undefined ? undefined : [valueError]}
            >
              <ExpressionEditor
                aria-label="Expression editor"
                editorApiRef={editorApiRef}
                scope={scope}
                aliases={aliases}
                size="full"
                maximizable={false}
                showBlurredCaret
                color={
                  (touched && errorsCount > 0) || valueError !== undefined
                    ? "error"
                    : undefined
                }
                autoFocus={autoFocus}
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
          </PanelContent>
        </Flex>
      }
      end={
        <Flex
          direction="column"
          css={{ width: "100%", height: "100%", minHeight: 0 }}
        >
          <PanelContent
            as={Grid}
            data-panel="explorer"
            gapY={1}
            css={{
              flex: "1 1 0%",
              minHeight: 0,
              gridTemplateRows: "auto minmax(0, 1fr)",
              "& > div": { height: "100%", minHeight: 0 },
            }}
          >
            <Flex align="center" gap="1">
              <Text variant="labels">Selected value</Text>
              {description && (
                <InfoTooltip label="Description" content={description} />
              )}
            </Flex>
            {scopeEntries.length === 0 || activeVariableName === undefined ? (
              <EmptyPanelState>No variables available</EmptyPanelState>
            ) : activeVariableValue === undefined ? (
              <EmptyPanelState>
                {hasPendingResources ? "Loading..." : "No value available"}
              </EmptyPanelState>
            ) : (
              <ValuePreviewFrame
                ariaLabel="Selected value"
                chromeless={false}
                value={activeVariableValue}
              />
            )}
          </PanelContent>
          <PanelContent
            as={Grid}
            data-panel="result"
            gapY={1}
            css={{
              flex: "0 0 30%",
              minHeight: theme.spacing[20],
              borderTop: `1px solid ${cssVar("--border-default")}`,
              gridTemplateRows: "auto minmax(0, 1fr)",
              "& > div": { height: "100%", minHeight: 0 },
            }}
          >
            <Flex align="center" gap="1">
              <Text variant="labels">Expression result</Text>
            </Flex>
            {resultEvaluation.status === "pending" ? (
              <ValuePreviewFrame
                ariaLabel="Expression result"
                ariaLive="polite"
                ariaBusy
                chromeless={false}
                text="Loading..."
              />
            ) : resultEvaluation.status === "error" ? (
              <ValuePreviewFrame
                ariaLabel="Expression result"
                ariaLive="polite"
                chromeless={false}
                invalid
                text={resultEvaluation.message}
              />
            ) : resultEvaluation.status === "value" &&
              resultEvaluation.value === undefined &&
              hasPendingResources ? (
              <ValuePreviewFrame
                ariaLabel="Expression result"
                ariaLive="polite"
                ariaBusy
                chromeless={false}
                text="Loading..."
              />
            ) : (
              <ValuePreviewFrame
                ariaLabel="Expression result"
                ariaLive="polite"
                chromeless={false}
                value={
                  resultEvaluation.status === "value"
                    ? resultEvaluation.value
                    : undefined
                }
              />
            )}
          </PanelContent>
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
          <Flex
            justify="center"
            align="center"
            css={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              backgroundColor: cssVar("--background-accent"),
              color: cssVar("--foreground-on-accent"),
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
          </Flex>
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
  autoFocus = true,
  onChange,
  onRemove,
}: {
  scope: Record<string, unknown>;
  aliases: Map<string, string>;
  variant: BindingVariant;
  validate?: (value: unknown) => undefined | string;
  value?: string;
  autoFocus?: boolean;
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
    () =>
      computeExpressionWithinScope(normalizedValue, scope).catch(
        () => undefined
      ),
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
                let evaluatedValue: unknown;
                try {
                  evaluatedValue = await computeExpressionWithinScope(
                    normalizedValue,
                    scope
                  );
                } catch {
                  return;
                }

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
          autoFocus={autoFocus}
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
