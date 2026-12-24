import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ElementRef,
} from "react";
import { escapeCssSpecifier } from "./css-utils";
import { easings } from "./easings";
import type { Atom } from "nanostores";
import type { Progress } from "./proxy-helpers";

/**
 * step() transitions from 0 to 1 over [k - window, k]. The caller
 * complements this value, so ease follows entry progress.
 */
export const step = (
  ease: (t: number) => number,
  progress: number,
  window: number,
  x: number
): number => {
  // Handle the zero-window case: immediate step at x >= k
  if (window === 0) {
    return x < progress ? 0 : 1;
  }

  // Otherwise, do the normal piecewise
  const t = (x - (progress - window)) / window;
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }
  return 1 - ease(1 - t);
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

type StaggerAnimationProgressProps = {
  $progress: Atom<Progress>;
  getStylesAt: (
    progress: Progress,
    progressPrecision: number
  ) => Record<string, string>;
  children: React.ReactNode;
  progressPrecision?: number;
  onRender?: () => void;
  // Public (user-defined) props
  slidingWindow: number;
  easing: keyof typeof easings;
};

const componentAttributeId = "data-ws-staggering-animation-id";

const componentSelector = (id: string) => `[${componentAttributeId}="${id}"]`;

const multiplyVector = (
  vector: readonly (number | undefined)[],
  scalar: number
): (number | undefined)[] => {
  return vector.map((num) => (num !== undefined ? num * scalar : undefined));
};

export const StaggerAnimationProgress = forwardRef<
  ElementRef<"div">,
  StaggerAnimationProgressProps
>(
  (
    {
      $progress,
      slidingWindow,
      easing,
      getStylesAt,
      onRender,
      children,
      // For caching purposes rounding progress values
      progressPrecision = 3,
      ...props
    },
    ref
  ) => {
    slidingWindow = Math.max(0, slidingWindow);

    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);
    const childrenElements = useRef<HTMLElement[]>();
    const previousStyles = useRef<(string | undefined)[]>([]);
    const getStylesAtRef = useRef(getStylesAt);
    getStylesAtRef.current = getStylesAt;
    const [updateKey, setUpdateKey] = useState(0);
    const updatesTimestamps = useRef<number[]>([]);

    useEffect(() => {
      const rootNode = document.querySelector(componentSelector(id));

      if (!rootNode) {
        return;
      }

      const nodes = Array.from(rootNode.children).filter(
        (el) => el instanceof HTMLElement
      );

      childrenElements.current = nodes;
      previousStyles.current = [];
    }, [id, updateKey]);

    useEffect(() => {
      const rootNode = document.querySelector(componentSelector(id));
      if (!rootNode) {
        return;
      }

      // Update Frequency Tracking - Loop Detection
      const MAX_UPDATES_PER_WINDOW = 100;
      const TIME_WINDOW_MS = 1000;

      const detectLoop = (): boolean => {
        const now = Date.now();
        updatesTimestamps.current.push(now);

        // Remove timestamps older than the time window
        while (
          updatesTimestamps.current.length > 0 &&
          updatesTimestamps.current[0] < now - TIME_WINDOW_MS
        ) {
          updatesTimestamps.current.shift();
        }

        // Check if we've exceeded the threshold
        if (updatesTimestamps.current.length > MAX_UPDATES_PER_WINDOW) {
          console.error(
            `[StaggerAnimation] Update loop detected: ${updatesTimestamps.current.length} Updates in ${TIME_WINDOW_MS}ms. ` +
              `This usually indicates a component (like Radix UI) is continuously modifying the DOM.`
          );
          return true;
        }

        return false;
      };

      // Check for updates loop
      if (detectLoop()) {
        return;
      }

      const observer = new MutationObserver((mutations) => {
        const nodes = new Set<Node>();
        let skipUpdate = false;

        // Temporary elements are created to measure sizes during selections and other canvas interactions.
        // These should not be tracked.
        mutations.forEach((mutation) => {
          if (mutation.type === "childList") {
            mutation.addedNodes.forEach((node) => {
              if (node instanceof HTMLElement && node.isContentEditable) {
                // Ignore content editable nodes
                skipUpdate = true;
                return;
              }
              nodes.add(node);
            });
            mutation.removedNodes.forEach((node) => {
              if (nodes.has(node)) {
                nodes.delete(node);
                return;
              }
              nodes.add(node);
            });
          }
        });

        if (skipUpdate) {
          return;
        }

        if (nodes.size > 0) {
          setUpdateKey((prev) => prev + 1);
        }
      });

      observer.observe(rootNode, { childList: true, subtree: false });

      return () => {
        observer.disconnect();
      };
    }, [id, updateKey]);

    useEffect(() => {
      return $progress.subscribe((progress) => {
        const children = childrenElements.current;
        if (children === undefined || children.length === 0) {
          return;
        }

        const updateQueue: [
          target: HTMLElement,
          styles: Record<string, string>,
        ][] = [];

        for (let i = 0; i < children.length; i++) {
          const element = children[i];

          if (progress.length === 0) {
            if (previousStyles.current[i] === undefined) {
              continue;
            }
            element.style.cssText = "";
            previousStyles.current[i] = undefined;
            continue;
          }

          const max = children.length + slidingWindow - 1;

          const textProgress = multiplyVector(progress, max);

          const ease = easings[easing];

          // console.log(textProgress, max);

          const t = textProgress.map((tp) =>
            tp === undefined
              ? undefined
              : 1 - step(ease, clamp(tp, 0, max), slidingWindow, i)
          );

          const styles = getStylesAtRef.current(t, progressPrecision);

          const stylesJson = JSON.stringify(styles);

          if (previousStyles.current[i] === stylesJson) {
            continue;
          }

          updateQueue.push([element, styles]);

          previousStyles.current[i] = stylesJson;
        }

        // Move all writes at the end to batch DOM updates
        for (const [element, styles] of updateQueue) {
          // cleanup
          element.style.cssText = "";

          for (const [key, value] of Object.entries(styles)) {
            element.style.setProperty(key, value);
          }
        }

        onRender?.();
      });
    }, [
      id,
      $progress,
      slidingWindow,
      easing,
      onRender,
      progressPrecision,
      updateKey,
    ]);

    return (
      <div
        ref={ref}
        key={updateKey}
        {...{ [componentAttributeId]: id }}
        {...props}
        style={{ display: "contents" }}
      >
        {children}
      </div>
    );
  }
);
