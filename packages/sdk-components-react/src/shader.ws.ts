import { ShaderIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/shader.props";
import { playerPropertyFields, playerProps, playerSource } from "./player-meta";
import { paperEffects } from "./__generated__/paper-effects";

const numberProp = {
  type: "number",
  control: "number",
  required: false,
} as const;

export const meta: WsComponentMeta = {
  icon: ShaderIcon,
  category: "media",
  label: "Shader",
  description:
    "Paste a WebGL2 fragment shader from another tool or an AI assistant.",
  contentModel: { category: "instance", children: [] },
  presetStyle: {
    div: [
      ...div,
      { property: "height", value: { type: "unit", unit: "px", value: 240 } },
    ],
  },
  initialProps: [
    "shader",
    "src",
    "group",
    "animation",
    "timeline",
    "uniform",
    "startValue",
    "endValue",
    "code",
    "uniforms",
    "uniformOverrides",
    "speed",
    "frame",
  ],
  props: {
    ...props,
    ...playerProps,
    shader: {
      required: false,
      type: "string",
      control: "select",
      label: "Shader",
      options: ["Custom", "File", ...Object.keys(paperEffects)],
      defaultValue: "Custom",
    },
    src: playerSource(".frag"),
    group: { ...playerProps.group, label: "Group" },
    uniformOverrides: {
      required: false,
      type: "object",
      control: "object",
      label: "Uniform overrides",
      properties: {},
      rowFields: playerPropertyFields,
    },
    code: {
      required: false,
      control: "code",
      type: "string",
      language: "glsl",
      label: "Fragment shader",
      description:
        "Start with #version 300 es. Include main() and a vec4 output. Use u_time for seconds and u_resolution for pixel size.",
    },
    uniforms: {
      required: false,
      control: "code",
      type: "string",
      language: "json",
      label: "Uniforms",
      defaultValue: "{}",
      description:
        'Set shader inputs as JSON, for example {"amount": 0.5, "color": [1, 0, 0]}.',
    },
    uniform: {
      ...props.uniform,
      label: "Uniform",
      description: "Name the float input that follows the timeline.",
    },
    startValue: { ...props.startValue, label: "Start value" },
    endValue: { ...props.endValue, label: "End value" },
    speed: {
      ...numberProp,
      defaultValue: 1,
      description: "Set to 0 for a still frame.",
    },
    frame: {
      ...numberProp,
      defaultValue: 0,
      label: "Frame",
      description: "Starting time in milliseconds.",
    },
    minPixelRatio: {
      ...numberProp,
      defaultValue: 1,
      label: "Minimum pixel ratio",
      description: "Increase for a sharper shader on low-density screens.",
    },
    maxPixelCount: {
      ...numberProp,
      defaultValue: 2073600,
      label: "Maximum pixels",
      description: "Limit the number of pixels rendered by the shader.",
    },
  },
};
