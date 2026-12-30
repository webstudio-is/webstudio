import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  animation: { required: false, control: "text", type: "string" },
  group: { required: false, control: "text", type: "string" },
  playState: {
    required: false,
    control: "radio",
    type: "string",
    options: ["running", "paused"],
  },
  progress: { required: false, control: "number", type: "number" },
  timeline: { required: false, control: "boolean", type: "boolean" },
};
