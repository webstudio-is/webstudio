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

const wrapTextIndexAttribute = "data-ws-index";

export const wrapTextNodesWithSpans = (rootNode: Element) => {
  let index = 0;
  const textMap = new Map();

  const iterator = document.createNodeIterator(rootNode, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.hasAttribute(wrapTextIndexAttribute)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });

  const textNodes = [];
  const spanNodes: HTMLElement[] = [];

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

    textMap.set(index, text); // Store original text

    const fragment = document.createDocumentFragment();
    for (const char of text) {
      const span = document.createElement("span");
      span.setAttribute(wrapTextIndexAttribute, `${index++}`);
      // span.inert = true;
      span.textContent = char;
      fragment.appendChild(span);
      spanNodes.push(span);
    }
    if (!(textNode instanceof CharacterData)) {
      console.warn("textNode is not an instance of CharacterData");
      continue;
    }

    textNode.replaceWith(fragment);
  }

  return rootNode.querySelectorAll<HTMLElement>(
    `span[${wrapTextIndexAttribute}]`
  );
};

/**
 * step() transitions from 0 to 1 over [k - window, k],
 * using the given `ease(t)` function.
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
  return ease(t);
};

type AnimateTextProps = {
  $progress: Atom<Progress>;
  getStylesAt: (
    progress: Progress,
    progressPrecision: number
  ) => Record<string, string>;
  charWindow: number;
  easing: keyof typeof easings;
  children: React.ReactNode;
  progressPrecision?: number;
  onRender?: () => void;
};

const componentAttributeId = "data-ws-animate-text-id";

const multiplyVector = (
  vector: readonly (number | undefined)[],
  scalar: number
): (number | undefined)[] => {
  return vector.map((num) => (num !== undefined ? num * scalar : undefined));
};

export const AnimateTextProgress = forwardRef<
  ElementRef<"div">,
  AnimateTextProps
>(
  (
    {
      $progress,
      charWindow,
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
    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);
    const spanNodes = useRef<NodeListOf<HTMLElement>>();
    const previousStyles = useRef<(string | undefined)[]>([]);
    const getStylesAtRef = useRef(getStylesAt);
    getStylesAtRef.current = getStylesAt;

    const [textStyles] = useState(
      () => `
    [${componentAttributeId}="${id}"] span[${wrapTextIndexAttribute}] {
      display: inline-block;
      will-change: translate, scale, opacity;
    }

    [${componentAttributeId}="${id}"] *:has(> span[${wrapTextIndexAttribute}]) {
      white-space-collapse: preserve;
    }
  `
    );

    useEffect(() => {
      const rootNode = document.querySelector(
        `[${componentAttributeId}="${id}"]`
      );

      if (!rootNode) {
        return;
      }

      spanNodes.current = wrapTextNodesWithSpans(rootNode);
      // @todo cleanup
    }, [id]);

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

          const max = spans.length + charWindow - 1;

          const textProgress = multiplyVector(progress, max);

          const ease = easings[easing];

          // console.log(textProgress, max);

          const t = textProgress.map((tp) =>
            tp === undefined
              ? undefined
              : 0 < tp && tp < max
                ? 1 - step(ease, tp, charWindow, i)
                : tp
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
    }, [id, $progress, charWindow, easing, onRender, progressPrecision]);

    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: textStyles }} />

        <div
          ref={ref}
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
