import { shallowEqual } from "shallow-equal";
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

export type EntryStyles = {
  applied: Record<string, string>;
  original: Map<string, [value: string, priority: string]>;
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
  previousStyles: EntryStyles[];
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

  const updateQueue: [target: HTMLElement, entry: EntryStyles][] = [];
  const max = elements.length + slidingWindow - 1;
  const scaledProgress =
    progress.length > 0 ? multiplyVector(progress, max) : undefined;
  const ease = easings[easing];

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];

    const previous = previousStyles[i];
    const applied =
      scaledProgress === undefined
        ? {}
        : getStylesAt(
            scaledProgress.map((tp) =>
              tp === undefined
                ? undefined
                : 1 - step(ease, clamp(tp, 0, max), slidingWindow, i)
            ),
            progressPrecision
          );
    if (shallowEqual(previous?.applied ?? {}, applied)) {
      continue;
    }
    const entry = { applied, original: previous?.original ?? new Map() };
    previousStyles[i] = entry;
    updateQueue.push([element, entry]);
  }

  // Batch writes after sampling. Stagger targets can have their own inline styles.
  for (const [{ style }, { applied, original }] of updateQueue) {
    for (const [key, [value, priority]] of original) {
      if (!Object.hasOwn(applied, key)) {
        style.setProperty(key, value, priority);
        original.delete(key);
      }
    }
    for (const [key, value] of Object.entries(applied)) {
      if (!original.has(key)) {
        original.set(key, [
          style.getPropertyValue(key),
          style.getPropertyPriority(key),
        ]);
      }
      style.setProperty(key, value);
    }
  }

  onRender?.();
};
