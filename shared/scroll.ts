import {
  findClosestAncestor,
  getAnonymousSourceElement as originalGetAnonymousSourceElement,
} from "./scroll-from-scroll-timeline";

/**
 * Unlike CSS, this removes 'self' (since a component with a `<div style="contents">` child can't use it).
 * We also add 'closest,' which CSS can handle with `scroll-timeline-name: --closest`.
 * Note: 'nearest' and 'closest' differ - 'nearest' finds the nearest containing block.
 * (See: https://developer.mozilla.org/en-US/docs/Web/CSS/Containing_block#identifying_the_containing_block)
 */

export const getSourceElement = (
  sourceType: "root" | "nearest" | "closest",
  node: Element
) => {
  if (sourceType === "closest") {
    const closestAncestor = findClosestAncestor(node, (element) => {
      const style = getComputedStyle(element);

      const scrollStyles = ["auto", "scroll", "hidden"];

      return (
        scrollStyles.includes(style.overflowX) ||
        scrollStyles.includes(style.overflowY)
      );
    });

    if (
      closestAncestor === document.body &&
      document.scrollingElement !== null &&
      getComputedStyle(document.scrollingElement).overflow === "visible"
    ) {
      return document.scrollingElement;
    }

    return closestAncestor;
  }

  return originalGetAnonymousSourceElement(sourceType, node) ?? undefined;
};

export const getSubjectElement = (viewTimelineName: string, node: Element) => {
  return findClosestAncestor(node, (element) => {
    const style = getComputedStyle(element);

    if (style.getPropertyValue("view-timeline-name") === viewTimelineName) {
      return true;
    }

    if (
      style.getPropertyValue("--view-timeline-name").trim() === viewTimelineName
    ) {
      const parentElement = element.parentElement;

      if (parentElement === null) {
        return true;
      }

      if (
        getComputedStyle(parentElement)
          .getPropertyValue("--view-timeline-name")
          .trim() !== viewTimelineName
      ) {
        return true;
      }
    }

    return false;
  });
};
