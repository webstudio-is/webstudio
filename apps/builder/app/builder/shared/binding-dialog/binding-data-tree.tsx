import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownIcon, CopyIcon } from "@webstudio-is/icons";
import {
  Box,
  Button,
  Flex,
  Kbd,
  ScrollAreaNative,
  SmallIconButton,
  Text,
  Tooltip,
  TreeNode,
  TreeNodeLabel,
  TreeRoot,
  copyTextToClipboard,
  cssVar,
  selectedItemBackground,
  theme,
} from "@webstudio-is/design-system";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";

const IDENTIFIER_PATTERN = /^[\p{ID_Start}$_][\p{ID_Continue}$_]*$/u;
export const MAX_TREE_DEPTH = 50;
export const MAX_EXPAND_ALL_ROWS = 1000;
const CHILDREN_PAGE_SIZE = 100;
const UNREADABLE_VALUE = Symbol("unreadable-value");

export type BindingTreeRange = {
  start: number;
  end: number;
};

export type BindingTreeRow =
  | {
      type: "node";
      id: string;
      variableId: string;
      segments: Array<string | number>;
      level: number;
      label: string;
      expressionPath: string;
      isExpanded: boolean | undefined;
    }
  | {
      type: "show-previous" | "show-more";
      id: string;
      parentId: string;
      level: number;
    };

const readPropertyValue = (
  target: object,
  segment: string | number
): unknown => {
  try {
    return (target as Record<string | number, unknown>)[segment];
  } catch {
    return UNREADABLE_VALUE;
  }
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
      const itemValue =
        index in value ? readPropertyValue(value, index) : undefined;
      visibleChildren.push({
        segment: index,
        label: `[${index}]`,
        value: itemValue === UNREADABLE_VALUE ? undefined : itemValue,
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
    const propValue = readPropertyValue(value, key);
    visibleChildren.push({
      segment: key,
      label: key,
      value: propValue === UNREADABLE_VALUE ? undefined : propValue,
    });
    index += 1;
  }
  return {
    visibleChildren,
    hasPrevious: start > 0 && index > 0,
    hasMore,
  };
};

export const formatBindingNodeId = (
  segments: ReadonlyArray<string | number>,
  variableId?: string
): string =>
  variableId === undefined
    ? JSON.stringify(segments)
    : JSON.stringify([variableId, ...segments]);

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
    const next = readPropertyValue(current, segment);
    if (next === UNREADABLE_VALUE) {
      return undefined;
    }
    current = next;
  }
  return current;
};

export const isMatchingVariableRoot = ({
  rootId,
  variableId,
  aliases,
}: {
  rootId: string;
  variableId: string;
  aliases?: ReadonlyMap<string, string>;
}): boolean => {
  const displayAlias = aliases?.get(variableId) ?? variableId;
  const encodedDisplayAlias = encodeDataVariableName(displayAlias);
  return (
    rootId === variableId ||
    rootId === encodedDisplayAlias ||
    (aliases !== undefined &&
      (rootId === displayAlias ||
        (aliases.has(rootId) && aliases.get(rootId) === displayAlias)))
  );
};

/**
 * Walks static path segments against a variable's value into typed segments,
 * node/ancestor IDs (optionally prefixed with `idPrefix`), and pagination windows.
 */
export const resolveBindingSegments = ({
  value,
  rawSegments,
  idPrefix,
}: {
  value: unknown;
  rawSegments: ReadonlyArray<string | number>;
  idPrefix?: string;
}):
  | {
      segments: Array<string | number>;
      nodeId: string;
      ancestorIds: string[];
      visibleRanges: Map<string, BindingTreeRange>;
    }
  | undefined => {
  let current = value;
  const segments: Array<string | number> = [];
  const ancestorIds: string[] = [formatBindingNodeId([], idPrefix)];
  const visibleRanges = new Map<string, BindingTreeRange>();

  for (const rawSegment of rawSegments) {
    if (
      current === null ||
      typeof current !== "object" ||
      segments.length >= MAX_TREE_DEPTH
    ) {
      return undefined;
    }
    const parentId = formatBindingNodeId(segments, idPrefix);
    let childIndex: number;
    if (Array.isArray(current)) {
      const index =
        typeof rawSegment === "number" ? rawSegment : Number(rawSegment);
      if (
        Number.isInteger(index) === false ||
        index < 0 ||
        String(index) !== String(rawSegment) ||
        index >= current.length
      ) {
        return undefined;
      }
      const next = readPropertyValue(current, index);
      if (next === UNREADABLE_VALUE) {
        return undefined;
      }
      childIndex = index;
      segments.push(index);
      current = next;
    } else {
      const key = String(rawSegment);
      if (Object.prototype.hasOwnProperty.call(current, key) === false) {
        return undefined;
      }
      const next = readPropertyValue(current, key);
      if (next === UNREADABLE_VALUE) {
        return undefined;
      }
      childIndex = getObjectChildIndex(current as Record<string, unknown>, key);
      segments.push(key);
      current = next;
    }
    if (childIndex >= CHILDREN_PAGE_SIZE) {
      visibleRanges.set(parentId, getRequiredVisibleRange(childIndex));
    }
    ancestorIds.push(formatBindingNodeId(segments, idPrefix));
  }

  return {
    segments,
    nodeId: formatBindingNodeId(segments, idPrefix),
    ancestorIds: ancestorIds.slice(0, -1),
    visibleRanges,
  };
};

/**
 * Flattens only expanded branches of variable values so large or deep data stays responsive.
 */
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
}): BindingTreeRow[] => {
  const rows: BindingTreeRow[] = [];

  type StackEntry =
    | {
        kind: "node";
        idPrefix: string;
        variableName: string;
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

  const stack: StackEntry[] = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const [identifier, value] = entries[index];
    const name = aliases.get(identifier) ?? identifier;
    stack.push({
      kind: "node",
      idPrefix: identifier,
      variableName: name,
      segments: [],
      label: name,
      value,
      level: 0,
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

    const id = formatBindingNodeId(current.segments, current.idPrefix);
    const expandable =
      isExpandableObject(current.value) &&
      current.level < MAX_TREE_DEPTH &&
      current.ancestors.has(current.value) === false;
    const hasChildren =
      expandable && isExpandableObject(current.value)
        ? hasAnyChild(current.value)
        : false;
    const isExpanded = hasChildren ? expandedIds.has(id) : undefined;

    rows.push({
      type: "node",
      id,
      variableId: current.idPrefix,
      segments: current.segments,
      level: current.level,
      label: current.label,
      expressionPath: formatExpressionPath(
        current.variableName,
        current.segments
      ),
      isExpanded,
    });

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
          level: current.level + 1,
        });
      }

      for (let index = visibleChildren.length - 1; index >= 0; index -= 1) {
        const child = visibleChildren[index];
        stack.push({
          kind: "node",
          idPrefix: current.idPrefix,
          variableName: current.variableName,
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
          level: current.level + 1,
        });
      }
    }
  }

  return rows;
};

const getRowPaddingLeft = (level: number) => `calc(28px + ${level} * 16px)`;

const BindingTreeView = ({
  rows,
  selectedNodeId,
  onSelectRow,
  onInsertPath,
  onExpand,
  onPaginate,
}: {
  rows: ReadonlyArray<BindingTreeRow>;
  selectedNodeId?: string;
  onSelectRow: (row: Extract<BindingTreeRow, { type: "node" }>) => void;
  onInsertPath: (expressionPath: string) => void;
  onExpand: (id: string, expanded: boolean, all: boolean) => void;
  onPaginate: (
    parentId: string,
    direction: "show-previous" | "show-more"
  ) => void;
}) => (
  <ScrollAreaNative
    css={{
      flexGrow: 1,
      minHeight: 0,
      minWidth: 0,
      overflowX: "hidden",
    }}
  >
    <Box
      css={{
        paddingBottom: theme.spacing[5],
        "& [data-tree-action]": {
          position: "absolute",
          right: theme.spacing[6],
          top: 0,
          left: "auto",
          translate: "none",
          pointerEvents: "none",
          padding: theme.spacing[2],
          boxSizing: "border-box",
        },
        "& [data-tree-action], & [data-tree-action] button": {
          backgroundColor: cssVar("--background-floating"),
          backgroundImage: `linear-gradient(${cssVar(
            "--overlay-interaction-hover"
          )}, ${cssVar("--overlay-interaction-hover")})`,
          borderRadius: theme.borderRadius[3],
        },
        "& [data-selection-state]:is(:hover, :has(:focus-visible)) > [data-tree-action]":
          {
            pointerEvents: "auto",
          },
        '& [data-selection-state="selected"] > [data-tree-action], & [data-selection-state="selected"] [data-tree-action] button':
          {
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
                  paddingLeft: getRowPaddingLeft(row.level),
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
                <Flex align="center" gap="1">
                  <CopyToClipboard
                    text={row.expressionPath}
                    openOnFocus
                    copyText={
                      <Flex align="center" gap="1">
                        <Text>Copy path</Text>
                        <Kbd value={["meta", "c"]} color="moreSubtle" />
                      </Flex>
                    }
                  >
                    <SmallIconButton
                      aria-label="Copy path"
                      tabIndex={-1}
                      icon={<CopyIcon />}
                      onPointerDown={(event) => {
                        // Keep focus and text selection in the expression editor.
                        event.preventDefault();
                      }}
                    />
                  </CopyToClipboard>
                  <Tooltip
                    content={
                      <Flex align="center" gap="1">
                        <Text>Insert</Text>
                        <Kbd value={["meta", "enter"]} color="moreSubtle" />
                      </Flex>
                    }
                    openOnFocus
                  >
                    <SmallIconButton
                      aria-label="Insert"
                      tabIndex={-1}
                      icon={<ArrowDownIcon />}
                      onPointerDown={(event) => {
                        // Keep focus and text selection in the expression editor.
                        event.preventDefault();
                      }}
                      onClick={() => {
                        onInsertPath(row.expressionPath);
                      }}
                    />
                  </Tooltip>
                </Flex>
              }
              onExpand={(expanded, all) => {
                onExpand(row.id, expanded, all);
              }}
              nodeProps={{
                onKeyDown: (event) => {
                  if (event.metaKey || event.ctrlKey) {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                      onInsertPath(row.expressionPath);
                      return;
                    }
                    if (
                      event.key.toLowerCase() === "c" &&
                      event.shiftKey === false &&
                      event.altKey === false &&
                      (window.getSelection()?.toString() ?? "") === ""
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      void copyTextToClipboard(row.expressionPath).catch(
                        () => {}
                      );
                    }
                  }
                },
              }}
              buttonProps={{
                style: {
                  // TreeNode renders at level + 1 so the 24px expander (left: 4px + level * 16px)
                  // stays inside the row while the row highlight aligns flush with the divider.
                  paddingLeft: getRowPaddingLeft(row.level),
                },
                onClick: () => {
                  onSelectRow(row);
                },
              }}
            >
              <TreeNodeLabel>{row.label}</TreeNodeLabel>
            </TreeNode>
          );
        })}
      </TreeRoot>
    </Box>
  </ScrollAreaNative>
);

const parseBindingNodeId = (
  id: string
): [string, ...(string | number)[]] | undefined => {
  try {
    const parsed = JSON.parse(id) as unknown;
    if (Array.isArray(parsed) === false || typeof parsed[0] !== "string") {
      return undefined;
    }
    return parsed as [string, ...(string | number)[]];
  } catch {
    return undefined;
  }
};

const isDescendantNodeId = (
  candidateId: string,
  targetPath: ReadonlyArray<string | number>
): boolean => {
  const parsed = parseBindingNodeId(candidateId);
  if (parsed === undefined || parsed.length < targetPath.length) {
    return false;
  }
  return targetPath.every((segment, index) => parsed[index] === segment);
};

const isSiblingNodeId = (
  candidateId: string,
  targetPath: ReadonlyArray<string | number>
): boolean => {
  const parsed = parseBindingNodeId(candidateId);
  if (parsed === undefined || parsed.length !== targetPath.length) {
    return false;
  }
  const lastIndex = targetPath.length - 1;
  if (parsed[lastIndex] === targetPath[lastIndex]) {
    return false;
  }
  for (let index = 0; index < lastIndex; index += 1) {
    if (parsed[index] !== targetPath[index]) {
      return false;
    }
  }
  return true;
};

const deleteSiblingNodeIds = (
  expandedIds: Set<string>,
  targetPath: ReadonlyArray<string | number>
) => {
  for (const existingId of expandedIds) {
    if (isSiblingNodeId(existingId, targetPath)) {
      expandedIds.delete(existingId);
    }
  }
};

/**
 * Updates expanded node IDs for a single node or, when `all` is true,
 * expands/collapses its visible paginated subtree in a bounded, cycle-safe BFS.
 * Opening a node collapses expanded siblings sharing the same parent.
 */
export const updateExpandedIdsForNode = ({
  previous,
  entries,
  visibleRanges,
  id,
  expanded,
  all,
}: {
  previous: ReadonlySet<string>;
  entries: ReadonlyArray<[string, unknown]>;
  visibleRanges: ReadonlyMap<string, BindingTreeRange>;
  id: string;
  expanded: boolean;
  all: boolean;
}): Set<string> => {
  const parsedPath = parseBindingNodeId(id);

  if (all === false) {
    const next = new Set(previous);
    if (expanded) {
      if (parsedPath !== undefined) {
        deleteSiblingNodeIds(next, parsedPath);
      }
      next.add(id);
    } else {
      next.delete(id);
    }
    return next;
  }

  if (parsedPath === undefined) {
    return new Set(previous);
  }

  if (expanded === false) {
    const next = new Set(previous);
    for (const existingId of previous) {
      if (isDescendantNodeId(existingId, parsedPath)) {
        next.delete(existingId);
      }
    }
    next.delete(id);
    return next;
  }

  const [variableId, ...segments] = parsedPath;
  const rootEntry = entries.find(([key]) => key === variableId);
  if (rootEntry === undefined) {
    return new Set(previous);
  }

  let currentValue = rootEntry[1];
  const initialAncestors = new Set<object>();
  for (const segment of segments) {
    if (isExpandableObject(currentValue) === false) {
      return new Set(previous);
    }
    if (initialAncestors.has(currentValue)) {
      return new Set(previous);
    }
    initialAncestors.add(currentValue);
    const nextValue = readPropertyValue(currentValue, segment);
    if (nextValue === UNREADABLE_VALUE) {
      return new Set(previous);
    }
    currentValue = nextValue;
  }

  if (
    isExpandableObject(currentValue) === false ||
    segments.length >= MAX_TREE_DEPTH ||
    initialAncestors.has(currentValue) ||
    hasAnyChild(currentValue) === false
  ) {
    return new Set(previous);
  }

  type ExpandNode = {
    nodeId: string;
    segments: Array<string | number>;
    value: unknown[] | Record<string, unknown>;
    ancestors: Set<object>;
  };

  const isNodeExpandable = (node: ExpandNode) =>
    node.segments.length < MAX_TREE_DEPTH &&
    node.ancestors.has(node.value) === false &&
    hasAnyChild(node.value);

  const getExpandableChildren = (
    node: ExpandNode,
    visibleChildren: ReadonlyArray<{
      segment: string | number;
      value: unknown;
    }>
  ): ExpandNode[] => {
    const nextAncestors = new Set(node.ancestors);
    nextAncestors.add(node.value);
    const children: ExpandNode[] = [];
    for (const child of visibleChildren) {
      if (
        isExpandableObject(child.value) &&
        nextAncestors.has(child.value) === false &&
        hasAnyChild(child.value)
      ) {
        const childSegments = [...node.segments, child.segment];
        if (childSegments.length < MAX_TREE_DEPTH) {
          children.push({
            nodeId: formatBindingNodeId(childSegments, variableId),
            segments: childSegments,
            value: child.value,
            ancestors: nextAncestors,
          });
        }
      }
    }
    return children;
  };

  const next = new Set(previous);
  const sliceCache = new Map<string, ReturnType<typeof getVisibleChildSlice>>();
  const getCachedVisibleChildSlice = (node: ExpandNode) => {
    let slice = sliceCache.get(node.nodeId);
    if (slice === undefined) {
      const range = visibleRanges.get(node.nodeId) ?? DEFAULT_VISIBLE_RANGE;
      slice = getVisibleChildSlice(node.value, range);
      sliceCache.set(node.nodeId, slice);
    }
    return slice;
  };

  // Count rows that become visible when `rootNode` is expanded, including any
  // already-expanded descendants in `next`, stopping early once `budget` is exceeded.
  const countRevealedRows = (rootNode: ExpandNode, budget: number): number => {
    let count = 0;
    const stack: ExpandNode[] = [rootNode];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (isNodeExpandable(node) === false) {
        continue;
      }
      const { visibleChildren, hasPrevious, hasMore } =
        getCachedVisibleChildSlice(node);
      count +=
        visibleChildren.length + (hasPrevious ? 1 : 0) + (hasMore ? 1 : 0);
      if (count > budget) {
        return count;
      }
      for (const child of getExpandableChildren(node, visibleChildren)) {
        if (next.has(child.nodeId)) {
          stack.push(child);
        }
      }
    }
    return count;
  };

  const rootNode: ExpandNode = {
    nodeId: id,
    segments: [...segments],
    value: currentValue,
    ancestors: initialAncestors,
  };
  let renderedRows = 1;
  if (next.has(id)) {
    renderedRows += countRevealedRows(
      rootNode,
      MAX_EXPAND_ALL_ROWS - renderedRows
    );
    if (renderedRows > MAX_EXPAND_ALL_ROWS) {
      return new Set(previous);
    }
  } else {
    const remainingBudget = MAX_EXPAND_ALL_ROWS - renderedRows;
    const revealedRows = countRevealedRows(rootNode, remainingBudget);
    if (revealedRows > remainingBudget) {
      return new Set(previous);
    }
    next.add(id);
    renderedRows += revealedRows;
  }

  deleteSiblingNodeIds(next, parsedPath);

  const queue: ExpandNode[] = [rootNode];
  const visited = new Set<string>();
  let head = 0;

  while (head < queue.length && renderedRows < MAX_EXPAND_ALL_ROWS) {
    const current = queue[head++];
    if (visited.has(current.nodeId)) {
      continue;
    }
    visited.add(current.nodeId);

    if (isNodeExpandable(current) === false) {
      continue;
    }

    if (next.has(current.nodeId) === false) {
      const remainingBudget = MAX_EXPAND_ALL_ROWS - renderedRows;
      const revealedRows = countRevealedRows(current, remainingBudget);
      if (revealedRows > remainingBudget) {
        continue;
      }
      next.add(current.nodeId);
      renderedRows += revealedRows;
    }

    const { visibleChildren } = getCachedVisibleChildSlice(current);
    for (const child of getExpandableChildren(current, visibleChildren)) {
      queue.push(child);
    }
  }

  return next;
};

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

  const selectedNodeId =
    selectedTarget !== undefined
      ? formatBindingNodeId(selectedTarget.segments, selectedTarget.variableId)
      : undefined;

  const selectedRevealKey =
    selectedPathAncestors !== undefined
      ? JSON.stringify({
          nodeId: selectedNodeId,
          ancestors: selectedPathAncestors,
          ranges: Array.from(selectedPathRanges ?? []),
        })
      : undefined;
  const previousRevealKeyRef = useRef(selectedRevealKey);

  useEffect(() => {
    if (previousRevealKeyRef.current === selectedRevealKey) {
      return;
    }
    previousRevealKeyRef.current = selectedRevealKey;
    if (selectedPathAncestors === undefined) {
      return;
    }
    if (selectedPathAncestors.length > 0) {
      setExpandedIds((previous) => {
        if (selectedPathAncestors.every((id) => previous.has(id))) {
          return previous;
        }
        const next = new Set(previous);
        for (const ancestorId of selectedPathAncestors) {
          const parsed = parseBindingNodeId(ancestorId);
          if (parsed !== undefined) {
            deleteSiblingNodeIds(next, parsed);
          }
          next.add(ancestorId);
        }
        return next;
      });
    }
    setVisibleRanges((previous) =>
      mergeVisibleRanges(
        previous,
        selectedPathAncestors,
        selectedPathRanges ?? new Map()
      )
    );
  }, [selectedRevealKey, selectedPathAncestors, selectedPathRanges]);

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

  return (
    <BindingTreeView
      rows={rows}
      selectedNodeId={selectedNodeId}
      onSelectRow={(row) => {
        onSelectNode({ variableId: row.variableId, segments: row.segments });
      }}
      onInsertPath={onInsertPath}
      onExpand={(id, expanded, all) => {
        setExpandedIds((previous) =>
          updateExpandedIdsForNode({
            previous,
            entries,
            visibleRanges,
            id,
            expanded,
            all,
          })
        );
      }}
      onPaginate={(parentId, direction) => {
        setVisibleRanges((previous) =>
          stepVisibleRange(previous, parentId, direction)
        );
      }}
    />
  );
};
