import { Children, forwardRef, useContext, type ElementRef } from "react";
import type { easings } from "./shared/easings";
import { AnimateProxy } from "./shared/animate-proxy";
import { TextAnimationProgress } from "./shared/text-animation-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

const split = {
  char: "",
  space: /( )/,
  'symbol "#"': /#/,
  'symbol "~"': /~/,
};

type AnimateChildrenProps = {
  charWindow?: number;
  easing?: keyof typeof easings;
  children: React.ReactNode;
  splitBy?: keyof typeof split;
};

export const AnimateText = forwardRef<ElementRef<"div">, AnimateChildrenProps>(
  (
    { charWindow = 5, easing = "linear", splitBy = "char", children, ...props },
    ref
  ) => {
    const { renderer } = useContext(ReactSdkContext);
    const isBannerVisible =
      renderer === "canvas" && Children.count(children) === 0;

    const childrenToShow = isBannerVisible
      ? "Add content, and all text inside will be animated."
      : children;

    return (
      <AnimateProxy>
        {($progress, _, getStylesAt) => (
          <TextAnimationProgress
            ref={ref}
            $progress={$progress}
            getStylesAt={getStylesAt}
            slidingWindow={charWindow}
            easing={easing}
            splitBy={split[splitBy]}
            {...props}
          >
            {childrenToShow}
          </TextAnimationProgress>
        )}
      </AnimateProxy>
    );
  }
);

const displayName = "AnimateText";
AnimateText.displayName = displayName;

export const __testing__ = {
  split,
};
