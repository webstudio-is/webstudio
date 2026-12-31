import { type CSSProperties, useState } from "react";

export const useForceMountContentProps = ({
  forceMount,
  isOpen,
  style,
}: {
  forceMount: boolean | undefined;
  isOpen: boolean | undefined;
  style: CSSProperties | undefined;
}) => {
  const [initialIsOpen] = useState(isOpen);
  const [hasStateChanged, setHasStateChanged] = useState(false);
  if (hasStateChanged === false && isOpen !== initialIsOpen) {
    setHasStateChanged(true);
  }
  const contentProps = {
    ...(forceMount ? { forceMount: true as const } : {}),
    // React 18 serializes inert="" to the HTML boolean attribute without warnings.
    ...(forceMount && isOpen === false
      ? ({ inert: "" } as Record<string, unknown>)
      : {}),
  };
  // Fast-forward initial mount animation past completion so force-mounted SSR markup starts at rest.
  const resolvedStyle =
    forceMount &&
    isOpen !== undefined &&
    hasStateChanged === false &&
    style?.animation === undefined &&
    style?.animationDelay === undefined
      ? { ...style, animationDelay: "-99999s" }
      : style;
  return { contentProps, style: resolvedStyle };
};
