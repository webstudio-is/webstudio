import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { css } from "../stitches.config";
import { cssVar } from "../css-var";
import { Box } from "./box";
import { numericScrubControl } from "./primitives/numeric-gesture-control";

const separatorWidth = 1;

const separatorStyle = css({
  zIndex: 1,
  position: "relative",
  width: separatorWidth,
  height: "100%",
  cursor: "col-resize",
  touchAction: "none",
  outline: "none",
  background: cssVar("--border-default"),
  "&::before": {
    position: "absolute",
    content: '""',
    insetBlock: 0,
    left: -2,
    right: -2,
  },
  "&:hover, &:focus-visible": {
    background: cssVar("--border-focus"),
    boxShadow: `-1px 0 ${cssVar("--border-focus")}, 1px 0 ${cssVar(
      "--border-focus"
    )}`,
  },
});

const paneStyle = css({
  isolation: "isolate",
  display: "grid",
  gridTemplateRows: "minmax(0, 1fr)",
  height: "100%",
  minHeight: 0,
  overflow: "hidden",
});

const getPanelSizeBounds = ({
  containerSize,
  minimumStartSize,
  minimumEndSize,
  minimumRatio,
  maximumRatio,
}: {
  containerSize: number;
  minimumStartSize: number;
  minimumEndSize: number;
  minimumRatio: number;
  maximumRatio: number;
}) => {
  const availableSize = Math.max(0, containerSize - separatorWidth);
  const start = Math.max(0, minimumStartSize);
  const end = Math.max(0, minimumEndSize);
  // When both panes cannot fit, shrink their minimums proportionally.
  const scale = Math.min(1, availableSize / Math.max(1, start + end));
  const maximum = Math.min(
    availableSize * maximumRatio,
    Math.max(availableSize * minimumRatio, availableSize - end * scale)
  );
  const minimum = Math.min(
    maximum,
    Math.max(availableSize * minimumRatio, start * scale)
  );
  return { minimum, maximum };
};

const clampPanelSize = ({
  size,
  ...options
}: Parameters<typeof getPanelSizeBounds>[0] & { size: number }) => {
  const { minimum, maximum } = getPanelSizeBounds(options);
  return Math.min(maximum, Math.max(minimum, size));
};

export const SplitView = ({
  start,
  end,
  children,
  separatorLabel,
  defaultSize = { value: 50, unit: "%" },
  onSizeCommit,
  minimumStartSize = 160,
  minimumEndSize = 160,
  minimumRatio = 0.2,
  maximumRatio = 0.8,
}: {
  separatorLabel: string;
  defaultSize?: { value: number; unit: "%" | "px" };
  /** User-resized start pane size, in defaultSize units. */
  onSizeCommit?: (size: number) => void;
  minimumStartSize?: number;
  minimumEndSize?: number;
  minimumRatio?: number;
  maximumRatio?: number;
} & (
  | { start: ReactNode; end?: ReactNode; children?: never }
  // One scrolling surface can align its columns to --split-start-size.
  | { children: ReactNode; start?: never; end?: never }
)) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const separatorRef = useRef<HTMLDivElement>(null);
  const normalizedMinimumRatio = Math.min(1, Math.max(0, minimumRatio));
  const normalizedMaximumRatio = Math.min(
    1,
    Math.max(normalizedMinimumRatio, maximumRatio)
  );
  const sizeUnitRef = useRef(defaultSize.unit);
  const initialSize =
    defaultSize.unit === "%"
      ? Math.min(
          normalizedMaximumRatio * 100,
          Math.max(normalizedMinimumRatio * 100, defaultSize.value)
        )
      : Math.max(0, defaultSize.value);
  const sizeRef = useRef(initialSize);
  const [size, setSize] = useState(initialSize);
  const [containerSize, setContainerSize] = useState(0);
  const shared = children !== undefined;
  const resizable = shared || end !== undefined;

  const clampSize = useCallback(
    (size: number, containerSize: number) =>
      clampPanelSize({
        size,
        containerSize,
        minimumStartSize,
        minimumEndSize,
        minimumRatio: normalizedMinimumRatio,
        maximumRatio: normalizedMaximumRatio,
      }),
    [
      minimumStartSize,
      minimumEndSize,
      normalizedMinimumRatio,
      normalizedMaximumRatio,
    ]
  );
  const getStartSize = useCallback(
    (containerSize: number) => {
      const wanted =
        sizeUnitRef.current === "px"
          ? sizeRef.current
          : (Math.max(0, containerSize - separatorWidth) * sizeRef.current) /
            100;
      return clampSize(wanted, containerSize);
    },
    [clampSize]
  );

  const updateSize = useCallback(
    (size: number, commit = false) => {
      const containerSize =
        containerRef.current?.getBoundingClientRect().width ?? 0;
      if (containerSize === 0) {
        return;
      }
      const nextSize = clampSize(size, containerSize);
      if (nextSize === getStartSize(containerSize)) {
        return;
      }
      sizeRef.current =
        sizeUnitRef.current === "px"
          ? nextSize
          : (nextSize / Math.max(1, containerSize - separatorWidth)) * 100;
      setSize(sizeRef.current);
      if (commit) {
        onSizeCommit?.(sizeRef.current);
      }
    },
    [clampSize, getStartSize, onSizeCommit]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (container === null || resizable === false) {
      return;
    }
    const updateContainerSize = () => {
      setContainerSize(container.getBoundingClientRect().width);
    };
    updateContainerSize();
    const observer = new ResizeObserver(updateContainerSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [resizable]);

  useEffect(() => {
    const separator = separatorRef.current;
    if (separator === null) {
      return;
    }

    let sizeBeforeDrag = sizeRef.current;
    return numericScrubControl(separator, {
      onStart: () => {
        sizeBeforeDrag = sizeRef.current;
      },
      getInitialValue: () => {
        const width = containerRef.current?.getBoundingClientRect().width ?? 0;
        return getStartSize(width);
      },
      getValue: (state, movement) => state.value + movement,
      onValueInput: (event) => updateSize(event.value),
      onValueChange: () => {
        if (sizeRef.current !== sizeBeforeDrag) {
          onSizeCommit?.(sizeRef.current);
        }
      },
    });
  }, [getStartSize, onSizeCommit, resizable, updateSize]);

  if (!resizable) {
    return <Box className={paneStyle()}>{start}</Box>;
  }

  const renderedStartSize =
    containerSize === 0 ? undefined : getStartSize(containerSize);
  const renderedPercentage =
    renderedStartSize === undefined
      ? size
      : (renderedStartSize / Math.max(1, containerSize - separatorWidth)) * 100;
  const renderedBounds =
    containerSize === 0
      ? undefined
      : getPanelSizeBounds({
          containerSize,
          minimumStartSize,
          minimumEndSize,
          minimumRatio: normalizedMinimumRatio,
          maximumRatio: normalizedMaximumRatio,
        });
  const toRenderedValue = (value: number) =>
    sizeUnitRef.current === "px"
      ? value
      : (value / Math.max(1, containerSize - separatorWidth)) * 100;

  return (
    <Box
      ref={containerRef}
      css={{
        isolation: "isolate",
        display: "grid",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
      }}
      style={{
        ...(shared && {
          "--split-start-size":
            renderedStartSize === undefined
              ? `${size}${sizeUnitRef.current}`
              : `${renderedStartSize}px`,
        }),
        gridTemplateColumns:
          renderedStartSize !== undefined
            ? `minmax(0, ${renderedStartSize}px) ${separatorWidth}px minmax(0, 1fr)`
            : sizeUnitRef.current === "px"
              ? `minmax(0, ${size}px) ${separatorWidth}px minmax(0, 1fr)`
              : `minmax(0, ${size / 100}fr) ${separatorWidth}px minmax(0, ${
                  1 - size / 100
                }fr)`,
      }}
    >
      {shared ? (
        <Box
          css={{
            gridArea: "1 / 1 / 2 / -1",
            isolation: "isolate",
            minHeight: 0,
            display: "grid",
          }}
        >
          {children}
        </Box>
      ) : (
        <Box className={paneStyle()}>{start}</Box>
      )}
      <div
        ref={separatorRef}
        className={separatorStyle({
          css: shared
            ? {
                gridArea: "1 / 2",
                "&:not(:hover):not(:focus-visible):not(:active)": {
                  background: "transparent",
                },
              }
            : undefined,
        })}
        role="separator"
        aria-label={separatorLabel}
        aria-orientation="vertical"
        aria-valuemin={
          renderedBounds === undefined
            ? sizeUnitRef.current === "px"
              ? minimumStartSize
              : Math.round(normalizedMinimumRatio * 100)
            : Math.round(toRenderedValue(renderedBounds.minimum))
        }
        aria-valuemax={
          renderedBounds === undefined
            ? sizeUnitRef.current === "px"
              ? undefined
              : Math.round(normalizedMaximumRatio * 100)
            : Math.round(toRenderedValue(renderedBounds.maximum))
        }
        aria-valuenow={Math.round(
          sizeUnitRef.current === "px"
            ? (renderedStartSize ?? size)
            : renderedPercentage
        )}
        tabIndex={0}
        onKeyDown={(event) => {
          const width =
            containerRef.current?.getBoundingClientRect().width ?? 0;
          const step = (width - separatorWidth) * 0.05;
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            updateSize(getStartSize(width) - step, true);
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
            updateSize(getStartSize(width) + step, true);
          }
        }}
      />
      {!shared && <Box className={paneStyle()}>{end}</Box>}
    </Box>
  );
};
