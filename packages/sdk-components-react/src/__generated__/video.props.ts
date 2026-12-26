import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  animation: { required: false, control: "text", type: "string" },
  group: { required: false, control: "text", type: "string" },
  timeline: { required: false, control: "boolean", type: "boolean" },
};
