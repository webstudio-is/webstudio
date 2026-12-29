import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  animation: { required: false, control: "text", type: "string" },
  code: { required: false, control: "text", type: "string" },
  endValue: {
    required: false,
    control: "number",
    type: "number",
    defaultValue: 1,
  },
  frame: { required: false, control: "number", type: "number" },
  group: { required: false, control: "text", type: "string" },
  maxPixelCount: { required: false, control: "number", type: "number" },
  minPixelRatio: { required: false, control: "number", type: "number" },
  parameter: {
    required: false,
    control: "text",
    type: "string",
    defaultValue: "u_progress",
  },
  parameters: {
    required: false,
    control: "text",
    type: "string",
    defaultValue: "{}",
  },
  shader: { required: false, control: "text", type: "string" },
  speed: { required: false, control: "number", type: "number" },
  src: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the resource",
  },
  startValue: {
    required: false,
    control: "number",
    type: "number",
    defaultValue: 0,
  },
  timeline: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: false,
  },
};
