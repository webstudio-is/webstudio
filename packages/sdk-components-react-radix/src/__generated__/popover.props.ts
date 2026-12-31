import type { PropMeta } from "@webstudio-is/sdk";

export const propsPopover: Record<string, PropMeta> = {
  open: {
    required: false,
    control: "boolean",
    type: "boolean",
    description:
      "Show or hide the content of this component on the canvas. This will not affect the initial state of the component.",
  },
};
export const propsPopoverTrigger: Record<string, PropMeta> = {};
export const propsPopoverContent: Record<string, PropMeta> = {
  align: {
    required: false,
    control: "radio",
    type: "string",
    defaultValue: "center",
    options: ["center", "start", "end"],
    description:
      "The popover stays centered on the trigger. Changing this setting has no effect.",
  },
  alignOffset: {
    required: false,
    control: "number",
    type: "number",
    description: "This offset has no effect because the popover is centered.",
  },
  arrowPadding: {
    required: false,
    control: "number",
    type: "number",
    description:
      "This setting has no effect because the component has no arrow.",
  },
  avoidCollisions: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Adjust the position to keep the content in view.",
  },
  hideWhenDetached: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
    description: "Hide the content when the trigger is out of view.",
  },
  side: {
    required: false,
    control: "select",
    type: "string",
    options: ["top", "right", "bottom", "left"],
    description:
      "The preferred alignment against the Trigger. May change when collisions occur.",
  },
  sideOffset: {
    required: false,
    control: "number",
    type: "number",
    defaultValue: 4,
    description: "The distance in pixels between the Content and the Trigger.",
  },
  sticky: {
    required: false,
    control: "radio",
    type: "string",
    options: ["partial", "always"],
    description:
      "Choose whether the content can move away from the trigger to stay in view.",
  },
  updatePositionStrategy: {
    required: false,
    control: "radio",
    type: "string",
    options: ["always", "optimized"],
    description:
      "Choose whether to update the position as needed or on every animation frame.",
  },
};
export const propsPopoverClose: Record<string, PropMeta> = {};
