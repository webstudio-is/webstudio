import {
  useCallback,
  useEffect,
  useInsertionEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { FocusScope, useFocusManager } from "@react-aria/focus";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { disableNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/disable-native-drag-preview";
import {
  attachInstruction,
  extractInstruction,
  type Instruction,
  type ItemMode,
} from "@atlaskit/pragmatic-drag-and-drop-hitbox/tree-item";
import { autoScrollWindowForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { ChevronDownIcon, ChevronRightIcon } from "@webstudio-is/icons";
import { styled, theme } from "../stitches.config";
import { Box } from "./box";
import { Text } from "./text";
import { TreePositionIndicator } from "./list-position-indicator";
import { cssVar, declareCssVar } from "../css-var";
import { selectedItemBackground } from "./component-state-color";

const treeNodeLevel = declareCssVar("--tree-node-level");
const treeNodeOutline = declareCssVar("--tree-node-outline");
const treeNodeSelectionBackgroundColor = declareCssVar(
  "--tree-node-selection-background-color"
);
const treeNodeBackgroundColor = declareCssVar("--tree-node-background-color");
const treeActionOpacity = declareCssVar("--tree-action-opacity");
const treeActionWidth = declareCssVar("--tree-action-width");
export const treeActionBoundary = declareCssVar("--tree-action-boundary");

type TreeSelectionState = "none" | "selected" | "selected-descendant";

const getTreeSelectionState = ({
  isSelected,
  isSelectedDescendant,
}: {
  isSelected: boolean;
  isSelectedDescendant: boolean;
}): TreeSelectionState => {
  if (isSelected) {
    return "selected";
  }

  if (isSelectedDescendant) {
    return "selected-descendant";
  }

  return "none";
};

const ITEM_PADDING_LEFT = 8;
// extra padding on the right to make sure scrollbar doesn't obscure anything
const ITEM_PADDING_RIGHT = 10;
const BARS_GAP = 16;
const EXPAND_WIDTH = 24;

const moveRestoreButtonByEvent = new WeakMap<Event, HTMLButtonElement>();

const TreeContainer = ({ children }: { children: ReactNode }) => {
  const focusManager = useFocusManager();
  const restoreFocusRef = useRef<{
    button: HTMLElement | null;
    timeout: number;
  }>();
  const containerRef = useRef<HTMLDivElement>(null);
  const cancelFocusRestore = useCallback(() => {
    window.clearTimeout(restoreFocusRef.current?.timeout);
    restoreFocusRef.current = undefined;
  }, []);
  useEffect(() => cancelFocusRestore, [cancelFocusRestore]);
  // A reorder can move memoized rows without rendering them.
  useEffect(() => {
    const request = restoreFocusRef.current;
    if (request === undefined) {
      return;
    }
    const previousButton = request.button;
    const selectedButton =
      previousButton?.getAttribute("aria-selected") === "true" &&
      containerRef.current?.contains(previousButton)
        ? previousButton
        : containerRef.current?.querySelector<HTMLElement>(
            '[data-tree-button][aria-selected="true"]'
          );
    if (!selectedButton) {
      return;
    }
    cancelFocusRestore();
    selectedButton.focus({ preventScroll: true });
  });
  return (
    <Box
      ref={containerRef}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          cancelFocusRestore();
        }
      }}
      onKeyDown={(event) => {
        if (
          event.target instanceof Node === false ||
          event.currentTarget.contains(event.target) === false
        ) {
          return;
        }
        cancelFocusRestore();
        if (event.metaKey || event.ctrlKey) {
          const restoreButton = moveRestoreButtonByEvent.get(event.nativeEvent);
          if (restoreButton !== undefined) {
            moveRestoreButtonByEvent.delete(event.nativeEvent);
            restoreFocusRef.current = {
              button: restoreButton,
              timeout: window.setTimeout(cancelFocusRestore, 1000),
            };
          }
          return;
        }
        if (event.defaultPrevented) {
          return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          focusManager?.focusPrevious({
            accept: (node) => node.hasAttribute("data-tree-button"),
          });
          // prevent scrolling
          event.preventDefault();
        }
        if (event.key === "ArrowDown") {
          focusManager?.focusNext({
            accept: (node) => node.hasAttribute("data-tree-button"),
          });
          // prevent scrolling
          event.preventDefault();
        }
        if (event.key === "ArrowRight") {
          focusManager?.focusNext({
            accept: (node) =>
              node.hasAttribute("data-tree-button") ||
              // try to focus button inside action
              node.closest("[data-tree-action]") !== null,
          });
          // prevent scrolling
          event.preventDefault();
        }
      }}
    >
      {children}
    </Box>
  );
};

export const TreeRoot = ({ children }: { children: ReactNode }) => {
  return (
    <FocusScope>
      <TreeContainer>{children}</TreeContainer>
    </FocusScope>
  );
};

const NodeContainer = styled("div", {
  position: "relative",
  height: theme.sizes.controlHeight,
  [treeNodeSelectionBackgroundColor]: "transparent",
  [treeNodeBackgroundColor]: cssVar(treeNodeSelectionBackgroundColor),
  background: cssVar(treeNodeBackgroundColor),
  "&:hover, &:has(:focus-visible), &:has([aria-current=true])": {
    [treeNodeBackgroundColor]: `linear-gradient(${cssVar(
      "--overlay-interaction-hover"
    )}, ${cssVar("--overlay-interaction-hover")}), ${cssVar(
      treeNodeSelectionBackgroundColor
    )}`,
    [treeActionOpacity]: 1,
  },
  '&[data-selection-state="selected-descendant"]': {
    [treeNodeSelectionBackgroundColor]: `color-mix(in oklab, ${selectedItemBackground} 50%, ${cssVar(
      "--background-primary"
    )})`,
  },
  '&[data-selection-state="selected"]': {
    [treeNodeSelectionBackgroundColor]: selectedItemBackground,
  },
});

const NodeButton = styled("button", {
  all: "unset",
  boxSizing: "border-box",
  display: "flex",
  alignItems: "center",
  userSelect: "none",
  width: "100%",
  height: "inherit",
  minWidth: 0,
  paddingLeft: `calc(${ITEM_PADDING_LEFT}px + ${cssVar(treeNodeLevel)} * 16px)`,
  paddingRight: `calc(${ITEM_PADDING_RIGHT}px + ${cssVar(
    treeActionWidth,
    "0px"
  )})`,
  flexBasis: 0,
  flexGrow: 1,
  position: "relative",
});

const ExpandButton = styled("button", {
  all: "unset",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  position: "absolute",
  top: 0,
  left: `calc(${cssVar(treeNodeLevel)} * ${BARS_GAP}px - ${
    EXPAND_WIDTH / 2
  }px)`,
  width: EXPAND_WIDTH,
  height: "inherit",
});

const ActionContainer = styled("div", {
  // use opacity to hide action instead of visibility
  // to prevent focus loss while navigating with keyboard
  opacity: cssVar(treeActionOpacity, "0"),
  position: "sticky",
  translate: `-100% -100%`,
  left: `calc(${cssVar(treeActionBoundary)} - ${ITEM_PADDING_RIGHT}px)`,
  height: "inherit",
  display: "inline-flex",
  justifyContent: "center",
  alignItems: "center",
  background: "transparent",
});

const DropIndicator = ({
  instruction,
}: {
  instruction: undefined | Instruction;
}) => {
  if (instruction?.type === "reorder-above") {
    const indent = instruction.currentLevel * instruction.indentPerLevel;
    return (
      <TreePositionIndicator
        x={indent}
        y="0"
        length={`calc(100% - ${indent}px)`}
      />
    );
  }
  if (instruction?.type === "reorder-below") {
    const indent = instruction.currentLevel * instruction.indentPerLevel;
    return (
      <TreePositionIndicator
        x={indent}
        y="100%"
        length={`calc(100% - ${indent}px)`}
      />
    );
  }
  if (instruction?.type === "reparent") {
    const indent = instruction.desiredLevel * instruction.indentPerLevel;
    return (
      <TreePositionIndicator
        x={indent}
        y="100%"
        length={`calc(100% - ${indent}px)`}
      />
    );
  }
};

export type TreeDropTarget = {
  parentLevel: number;
  beforeLevel?: number;
  afterLevel?: number;
};

export const getTreeDropTarget = (
  instruction: null | Instruction
): undefined | TreeDropTarget => {
  if (instruction?.type === "make-child") {
    const afterLevel = instruction.currentLevel + 1;
    return { parentLevel: afterLevel - 1, afterLevel };
  }
  if (instruction?.type === "reorder-below") {
    const afterLevel = instruction.currentLevel;
    return { parentLevel: afterLevel - 1, afterLevel };
  }
  if (instruction?.type === "reorder-above") {
    const beforeLevel = instruction.currentLevel;
    return { parentLevel: beforeLevel - 1, beforeLevel };
  }
  if (instruction?.type === "reparent") {
    const afterLevel = instruction.desiredLevel;
    return { parentLevel: afterLevel - 1, afterLevel };
  }
};

const getInstruction = (
  treeDropTarget: undefined | TreeDropTarget
): undefined | Instruction => {
  if (treeDropTarget?.beforeLevel !== undefined) {
    return {
      type: "reorder-above",
      currentLevel: treeDropTarget.beforeLevel,
      indentPerLevel: BARS_GAP,
    };
  }
  if (treeDropTarget?.afterLevel !== undefined) {
    return {
      type: "reorder-below",
      currentLevel: treeDropTarget.afterLevel,
      indentPerLevel: BARS_GAP,
    };
  }
};

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
const useCallbackRef = <Fn extends Function>(fn: Fn) => {
  const ref = useRef(fn);
  useInsertionEffect(() => {
    ref.current = fn;
  });
  return ref;
};

export const TreeSortableItem = <Data,>({
  level,
  isExpanded,
  isLastChild,
  data,
  canDrag,
  dropTarget,
  onDropTargetChange,
  onDrop,
  onExpand,
  children,
}: {
  level: number;
  isExpanded: undefined | boolean;
  isLastChild: boolean;
  data: Data;
  canDrag: () => boolean;
  dropTarget: undefined | TreeDropTarget;
  onDropTargetChange: (
    dropTarget: undefined | TreeDropTarget,
    draggingData: Data
  ) => void;
  onDrop: (data: Data) => void;
  onExpand: (isExpanded: boolean) => void;
  children: ReactNode;
}) => {
  const elementRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDropOver, setIsDropOver] = useState(false);
  const handleDropTargetChange = useCallbackRef(onDropTargetChange);
  const handleDrop = useCallbackRef(onDrop);
  const handleExpand = useCallbackRef(onExpand);
  const handleCanDrag = useCallbackRef(canDrag);
  const expandTimeout = useRef<undefined | number>(undefined);

  useEffect(() => {
    if (elementRef.current === null) {
      return;
    }
    return combine(
      draggable({
        element: elementRef.current,
        onGenerateDragPreview: ({ nativeSetDragImage }) => {
          disableNativeDragPreview({ nativeSetDragImage });
        },
        getInitialData: () => ({
          itemData: data,
        }),
        canDrag: () => handleCanDrag.current(),
        onDrag: () => {
          setIsDragging(true);
        },
        onDrop: () => {
          setIsDragging(false);
        },
      }),
      dropTargetForElements({
        element: elementRef.current,
        getData: ({ input, element }) => {
          // this will 'attach' the instruction to your `data` object
          let mode: ItemMode = "standard";
          if (isLastChild) {
            mode = "last-in-group";
          }
          if (isExpanded) {
            mode = "expanded";
          }
          return attachInstruction(
            {},
            {
              input,
              element,
              currentLevel: level,
              indentPerLevel: BARS_GAP,
              mode,
            }
          );
        },
        onDrag: (args) => {
          const instruction = extractInstruction(args.self.data);
          const dropTarget = getTreeDropTarget(instruction);
          const draggingData = args.source.data.itemData as Data;
          if (dropTarget) {
            handleDropTargetChange.current(dropTarget, draggingData);
          }
        },
        onDragEnter: () => {
          // timeout in browser use only number as timeout id
          window.clearTimeout(expandTimeout.current);
          expandTimeout.current = window.setTimeout(() => {
            handleExpand.current(true);
          }, 1000);
          setIsDropOver(true);
        },
        onDragLeave: (args) => {
          window.clearTimeout(expandTimeout.current);
          setIsDropOver(false);
          const draggingData = args.source.data.itemData as Data;
          handleDropTargetChange.current(undefined, draggingData);
        },
        onDrop: (args) => {
          const draggingData = args.source.data.itemData as Data;
          window.clearTimeout(expandTimeout.current);
          handleDrop.current(draggingData);
          setIsDropOver(false);
        },
      }),
      autoScrollWindowForElements()
    );
  }, [
    level,
    isExpanded,
    isLastChild,
    data,
    handleCanDrag,
    handleDrop,
    handleDropTargetChange,
    handleExpand,
  ]);

  return (
    <Box
      ref={elementRef}
      data-tree-sortable-item
      data-has-drop-target={dropTarget !== undefined || undefined}
      data-level={level}
      data-is-dragging={isDragging}
      data-is-drop-over={isDropOver}
      css={{
        position: "relative",
        "&[data-is-drop-over=true]": {
          zIndex: 1,
        },
        "&[data-is-dragging=true]": {
          [treeNodeOutline]: "none",
        },
      }}
    >
      {children}
      <DropIndicator instruction={getInstruction(dropTarget)} />
    </Box>
  );
};

export type TreeMoveDirection = "up" | "down" | "out" | "in";

export type TreeMoveShortcut = {
  direction: TreeMoveDirection;
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
  hotkey: "arrowup" | "arrowdown" | "arrowleft" | "arrowright";
};

export const treeMoveShortcuts = [
  { direction: "up", key: "ArrowUp", hotkey: "arrowup" },
  { direction: "down", key: "ArrowDown", hotkey: "arrowdown" },
  { direction: "out", key: "ArrowLeft", hotkey: "arrowleft" },
  { direction: "in", key: "ArrowRight", hotkey: "arrowright" },
] as const satisfies readonly TreeMoveShortcut[];

const moveDirectionByKey: Record<string, TreeMoveDirection | undefined> =
  Object.fromEntries(
    treeMoveShortcuts.map(({ key, direction }) => [key, direction])
  );

export const TreeNode = ({
  level,
  tabbable,
  isSelected,
  isSelectedDescendant = false,
  isHighlighted,
  isExpanded,
  isActionVisible,
  onExpand,
  onMove,
  nodeProps,
  buttonProps,
  action,
  actionCount = 1,
  children,
}: {
  level: number;
  tabbable?: boolean;
  isSelected: boolean;
  isSelectedDescendant?: boolean;
  isHighlighted?: boolean;
  isExpanded?: undefined | boolean;
  isActionVisible?: boolean;
  onExpand?: (expanded: boolean, all: boolean) => void;
  onMove?: (direction: TreeMoveDirection) => void;
  nodeProps?: ComponentPropsWithoutRef<"div">;
  buttonProps: ComponentPropsWithoutRef<"button"> &
    Record<`data-${string}`, string | number | undefined>;
  action: ReactNode;
  actionCount?: number;
  children: ReactNode;
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selectionState = getTreeSelectionState({
    isSelected,
    isSelectedDescendant,
  });
  // scroll the selected button into view when selected from canvas.
  useEffect(() => {
    if (isSelected) {
      buttonRef.current?.scrollIntoView({
        // smooth behavior in both canvas and navigator confuses chrome
        behavior: "auto",
        block: "nearest",
      });
    }
  }, [isSelected]);
  const handleKeydown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.target instanceof Node === false ||
      event.currentTarget.contains(event.target) === false
    ) {
      return;
    }
    nodeProps?.onKeyDown?.(event);

    if (event.defaultPrevented) {
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      if (
        onMove !== undefined &&
        event.target === buttonRef.current &&
        buttonRef.current !== null &&
        event.shiftKey === false &&
        event.altKey === false
      ) {
        const direction = moveDirectionByKey[event.key];
        if (direction !== undefined) {
          event.preventDefault();
          moveRestoreButtonByEvent.set(event.nativeEvent, buttonRef.current);
          onMove(direction);
        }
      }
      return;
    }
    if (event.key === "ArrowLeft" && isExpanded === true) {
      onExpand?.(false, event.altKey);
      // allow to collapse and then navigate to previous node
      event.preventDefault();
    }
    if (event.key === "ArrowRight" && isExpanded === false) {
      onExpand?.(true, event.altKey);
      // allow to expand and then navigate to next node
      event.preventDefault();
    }
    if (
      event.key === " " &&
      (event.target instanceof Element === false ||
        event.target.closest("[data-tree-action]") === null)
    ) {
      onExpand?.(isExpanded === false, event.altKey);
      // prevent scrolling
      event.preventDefault();
    }
  };

  return (
    <NodeContainer
      {...nodeProps}
      data-selection-state={selectionState}
      css={{
        [treeNodeLevel]: level,
        [treeActionWidth]:
          action === null || action === undefined || actionCount === 0
            ? "0px"
            : actionCount > 1
              ? theme.spacing[14]
              : theme.spacing[9],
        ...(isActionVisible && { [treeActionOpacity]: 1 }),
      }}
      onKeyDown={handleKeydown}
    >
      <NodeButton
        {...buttonProps}
        ref={buttonRef}
        tabIndex={tabbable || level === 0 ? undefined : -1}
        aria-selected={isSelected}
        aria-current={isHighlighted}
        data-tree-button
      >
        {children}
      </NodeButton>
      {isExpanded !== undefined && (
        <ExpandButton
          type="button"
          aria-label={isExpanded ? "Collapse" : "Expand"}
          tabIndex={-1}
          onClick={(event) => onExpand?.(isExpanded === false, event.altKey)}
        >
          {isExpanded ? (
            <ChevronDownIcon size="12" />
          ) : (
            <ChevronRightIcon size="12" />
          )}
        </ExpandButton>
      )}
      <ActionContainer
        data-tree-action
        css={actionCount > 1 ? { translate: `-50% -100%` } : undefined}
      >
        {action}
      </ActionContainer>
    </NodeContainer>
  );
};

export const TreeNodeLabel = ({
  children,
  prefix,
  ...props
}: {
  children: ReactNode;
  prefix?: ReactNode;
}) => {
  return (
    <>
      {prefix}
      <Text
        variant="labels"
        truncate
        css={{
          marginLeft: prefix ? theme.spacing[3] : 0,
          flexBasis: 0,
          flexGrow: 1,
        }}
        {...props}
      >
        {children}
      </Text>
    </>
  );
};

export const updateTreeExpandedIds = <Node,>({
  expandedIds,
  node,
  getId,
  getChildren,
  isDescendantId,
  expanded,
  all,
  maxNodes = 1000,
}: {
  expandedIds: ReadonlySet<string>;
  node: Node;
  getId: (node: Node) => string;
  getChildren: (node: Node) => Iterable<Node>;
  isDescendantId?: (candidateId: string, rootId: string) => boolean;
  expanded: boolean;
  all: boolean;
  maxNodes?: number;
}): Set<string> => {
  const next = new Set(expandedIds);
  const rootId = getId(node);

  if (all === false) {
    if (expanded) {
      next.add(rootId);
    } else {
      next.delete(rootId);
    }
    return next;
  }

  if (expanded === false) {
    if (isDescendantId !== undefined) {
      for (const existingId of expandedIds) {
        if (isDescendantId(existingId, rootId)) {
          next.delete(existingId);
        }
      }
      next.delete(rootId);
      return next;
    }
    const queue: Node[] = [node];
    const visited = new Set<string>();
    let head = 0;
    while (head < queue.length && visited.size < maxNodes) {
      const current = queue[head++];
      const currentId = getId(current);
      if (visited.has(currentId)) {
        continue;
      }
      visited.add(currentId);
      next.delete(currentId);
      for (const child of getChildren(current)) {
        queue.push(child);
      }
    }
    return next;
  }

  const queue: Node[] = [node];
  const visited = new Set<string>();
  let head = 0;
  while (head < queue.length && visited.size < maxNodes) {
    const current = queue[head++];
    const currentId = getId(current);
    if (visited.has(currentId)) {
      continue;
    }
    visited.add(currentId);
    next.add(currentId);
    for (const child of getChildren(current)) {
      queue.push(child);
    }
  }
  return next;
};
