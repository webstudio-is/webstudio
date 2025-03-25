import { Children, forwardRef, useContext, type ElementRef } from "react";
import type { easings } from "./shared/easings";
import { AnimateProxy } from "./shared/animate-proxy";
import { AnimateTextProgress } from "./shared/animate-text-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

type AnimateChildrenProps = {
  charWindow?: number;
  easing?: keyof typeof easings;
  children: React.ReactNode;
};

export const AnimateText = forwardRef<ElementRef<"div">, AnimateChildrenProps>(
  ({ charWindow = 5, easing = "linear", children, ...props }, ref) => {
    const { renderer } = useContext(ReactSdkContext);
    const isBannerVisible =
      renderer === "canvas" && Children.count(children) === 0;

    const childrenToShow = isBannerVisible
      ? "Add content, and all text inside will be animated."
      : children;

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
            {childrenToShow}
          </AnimateTextProgress>
        )}
      </AnimateProxy>
    );
  }
);

const displayName = "AnimateText";
AnimateText.displayName = displayName;
