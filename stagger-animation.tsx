import { Children, forwardRef, useContext, type ElementRef } from "react";
import type { easings } from "./shared/easings";
import { AnimateProxy } from "./shared/animate-proxy";
import { StaggerAnimationProgress } from "./shared/stagger-animation-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

type StaggerAnimationProps = {
  charWindow?: number;
  easing?: keyof typeof easings;
  children: React.ReactNode;
};

export const StaggerAnimation = forwardRef<
  ElementRef<"div">,
  StaggerAnimationProps
>(({ charWindow = 1, easing = "linear", children, ...props }, ref) => {
  const { renderer } = useContext(ReactSdkContext);
  const isBannerVisible =
    renderer === "canvas" && Children.count(children) === 0;

  const childrenToShow = isBannerVisible ? "Add children." : children;

  return (
    <AnimateProxy>
      {($progress, _, getStylesAt) => (
        <StaggerAnimationProgress
          ref={ref}
          $progress={$progress}
          getStylesAt={getStylesAt}
          slidingWindow={charWindow}
          easing={easing}
          {...props}
        >
          {childrenToShow}
        </StaggerAnimationProgress>
      )}
    </AnimateProxy>
  );
});

const displayName = "StaggerAnimation";
StaggerAnimation.displayName = displayName;
