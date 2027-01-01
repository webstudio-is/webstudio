import type { PropMeta } from "@webstudio-is/sdk";

export const playerProgress = {
  label: "Progress",
  description:
    "Set the playback position from 0 (start) to 1 (end). This takes priority over other playback settings.",
  type: "number",
  control: "number",
  required: false,
} satisfies PropMeta;

export const playerSource = (accept: string, description?: string) =>
  ({
    label: "Source",
    description,
    type: "string",
    control: "file",
    required: false,
    accept,
    contentMode: true,
  }) satisfies PropMeta;

export const playerObject = (label: string, description: string) =>
  ({
    label,
    description,
    type: "object",
    control: "object",
    required: false,
    properties: {},
  }) satisfies PropMeta;

export const playerSelect = (label: string, description: string) =>
  ({
    label,
    description,
    type: "string",
    control: "select",
    required: false,
    options: [],
  }) satisfies PropMeta;

export const animationPlayerProps = (props: Record<string, PropMeta>) => ({
  ...props,
  alt: {
    ...props.alt,
    label: "Alt",
    description:
      "Describe the animation or its action for people who use screen readers.",
    contentMode: true,
  },
  autoplay: {
    ...props.autoplay,
    label: "Autoplay",
    description: "Start playing when the animation loads.",
  },
  fit: {
    ...props.fit,
    label: "Fit",
    description: "Choose how the animation fits inside the available space.",
  },
  stateMachine: playerSelect(
    "State machine",
    "Choose the state machine that controls how the animation responds to interactions."
  ),
});

export const stateMachineInputs = (label: string) =>
  playerObject(
    label,
    "Set values or trigger events in the selected state machine."
  );
