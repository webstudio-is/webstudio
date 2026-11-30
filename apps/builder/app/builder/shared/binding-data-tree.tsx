import { useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  Flex,
  ScrollAreaNative,
  Text,
  TreeNode,
  TreeNodeLabel,
  TreeRoot,
  theme,
} from "@webstudio-is/design-system";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { formatValuePreview } from "./expression-editor";

const IDENTIFIER_PATTERN = /^[\p{ID_Start}$_][\p{ID_Continue}$_]*$/u;
const MAX_STRING_PREVIEW_LENGTH = 60;
const MAX_TREE_DEPTH = 50;
const CHILDREN_PAGE_SIZE = 100;
const ROOT_NODE_ID = "[]";

export type BindingTreeRow =
  | {
      type: "node";
      id: string;
      level: number;
      label: string;
      valueSummary: string;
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
    const visibleChildren = value.slice(0, limit).map((item, index) => ({
      segment: index,
      label: `[${index}]`,
      value: item,
    }));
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
      rows.push({
        type: "node",
        id,
        level: current.level === 0 ? 0 : current.level - 1,
        label: current.label,
        valueSummary: formatTreeValueSummary(current.value),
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
  value,
  hasVariables,
  isLoading = false,
  onSelectPath,
}: {
  variableId?: string;
  variableName?: string;
  value: unknown;
  hasVariables: boolean;
  isLoading?: boolean;
  onSelectPath: (expressionPath: string) => void;
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set([ROOT_NODE_ID])
  );
  const [visibleLimits, setVisibleLimits] = useState<Map<string, number>>(
    () => new Map()
  );

  // Reset tree expansion and pagination when switching to a different variable.
  useEffect(() => {
    setExpandedIds(new Set([ROOT_NODE_ID]));
    setVisibleLimits(new Map());
  }, [variableId]);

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
    <ScrollAreaNative css={{ flexGrow: 1, minHeight: 0 }}>
      <Box
        css={{
          paddingTop: theme.spacing[3],
          paddingBottom: theme.spacing[5],
          paddingLeft: theme.spacing[7],
          paddingRight: theme.spacing[3],
        }}
      >
        <TreeRoot>
          {rows.map((row) => {
            if (row.type === "show-more") {
              return (
                <Box
                  key={row.id}
                  css={{
                    paddingLeft: `calc(8px + ${row.level} * 16px)`,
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
                level={row.level}
                isSelected={false}
                isExpanded={row.isExpanded}
                action={null}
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
                    // Shift past the 24px expander (which extends to level * 16px + 12px).
                    paddingLeft: `calc(12px + ${row.level} * 16px)`,
                  },
                  onClick: () => {
                    onSelectPath(row.expressionPath);
                  },
                  onPointerDown: (event) => {
                    // Keep focus and text selection in the expression editor.
                    event.preventDefault();
                  },
                }}
              >
                <TreeNodeLabel>{row.label}</TreeNodeLabel>
                <Text
                  variant="mono"
                  color="subtle"
                  truncate
                  css={{
                    marginLeft: theme.spacing[3],
                    maxWidth: "45%",
                    flexShrink: 0,
                  }}
                >
                  {row.valueSummary}
                </Text>
              </TreeNode>
            );
          })}
        </TreeRoot>
      </Box>
    </ScrollAreaNative>
  );
};
