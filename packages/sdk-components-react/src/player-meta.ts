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

export const playerObject = (label: string, description?: string) =>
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

export const playerDescriptions = {
  alt: "Describe the animation or its action for people who use screen readers.",
  autoplay: "Start playing when the animation loads.",
  fit: "Choose how the animation fits inside the available space.",
  stateMachine:
    "Choose the state machine that controls how the animation responds to interactions.",
  inputs: "Set values or trigger events in the selected state machine.",
};
