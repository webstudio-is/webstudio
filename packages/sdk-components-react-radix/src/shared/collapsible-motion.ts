import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type ForwardedRef,
} from "react";

const measureCollapsibleSize = (node: HTMLElement) => {
  const prevAnimationName = node.style.animationName;
  const prevTransitionDuration = node.style.transitionDuration;
  const prevHeight = node.style.height;

  node.style.animationName = "none";
  node.style.transitionDuration = "0s";

  if (node.getAttribute("data-state") === "closed" && prevHeight === "") {
    node.style.height = "auto";
  }

  let rect = node.getBoundingClientRect();
  if (rect.height === 0 && node.style.height !== "auto") {
    node.style.height = "auto";
    rect = node.getBoundingClientRect();
  }

  node.style.height = prevHeight;
  node.style.transitionDuration = prevTransitionDuration;
  node.style.animationName = prevAnimationName;

  if (rect.height > 0) {
    node.style.setProperty(
      "--radix-collapsible-content-height",
      `${rect.height}px`
    );
  } else {
    node.style.removeProperty("--radix-collapsible-content-height");
  }
  if (rect.width > 0) {
    node.style.setProperty(
      "--radix-collapsible-content-width",
      `${rect.width}px`
    );
  } else {
    node.style.removeProperty("--radix-collapsible-content-width");
  }
};

const assignRef = <T>(ref: ForwardedRef<T>, value: T | null) => {
  if (typeof ref === "function") {
    ref(value);
  } else if (ref !== null) {
    ref.current = value;
  }
};

/**
 * Keeps force-mounted Collapsible/Accordion content animations accurate:
 * - Suppresses initial SSR/hydration animations with animationDuration: "0s"
 *   until the first animation frame (matching Radix Tabs), preventing FOUC.
 * - Re-measures --radix-collapsible-content-height / width on data-state
 *   transitions when forceMount is enabled, since Radix's Presence keeps
 *   `present=true` and bails out of the re-render that normally publishes
 *   the measured custom properties on open.
 */
export const useCollapsibleContentMotion = ({
  forceMount,
  forwardedRef,
  style,
}: {
  forceMount?: boolean;
  forwardedRef: ForwardedRef<HTMLDivElement>;
  style?: CSSProperties;
}): {
  ref: (node: HTMLDivElement | null) => void;
  style: CSSProperties | undefined;
} => {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const isMountAnimationPreventedRef = useRef(true);

  const hasCustomAnimationDuration = style?.animationDuration !== undefined;
  const shouldApplyZeroDuration =
    isMountAnimationPreventedRef.current &&
    hasCustomAnimationDuration === false;

  const clearMountZeroDuration = useCallback(() => {
    const wasPrevented = isMountAnimationPreventedRef.current;
    isMountAnimationPreventedRef.current = false;
    const node = nodeRef.current;
    if (
      wasPrevented &&
      node !== null &&
      hasCustomAnimationDuration === false &&
      node.style.animationDuration === "0s"
    ) {
      node.style.animationDuration = "";
    }
  }, [hasCustomAnimationDuration]);

  useEffect(() => {
    const rAF = requestAnimationFrame(clearMountZeroDuration);
    return () => cancelAnimationFrame(rAF);
  }, [clearMountZeroDuration]);

  useEffect(() => {
    const node = nodeRef.current;
    if (node === null || typeof MutationObserver === "undefined") {
      return;
    }
    const observer = new MutationObserver(() => {
      clearMountZeroDuration();
      if (forceMount) {
        measureCollapsibleSize(node);
      }
    });
    observer.observe(node, {
      attributes: true,
      attributeFilter: ["data-state"],
    });
    return () => observer.disconnect();
  }, [forceMount, clearMountZeroDuration]);

  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      assignRef(forwardedRef, node);
    },
    [forwardedRef]
  );

  const mergedStyle: CSSProperties | undefined = shouldApplyZeroDuration
    ? { animationDuration: "0s", ...style }
    : style;

  return { ref, style: mergedStyle };
};
