import {
  type ReactNode,
  type ComponentProps,
  useState,
  useRef,
  useLayoutEffect,
} from "react";
import { theme } from "../stitches.config";
import {
  Dialog,
  DialogTitleActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogMaximize,
} from "./dialog";

const getVerticalBounds = () => {
  const boundary = document.querySelector<HTMLElement>(
    "[data-dialog-boundary]"
  );
  const rect = boundary?.getBoundingClientRect();
  const top = rect && rect.height > 0 ? rect.top : 0;
  const bottom = rect && rect.height > 0 ? rect.bottom : window.innerHeight;
  return { top, bottom };
};

type OffsetOptions =
  | number
  | { mainAxis?: number; crossAxis?: number; alignmentAxis?: number | null };

const computeFloatingPosition = (
  trigger: HTMLElement,
  floating: HTMLElement,
  container: HTMLElement,
  placement: "left-start" | "right-start" | "bottom-within",
  anchor: "container" | "trigger",
  offsetOptions: OffsetOptions
): { x: number; y: number } => {
  const triggerRect = trigger.getBoundingClientRect();
  const floatingRect = floating.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const horizontalAnchorRect =
    anchor === "trigger" ? triggerRect : containerRect;

  const mainAxis =
    typeof offsetOptions === "number"
      ? offsetOptions
      : (offsetOptions.mainAxis ?? 0);
  const crossAxis =
    typeof offsetOptions === "number" ? 0 : (offsetOptions.crossAxis ?? 0);
  const alignmentAxis =
    typeof offsetOptions === "number"
      ? null
      : (offsetOptions.alignmentAxis ?? null);

  let x = 0;
  let y = 0;

  if (placement === "left-start") {
    x = horizontalAnchorRect.left - floatingRect.width + mainAxis;
    // Align panel top with trigger top
    y = triggerRect.top + (alignmentAxis ?? 0);
    // Apply crossAxis offset (moves vertically)
    y += crossAxis;
  } else if (placement === "right-start") {
    x = horizontalAnchorRect.right + mainAxis;
    // Align panel top with trigger top, using trigger's relative position within container
    y = triggerRect.top + (alignmentAxis ?? 0);
    // Apply crossAxis offset (moves vertically)
    y += crossAxis;
  } else if (placement === "bottom-within") {
    // Position below the trigger, centered horizontally within the container
    // Center the panel horizontally within the container
    x =
      containerRect.left +
      (containerRect.width - floatingRect.width) / 2 +
      (alignmentAxis ?? 0);
    // Apply crossAxis offset (moves horizontally)
    x += crossAxis;
    // Y: below the trigger with 5px default offset
    y = triggerRect.bottom + (mainAxis === 0 ? 5 : mainAxis);
  }

  // Keep within viewport/boundary bounds (simple shift)
  const viewportWidth = window.innerWidth;
  const { top: minY, bottom } = getVerticalBounds();

  // Clamp far edge first so the top/left edge stays reachable when the panel
  // is larger than the available space.
  if (x + floatingRect.width > viewportWidth) {
    x = viewportWidth - floatingRect.width;
  }
  if (x < 0) {
    x = 0;
  }

  if (y + floatingRect.height > bottom) {
    y = bottom - floatingRect.height;
  }
  if (y < minY) {
    y = minY;
  }

  return { x, y };
};

const contentFitsAtPosition = (
  contentElement: HTMLElement,
  position: { x: number; y: number }
): boolean => {
  const rect = contentElement.getBoundingClientRect();
  const { top: minY, bottom } = getVerticalBounds();
  const { x, y } = position;
  return (
    y >= minY &&
    y + rect.height <= bottom &&
    x >= 0 &&
    x + rect.width <= window.innerWidth
  );
};

type FloatingPanelProps = {
  title?: ReactNode;
  content: ReactNode;
  children?: ReactNode;
  titleSuffix?: ReactNode;
  maximizable?: boolean;
  resize?: ComponentProps<typeof Dialog>["resize"];
  width?: number;
  height?: number;
  // - bottom-within - below the trigger button, within container bounds
  // - left-start - on the left side of the horizontal anchor, aligned with the top of the trigger button
  // - center - center of the screen
  placement?: "left-start" | "right-start" | "center" | "bottom-within";
  /** Horizontal reference for left/right placement. Vertical placement always follows the trigger. */
  anchor?: "container" | "trigger";
  offset?: OffsetOptions;
  open?: boolean;
  modal?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** When false, the panel won't close when clicking outside it. */
  closeOnInteractOutside?: boolean;
  onInteractOutside?: ComponentProps<typeof DialogContent>["onInteractOutside"];
};

const defaultOffset: OffsetOptions = { mainAxis: 0, crossAxis: 0 };

export const FloatingPanel = ({
  title,
  content,
  children,
  titleSuffix,
  resize,
  maximizable,
  width,
  height,
  placement = "left-start",
  anchor = "container",
  offset: offsetProp = defaultOffset,
  open: openProp,
  modal = false,
  onOpenChange,
  closeOnInteractOutside = true,
  onInteractOutside,
}: FloatingPanelProps) => {
  // Support both controlled and uncontrolled modes
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openProp ?? internalOpen;

  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(
    null
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number }>();
  const currentPositionRef = useRef<{ x: number; y: number }>();
  const containerRef = useRef<HTMLElement | null>(null);

  // Controlled dialogs may reject a close request while validation is pending.
  const handleOpenChange = (isOpen: boolean) => {
    // Update internal state if uncontrolled
    if (openProp === undefined) {
      setInternalOpen(isOpen);
    }
    onOpenChange?.(isOpen);
  };

  // Reset position tracking when panel closes via open prop
  useLayoutEffect(() => {
    if (open === false) {
      currentPositionRef.current = undefined;
      setPosition(undefined);
      containerRef.current = null;
    }
  }, [open]);

  useLayoutEffect(() => {
    const reference = triggerRef.current;
    // Find container when trigger is available and panel is opening
    if (reference && open && !containerRef.current) {
      // Nested panels are portalled outside the original container. Anchor them
      // to the parent dialog instead of leaving them screen-centered.
      const container = reference.closest(
        '[data-floating-panel-container], [role="dialog"]'
      ) as HTMLElement | null;
      containerRef.current = container;
    }

    if (
      reference === null ||
      containerRef.current === null ||
      contentElement === null ||
      // When centering the dialog, we don't need to calculate the position
      placement === "center" ||
      // Don't recalculate position when panel is closed
      open === false
    ) {
      return;
    }

    const updatePosition = () => {
      if (
        reference === null ||
        containerRef.current === null ||
        contentElement === null
      ) {
        return;
      }

      // Set initial position once when panel opens
      if (!currentPositionRef.current) {
        const { x, y } = computeFloatingPosition(
          reference,
          contentElement,
          containerRef.current,
          placement,
          anchor,
          offsetProp
        );
        currentPositionRef.current = { x, y };
        setPosition({ x, y });
        return;
      }

      // Only recalculate if content doesn't fit at current position
      const fits = contentFitsAtPosition(
        contentElement,
        currentPositionRef.current
      );

      if (fits) {
        return;
      }
      const { x, y } = computeFloatingPosition(
        reference,
        contentElement,
        containerRef.current,
        placement,
        anchor,
        offsetProp
      );
      currentPositionRef.current = { x, y };

      // Only update state if position actually changed
      setPosition((current) => {
        if (current && current.x === x && current.y === y) {
          return current;
        }
        return { x, y };
      });
    };

    // Calculate initial position or check if it still fits
    updatePosition();

    // Observe content and boundary size changes and update position
    const resizeObserver = new ResizeObserver(() => {
      updatePosition();
    });

    resizeObserver.observe(contentElement);
    const boundary = document.querySelector<HTMLElement>(
      "[data-dialog-boundary]"
    );
    if (boundary) {
      resizeObserver.observe(boundary);
    }
    window.addEventListener("resize", updatePosition);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updatePosition);
    };
  }, [contentElement, placement, anchor, offsetProp, open]);

  return (
    <Dialog
      draggable
      resize={resize}
      open={open}
      modal={modal}
      onOpenChange={handleOpenChange}
    >
      {children !== undefined && (
        <DialogTrigger asChild ref={triggerRef}>
          {children}
        </DialogTrigger>
      )}
      <DialogContent
        data-floating-panel
        css={{ width: theme.sizes.sidebarWidth, overflow: "auto" }}
        width={width}
        height={height}
        {...position}
        boundaryTolerance={
          placement === "bottom-within" ? { horizontal: Infinity } : undefined
        }
        aria-describedby={undefined}
        ref={setContentElement}
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          const originalTarget = event.detail.originalEvent.target;
          if (
            originalTarget instanceof Element &&
            originalTarget.closest(
              '[data-radix-popper-content-wrapper] [role="listbox"], [role="listbox"]:has([data-radix-select-viewport])'
            ) !== null
          ) {
            event.preventDefault();
            return;
          }
          // When a dialog is centered, we don't want to close it when clicking outside
          // This allows having inline and left positioned dialogs open at the same time as a centered dialog,
          // while not allowing having multiple non-center positioned dialogs open at the same time.
          if (placement === "center" || closeOnInteractOutside === false) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) {
            event.preventDefault();

            return;
          }
        }}
      >
        {content}
        {typeof title === "string" ? (
          <DialogTitle
            maximizable={maximizable}
            suffix={
              <DialogTitleActions>
                {titleSuffix}
                {maximizable && <DialogMaximize />}
                <DialogClose />
              </DialogTitleActions>
            }
          >
            {title}
          </DialogTitle>
        ) : (
          title
        )}
      </DialogContent>
    </Dialog>
  );
};
