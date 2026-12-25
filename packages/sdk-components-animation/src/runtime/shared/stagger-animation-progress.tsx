import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ElementRef,
} from "react";
import { escapeCssSpecifier } from "./css-utils";
import type { easings } from "./easings";
import type { Atom } from "nanostores";
import type { Progress } from "./proxy-helpers";
import {
  applyEntryProgressStyles,
  type EntryStyles,
  hasRelevantMutations,
} from "./entry-progress";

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
    const previousStyles = useRef<EntryStyles[]>([]);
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
        if (hasRelevantMutations(mutations)) {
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
        applyEntryProgressStyles({
          elements: childrenElements.current,
          previousStyles: previousStyles.current,
          progress,
          slidingWindow,
          easing,
          getStylesAt: getStylesAtRef.current,
          progressPrecision,
          onRender,
        });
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
