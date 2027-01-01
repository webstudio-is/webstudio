import {
  type ReactNode,
  type ComponentProps,
  type Ref,
  forwardRef,
  useRef,
  type DragEventHandler,
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type RefObject,
} from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { css, theme, type CSS } from "../stitches.config";
import { floatingBackground, withFloatingSurface } from "./floating-surface";
import { PanelTitle } from "./panel-title";
import { Flex } from "./flex";
import { useDisableCanvasPointerEvents, useResize } from "../utilities";
import type { CSSProperties } from "@stitches/react";
import { mergeRefs } from "@react-aria/utils";
import { Button } from "./button";
import { XIcon, MaximizeIcon, MinimizeIcon } from "@webstudio-is/icons";
import { Separator } from "./separator";
import { Text } from "./text";
import { cssVar } from "../css-var";

const DIALOG_TITLE_HEIGHT = 40;
const DIALOG_MAXIMIZED_MARGIN = 20;

export const DialogTrigger = Primitive.Trigger;

// An optional accessible description to be announced when the dialog is opened
// https://www.radix-ui.com/docs/primitives/components/dialog#description
export const DialogDescription = Primitive.Description;

const placeholderImage =
  typeof Image !== "undefined" ? new Image(0, 0) : undefined;
// It's important to set the src early, because it has to be loaded by the time drag starts.
if (placeholderImage) {
  placeholderImage.src =
    "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==";
}

const panelStyle = css({
  boxSizing: "border-box",
  boxShadow: theme.shadows.panelSectionDropShadow,
  background: floatingBackground,
  border: `1px solid ${cssVar("--border-default")}`,
  borderRadius: theme.borderRadius[7],
  display: "flex",
  flexDirection: "column",

  "&:focus": {
    // override browser default
    outline: "none",
  },
});

const DialogContext = createContext<{
  isMaximized: boolean;
  setIsMaximized: (isMaximized: boolean) => void;
  resize?: "both" | "none";
  draggable?: boolean;
}>({
  isMaximized: false,
  setIsMaximized: () => {},
  draggable: true,
  resize: "none",
});

export const Dialog = ({
  resize,
  draggable,
  onOpenChange,
  ...props
}: ComponentProps<typeof Primitive.Dialog> & {
  resize?: "both" | "none";
  draggable?: boolean;
}) => {
  const [isMaximized, setIsMaximized] = useState(false);
  return (
    <DialogContext.Provider
      value={{ isMaximized, setIsMaximized, resize, draggable }}
    >
      <Primitive.Dialog
        {...props}
        onOpenChange={(open) => {
          // When dialog closes, there can be state changes in the content that haven't rendered yet.
          // In that case we might close the dialog without saving the form changes.
          // Currently known example is binding popover that opens from variable popover. Second popover gets
          // closed by unmounting if we click outside and first popover doesn't get the changes because it is trying to render
          // the value in a form and serialize the form using FormData.
          // With this we are giving React's render cycle time to render the state before we close the dialog.
          requestAnimationFrame(() => {
            onOpenChange?.(open);
          });
        }}
      />
    </DialogContext.Provider>
  );
};

export const DialogClose = forwardRef(
  (
    { children, ...props }: ComponentProps<typeof Button>,
    ref: Ref<HTMLButtonElement>
  ) => (
    <Primitive.Close asChild>
      {children ?? (
        <Button
          color="ghost"
          prefix={<XIcon />}
          aria-label="Close"
          {...props}
          ref={ref}
        />
      )}
    </Primitive.Close>
  )
);
DialogClose.displayName = "DialogClose";

export const DialogMaximize = forwardRef(
  (props: ComponentProps<typeof Button>, ref: Ref<HTMLButtonElement>) => {
    const { isMaximized, setIsMaximized } = useContext(DialogContext);
    return (
      <Button
        color="ghost"
        prefix={isMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
        aria-label="Expand"
        onClick={() => setIsMaximized(isMaximized ? false : true)}
        {...props}
        ref={ref}
      />
    );
  }
);
DialogMaximize.displayName = "DialogMaximize";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Rect = Point & Size;

type Tolerance = {
  horizontal?: number;
  vertical?: number;
};

// Utility: Calculate inset CSS string from boundary rect
const calculateInset = (
  bounds: Rect,
  windowWidth: number,
  windowHeight: number
): string => {
  return `${bounds.y}px ${windowWidth - bounds.x - bounds.width}px ${windowHeight - bounds.y - bounds.height}px ${bounds.x}px`;
};

// Utility: Calculate centered dialog position
const calculateCenteredPosition = (
  bounds: Rect,
  width?: number,
  height?: number
): { top: number; left: number } => {
  return {
    top: Math.max(bounds.y, bounds.y + bounds.height / 2 - (height ?? 0) / 2),
    left: Math.max(bounds.x, bounds.x + bounds.width / 2 - (width ?? 0) / 2),
  };
};

// Utility: Calculate dialog style based on positioning mode
const calculateDialogStyle = (
  bounds: Rect,
  options: {
    isMaximized: boolean;
    expandFrom?: Size;
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    windowWidth: number;
    windowHeight: number;
  }
): CSSProperties => {
  const {
    isMaximized,
    width,
    height,
    minWidth,
    minHeight,
    windowWidth,
    windowHeight,
  } = options;

  if (isMaximized) {
    // When the user already fills most of the boundary, expand into half
    // of the remaining space and use the rest as the two outer margins.
    const margin = (available: number, current?: number) =>
      Math.min(
        DIALOG_MAXIMIZED_MARGIN,
        current === undefined
          ? available / 2
          : Math.max(0, available - current) / 4
      );
    const horizontalMargin = margin(bounds.width, options.expandFrom?.width);
    const verticalMargin = margin(bounds.height, options.expandFrom?.height);
    const maximizedWidth = bounds.width - horizontalMargin * 2;
    const maximizedHeight = bounds.height - verticalMargin * 2;
    return {
      top: bounds.y + verticalMargin,
      left: bounds.x + horizontalMargin,
      width: maximizedWidth,
      height: maximizedHeight,
      maxWidth: maximizedWidth,
      maxHeight: maximizedHeight,
    };
  }

  // If both width and height are specified, use centered positioning
  if (width && height) {
    const centered = calculateCenteredPosition(bounds, width, height);
    return {
      top: centered.top,
      left: centered.left,
      width,
      height,
      ...(minWidth && { minWidth }),
      ...(minHeight && { minHeight }),
    };
  }

  // Otherwise use inset-based centering with margin: auto
  const style: CSSProperties = {
    inset: calculateInset(bounds, windowWidth, windowHeight),
    margin: "auto",
    maxWidth: bounds.width,
    maxHeight: bounds.height,
  };

  if (width !== undefined) {
    style.width = width;
  }
  if (height !== undefined) {
    style.height = height;
  }
  if (minWidth !== undefined) {
    style.minWidth = minWidth;
  }
  if (minHeight !== undefined) {
    style.minHeight = minHeight;
  }

  return style;
};

// Utility: Apply boundary constraints to dialog position and size
const applyBoundaries = (
  x: number,
  y: number,
  width: number,
  height: number,
  bounds: Rect,
  tolerance?: Tolerance
): Rect => {
  const horizontalTolerance = tolerance?.horizontal ?? 0;
  const verticalTolerance = tolerance?.vertical ?? 0;

  const minX = bounds.x - horizontalTolerance;
  const minY = bounds.y - verticalTolerance;
  const maxWidth = bounds.width + horizontalTolerance * 2;
  const maxHeight = bounds.height + verticalTolerance * 2;

  const constrainedWidth = Math.min(width, maxWidth);
  const constrainedHeight = Math.min(height, maxHeight);

  const maxX = bounds.x + bounds.width + horizontalTolerance - constrainedWidth;
  const maxY = bounds.y + bounds.height + verticalTolerance - constrainedHeight;

  return {
    x: Math.max(minX, Math.min(x, maxX)),
    y: Math.max(minY, Math.min(y, maxY)),
    width: constrainedWidth,
    height: constrainedHeight,
  };
};

const getViewportRect = (): Rect => ({
  x: 0,
  y: 0,
  width: window.innerWidth,
  height: window.innerHeight,
});

const useBoundary = () => {
  const [boundaryRect, setBoundaryRect] = useState(getViewportRect);

  useEffect(() => {
    const boundary = document.querySelector("[data-dialog-boundary]");
    const updateBoundary = () => {
      const rect = boundary?.getBoundingClientRect();
      setBoundaryRect(rect?.width && rect.height ? rect : getViewportRect());
    };
    updateBoundary();
    const observer = new ResizeObserver(updateBoundary);
    if (boundary) {
      observer.observe(boundary);
    }
    window.addEventListener("resize", updateBoundary);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateBoundary);
    };
  }, []);
  return boundaryRect;
};

type UseDraggableProps = {
  // Uncontrolled dimensions for natively resizable dialogs.
  defaultSize?: Size & { margin: number };
  isMaximized: boolean;
  minWidth?: number;
  minHeight?: number;
  boundaryTolerance?: { horizontal?: number; vertical?: number };
} & Partial<Rect>;

const useDraggable = ({
  defaultSize,
  minHeight,
  minWidth,
  isMaximized,
  boundaryTolerance,
  ...props
}: UseDraggableProps) => {
  const [x, setX] = useState(props.x);
  const [y, setY] = useState(props.y);
  const bounds = useBoundary();
  const [restoredSize, setRestoredSize] = useState<Size>();
  const margin = restoredSize ? 0 : (defaultSize?.margin ?? 0);
  const size = restoredSize ?? defaultSize;
  const width = size
    ? Math.min(size.width, Math.max(1, bounds.width - margin * 2))
    : props.width;
  const height = size
    ? Math.min(size.height, Math.max(1, bounds.height - margin * 2))
    : props.height;

  const lastDragDataRef = useRef<
    | undefined
    | {
        point: Point;
        rect: Rect;
      }
  >(undefined);

  const ref = useRef<HTMLDivElement | null>(null);

  const calcStyle = useCallback(() => {
    const style = calculateDialogStyle(bounds, {
      isMaximized,
      expandFrom: restoredSize,
      width,
      height,
      minWidth,
      minHeight,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
    });

    if (isMaximized === false) {
      if (x !== undefined && y !== undefined) {
        const draggedRect = lastDragDataRef.current?.rect;
        // Get actual rendered dimensions if width/height not specified
        const actualWidth =
          width ??
          draggedRect?.width ??
          ref.current?.offsetWidth ??
          bounds.width;
        const actualHeight =
          height ??
          draggedRect?.height ??
          ref.current?.offsetHeight ??
          bounds.height;

        const constrained = applyBoundaries(
          x,
          y,
          actualWidth,
          // After dragging, keep the title reachable without snapping the
          // entire dialog back inside the boundary.
          draggedRect
            ? Math.min(actualHeight, DIALOG_TITLE_HEIGHT)
            : actualHeight,
          bounds,
          draggedRect ? undefined : boundaryTolerance
        );

        style.left = constrained.x;
        style.top = constrained.y;
        if (width !== undefined) {
          style.width = constrained.width;
        }
        if (height !== undefined) {
          style.height = draggedRect ? actualHeight : constrained.height;
        }
        style.right = "auto";
        style.bottom = "auto";
        style.margin = 0;
      } else if (x !== undefined) {
        const actualWidth = width ?? ref.current?.offsetWidth ?? bounds.width;
        const actualHeight =
          height ?? ref.current?.offsetHeight ?? bounds.height;

        const constrained = applyBoundaries(
          x,
          0,
          actualWidth,
          actualHeight,
          bounds,
          boundaryTolerance
        );

        style.left = constrained.x;
        if (width !== undefined) {
          style.width = constrained.width;
        }
        if (height !== undefined) {
          style.height = constrained.height;
        }
        style.right = "auto";
        style.margin = 0;
      } else if (y !== undefined) {
        const actualWidth = width ?? ref.current?.offsetWidth ?? bounds.width;
        const actualHeight =
          height ?? ref.current?.offsetHeight ?? bounds.height;

        const constrained = applyBoundaries(
          0,
          y,
          actualWidth,
          actualHeight,
          bounds,
          boundaryTolerance
        );

        style.top = constrained.y;
        if (width !== undefined) {
          style.width = constrained.width;
        }
        if (height !== undefined) {
          style.height = constrained.height;
        }
        style.bottom = "auto";
        style.margin = 0;
      }
      if (restoredSize || (x === undefined && y === undefined)) {
        // Restoring a native resize can exceed the default viewport margins.
        style.maxWidth = bounds.width;
        style.maxHeight = bounds.height;
      }
    }

    return style;
  }, [
    x,
    y,
    width,
    height,
    restoredSize,
    isMaximized,
    minWidth,
    minHeight,
    bounds,
    boundaryTolerance,
  ]);

  const [style, setStyle] = useState(calcStyle());

  // Capture native corner resizing before the maximized style replaces it.
  const uncontrolled = defaultSize !== undefined;
  useEffect(() => {
    if (isMaximized && uncontrolled && ref.current) {
      const { x, y, width, height } = ref.current.getBoundingClientRect();
      setX(x);
      setY(y);
      setRestoredSize({ width, height });
    }
  }, [isMaximized, uncontrolled]);

  useEffect(() => {
    setStyle(calcStyle());
  }, [calcStyle]);

  useEffect(() => {
    if (lastDragDataRef.current) {
      // Until user draggs, we need component props to define the position, because floating panel needs to adjust it after rendering.
      // We don't want to use the props x/y value after user has dragged manually. At this point position is defined
      // by drag interaction and props can't override it, otherwise position will jump for unpredictable reasons, e.g. when parent decides to update.
      return;
    }
    setX(props.x);
    setY(props.y);
  }, [props.x, props.y]);

  const handleDragStart: DragEventHandler = (event) => {
    event.stopPropagation();
    const target = ref.current;
    if (target === null) {
      return;
    }
    if (placeholderImage) {
      event.dataTransfer.setDragImage(placeholderImage, 0, 0);
    }

    const rect = target.getBoundingClientRect();
    target.style.left = `${rect.x}px`;
    target.style.top = `${rect.y}px`;
    lastDragDataRef.current = {
      point: { x: event.pageX, y: event.pageY },
      rect,
    };
  };

  const handleDrag: DragEventHandler = (event) => {
    event.stopPropagation();
    const target = ref.current;

    if (
      event.pageX <= 0 ||
      event.pageY <= 0 ||
      lastDragDataRef.current === undefined ||
      target === null
    ) {
      return;
    }

    const { rect, point } = lastDragDataRef.current;
    const movementX = point.x - event.pageX;
    const movementY = point.y - event.pageY;
    // Allow dragging anywhere without constraints
    const left = rect.x - movementX;
    const top = rect.y - movementY;
    target.style.left = `${left}px`;
    target.style.top = `${top}px`;
  };

  const handleDragEnd: DragEventHandler = (event) => {
    event.stopPropagation();
    const target = ref.current;
    if (target === null) {
      return;
    }
    const rect = target.getBoundingClientRect();

    const { x: constrainedX, y: constrainedY } = applyBoundaries(
      rect.x,
      rect.y,
      rect.width,
      Math.min(rect.height, DIALOG_TITLE_HEIGHT),
      bounds
    );

    setX(constrainedX);
    setY(constrainedY);

    // Apply the constrained position immediately
    target.style.left = `${constrainedX}px`;
    target.style.top = `${constrainedY}px`;
  };

  return {
    onDragStart: handleDragStart,
    onDrag: handleDrag,
    onDragEnd: handleDragEnd,
    style,
    ref,
  };
};

// This is needed to prevent pointer events on the iframe from interfering with dragging and resizing.
const useSetPointerEvents = (elementRef: RefObject<HTMLElement | null>) => {
  const { enableCanvasPointerEvents, disableCanvasPointerEvents } =
    useDisableCanvasPointerEvents();

  return useCallback(
    (value: string) => {
      return () => {
        value === "none"
          ? disableCanvasPointerEvents()
          : enableCanvasPointerEvents();
        // RAF is needed otherwise dragstart event won't fire because of pointer-events: none
        requestAnimationFrame(() => {
          if (elementRef.current) {
            elementRef.current.style.pointerEvents = value;
          }
        });
      };
    },
    [elementRef, enableCanvasPointerEvents, disableCanvasPointerEvents]
  );
};

const Surface = withFloatingSurface(Primitive.Content, 1);

const ContentContainer = forwardRef(
  (
    {
      children,
      className,
      css,
      defaultSize,
      width,
      height,
      x,
      y,
      minWidth,
      minHeight,
      boundaryTolerance,
      ...props
    }: ComponentProps<typeof Primitive.Content> &
      Partial<UseDraggableProps> & {
        css?: CSS;
      },
    forwardedRef: Ref<HTMLDivElement>
  ) => {
    const { resize, isMaximized } = useContext(DialogContext);
    const { ref, ...draggableProps } = useDraggable({
      defaultSize,
      width,
      height,
      x,
      y,
      minWidth,
      minHeight,
      isMaximized,
      boundaryTolerance,
    });
    const setPointerEvents = useSetPointerEvents(ref);

    const [_, setElement] = useResize({
      onResizeStart: setPointerEvents?.("none"),
      onResizeEnd: setPointerEvents?.("auto"),
    });

    return (
      <Surface
        className={contentStyle({ className, css, resize })}
        onDragStartCapture={setPointerEvents("none")}
        onDragEndCapture={setPointerEvents("auto")}
        {...draggableProps}
        {...props}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          // Radix handles dismissal; keep the same Escape from closing a parent
          // panel, including when the dialog refuses dismissal during a save.
          if (event.key === "Escape") {
            event.stopPropagation();
          }
        }}
        onOpenAutoFocus={(event) => {
          props.onOpenAutoFocus?.(event);
          if (event.defaultPrevented) {
            return;
          }
          // Primary actions include destructive confirmations. Leave Radix's
          // normal focus order in place when no enabled action is available.
          const actions = ref.current?.querySelectorAll<HTMLElement>(
            '[data-button-color="primary"], [data-button-color="destructive"]'
          );
          for (const action of actions ?? []) {
            if (
              action.closest('[role="dialog"]') !== ref.current ||
              action.matches(':disabled, [aria-disabled="true"]') ||
              !action.checkVisibility({ checkVisibilityCSS: true })
            ) {
              continue;
            }
            action.focus();
            if (document.activeElement === action) {
              // Mouse-opened dialogs still need a visible initial focus target.
              action.setAttribute("data-dialog-autofocus", "");
              event.preventDefault();
              return;
            }
          }
        }}
        ref={mergeRefs(forwardedRef, ref, setElement)}
      >
        {children}
      </Surface>
    );
  }
);
ContentContainer.displayName = "ContentContainer";

export const DialogContent = forwardRef(
  (
    props: ComponentProps<typeof ContentContainer>,
    forwardedRef: Ref<HTMLDivElement>
  ) => {
    return (
      <Primitive.Portal>
        <Primitive.Overlay className={overlayStyle()} />
        <ContentContainer {...props} ref={forwardedRef} />
      </Primitive.Portal>
    );
  }
);
DialogContent.displayName = "DialogContent";

const titleSlotStyle = css({
  // We put title at the bottom in DOM to make the close button last in the TAB order
  // But visually we want it to be first
  order: -1,
});

const titleStyle = css({
  display: "flex",
  flexGrow: 1,
  height: "100%",
  alignItems: "center",
  minWidth: 0,
});

export const DialogTitle = ({
  children,
  suffix,
  maximizable = false,
  onDoubleClick,
  ...rest
}: ComponentProps<typeof PanelTitle> & {
  suffix?: ReactNode;
  closeLabel?: string;
  maximizable?: boolean;
}) => {
  const { draggable, isMaximized, setIsMaximized } = useContext(DialogContext);

  return (
    <div
      className={titleSlotStyle()}
      onDoubleClick={(event) => {
        onDoubleClick?.(event);
        if (
          event.defaultPrevented ||
          maximizable === false ||
          (event.target instanceof Element &&
            event.target.closest("button, a, input, textarea, select"))
        ) {
          return;
        }
        setIsMaximized(isMaximized === false);
      }}
    >
      <PanelTitle {...rest} suffix={suffix ?? <DialogClose />}>
        <div draggable={draggable} className={titleStyle()}>
          <Primitive.Title asChild>
            <Text variant="titles" truncate>
              {children}
            </Text>
          </Primitive.Title>
        </div>
      </PanelTitle>
      <Separator />
    </div>
  );
};

export const DialogTitleActions = ({ children }: { children: ReactNode }) => {
  return (
    <Flex gap="1" align="center">
      {children}
    </Flex>
  );
};

export const DialogActions = ({ children }: { children: ReactNode }) => {
  return (
    <Flex
      gap="2"
      css={{
        padding: theme.panel.padding,
        // Making sure the tab order is the last item first.
        flexFlow: "row-reverse",
      }}
    >
      {children}
    </Flex>
  );
};

// Styles specific to dialog
// (as opposed to be common for all floating panels)
const overlayStyle = css({
  backgroundColor: cssVar("--overlay-scrim"),
  position: "fixed",
  inset: 0,
});

const contentStyle = css(panelStyle, {
  position: "fixed",
  width: "min-content",
  height: "min-content",
  minWidth: theme.sizes.sidebarWidth,
  maxWidth: `calc(100vw - ${theme.spacing[15]})`,
  maxHeight: `calc(100vh - ${theme.spacing[15]})`,
  userSelect: "none",

  overflow: "hidden",
  variants: {
    resize: {
      both: {
        resize: "both",
      },
      none: {
        resize: "none",
      },
    },
  },
});

// Export utilities for testing
export const __testing__ = {
  calculateInset,
  calculateCenteredPosition,
  calculateDialogStyle,
  applyBoundaries,
};
