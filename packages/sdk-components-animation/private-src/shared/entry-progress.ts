import { easings } from "./easings";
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

const multiplyVector = (
  vector: readonly (number | undefined)[],
  scalar: number
): (number | undefined)[] =>
  vector.map((num) => (num !== undefined ? num * scalar : undefined));

export const hasRelevantMutations = (mutations: MutationRecord[]): boolean => {
  const nodes = new Set<Node>();
  let skipUpdate = false;

  // Temporary elements are created to measure sizes during selections and other canvas interactions.
  // These should not be tracked.
  mutations.forEach((mutation) => {
    if (mutation.type === "characterData") {
      nodes.add(mutation.target);
    }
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

  return !skipUpdate && nodes.size > 0;
};

export const applyEntryProgressStyles = ({
  elements,
  previousStyles,
  progress,
  slidingWindow,
  easing,
  getStylesAt,
  progressPrecision,
  onRender,
}: {
  elements: ArrayLike<HTMLElement> | undefined;
  previousStyles: (string | undefined)[];
  progress: Readonly<Progress>;
  slidingWindow: number;
  easing: keyof typeof easings;
  getStylesAt: (
    progress: Progress,
    progressPrecision: number
  ) => Record<string, string>;
  progressPrecision: number;
  onRender?: () => void;
}) => {
  if (elements === undefined || elements.length === 0) {
    return;
  }

  const updateQueue: [target: HTMLElement, styles: Record<string, string>][] =
    [];
  const max = elements.length + slidingWindow - 1;
  const scaledProgress =
    progress.length > 0 ? multiplyVector(progress, max) : undefined;
  const ease = easings[easing];

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];

    if (scaledProgress === undefined) {
      if (previousStyles[i] === undefined) {
        continue;
      }
      element.style.cssText = "";
      previousStyles[i] = undefined;
      continue;
    }

    const t = scaledProgress.map((tp) =>
      tp === undefined
        ? undefined
        : 1 - step(ease, clamp(tp, 0, max), slidingWindow, i)
    );

    const styles = getStylesAt(t, progressPrecision);
    const stylesJson = JSON.stringify(styles);

    if (previousStyles[i] === stylesJson) {
      continue;
    }

    updateQueue.push([element, styles]);
    previousStyles[i] = stylesJson;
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
};
