import type { Meta } from "@storybook/react";
import { StorySection } from "@webstudio-is/design-system";
import { TextAnimationProgress as TextAnimationProgressComponent } from "./text-animation-progress";
import { useEffect, useState, type ReactNode } from "react";
import { atom } from "nanostores";

const defaultGetStylesAt = (
  t: (number | undefined)[]
): Record<string, string> =>
  t[0] === undefined
    ? {}
    : {
        opacity: `${0.2 + t[0]}`,
        translate: `${(1 - t[0]) * 5}px`,
        scale: `${1 * t[0] + 2 * (1 - t[0])}`,
      };

type TextProgressProps = Omit<
  React.ComponentProps<typeof TextAnimationProgressComponent>,
  "$progress"
> & {
  customProgress: number;
};

const TextProgress = ({ customProgress, ...props }: TextProgressProps) => {
  const [$progress] = useState(() => atom([customProgress]));
  useEffect(() => {
    $progress.set([customProgress]);
  }, [customProgress, $progress]);

  return <TextAnimationProgressComponent $progress={$progress} {...props} />;
};

const meta: Meta<typeof TextProgress> = {
  title: "Components/Text animation progress",
  component: TextProgress,
};

export default meta;

const H = ({ children }: { children: ReactNode }) => {
  return <h1>{children}</h1>;
};

export const TextAnimationProgress = () => (
  <StorySection title="Text Animation Progress">
    <TextProgress
      customProgress={0}
      slidingWindow={5}
      easing="linear"
      getStylesAt={defaultGetStylesAt}
      splitBy=""
    >
      <div>
        <H>Animated Heading</H>
        This is text with <strong>bold</strong> and <em>emphasized</em> content,
        even a <a href="#">link</a> inside.
      </div>
    </TextProgress>
  </StorySection>
);
