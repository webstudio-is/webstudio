import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  paused: { required: false, control: "boolean", type: "boolean" },
  progress: { required: false, control: "number", type: "number" },
};
