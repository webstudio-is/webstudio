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

/**
 * Flattens only expanded branches of a variable's value so large or deep data stays responsive.
 */
export const flattenBindingTree = ({
  variableName,
  value,
  expandedIds,
  visibleRanges,
  isLoading = false,
}: {
  variableName: string;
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
        expressionPath: formatExpressionPath(variableName, []),
        isExpanded: undefined,
      },
    ];
  }

  const rows: BindingTreeRow[] = [];

  type StackEntry =
    | {
        kind: "node";
        segments: Array<string | number>;
        label: string;
        value: unknown;
        level: number;
        ancestors: Set<object>;
      }
    | {
        kind: "show-previous" | "show-more";
        parentId: string;
        level: number;
      };

  const stack: StackEntry[] = [
    {
      kind: "node",
      segments: [],
      label: variableName,
      value,
      level: 0,
      ancestors: new Set(),
    },
  ];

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

    const id = getNodeId(current.segments);
    const expandable =
      isExpandableObject(current.value) &&
      current.level < MAX_TREE_DEPTH &&
      current.ancestors.has(current.value) === false;
    const hasChildren =
      expandable && isExpandableObject(current.value)
        ? hasAnyChild(current.value)
        : false;
    const isExpanded = hasChildren ? expandedIds.has(id) : undefined;

    if (current.level > 0 || hasChildren === false) {
      const fullStringValue =
        typeof current.value === "string" &&
        current.value.length > MAX_STRING_PREVIEW_LENGTH
          ? current.value
          : undefined;
      const isPrimitiveRoot =
        current.level === 0 &&
        (current.value === null ||
          (typeof current.value !== "object" &&
            typeof current.value !== "function"));
      rows.push({
        type: "node",
        id,
        level: current.level === 0 ? 0 : current.level - 1,
        ...(isPrimitiveRoot ? {} : { label: current.label }),
        valueSummary: formatTreeValueSummary(current.value),
        ...(fullStringValue !== undefined ? { fullStringValue } : {}),
        expressionPath: formatExpressionPath(variableName, current.segments),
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
          level: current.level,
        });
      }

      for (let index = visibleChildren.length - 1; index >= 0; index -= 1) {
        const child = visibleChildren[index];
        stack.push({
          kind: "node",
          segments: [...current.segments, child.segment],
          label: child.label,
          value: child.value,
          level: current.level + 1,
          ancestors: nextAncestors,
        });
      }

      if (hasPrevious) {
        // Push show-previous last so it renders before all visible children.
        stack.push({
          kind: "show-previous",
          parentId: id,
          level: current.level,
        });
      }
    }
  }

  return rows;
};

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

export const BindingDataTree = ({
  variableId,
  variableName,
  aliases,
  value,
  expression,
  hasVariables,
  isLoading = false,
  onSelectPath,
}: {
  variableId?: string;
  variableName?: string;
  aliases?: ReadonlyMap<string, string>;
  value: unknown;
  expression?: string;
  hasVariables: boolean;
  isLoading?: boolean;
  onSelectPath: (expressionPath: string) => void;
}) => {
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

  // Reset tree expansion and pagination when switching to a different variable.
  useEffect(() => {
    setExpandedIds(
      new Set([ROOT_NODE_ID, ...(selectedBinding?.ancestorIds ?? [])])
    );
    setVisibleRanges(new Map(selectedBinding?.visibleRanges));
    // Intentionally reset only on variable switch, not on every expression edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variableId]);

  // Expand ancestors and update pagination windows whenever the bound path changes
  // (e.g. async value load or editing the expression to another branch under the same variable).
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
    if (variableName === undefined) {
      return [];
    }
    return flattenBindingTree({
      variableName,
      value,
      expandedIds,
      visibleRanges,
      isLoading,
    });
  }, [variableName, value, expandedIds, visibleRanges, isLoading]);

  if (hasVariables === false) {
    return <EmptyState message="No variables available" />;
  }

  if (variableName === undefined) {
    return <EmptyState message="No variables available" />;
  }

  return (
    <ScrollAreaNative
      css={{
        flexGrow: 1,
        minHeight: 0,
      }}
    >
      <Box
        css={{
          paddingTop: theme.spacing[3],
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
              const isPrevious = row.type === "show-previous";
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
                      setVisibleRanges((previous) => {
                        const next = new Map(previous);
                        const current =
                          next.get(row.parentId) ?? DEFAULT_VISIBLE_RANGE;
                        next.set(
                          row.parentId,
                          isPrevious
                            ? {
                                start: Math.max(
                                  0,
                                  current.start - CHILDREN_PAGE_SIZE
                                ),
                                end: current.end,
                              }
                            : {
                                start: current.start,
                                end: current.end + CHILDREN_PAGE_SIZE,
                              }
                        );
                        return next;
                      });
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
                isSelected={row.id === selectedBinding?.nodeId}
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
                        onSelectPath(row.expressionPath);
                      }}
                    />
                  </Tooltip>
                }
                onExpand={(expanded) => {
                  setExpandedIds((previous) => {
                    const next = new Set(previous);
                    if (expanded) {
                      next.add(row.id);
                    } else {
                      next.delete(row.id);
                    }
                    return next;
                  });
                }}
                nodeProps={{
                  onPointerDown: (event) => {
                    // Keep focus and text selection in the expression editor.
                    event.preventDefault();
                  },
                }}
                buttonProps={{
                  style: {
                    // TreeNode renders at level + 1 so the 24px expander (left: 4px + level * 16px)
                    // stays inside the row while the row highlight aligns flush with the divider.
                    paddingLeft: `calc(28px + ${row.level} * 16px)`,
                  },
                  onPointerDown: (event) => {
                    // Keep focus and text selection in the expression editor.
                    event.preventDefault();
                  },
                }}
              >
                {row.label !== undefined && (
                  <TreeNodeLabel>{row.label}</TreeNodeLabel>
                )}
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
              </TreeNode>
            );
          })}
        </TreeRoot>
      </Box>
    </ScrollAreaNative>
  );
};
