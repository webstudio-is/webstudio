import { forwardRef, type ElementRef } from "react";
import type { easings } from "./shared/easings";
import { AnimateProxy } from "./shared/animate-proxy";
import { AnimateTextProgress } from "./shared/animate-text-progress";

type AnimateChildrenProps = {
  charWindow?: number;
  easing?: keyof typeof easings;
  children: React.ReactNode;
};

export const AnimateText = forwardRef<ElementRef<"div">, AnimateChildrenProps>(
  ({ charWindow = 5, easing = "linear", children, ...props }, ref) => {
    return (
      <AnimateProxy>
        {($progress, getStylesAt) => (
          <AnimateTextProgress
            ref={ref}
            $progress={$progress}
            getStylesAt={getStylesAt}
            charWindow={charWindow}
            easing={easing}
            {...props}
          >
            {children}
          </AnimateTextProgress>
        )}
      </AnimateProxy>
    );
  }
);

const displayName = "AnimateText";
AnimateText.displayName = displayName;
