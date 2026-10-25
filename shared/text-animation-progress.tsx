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

const wrapTextAnimateAttribute = "data-ws-text-animate";
// Used only for cleanup purposes
const wrapTextNonAnimateAttribute = "data-ws-text-non-animate";

export const wrapTextNodesWithSpans = (
  rootNode: Element,
  splitBy: string | RegExp
) => {
  let index = 0;

  const iterator = document.createNodeIterator(rootNode, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.hasAttribute(wrapTextAnimateAttribute)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });

  const textNodes = [];
  const disposables: Array<() => void> = [];

  for (
    let textNode = iterator.nextNode();
    textNode !== null;
    textNode = iterator.nextNode()
  ) {
    textNodes.push(textNode);
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue;

    if (text === null || text.trim().length === 0) {
      continue; // Ignore empty text nodes
    }

    const textParts = text.split(splitBy);

    const fragment = document.createDocumentFragment();
    const wrappers: HTMLSpanElement[] = [];

    for (const part of textParts) {
      const span = document.createElement("span");
      if (typeof splitBy === "string" || part.match(splitBy) === null) {
        span.setAttribute(wrapTextAnimateAttribute, `${index++}`);
      } else {
        span.setAttribute(wrapTextNonAnimateAttribute, "");
      }
      // span.inert = true;
      span.textContent = part;
      fragment.appendChild(span);
      wrappers.push(span);
    }
    if (!(textNode instanceof CharacterData)) {
      console.warn("textNode is not an instance of CharacterData");
      continue;
    }

    const parent = textNode.parentElement;

    disposables.push(() => {
      if (textNode.parentElement === parent && textNode.nodeValue === "") {
        textNode.nodeValue = text;
      }

      for (const wrapper of wrappers) {
        wrapper.remove();
      }
    });

    // Keep React's text node in its original parent. React may remove or update
    // that node before this effect cleans up the animation spans.
    textNode.nodeValue = "";
    textNode.after(fragment);
  }

  return [
    rootNode.querySelectorAll<HTMLElement>(`span[${wrapTextAnimateAttribute}]`),

    () => {
      for (let index = disposables.length - 1; index >= 0; index--) {
        disposables[index]();
      }
    },
  ] as const;
};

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

type AnimateTextProps = {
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
  splitBy: string | RegExp;
};

const componentAttributeId = "data-ws-animate-text-id";

const componentSelector = (id: string) => `[${componentAttributeId}="${id}"]`;

const multiplyVector = (
  vector: readonly (number | undefined)[],
  scalar: number
): (number | undefined)[] => {
  return vector.map((num) => (num !== undefined ? num * scalar : undefined));
};

export const TextAnimationProgress = forwardRef<
  ElementRef<"div">,
  AnimateTextProps
>(
  (
    {
      $progress,
      slidingWindow,
      easing,
      splitBy,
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
    const spanNodes = useRef<NodeListOf<HTMLElement>>();
    const previousStyles = useRef<(string | undefined)[]>([]);
    const getStylesAtRef = useRef(getStylesAt);
    getStylesAtRef.current = getStylesAt;
    const [updateKey, setUpdateKey] = useState(0);

    const [textStyles] = useState(
      () => `
    ${componentSelector(id)} span[${wrapTextAnimateAttribute}] {
      display: inline-block;
      will-change: translate, scale, opacity;
    }

    ${componentSelector(id)} *:has(> span[${wrapTextAnimateAttribute}]) {
      white-space-collapse: preserve;
    }
  `
    );

    useEffect(() => {
      const rootNode = document.querySelector(componentSelector(id));

      if (!rootNode) {
        return;
      }

      const [nodes, dispose] = wrapTextNodesWithSpans(rootNode, splitBy);

      spanNodes.current = nodes;
      previousStyles.current = [];

      return dispose;
    }, [id, splitBy, updateKey]);

    useEffect(() => {
      const rootNode = document.querySelector(componentSelector(id));
      if (!rootNode) {
        return;
      }
      const observer = new MutationObserver((mutations) => {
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

        if (skipUpdate) {
          return;
        }

        if (nodes.size > 0) {
          setUpdateKey((prev) => prev + 1);
        }
      });

      observer.observe(rootNode, {
        childList: true,
        characterData: true,
        subtree: true,
      });

      return () => {
        observer.disconnect();
      };
    }, [id, updateKey]);

    useEffect(() => {
      return $progress.subscribe((progress) => {
        const spans = spanNodes.current;
        if (spans === undefined || spans.length === 0) {
          return;
        }

        const updateQueue: [
          target: HTMLElement,
          styles: Record<string, string>,
        ][] = [];

        for (let i = 0; i < spans.length; i++) {
          const span = spans[i];

          if (progress.length === 0) {
            if (previousStyles.current[i] === undefined) {
              continue;
            }
            span.style.cssText = "";
            previousStyles.current[i] = undefined;
            continue;
          }

          const max = spans.length + slidingWindow - 1;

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

          updateQueue.push([span, styles]);

          previousStyles.current[i] = stylesJson;
        }

        // Move all writes at the end to batch DOM updates
        for (const [span, styles] of updateQueue) {
          // cleanup
          span.style.cssText = "";

          for (const [key, value] of Object.entries(styles)) {
            span.style.setProperty(key, value);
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
      <>
        <style dangerouslySetInnerHTML={{ __html: textStyles }} />

        <div
          ref={ref}
          key={updateKey}
          {...{ [componentAttributeId]: id }}
          {...props}
          style={{ display: "contents" }}
        >
          {children}
        </div>
      </>
    );
  }
);
