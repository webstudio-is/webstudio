import { forwardRef, useCallback, useId, useRef, type ElementRef } from "react";
import { escapeCssSpecifier } from "./css-utils";
import {
  EntryAnimationProgress,
  type EntryProgressProps,
} from "./entry-animation-progress";

const componentAttributeId = "data-ws-staggering-animation-id";
const prepare = (root: Element) =>
  [
    Array.from(root.children).filter((el) => el instanceof HTMLElement),
  ] as const;

export const StaggerAnimationProgress = forwardRef<
  ElementRef<"div">,
  EntryProgressProps
>((props, ref) => {
  const id = escapeCssSpecifier(useId());
  const updatesTimestamps = useRef<number[]>([]);
  const detectLoop = useCallback(() => {
    const MAX_UPDATES_PER_WINDOW = 100;
    const TIME_WINDOW_MS = 1000;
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
  }, []);
  return (
    <EntryAnimationProgress
      ref={ref}
      {...{ [componentAttributeId]: id }}
      {...props}
      selector={`[${componentAttributeId}="${id}"]`}
      prepare={prepare}
      detectLoop={detectLoop}
    />
  );
});
