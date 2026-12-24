import { Children, forwardRef, useContext, type ElementRef } from "react";
import type { EasingOption } from "../src/shared/animation-options";
import { AnimateProxy } from "./shared/animate-proxy";
import { StaggerAnimationProgress } from "./shared/stagger-animation-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

type StaggerAnimationProps = {
  slidingWindow?: number;
  /** @deprecated Read by older runtime configurations; use slidingWindow. */
  charWindow?: number;
  easing?: EasingOption;
  children: React.ReactNode;
};

export const StaggerAnimation = forwardRef<
  ElementRef<"div">,
  StaggerAnimationProps
>(({ charWindow, slidingWindow, easing, children, ...props }, ref) => {
  const { renderer } = useContext(ReactSdkContext);
  const isBannerVisible =
    renderer === "canvas" && Children.count(children) === 0;

  const childrenToShow = isBannerVisible ? "Add children." : children;

  return (
    <AnimateProxy ref={ref} {...props}>
      {($progress, _, getStylesAt) => (
        <StaggerAnimationProgress
          $progress={$progress}
          getStylesAt={getStylesAt}
          slidingWindow={slidingWindow ?? charWindow ?? 1}
          easing={easing ?? "linear"}
        >
          {childrenToShow}
        </StaggerAnimationProgress>
      )}
    </AnimateProxy>
  );
});

const displayName = "StaggerAnimation";
StaggerAnimation.displayName = displayName;
