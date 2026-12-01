import { useEffect, useMemo, useState } from "react";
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
  cssVar,
  selectedItemBackground,
  theme,
  updateTreeExpandedIds,
} from "@webstudio-is/design-system";
import { parseStaticMemberPath } from "@webstudio-is/expression";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";
import { formatValuePreview } from "./expression-editor";

const IDENTIFIER_PATTERN = /^[\p{ID_Start}$_][\p{ID_Continue}$_]*$/u;
const MAX_STRING_PREVIEW_LENGTH = 60;
export const MAX_TREE_DEPTH = 50;
export const MAX_EXPAND_ALL_NODES = 1000;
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
  const encodedDisplayAlias = encodeDataVariableName(displayAlias);
  const isMatchingRoot =
    rootId === variableId ||
    rootId === encodedDisplayAlias ||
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

const BindingTreeView = ({
  rows,
  selectedNodeId,
  paddingTop = theme.spacing[0],
  onSelectRow,
  onInsertPath,
  onExpand,
  onPaginate,
}: {
  rows: ReadonlyArray<BindingTreeRow>;
  selectedNodeId?: string;
  paddingTop?: string;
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
          backgroundColor: cssVar("--background-floating"),
          backgroundImage: `linear-gradient(${cssVar("--overlay-interaction-hover")}, ${cssVar("--overlay-interaction-hover")})`,
          borderRadius: theme.borderRadius[3],
        },
        "& [data-selection-state]:is(:hover, :has(:focus-visible)) > [data-tree-action]":
          {
            pointerEvents: "auto",
          },
        '& [data-selection-state="selected"] > [data-tree-action]': {
          backgroundColor: selectedItemBackground,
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
                      void navigator.clipboard.writeText(row.expressionPath);
                    }
                  }
                },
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
              }}
            >
              {row.label !== undefined && (
                <TreeNodeLabel>{row.label}</TreeNodeLabel>
              )}
            </TreeNode>
          );
        })}
      </TreeRoot>
    </Box>
  </ScrollAreaNative>
);

const isDescendantNodeId = (
  candidateId: string,
  targetPath: ReadonlyArray<string | number>
): boolean => {
  try {
    const parsed = JSON.parse(candidateId) as unknown;
    if (Array.isArray(parsed) === false || parsed.length < targetPath.length) {
      return false;
    }
    return targetPath.every((segment, index) => parsed[index] === segment);
  } catch {
    return false;
  }
};

/**
 * Updates expanded node IDs for a single node or, when `all` is true,
 * expands/collapses its visible paginated subtree in a bounded, cycle-safe BFS.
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
  if (all === false) {
    return updateTreeExpandedIds({
      expandedIds: previous,
      node: id,
      getId: (nodeId) => nodeId,
      getChildren: () => [],
      expanded,
      all: false,
    });
  }

  let parsedPath: [string, ...(string | number)[]];
  try {
    const parsed = JSON.parse(id) as unknown;
    if (Array.isArray(parsed) === false || typeof parsed[0] !== "string") {
      return new Set(previous);
    }
    parsedPath = parsed as [string, ...(string | number)[]];
  } catch {
    return new Set(previous);
  }

  const [variableId, ...segments] = parsedPath;
  const rootEntry = entries.find(([key]) => key === variableId);
  if (rootEntry === undefined) {
    return updateTreeExpandedIds({
      expandedIds: previous,
      node: id,
      getId: (nodeId) => nodeId,
      getChildren: () => [],
      isDescendantId:
        expanded === false
          ? (candidateId) => isDescendantNodeId(candidateId, parsedPath)
          : undefined,
      expanded,
      all: true,
    });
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
    currentValue = (currentValue as Record<string | number, unknown>)[segment];
  }

  if (
    expanded &&
    (isExpandableObject(currentValue) === false ||
      segments.length >= MAX_TREE_DEPTH ||
      initialAncestors.has(currentValue) ||
      hasAnyChild(currentValue) === false)
  ) {
    return new Set(previous);
  }

  type ExpandNode = {
    nodeId: string;
    segments: Array<string | number>;
    value: unknown;
    ancestors: Set<object>;
  };

  return updateTreeExpandedIds<ExpandNode>({
    expandedIds: previous,
    node: {
      nodeId: id,
      segments: [...segments],
      value: currentValue,
      ancestors: initialAncestors,
    },
    getId: (node) => node.nodeId,
    isDescendantId:
      expanded === false
        ? (candidateId) => isDescendantNodeId(candidateId, parsedPath)
        : undefined,
    getChildren: (node) => {
      if (
        isExpandableObject(node.value) === false ||
        node.segments.length >= MAX_TREE_DEPTH ||
        node.ancestors.has(node.value) ||
        hasAnyChild(node.value) === false
      ) {
        return [];
      }
      const range = visibleRanges.get(node.nodeId) ?? DEFAULT_VISIBLE_RANGE;
      const { visibleChildren } = getVisibleChildSlice(node.value, range);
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
              nodeId: getNodeId([variableId, ...childSegments]),
              segments: childSegments,
              value: child.value,
              ancestors: nextAncestors,
            });
          }
        }
      }
      return children;
    },
    expanded,
    all: true,
    maxNodes: MAX_EXPAND_ALL_NODES,
  });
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
      paddingTop={theme.spacing[0]}
      onSelectRow={(row) => {
        const [variableId, ...segments] = JSON.parse(row.id) as [
          string,
          ...(string | number)[],
        ];
        onSelectNode({ variableId, segments });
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
