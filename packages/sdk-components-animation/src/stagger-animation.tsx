import { forwardRef, type ElementRef } from "react";
import type { EasingOption } from "./shared/animation-options";

type StaggerAnimationProps = {
  /**
   * Size of the sliding window for the animation:
   * - 0: Typewriter effect (no animation).
   * - (0..1]: Animates one child at a time.
   * - (1..n]: Animates multiple children within the sliding window.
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
} & {
  /** Classes to which the element belongs */
  className?: string;
};

export const StaggerAnimation = forwardRef<
  ElementRef<"div">,
  StaggerAnimationProps
>(({ slidingWindow = 1, easing = "linear", ...props }, ref) => {
  // Implementation is located in src/runtime
  return <div ref={ref} {...props} />;
});

const displayName = "StaggerAnimation";
StaggerAnimation.displayName = displayName;
