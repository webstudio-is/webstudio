import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ElementRef,
} from "react";
import type { easings } from "./easings";
import type { Atom } from "nanostores";
import type { Progress } from "./proxy-helpers";
import {
  applyEntryProgressStyles,
  type EntryStyles,
  hasRelevantMutations,
} from "./entry-progress";

export type EntryProgressProps = {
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

type EntryTargets = readonly [ArrayLike<HTMLElement>, (() => void)?];

export const EntryAnimationProgress = forwardRef<
  ElementRef<"div">,
  EntryProgressProps & {
    selector: string;
    prepare: (root: Element) => EntryTargets;
    observeText?: boolean;
    detectLoop?: () => boolean;
  }
>(
  (
    {
      selector,
      prepare,
      observeText = false,
      detectLoop,
      $progress,
      slidingWindow,
      easing,
      getStylesAt,
      onRender,
      children,
      progressPrecision = 3,
      ...props
    },
    ref
  ) => {
    slidingWindow = Math.max(0, slidingWindow);
    const elements = useRef<ArrayLike<HTMLElement>>();
    const previousStyles = useRef<EntryStyles[]>([]);
    const getStylesAtRef = useRef(getStylesAt);
    getStylesAtRef.current = getStylesAt;
    const [updateKey, setUpdateKey] = useState(0);

    useEffect(() => {
      const root = document.querySelector(selector);
      if (!root) {
        return;
      }
      const [nodes, dispose] = prepare(root);
      elements.current = nodes;
      previousStyles.current = [];
      return dispose;
    }, [selector, prepare, updateKey]);

    useEffect(() => {
      const root = document.querySelector(selector);
      if (!root || detectLoop?.()) {
        return;
      }
      const observer = new MutationObserver((mutations) => {
        if (hasRelevantMutations(mutations)) {
          setUpdateKey((prev) => prev + 1);
        }
      });
      observer.observe(root, {
        childList: true,
        characterData: observeText,
        subtree: observeText,
      });
      return () => observer.disconnect();
    }, [selector, detectLoop, observeText, updateKey]);

    useEffect(() => {
      return $progress.subscribe((progress) => {
        applyEntryProgressStyles({
          elements: elements.current,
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
      selector,
      $progress,
      slidingWindow,
      easing,
      onRender,
      progressPrecision,
      updateKey,
    ]);

    return (
      <div ref={ref} key={updateKey} {...props} style={{ display: "contents" }}>
        {children}
      </div>
    );
  }
);
