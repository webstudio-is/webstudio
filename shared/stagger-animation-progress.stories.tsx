import type { Meta, StoryObj } from "@storybook/react";
import { StaggerAnimationProgress as StaggerAnimationProgressComponent } from "./stagger-animation-progress";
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

type StaggerProgressProps = Omit<
  React.ComponentProps<typeof StaggerAnimationProgressComponent>,
  "$progress"
> & {
  customProgress: number;
};

const StaggerProgress = ({
  customProgress,
  ...props
}: StaggerProgressProps) => {
  const [$progress] = useState(() => atom([customProgress]));
  useEffect(() => {
    $progress.set([customProgress]);
  }, [customProgress, $progress]);

  return <StaggerAnimationProgressComponent $progress={$progress} {...props} />;
};

const meta: Meta<typeof StaggerProgress> = {
  title: "Components/StaggerAnimationProgress",
  component: StaggerProgress,
  argTypes: {
    customProgress: {
      control: { type: "range", min: 0, max: 1, step: 0.001 },
    },
    slidingWindow: {
      control: { type: "range", min: 0, max: 100, step: -0.1 },
    },
    easing: {
      control: "select",
      options: Object.keys(easings),
    },
  },
};

export default meta;

type Story = StoryObj<typeof StaggerProgress>;

const H = ({ children }: { children: ReactNode }) => {
  return <h1>{children}</h1>;
};

export const StaggerAnimationProgress: Story = {
  render: (props) => {
    return <StaggerProgress {...props} />;
  },

  args: {
    customProgress: 0,
    slidingWindow: 1,
    easing: "linear",
    getStylesAt: defaultGetStylesAt,
    children: [
      <H key="1">Animated Heading</H>,
      <H key="2">Animated Heading</H>,
      <H key="3">Animated Heading</H>,
      <H key="4">Animated Heading</H>,
    ],
  },
};
