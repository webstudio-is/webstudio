import type { Meta, StoryObj } from "@storybook/react";
import { TextAnimationProgress as TextAnimationProgressComponent } from "./text-animation-progress";
import { easings } from "./easings";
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
  title: "Components/TextAnimationProgress",
  component: TextProgress,
  argTypes: {
    customProgress: {
      control: { type: "range", min: 0, max: 1, step: 0.001 },
    },
    slidingWindow: {
      control: { type: "range", min: 0, max: 100, step: 1 },
    },
    easing: {
      control: "select",
      options: Object.keys(easings),
    },
  },
};

export default meta;

type Story = StoryObj<typeof TextProgress>;

const H = ({ children }: { children: ReactNode }) => {
  return <h1>{children}</h1>;
};

export const TextAnimationProgress: Story = {
  render: (props) => {
    return <TextProgress {...props} />;
  },

  args: {
    customProgress: 0,
    slidingWindow: 5,
    easing: "linear",
    getStylesAt: defaultGetStylesAt,
    splitBy: "",
    children: (
      <div>
        <H>Animated Heading</H>
        This is text with <strong>bold</strong> and <em>emphasized</em> content,
        even a <a href="#">link</a> inside.
      </div>
    ),
  },
};
