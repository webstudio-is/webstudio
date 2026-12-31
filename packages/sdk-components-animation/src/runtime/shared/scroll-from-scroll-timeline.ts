/* eslint-disable func-style */
/**
 * This code is derived from the scroll-timeline project by flackr, licensed under the Apache License 2.0.
 * Original source: https://github.com/flackr/scroll-timeline
 * Modifications have been made to the original code.*
 *
 * Changes made to the original code:
 * - typescript annotations have been added
 * - fixed getScrollParent i.e. checking both overflowX and overflowY https://github.com/flackr/scroll-timeline/issues/294
 */

export function findClosestAncestor(
  element: Element,
  matcher: (element: Element) => boolean
): Element | undefined {
  return findClosestAncestorOrSelf(element.parentElement, matcher);
}

export function findClosestAncestorOrSelf(
  candidate: Element | null,
  matcher: (element: Element) => boolean
): Element | undefined {
  while (candidate != null) {
    if (matcher(candidate)) {
      return candidate;
    }
    candidate = candidate.parentElement;
  }
}

function isBlockContainer(element: Element) {
  const style = getComputedStyle(element);
  switch (style.display) {
    case "block":
    case "inline-block":
    case "list-item":
    case "table":
    case "table-caption":
    case "flow-root":
    case "flex":
    case "grid":
      return true;
  }

  return false;
}

function isFixedElementContainer(element: Element) {
  const style = getComputedStyle(element);
  if (style.transform !== "none" || style.perspective !== "none") {
    return true;
  }

  if (style.willChange === "transform" || style.willChange === "perspective") {
    return true;
  }

  if (style.filter !== "none" || style.willChange === "filter") {
    return true;
  }

  if (style.backdropFilter !== "none") {
    return true;
  }

  return false;
}

function isAbsoluteElementContainer(element: Element) {
  const style = getComputedStyle(element);
  if (style.position !== "static") {
    return true;
  }

  return isFixedElementContainer(element);
}

function getContainingBlock(element: Element) {
  switch (getComputedStyle(element).position) {
    case "static":
    case "relative":
    case "sticky":
      return findClosestAncestor(element, isBlockContainer);

    case "absolute":
      return findClosestAncestor(element, isAbsoluteElementContainer);

    case "fixed":
      return findClosestAncestor(element, isFixedElementContainer);
  }
}

export function getScrollParent(
  node: Element | undefined,
  traversal: "nearest" | "closest",
  fallback?: "viewport"
) {
  const nearest = traversal === "nearest";
  if (!node || (nearest && !node.isConnected)) {
    return;
  }

  const parentOf = nearest
    ? getContainingBlock
    : (element: Element) => element.parentElement;
  for (let parent = parentOf(node); parent; parent = parentOf(parent)) {
    if (
      nearest &&
      fallback === undefined &&
      document.scrollingElement === parent
    ) {
      return parent;
    }
    const style = getComputedStyle(parent);
    const scrollStyles = ["auto", "scroll", "hidden"];

    if (
      scrollStyles.includes(style.overflowX) ||
      scrollStyles.includes(style.overflowY)
    ) {
      // The UA must apply the overflow from the root element to the viewport;
      // however, if the overflow is visible in both axis, then the overflow
      // of the first visible child body is applied instead.
      if (
        parent === document.body &&
        document.scrollingElement !== null &&
        getComputedStyle(document.scrollingElement).overflow === "visible"
      ) {
        return document.scrollingElement;
      }

      return parent;
    }
  }
  // Polyfilled timelines can fall back to the viewport. The observer walks
  // ancestors repeatedly and needs to stop when it reaches the root.
  if (fallback === "viewport") {
    return document.scrollingElement;
  }
}

export function getAnonymousSourceElement(
  sourceType: "root" | "nearest" | "self",
  node: Element,
  fallback?: "viewport"
) {
  switch (sourceType) {
    case "root":
      return document.scrollingElement;
    case "nearest":
      return getScrollParent(node, "nearest", fallback);
    case "self":
      return node;
    default:
      throw new TypeError("Invalid ScrollTimeline Source Type.");
  }
}
