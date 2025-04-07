import { useEffect, useLayoutEffect, useRef } from "react";

const moduleId = `animation-ws-debug`;
let uniqueId_ = 0;
const infoboxClassName = `${moduleId}-infobox`;

type DebugAnimationProps = {
  selector: string;
  getContent: (element: HTMLElement) => string;
};

export const DebugAnimation = ({
  selector,
  getContent,
}: DebugAnimationProps) => {
  const getContentRef = useRef(getContent);
  useLayoutEffect(() => {
    getContentRef.current = getContent;
  }, [getContent]);

  useEffect(() => {
    const containerId = `infobox-container-${moduleId}`;
    let container = document.getElementById(containerId);
    if (!container) {
      container = document.createElement("div");
      container.id = containerId;
      container.style.display = "contents";
      const style = document.createElement("style");

      style.textContent = `
       .${infoboxClassName} {
          color: white;
          background-color: oklch(0.268 0.007 34.298 / 0.9);

          border-radius: 8px;
          padding: 10px;
          font-size: 1em;
          margin: 0.5em;
          white-space: pre-wrap;
          font-family: monospace;
          z-index: 9999;
          pointer-events: none;
        }

        /* Performance */
        .${infoboxClassName} {
          contain: content;
        }

        .${infoboxClassName} {
          position: fixed;
          position-area: top;
          position-try-fallbacks: bottom;
        }

        /* Hide if browser is unsupported */
        .${infoboxClassName} {
          display: none;
        }

        @supports (anchor-name: --myAnchor) {
          .${infoboxClassName} { display: block; }
        }
      `;
      container.appendChild(style);
      document.body.appendChild(container);
    }

    const observedValues = new Map<Element, { x: number; width: number }>();

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const bounds = entry.boundingClientRect;
        observedValues.set(entry.target, { x: bounds.x, width: bounds.width });
      }
    });

    const getTranslateValues = (element: HTMLElement) => {
      const nonTansformedXY = observedValues.get(element);

      if (nonTansformedXY === undefined) {
        return { x: 0, y: 0 };
      }

      const rect = element.getBoundingClientRect();

      return {
        x:
          rect.x -
          nonTansformedXY.x +
          rect.width / 2 -
          nonTansformedXY.width / 2,
        y: 0, // any scrolls kills the calculation
      };
    };

    const setupInfoboxForElement = (element: Element) => {
      if (!(element instanceof HTMLElement)) {
        return () => {};
      }

      observer.observe(element);

      const anchorName = `--anchor-ws-${uniqueId_++}`;

      const originalAnchorName = element.style.getPropertyValue("anchor-name");

      element.style.setProperty("anchor-name", anchorName);

      const infobox = document.createElement("div");
      infobox.className = infoboxClassName;
      infobox.style.setProperty("position-anchor", anchorName);
      container.appendChild(infobox);

      const update = () => {
        const { x, y } = getTranslateValues(element);

        const newContent = getContentRef.current(element);
        if (newContent !== infobox.textContent) {
          infobox.textContent = newContent;
        }

        infobox.style.setProperty("transform", `translate(${x}px, ${y}px)`);
        frameId = requestAnimationFrame(update);
      };

      let frameId = requestAnimationFrame(update);

      return () => {
        cancelAnimationFrame(frameId);
        infobox.remove();
        element.style.setProperty("anchor-name", originalAnchorName ?? "");
      };
    };

    const elements = document.querySelectorAll(selector);

    const disposables: (() => void)[] = [];

    for (const element of elements) {
      disposables.push(setupInfoboxForElement(element));
    }

    return () => {
      disposables.forEach((dispose) => dispose());
      observer.disconnect();
    };
  }, [selector]);

  return null;
};
