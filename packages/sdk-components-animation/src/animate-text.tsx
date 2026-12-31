import { forwardRef, type ElementRef } from "react";
import type { EasingOption, TextSplitOption } from "./shared/animation-options";

type AnimateChildrenProps = {
  /**
   * Size of the sliding window for the animation:
   * - 0: Typewriter effect (no animation).
   * - (0..1]: Animates one part of the text at a time.
   * - (1..n]: Animates multiple parts of the text within the sliding window.
   */
  slidingWindow?: number;
  /**
   * Easing follows each item's progress from hidden to visible; reversing the animation reverses the timing.
   */
  easing?: EasingOption;
  /**
   * Text content to animate.
   */
  children: React.ReactNode;
  /**
   * Defines how the text is split for animation (e.g., by character, space, or symbol).
   */
  splitBy?: TextSplitOption;
} & {
  /** Classes to which the element belongs */
  className?: string;
};

export const AnimateText = forwardRef<ElementRef<"div">, AnimateChildrenProps>(
  (
    { slidingWindow = 5, easing = "linear", splitBy = "char", ...props },
    ref
  ) => {
    return <div ref={ref} {...props} />;
  }
);

const displayName = "AnimateText";
AnimateText.displayName = displayName;
