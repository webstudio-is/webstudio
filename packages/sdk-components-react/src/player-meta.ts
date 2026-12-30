import type { PropMeta } from "@webstudio-is/sdk";

export const playerPropertyFields = ["group", "animation", "start", "end"];

export const playerProgress = {
  label: "Progress",
  type: "number",
  control: "number",
  required: false,
} satisfies PropMeta;

export const playerPlayState = {
  label: "Play state",
  type: "string",
  control: "select",
  required: false,
  options: ["running", "paused"],
} satisfies PropMeta;

export const playerSource = (accept: string) =>
  ({
    label: "Source",
    type: "string",
    control: "file",
    required: false,
    accept,
    contentMode: true,
  }) satisfies PropMeta;

export const playerObject = (label: string) =>
  ({
    label,
    type: "object",
    control: "object",
    required: false,
    properties: {},
    rowFields: playerPropertyFields,
  }) satisfies PropMeta;

export const playerSelect = (label: string) =>
  ({
    label,
    type: "string",
    control: "select",
    required: false,
    options: [],
  }) satisfies PropMeta;

export const playerProps = {
  group: {
    required: false,
    label: "Animation group",
    type: "string",
    control: "select",
    options: ["none", "nearest"],
    defaultValue: "none",
    ancestorReference: {
      selectionProp: "animation",
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
      error:
        "Choose an Animation Group above the player without crossing a Slot.",
    },
  },
  animation: playerSelect("Animation"),
} satisfies Record<string, PropMeta>;
