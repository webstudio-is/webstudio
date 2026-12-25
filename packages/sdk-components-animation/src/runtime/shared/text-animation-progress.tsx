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
    const previousStyles = useRef<EntryStyles[]>([]);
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
        if (hasRelevantMutations(mutations)) {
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
        applyEntryProgressStyles({
          elements: spanNodes.current,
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
