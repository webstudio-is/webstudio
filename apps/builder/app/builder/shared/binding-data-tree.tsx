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
      type: "show-more";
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

const getVisibleChildSlice = (
  value: Record<string, unknown> | unknown[],
  limit: number
): {
  visibleChildren: Array<{
    segment: string | number;
    label: string;
    value: unknown;
  }>;
  hasMore: boolean;
} => {
  if (Array.isArray(value)) {
    const end = Math.min(value.length, limit);
    const visibleChildren: Array<{
      segment: number;
      label: string;
      value: unknown;
    }> = [];
    for (let index = 0; index < end; index += 1) {
      visibleChildren.push({
        segment: index,
        label: `[${index}]`,
        value: index in value ? value[index] : undefined,
      });
    }
    return { visibleChildren, hasMore: value.length > limit };
  }
  const visibleChildren: Array<{
    segment: string;
    label: string;
    value: unknown;
  }> = [];
  let hasMore = false;
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key) === false) {
      continue;
    }
    if (visibleChildren.length === limit) {
      hasMore = true;
      break;
    }
    visibleChildren.push({ segment: key, label: key, value: value[key] });
  }
  return { visibleChildren, hasMore };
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

const getRequiredVisibleLimit = (childIndex: number): number =>
  Math.ceil((childIndex + 1) / CHILDREN_PAGE_SIZE) * CHILDREN_PAGE_SIZE;

const mergeVisibleLimits = (
  previous: Map<string, number>,
  required: ReadonlyMap<string, number>
): Map<string, number> => {
  let next: Map<string, number> | undefined;
  for (const [id, requiredLimit] of required) {
    const currentLimit = previous.get(id) ?? CHILDREN_PAGE_SIZE;
    if (currentLimit < requiredLimit) {
      next ??= new Map(previous);
      next.set(id, requiredLimit);
    }
  }
  return next ?? previous;
};

/**
 * Resolves a direct static member expression (e.g. `system.search.tag[0]`)
 * against the active variable's value into its tree node ID, ancestor IDs,
 * and minimum pagination limits needed to reveal each segment.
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
      visibleLimits: Map<string, number>;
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
  const visibleLimits = new Map<string, number>();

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
      visibleLimits.set(parentId, getRequiredVisibleLimit(childIndex));
    }
    ancestorIds.push(getNodeId(segments));
  }

  return {
    nodeId: getNodeId(segments),
    ancestorIds: ancestorIds.slice(0, -1),
    visibleLimits,
  };
};

/**
 * Flattens only expanded branches of a variable's value so large or deep data stays responsive.
 */
export const flattenBindingTree = ({
  variableName,
  value,
  expandedIds,
  visibleLimits,
  isLoading = false,
}: {
  variableName: string;
  value: unknown;
  expandedIds: ReadonlySet<string>;
  visibleLimits?: ReadonlyMap<string, number>;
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
        kind: "show-more";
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
    if (current.kind === "show-more") {
      rows.push({
        type: "show-more",
        id: `${current.parentId}:show-more`,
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
      const limit = visibleLimits?.get(id) ?? CHILDREN_PAGE_SIZE;
      const { visibleChildren, hasMore } = getVisibleChildSlice(
        current.value,
        limit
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
  const [visibleLimits, setVisibleLimits] = useState<Map<string, number>>(
    () => new Map(selectedBinding?.visibleLimits)
  );

  // Reset tree expansion and pagination when switching to a different variable.
  useEffect(() => {
    setExpandedIds(
      new Set([ROOT_NODE_ID, ...(selectedBinding?.ancestorIds ?? [])])
    );
    setVisibleLimits(new Map(selectedBinding?.visibleLimits));
    // Intentionally reset only on variable switch, not on every expression edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variableId]);

  // Expand ancestors and raise pagination limits whenever the bound path changes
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
    if (selectedBinding.visibleLimits.size > 0) {
      setVisibleLimits((previous) =>
        mergeVisibleLimits(previous, selectedBinding.visibleLimits)
      );
    }
  }, [selectedBinding]);

  const rows = useMemo(() => {
    if (variableName === undefined) {
      return [];
    }
    return flattenBindingTree({
      variableName,
      value,
      expandedIds,
      visibleLimits,
      isLoading,
    });
  }, [variableName, value, expandedIds, visibleLimits, isLoading]);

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
        }}
      >
        <TreeRoot>
          {rows.map((row, index) => {
            if (row.type === "show-more") {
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
                      setVisibleLimits((previous) => {
                        const next = new Map(previous);
                        const currentLimit =
                          next.get(row.parentId) ?? CHILDREN_PAGE_SIZE;
                        next.set(
                          row.parentId,
                          currentLimit + CHILDREN_PAGE_SIZE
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
