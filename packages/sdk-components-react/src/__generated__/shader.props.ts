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
  group: { required: false, control: "text", type: "string" },
  speed: {
    required: false,
    control: "number",
    type: "number",
    defaultValue: 1,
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
  uniform: {
    required: false,
    control: "text",
    type: "string",
    defaultValue: "u_progress",
  },
  uniforms: {
    required: false,
    control: "text",
    type: "string",
    defaultValue: "{}",
  },
};
