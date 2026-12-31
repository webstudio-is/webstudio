import {
  forwardRef,
  useCallback,
  useId,
  useState,
  type ElementRef,
} from "react";
import { escapeCssSpecifier } from "./css-utils";
import {
  EntryAnimationProgress,
  type EntryProgressProps,
} from "./entry-animation-progress";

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

const componentAttributeId = "data-ws-animate-text-id";

export const TextAnimationProgress = forwardRef<
  ElementRef<"div">,
  EntryProgressProps & { splitBy: string | RegExp }
>(({ splitBy, ...props }, ref) => {
  const id = escapeCssSpecifier(useId());
  const selector = `[${componentAttributeId}="${id}"]`;
  const prepare = useCallback(
    (root: Element) => wrapTextNodesWithSpans(root, splitBy),
    [splitBy]
  );
  const [textStyles] = useState(
    () => `
    ${selector} span[${wrapTextAnimateAttribute}] {
      display: inline-block;
      will-change: translate, scale, opacity;
    }

    ${selector} *:has(> span[${wrapTextAnimateAttribute}]) {
      white-space-collapse: preserve;
    }
  `
  );

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: textStyles }} />
      <EntryAnimationProgress
        ref={ref}
        {...{ [componentAttributeId]: id }}
        {...props}
        selector={selector}
        prepare={prepare}
        observeText
      />
    </>
  );
});
