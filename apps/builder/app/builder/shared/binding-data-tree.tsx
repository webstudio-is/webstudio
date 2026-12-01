import { useEffect, useMemo, useState } from "react";
import { ArrowRightIcon } from "@webstudio-is/icons";
import {
  Box,
  Button,
  Flex,
  ScrollAreaNative,
  SmallIconButton,
  Text,
  Tooltip,
  TreeNode,
  TreeNodeLabel,
  TreeRoot,
  cssVar,
  selectedItemBackground,
  theme,
} from "@webstudio-is/design-system";
import { parseStaticMemberPath } from "@webstudio-is/expression";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { formatValuePreview } from "./expression-editor";

const IDENTIFIER_PATTERN = /^[\p{ID_Start}$_][\p{ID_Continue}$_]*$/u;
const MAX_STRING_PREVIEW_LENGTH = 60;
export const MAX_TREE_DEPTH = 50;
const CHILDREN_PAGE_SIZE = 100;
const ROOT_NODE_ID = "[]";

export type BindingTreeRange = {
  start: number;
  end: number;
};

export type BindingTreeRow =
  | {
      type: "node";
      id: string;
      level: number;
      label?: string;
      valueSummary: string;
      fullStringValue?: string;
      expressionPath: string;
      isExpanded: boolean | undefined;
    }
  | {
      type: "show-previous" | "show-more";
      id: string;
      parentId: string;
      level: number;
    };

/**
 * Formats a root variable name and property/index segments into a JS expression path.
 */
export const formatExpressionPath = (
  variableName: string,
  segments: ReadonlyArray<string | number>
): string => {
  let path = encodeDataVariableName(variableName);
  for (const segment of segments) {
    if (typeof segment === "number") {
      path += `[${segment}]`;
    } else if (IDENTIFIER_PATTERN.test(segment)) {
      path += `.${segment}`;
    } else {
      path += `[${JSON.stringify(segment)}]`;
    }
  }
  return path;
};

/**
 * Formats a concise value or type summary for a tree node.
 */
export const formatTreeValueSummary = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `Array (${value.length})`;
  }
  if (typeof value === "object" && value !== null) {
    return "Object";
  }
  if (typeof value === "string") {
    const truncated =
      value.length > MAX_STRING_PREVIEW_LENGTH
        ? `${value.slice(0, MAX_STRING_PREVIEW_LENGTH)}…`
        : value;
    return JSON.stringify(truncated);
  }
  return formatValuePreview(value);
};

const isExpandableObject = (
  value: unknown
): value is Record<string, unknown> | unknown[] =>
  typeof value === "object" && value !== null;

const hasAnyChild = (value: Record<string, unknown> | unknown[]): boolean => {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      return true;
    }
  }
  return false;
};

const DEFAULT_VISIBLE_RANGE: BindingTreeRange = {
  start: 0,
  end: CHILDREN_PAGE_SIZE,
};

const getVisibleChildSlice = (
  value: Record<string, unknown> | unknown[],
  range: BindingTreeRange
): {
  visibleChildren: Array<{
    segment: string | number;
    label: string;
    value: unknown;
  }>;
  hasPrevious: boolean;
  hasMore: boolean;
} => {
  const start = Math.max(0, range.start);
  const end = Math.max(start, range.end);
  if (Array.isArray(value)) {
    const clampedEnd = Math.min(value.length, end);
    const visibleChildren: Array<{
      segment: number;
      label: string;
      value: unknown;
    }> = [];
    for (let index = start; index < clampedEnd; index += 1) {
      visibleChildren.push({
        segment: index,
        label: `[${index}]`,
        value: index in value ? value[index] : undefined,
      });
    }
    return {
      visibleChildren,
      hasPrevious: start > 0 && value.length > 0,
      hasMore: value.length > end,
    };
  }
  const visibleChildren: Array<{
    segment: string;
    label: string;
    value: unknown;
  }> = [];
  let hasMore = false;
  let index = 0;
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key) === false) {
      continue;
    }
    if (index < start) {
      index += 1;
      continue;
    }
    if (index >= end) {
      hasMore = true;
      break;
    }
    visibleChildren.push({ segment: key, label: key, value: value[key] });
    index += 1;
  }
  return {
    visibleChildren,
    hasPrevious: start > 0 && index > 0,
    hasMore,
  };
};

const getNodeId = (segments: ReadonlyArray<string | number>): string =>
  JSON.stringify(segments);

const getObjectChildIndex = (
  value: Record<string, unknown>,
  targetKey: string
): number => {
  let index = 0;
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key) === false) {
      continue;
    }
    if (key === targetKey) {
      return index;
    }
    index += 1;
  }
  return -1;
};

const getRequiredVisibleRange = (childIndex: number): BindingTreeRange => {
  const start =
    Math.floor(childIndex / CHILDREN_PAGE_SIZE) * CHILDREN_PAGE_SIZE;
  return { start, end: start + CHILDREN_PAGE_SIZE };
};

const mergeVisibleRanges = (
  previous: Map<string, BindingTreeRange>,
  ancestorIds: ReadonlyArray<string>,
  required: ReadonlyMap<string, BindingTreeRange>
): Map<string, BindingTreeRange> => {
  let next: Map<string, BindingTreeRange> | undefined;
  for (const id of ancestorIds) {
    const requiredRange = required.get(id) ?? DEFAULT_VISIBLE_RANGE;
    const currentRange = previous.get(id) ?? DEFAULT_VISIBLE_RANGE;
    if (
      currentRange.start > requiredRange.start ||
      currentRange.end < requiredRange.end
    ) {
      next ??= new Map(previous);
      if (
        requiredRange.start === DEFAULT_VISIBLE_RANGE.start &&
        requiredRange.end === DEFAULT_VISIBLE_RANGE.end
      ) {
        next.delete(id);
      } else {
        next.set(id, requiredRange);
      }
    }
  }
  return next ?? previous;
};

const stepVisibleRange = (
  previous: Map<string, BindingTreeRange>,
  parentId: string,
  direction: "show-previous" | "show-more"
): Map<string, BindingTreeRange> => {
  const next = new Map(previous);
  const current = next.get(parentId) ?? DEFAULT_VISIBLE_RANGE;
  next.set(
    parentId,
    direction === "show-previous"
      ? {
          start: Math.max(0, current.start - CHILDREN_PAGE_SIZE),
          end: current.end,
        }
      : {
          start: current.start,
          end: current.end + CHILDREN_PAGE_SIZE,
        }
  );
  return next;
};

export const getValueAtSegments = (
  rootValue: unknown,
  segments: ReadonlyArray<string | number>
): unknown => {
  let current = rootValue;
  for (const segment of segments) {
    if (current === null || typeof current !== "object") {
      return undefined;
    }
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
};

/**
 * Resolves a direct static member expression (e.g. `system.search.tag[0]`)
 * against the active variable's value into its tree node ID, ancestor IDs,
 * and bounded pagination windows needed to reveal each segment.
 */
export const resolveSelectedBindingPath = ({
  expression,
  variableId,
  aliases,
  value,
}: {
  expression?: string;
  variableId?: string;
  aliases?: ReadonlyMap<string, string>;
  value: unknown;
}):
  | {
      nodeId: string;
      ancestorIds: string[];
      visibleRanges: Map<string, BindingTreeRange>;
    }
  | undefined => {
  if (expression === undefined || variableId === undefined) {
    return undefined;
  }
  const parsedPath = parseStaticMemberPath(expression);
  if (parsedPath === undefined) {
    return undefined;
  }
  const [rootId, ...rawSegments] = parsedPath;
  const displayAlias = aliases?.get(variableId) ?? variableId;
  const isMatchingRoot =
    rootId === variableId ||
    (aliases !== undefined &&
      (rootId === displayAlias ||
        (aliases.has(rootId) && aliases.get(rootId) === displayAlias)));
  if (isMatchingRoot === false) {
    return undefined;
  }

  let current = value;
  const segments: Array<string | number> = [];
  const ancestorIds: string[] = [ROOT_NODE_ID];
  const visibleRanges = new Map<string, BindingTreeRange>();

  for (const rawSegment of rawSegments) {
    if (
      current === null ||
      typeof current !== "object" ||
      segments.length >= MAX_TREE_DEPTH
    ) {
      return undefined;
    }
    const parentId = getNodeId(segments);
    let childIndex: number;
    if (Array.isArray(current)) {
      const index = Number(rawSegment);
      if (
        Number.isInteger(index) === false ||
        index < 0 ||
        String(index) !== rawSegment ||
        index >= current.length
      ) {
        return undefined;
      }
      childIndex = index;
      segments.push(index);
      current = current[index];
    } else {
      if (Object.prototype.hasOwnProperty.call(current, rawSegment) === false) {
        return undefined;
      }
      childIndex = getObjectChildIndex(
        current as Record<string, unknown>,
        rawSegment
      );
      segments.push(rawSegment);
      current = (current as Record<string, unknown>)[rawSegment];
    }
    if (childIndex >= CHILDREN_PAGE_SIZE) {
      visibleRanges.set(parentId, getRequiredVisibleRange(childIndex));
    }
    ancestorIds.push(getNodeId(segments));
  }

  return {
    nodeId: getNodeId(segments),
    ancestorIds: ancestorIds.slice(0, -1),
    visibleRanges,
  };
};

type FlattenNodeRoot = {
  idPrefix?: string;
  variableName: string;
  baseSegments?: ReadonlyArray<string | number>;
  label: string;
  value: unknown;
  includeRoot: boolean;
};

const flattenTreeRoots = ({
  roots,
  expandedIds,
  visibleRanges,
}: {
  roots: ReadonlyArray<FlattenNodeRoot>;
  expandedIds: ReadonlySet<string>;
  visibleRanges?: ReadonlyMap<string, BindingTreeRange>;
}): BindingTreeRow[] => {
  const rows: BindingTreeRow[] = [];

  type StackEntry =
    | {
        kind: "node";
        idPrefix: string | undefined;
        variableName: string;
        baseSegments: ReadonlyArray<string | number>;
        segments: Array<string | number>;
        label: string;
        value: unknown;
        level: number;
        includeRoot: boolean;
        ancestors: Set<object>;
      }
    | {
        kind: "show-previous" | "show-more";
        parentId: string;
        level: number;
      };

  const stack: StackEntry[] = [];
  for (let index = roots.length - 1; index >= 0; index -= 1) {
    const root = roots[index];
    stack.push({
      kind: "node",
      idPrefix: root.idPrefix,
      variableName: root.variableName,
      baseSegments: root.baseSegments ?? [],
      segments: [],
      label: root.label,
      value: root.value,
      level: 0,
      includeRoot: root.includeRoot,
      ancestors: new Set(),
    });
  }

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.kind !== "node") {
      rows.push({
        type: current.kind,
        id: `${current.parentId}:${current.kind}`,
        parentId: current.parentId,
        level: current.level,
      });
      continue;
    }

    const id =
      current.idPrefix !== undefined
        ? getNodeId([current.idPrefix, ...current.segments])
        : getNodeId(current.segments);
    const expandable =
      isExpandableObject(current.value) &&
      current.level < MAX_TREE_DEPTH &&
      current.ancestors.has(current.value) === false;
    const hasChildren =
      expandable && isExpandableObject(current.value)
        ? hasAnyChild(current.value)
        : false;
    const isExpanded = hasChildren ? expandedIds.has(id) : undefined;

    if (current.includeRoot || current.level > 0 || hasChildren === false) {
      const fullStringValue =
        typeof current.value === "string" &&
        current.value.length > MAX_STRING_PREVIEW_LENGTH
          ? current.value
          : undefined;
      const isPrimitiveRoot =
        current.includeRoot === false &&
        current.level === 0 &&
        (current.value === null ||
          (typeof current.value !== "object" &&
            typeof current.value !== "function"));
      rows.push({
        type: "node",
        id,
        level: current.includeRoot
          ? current.level
          : current.level === 0
            ? 0
            : current.level - 1,
        ...(isPrimitiveRoot ? {} : { label: current.label }),
        valueSummary: formatTreeValueSummary(current.value),
        ...(fullStringValue !== undefined ? { fullStringValue } : {}),
        expressionPath: formatExpressionPath(current.variableName, [
          ...current.baseSegments,
          ...current.segments,
        ]),
        isExpanded,
      });
    }

    if (isExpanded === true && isExpandableObject(current.value)) {
      const range = visibleRanges?.get(id) ?? DEFAULT_VISIBLE_RANGE;
      const { visibleChildren, hasPrevious, hasMore } = getVisibleChildSlice(
        current.value,
        range
      );
      const nextAncestors = new Set(current.ancestors);
      nextAncestors.add(current.value);

      if (hasMore) {
        // Push show-more first so it renders after all visible children.
        stack.push({
          kind: "show-more",
          parentId: id,
          level: current.includeRoot ? current.level + 1 : current.level,
        });
      }

      for (let index = visibleChildren.length - 1; index >= 0; index -= 1) {
        const child = visibleChildren[index];
        stack.push({
          kind: "node",
          idPrefix: current.idPrefix,
          variableName: current.variableName,
          baseSegments: current.baseSegments,
          segments: [...current.segments, child.segment],
          label: child.label,
          value: child.value,
          level: current.level + 1,
          includeRoot: current.includeRoot,
          ancestors: nextAncestors,
        });
      }

      if (hasPrevious) {
        // Push show-previous last so it renders before all visible children.
        stack.push({
          kind: "show-previous",
          parentId: id,
          level: current.includeRoot ? current.level + 1 : current.level,
        });
      }
    }
  }

  return rows;
};

/**
 * Flattens only expanded branches of a variable's value so large or deep data stays responsive.
 */
export const flattenBindingTree = ({
  variableName,
  baseSegments,
  value,
  expandedIds,
  visibleRanges,
  isLoading = false,
}: {
  variableName: string;
  baseSegments?: ReadonlyArray<string | number>;
  value: unknown;
  expandedIds: ReadonlySet<string>;
  visibleRanges?: ReadonlyMap<string, BindingTreeRange>;
  isLoading?: boolean;
}): BindingTreeRow[] => {
  if (value === undefined) {
    return [
      {
        type: "node",
        id: ROOT_NODE_ID,
        level: 0,
        label: variableName,
        valueSummary: isLoading ? "Loading..." : "No value available",
        expressionPath: formatExpressionPath(variableName, baseSegments ?? []),
        isExpanded: undefined,
      },
    ];
  }

  return flattenTreeRoots({
    roots: [
      {
        variableName,
        baseSegments,
        label: variableName,
        value,
        includeRoot: false,
      },
    ],
    expandedIds,
    visibleRanges,
  });
};

export const flattenVariablesTree = ({
  entries,
  aliases,
  expandedIds,
  visibleRanges,
}: {
  entries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
  expandedIds: ReadonlySet<string>;
  visibleRanges?: ReadonlyMap<string, BindingTreeRange>;
}): BindingTreeRow[] =>
  flattenTreeRoots({
    roots: entries.map(([identifier, value]) => {
      const name = aliases.get(identifier) ?? identifier;
      return {
        idPrefix: identifier,
        variableName: name,
        label: name,
        value,
        includeRoot: true,
      };
    }),
    expandedIds,
    visibleRanges,
  });

const EmptyState = ({ message }: { message: string }) => (
  <Flex
    justify="center"
    align="center"
    css={{ flexGrow: 1, padding: theme.spacing[5], textAlign: "center" }}
  >
    <Text variant="labels" color="subtle">
      {message}
    </Text>
  </Flex>
);

const BindingTreeView = ({
  rows,
  selectedNodeId,
  showValues,
  paddingTop = theme.spacing[3],
  keepEditorFocusOnRowClick = true,
  onSelectRow,
  onInsertPath,
  onExpand,
  onPaginate,
}: {
  rows: ReadonlyArray<BindingTreeRow>;
  selectedNodeId?: string;
  showValues: boolean;
  paddingTop?: string;
  keepEditorFocusOnRowClick?: boolean;
  onSelectRow: (row: Extract<BindingTreeRow, { type: "node" }>) => void;
  onInsertPath: (expressionPath: string) => void;
  onExpand: (id: string, expanded: boolean) => void;
  onPaginate: (
    parentId: string,
    direction: "show-previous" | "show-more"
  ) => void;
}) => (
  <ScrollAreaNative
    css={{
      flexGrow: 1,
      minHeight: 0,
      width: "100%",
      minWidth: 0,
      overflowX: "hidden",
    }}
  >
    <Box
      css={{
        paddingTop,
        paddingBottom: theme.spacing[5],
        "& [data-tree-action]": {
          position: "absolute",
          right: theme.spacing[6],
          top: 0,
          left: "auto",
          translate: "none",
          pointerEvents: "none",
        },
        "& [data-selection-state]:is(:hover, :has(:focus-visible)) > [data-tree-action]":
          {
            pointerEvents: "auto",
          },
        "& [data-tree-action] button": {
          backgroundColor: cssVar("--background-floating"),
          backgroundImage: `linear-gradient(${cssVar("--overlay-interaction-hover")}, ${cssVar("--overlay-interaction-hover")})`,
          borderRadius: theme.borderRadius[3],
        },
        '& [data-selection-state="selected"] [data-tree-action] button': {
          backgroundColor: selectedItemBackground,
        },
      }}
    >
      <TreeRoot>
        {rows.map((row, index) => {
          if (row.type !== "node") {
            const direction = row.type;
            return (
              <Box
                key={row.id}
                css={{
                  paddingLeft: `calc(28px + ${row.level} * 16px)`,
                  paddingBlock: theme.spacing[2],
                }}
              >
                <Button
                  color="ghost"
                  onPointerDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    onPaginate(row.parentId, direction);
                  }}
                >
                  Show more
                </Button>
              </Box>
            );
          }

          return (
            <TreeNode
              key={row.id}
              level={row.level + 1}
              tabbable={index === 0}
              isSelected={row.id === selectedNodeId}
              isExpanded={row.isExpanded}
              actionCount={0}
              action={
                <Tooltip content="Insert" openOnFocus>
                  <SmallIconButton
                    aria-label="Insert"
                    tabIndex={-1}
                    icon={<ArrowRightIcon />}
                    onPointerDown={(event) => {
                      // Keep focus and text selection in the expression editor.
                      event.preventDefault();
                    }}
                    onClick={() => {
                      onInsertPath(row.expressionPath);
                    }}
                  />
                </Tooltip>
              }
              onExpand={(expanded) => {
                onExpand(row.id, expanded);
              }}
              nodeProps={{
                onPointerDown: keepEditorFocusOnRowClick
                  ? (event) => {
                      // Keep focus and text selection in the expression editor.
                      event.preventDefault();
                    }
                  : undefined,
              }}
              buttonProps={{
                style: {
                  // TreeNode renders at level + 1 so the 24px expander (left: 4px + level * 16px)
                  // stays inside the row while the row highlight aligns flush with the divider.
                  paddingLeft: `calc(28px + ${row.level} * 16px)`,
                },
                onClick: () => {
                  onSelectRow(row);
                },
                onPointerDown: keepEditorFocusOnRowClick
                  ? (event) => {
                      // Keep focus and text selection in the expression editor.
                      event.preventDefault();
                    }
                  : undefined,
              }}
            >
              {row.label !== undefined && (
                <TreeNodeLabel>{row.label}</TreeNodeLabel>
              )}
              {showValues && (
                <Tooltip
                  variant="wrapped"
                  content={row.fullStringValue}
                  css={{ overflowWrap: "anywhere" }}
                >
                  <Text
                    variant="mono"
                    color="subtle"
                    truncate
                    css={
                      row.label === undefined
                        ? {
                            minWidth: 0,
                            flexGrow: 1,
                          }
                        : {
                            marginLeft: theme.spacing[3],
                            maxWidth: "45%",
                            flexShrink: 0,
                          }
                    }
                  >
                    {row.valueSummary}
                  </Text>
                </Tooltip>
              )}
            </TreeNode>
          );
        })}
      </TreeRoot>
    </Box>
  </ScrollAreaNative>
);

export const BindingVariablesTree = ({
  entries,
  aliases,
  selectedTarget,
  selectedPathAncestors,
  selectedPathRanges,
  onSelectNode,
  onInsertPath,
}: {
  entries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
  selectedTarget?: { variableId: string; segments: Array<string | number> };
  selectedPathAncestors?: ReadonlyArray<string>;
  selectedPathRanges?: ReadonlyMap<string, BindingTreeRange>;
  onSelectNode: (target: {
    variableId: string;
    segments: Array<string | number>;
  }) => void;
  onInsertPath: (expressionPath: string) => void;
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(selectedPathAncestors ?? [])
  );
  const [visibleRanges, setVisibleRanges] = useState<
    Map<string, BindingTreeRange>
  >(() => new Map(selectedPathRanges));

  useEffect(() => {
    if (selectedPathAncestors === undefined) {
      return;
    }
    if (selectedPathAncestors.length > 0) {
      setExpandedIds((previous) => {
        if (selectedPathAncestors.every((id) => previous.has(id))) {
          return previous;
        }
        return new Set([...previous, ...selectedPathAncestors]);
      });
    }
    setVisibleRanges((previous) =>
      mergeVisibleRanges(
        previous,
        selectedPathAncestors,
        selectedPathRanges ?? new Map()
      )
    );
  }, [selectedPathAncestors, selectedPathRanges]);

  const rows = useMemo(
    () =>
      flattenVariablesTree({
        entries,
        aliases,
        expandedIds,
        visibleRanges,
      }),
    [entries, aliases, expandedIds, visibleRanges]
  );

  const selectedNodeId =
    selectedTarget !== undefined
      ? getNodeId([selectedTarget.variableId, ...selectedTarget.segments])
      : undefined;

  return (
    <BindingTreeView
      rows={rows}
      selectedNodeId={selectedNodeId}
      showValues={false}
      paddingTop={theme.spacing[1]}
      keepEditorFocusOnRowClick={false}
      onSelectRow={(row) => {
        const [variableId, ...segments] = JSON.parse(row.id) as [
          string,
          ...(string | number)[],
        ];
        onSelectNode({ variableId, segments });
      }}
      onInsertPath={onInsertPath}
      onExpand={(id, expanded) => {
        setExpandedIds((previous) => {
          const next = new Set(previous);
          if (expanded) {
            next.add(id);
          } else {
            next.delete(id);
          }
          return next;
        });
      }}
      onPaginate={(parentId, direction) => {
        setVisibleRanges((previous) =>
          stepVisibleRange(previous, parentId, direction)
        );
      }}
    />
  );
};

export const BindingDataTree = ({
  variableId,
  variableName,
  baseSegments = [],
  aliases,
  value,
  expression,
  hasVariables,
  isLoading = false,
  onSelectNode,
  onSelectPath,
}: {
  variableId?: string;
  variableName?: string;
  baseSegments?: ReadonlyArray<string | number>;
  aliases?: ReadonlyMap<string, string>;
  value: unknown;
  expression?: string;
  hasVariables: boolean;
  isLoading?: boolean;
  onSelectNode?: (segments: Array<string | number>) => void;
  onSelectPath: (expressionPath: string) => void;
}) => {
  const baseKey = useMemo(() => JSON.stringify(baseSegments), [baseSegments]);
  const selectedBinding = useMemo(
    () =>
      resolveSelectedBindingPath({
        expression,
        variableId,
        aliases,
        value,
      }),
    [expression, variableId, aliases, value]
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set([ROOT_NODE_ID, ...(selectedBinding?.ancestorIds ?? [])])
  );
  const [visibleRanges, setVisibleRanges] = useState<
    Map<string, BindingTreeRange>
  >(() => new Map(selectedBinding?.visibleRanges));

  // Reset tree expansion and pagination when switching to a different preview node.
  useEffect(() => {
    setExpandedIds(
      new Set([ROOT_NODE_ID, ...(selectedBinding?.ancestorIds ?? [])])
    );
    setVisibleRanges(new Map(selectedBinding?.visibleRanges));
    // Intentionally reset only on target switch, not on every expression edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variableId, baseKey]);

  // Expand ancestors and update pagination windows whenever the bound path changes.
  useEffect(() => {
    if (selectedBinding === undefined) {
      return;
    }
    if (selectedBinding.ancestorIds.length > 0) {
      setExpandedIds((previous) => {
        if (selectedBinding.ancestorIds.every((id) => previous.has(id))) {
          return previous;
        }
        return new Set([...previous, ...selectedBinding.ancestorIds]);
      });
    }
    setVisibleRanges((previous) =>
      mergeVisibleRanges(
        previous,
        selectedBinding.ancestorIds,
        selectedBinding.visibleRanges
      )
    );
  }, [selectedBinding]);

  const rows = useMemo(() => {
    if (variableName === undefined || isExpandableObject(value) === false) {
      return [];
    }
    return flattenBindingTree({
      variableName,
      baseSegments,
      value,
      expandedIds,
      visibleRanges,
      isLoading,
    });
  }, [
    variableName,
    baseSegments,
    value,
    expandedIds,
    visibleRanges,
    isLoading,
  ]);

  if (hasVariables === false || variableName === undefined) {
    return <EmptyState message="No variables available" />;
  }

  if (value === undefined) {
    return (
      <EmptyState message={isLoading ? "Loading..." : "No value available"} />
    );
  }

  if (isExpandableObject(value) === false) {
    return (
      <ScrollAreaNative
        css={{
          flexGrow: 1,
          minHeight: 0,
        }}
      >
        <Box
          css={{
            paddingInline: theme.panel.paddingInline,
            paddingTop: theme.spacing[3],
            paddingBottom: theme.spacing[5],
          }}
        >
          <Text
            variant="mono"
            userSelect="text"
            css={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
          >
            {typeof value === "string"
              ? JSON.stringify(value)
              : formatValuePreview(value)}
          </Text>
        </Box>
      </ScrollAreaNative>
    );
  }

  if (hasAnyChild(value) === false) {
    return <EmptyState message={formatTreeValueSummary(value)} />;
  }

  return (
    <BindingTreeView
      rows={rows}
      selectedNodeId={selectedBinding?.nodeId}
      showValues={true}
      onSelectRow={(row) => {
        const segments = JSON.parse(row.id) as Array<string | number>;
        onSelectNode?.(segments);
      }}
      onInsertPath={onSelectPath}
      onExpand={(id, expanded) => {
        setExpandedIds((previous) => {
          const next = new Set(previous);
          if (expanded) {
            next.add(id);
          } else {
            next.delete(id);
          }
          return next;
        });
      }}
      onPaginate={(parentId, direction) => {
        setVisibleRanges((previous) =>
          stepVisibleRange(previous, parentId, direction)
        );
      }}
    />
  );
};
