import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  code: { required: false, control: "text", type: "string" },
  frame: { required: false, control: "number", type: "number" },
  maxPixelCount: { required: false, control: "number", type: "number" },
  minPixelRatio: { required: false, control: "number", type: "number" },
  shader: { required: false, control: "text", type: "string" },
  speed: { required: false, control: "number", type: "number" },
  src: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the resource",
  },
};
