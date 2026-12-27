import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  useContext,
  useState,
  type ElementRef,
  type ReactNode,
} from "react";
import { AnimateProxy } from "./animate-proxy";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { computed, type Atom } from "nanostores";
import type { Progress } from "./proxy-helpers";

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type ProgressAnimationProps<T extends Record<string, unknown> = {}> = {
  children: React.ReactNode;
} & T;

const ConvertProgress = ({
  $progress,
  $visible,
  $timeline,
  children,
}: {
  $progress: Atom<Progress>;
  $visible: Atom<boolean>;
  $timeline?: boolean;
  children: ReactNode;
}) => {
  const [$numericProgress] = useState(() => {
    return computed([$progress], (progress) => {
      return progress[0];
    });
  });

  return Children.map(children, (child) => {
    if (isValidElement(child)) {
      return cloneElement(child, {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        $progress: $numericProgress,
        $visible,
        $timeline: $timeline,
      });
    }
    return child;
  });
};

export const createProgressAnimation = <T extends Record<string, unknown>>() =>
  forwardRef<ElementRef<"div">, ProgressAnimationProps<T>>(
    ({ children, timeline, ...props }, ref) => {
      const { renderer } = useContext(ReactSdkContext);
      const isBannerVisible =
        renderer === "canvas" && Children.count(children) === 0;

      const childrenToShow = isBannerVisible ? "Add children." : children;

      return (
        <AnimateProxy ref={ref} {...props} progressOnly>
          {($progress, $visible) => (
            <ConvertProgress
              $progress={$progress}
              $timeline={timeline as never}
              $visible={$visible}
            >
              {childrenToShow}
            </ConvertProgress>
          )}
        </AnimateProxy>
      );
    }
  );
