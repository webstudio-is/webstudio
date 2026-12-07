import { Root, Indicator } from "@radix-ui/react-progress";
import { css, type CSS } from "../stitches.config";
import type { ComponentPropsWithoutRef, TransitionEventHandler } from "react";
import { cssVar } from "../css-var";

const rootStyle = css({
  width: 200,
  height: 2,
  overflow: "hidden",
  borderRadius: 9999,
  background: cssVar("--background-secondary"),
});

const indicatorStyle = css({
  width: "100%",
  height: "100%",
  background: cssVar("--background-accent"),
  transitionDuration: "200ms",
  transitionProperty: "transform",
});

export const Progress = ({
  value,
  fill = "translate",
  transitionDuration,
  onTransitionEnd,
  css,
  indicatorCss,
  className,
  ...rootProps
}: {
  value: number;
  fill?: "translate" | "width";
  transitionDuration?: string;
  onTransitionEnd?: TransitionEventHandler;
  css?: CSS;
  indicatorCss?: CSS;
} & Omit<
  ComponentPropsWithoutRef<typeof Root>,
  "value" | "max" | "children" | "asChild"
>) => {
  const progress = Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : 0;

  return (
    <Root
      {...rootProps}
      value={progress}
      max={100}
      className={[rootStyle({ css }), className].filter(Boolean).join(" ")}
    >
      <Indicator
        className={indicatorStyle({ css: indicatorCss })}
        style={{
          ...(fill === "width"
            ? { width: `${progress}%` }
            : { transform: `translateX(-${100 - progress}%)` }),
          transitionDuration,
        }}
        onTransitionEnd={onTransitionEnd}
      />
    </Root>
  );
};
