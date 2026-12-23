import {
  AnimationPanelContent,
  AnimationSettingsPopover,
} from "./animation-panel-content";
import {
  Box,
  DialogClose,
  DialogTitle,
  DialogTitleActions,
  FloatingPanel,
  StorySection,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import { useEffect, useState } from "react";
import type { ScrollAnimation, ViewAnimation } from "@webstudio-is/sdk";

export default {
  title: "Settings panel/Animation panel content",
  component: AnimationPanelContent,
  parameters: {
    layout: "centered",
  },
  decorators: [
    (Story: React.ComponentType) => (
      <Box
        css={{
          background: cssVar("--background-primary"),
          padding: 16,
          width: theme.sizes.sidebarWidth,
        }}
      >
        <Story />
      </Box>
    ),
  ],
};

const scrollInitialValue: ScrollAnimation = {
  name: "scroll-animation",
  timing: {
    rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
    rangeEnd: ["end", { type: "unit", value: 100, unit: "%" }],
  },
  keyframes: [
    {
      offset: 0,
      styles: {
        opacity: { type: "unit", value: 0, unit: "%" },
        color: { type: "rgb", r: 255, g: 0, b: 0, alpha: 1 },
      },
    },
  ],
};

const viewInitialValue: ViewAnimation = {
  name: "view-animation",
  timing: {
    rangeStart: ["entry", { type: "unit", value: 0, unit: "%" }],
    rangeEnd: ["exit", { type: "unit", value: 100, unit: "%" }],
  },
  keyframes: [
    {
      offset: 0,
      styles: {
        opacity: { type: "unit", value: 0, unit: "%" },
        color: { type: "rgb", r: 255, g: 0, b: 0, alpha: 1 },
      },
    },
  ],
};

const ScrollAnimationDemo = () => {
  const [value, setValue] = useState<ScrollAnimation>(scrollInitialValue);
  return (
    <AnimationPanelContent
      type="scroll"
      value={value}
      onChange={(newValue, isEphemeral) => {
        if (newValue === undefined || isEphemeral) {
          return;
        }
        setValue(newValue as ScrollAnimation);
      }}
    />
  );
};

const ViewAnimationDemo = () => {
  const [value, setValue] = useState<ViewAnimation>(viewInitialValue);
  return (
    <AnimationPanelContent
      type="view"
      value={value}
      onChange={(newValue, isEphemeral) => {
        if (newValue === undefined || isEphemeral) {
          return;
        }
        setValue(newValue as ViewAnimation);
      }}
    />
  );
};

export const AnimationPanelContentStory = () => (
  <>
    <StorySection title="Scroll animation">
      <ScrollAnimationDemo />
    </StorySection>
    <StorySection title="View animation">
      <ViewAnimationDemo />
    </StorySection>
  </>
);

const viewWithStopsInitialValue: ViewAnimation = {
  ...viewInitialValue,
  keyframes: [
    {
      offset: 0,
      easing: "ease-out",
      composite: "add",
      styles: {
        opacity: { type: "unit", value: 0, unit: "number" },
      },
    },
    {
      offset: 1,
      composite: "accumulate",
      styles: {
        opacity: { type: "unit", value: 1, unit: "number" },
      },
    },
  ],
};

const AnimationPanelWithHeaderDemo = ({
  openTarget,
}: {
  openTarget: "settings" | "keyframe";
}) => {
  const [value, setValue] = useState<ViewAnimation>(viewWithStopsInitialValue);

  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      const trigger =
        openTarget === "settings"
          ? document.querySelector<HTMLButtonElement>(
              'button[aria-label="Animation settings"]'
            )
          : Array.from(
              document.querySelectorAll<HTMLElement>('[role="button"], button')
            ).find((element) => element.textContent?.trim() === "0%");
      trigger?.click();
    });
    return () => cancelAnimationFrame(frameId);
  }, [openTarget]);

  const handleChange = (
    newValue: ScrollAnimation | ViewAnimation | undefined,
    isEphemeral: boolean
  ) => {
    if (newValue === undefined || isEphemeral) {
      return;
    }
    setValue(newValue as ViewAnimation);
  };

  return (
    <Box
      data-floating-panel-container
      css={{ width: theme.sizes.sidebarWidth, height: 480 }}
    >
      <FloatingPanel
        open
        closeOnInteractOutside={false}
        placement="right-start"
        title={
          <DialogTitle
            css={{ paddingLeft: theme.spacing[6] }}
            suffix={
              <DialogTitleActions>
                <AnimationSettingsPopover
                  type="view"
                  value={value}
                  onChange={handleChange}
                />
                <DialogClose />
              </DialogTitleActions>
            }
          >
            {value.name}
          </DialogTitle>
        }
        content={
          <AnimationPanelContent
            type="view"
            value={value}
            onChange={handleChange}
          />
        }
      >
        <Box css={{ width: 1, height: 1 }} />
      </FloatingPanel>
    </Box>
  );
};

export const AnimationSettingsHeaderPopoverStory = () => (
  <AnimationPanelWithHeaderDemo openTarget="settings" />
);
AnimationSettingsHeaderPopoverStory.parameters = {
  visualRegression: { settleTime: 100 },
};

export const KeyframeCompositeAfterEasingStory = () => (
  <AnimationPanelWithHeaderDemo openTarget="keyframe" />
);
KeyframeCompositeAfterEasingStory.parameters = {
  visualRegression: { settleTime: 100 },
};
