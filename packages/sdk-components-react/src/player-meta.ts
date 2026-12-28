import type { PropMeta } from "@webstudio-is/sdk";

export const playerPropertyFields = ["group", "animation", "start", "end"];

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
  animation: {
    required: false,
    label: "Animation",
    type: "string",
    control: "select",
    options: [],
  },
} satisfies Record<string, PropMeta>;
