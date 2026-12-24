import { Children, forwardRef, useContext, type ElementRef } from "react";
import type {
  EasingOption,
  TextSplitOption,
} from "../src/shared/animation-options";
import { AnimateProxy } from "./shared/animate-proxy";
import { TextAnimationProgress } from "./shared/text-animation-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

const split = {
  char: "",
  space: /( )/,
  'symbol "#"': /#/,
  'symbol "~"': /~/,
} satisfies Record<TextSplitOption, string | RegExp>;

type AnimateChildrenProps = {
  slidingWindow?: number;
  /** @deprecated Saved by older projects; new projects use slidingWindow. */
  charWindow?: number;
  easing?: EasingOption;
  children: React.ReactNode;
  splitBy?: TextSplitOption;
};

export const AnimateText = forwardRef<ElementRef<"div">, AnimateChildrenProps>(
  (
    {
      charWindow: legacyCharWindow,
      slidingWindow,
      easing = "linear",
      splitBy = "char",
      children,
      ...props
    },
    ref
  ) => {
    const { renderer } = useContext(ReactSdkContext);
    const isBannerVisible =
      renderer === "canvas" && Children.count(children) === 0;

    const childrenToShow = isBannerVisible
      ? "Add content, and all text inside will be animated."
      : children;

    return (
      <AnimateProxy ref={ref} {...props}>
        {($progress, _, getStylesAt) => (
          <TextAnimationProgress
            $progress={$progress}
            getStylesAt={getStylesAt}
            slidingWindow={slidingWindow ?? legacyCharWindow ?? 5}
            easing={easing}
            splitBy={split[splitBy]}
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
