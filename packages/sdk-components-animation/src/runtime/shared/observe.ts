import { getAnonymousSourceElement } from "./scroll-from-scroll-timeline";

/**
 * A single IntersectionObserver with `root: document` does not handle `rootMargin`
 * correctly in a nested scrollable hierarchy:
 *
 * scrollable
 *   └─ scrollable
 *        └─ target
 *
 * When the inner scrollable enters the viewport, scrolling inside it does not
 * respect `rootMargin`.
 *
 * To address this, we use an IntersectionObserver for the element itself
 * and all its scrollable ancestors. The callback is triggered with `visible: true`
 * only when both the element and all its ancestors are considered visible.
 *
 * The downside is that visibility may be triggered when the element is
 * `count(scrollable) * rootMargin` away from the viewport. However, this is
 * mostly an edge case and in 99% of cases, it behaves as expected.
 */
export const observe = (
  callback: (visible: boolean) => void,
  element: Element,
  rootMargin: string
): (() => void) => {
  const observers: IntersectionObserver[] = [];
  const visibilityStates: boolean[] = [];
  let previousIsVisible: boolean | undefined = undefined;

  // Called after each intersection update to determine overall visibility.
  const updateVisibility = () => {
    const isVisible = visibilityStates.every(Boolean);
    if (isVisible === previousIsVisible) {
      return;
    }
    callback(isVisible);
    previousIsVisible = isVisible;
    // You can trigger additional actions based on overall visibility here.
  };

  let target: Element = element;
  let scrollable = getAnonymousSourceElement("nearest", target, "viewport");

  const disposables: (() => void)[] = [];
  while (scrollable) {
    const idx = observers.length;
    // Initialize state for this observer.
    visibilityStates.push(false);

    // document instead of null is used to support iframes
    const root =
      scrollable === document.scrollingElement ? document : scrollable;
    const observer = new IntersectionObserver(
      (entries) => {
        // Each observer only observes one element.
        entries.forEach((entry) => {
          visibilityStates[idx] = entry.isIntersecting;
        });
        updateVisibility();
      },
      {
        root,
        rootMargin,
      }
    );

    observer.observe(target);
    observers.push(observer);
    disposables.push(() => {
      observer.unobserve(target);
      observer.disconnect();
    });

    // Move up the chain: current scrollable becomes the new target.
    target = scrollable;
    if (target === document.scrollingElement) {
      break;
    }
    scrollable = getAnonymousSourceElement("nearest", target, "viewport");
  }

  // Cleanup function: disconnects all observers.
  return () => {
    disposables.forEach((disposable) => {
      disposable();
    });
  };
};

/*
observe(
  (v) => {
    console.log("v", v);
  },
  document.querySelector("#target"),
  "100px"
);
*/
