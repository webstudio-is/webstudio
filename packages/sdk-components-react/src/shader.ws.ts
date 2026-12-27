import { GradientLinearIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/shader.props";
import { playerProps } from "./player-meta";

export const meta: WsComponentMeta = {
  icon: GradientLinearIcon,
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
    "group",
    "animation",
    "timeline",
    "uniform",
    "startValue",
    "endValue",
    "code",
    "uniforms",
    "speed",
  ],
  props: {
    ...props,
    ...playerProps,
    group: { ...playerProps.group, label: "Group" },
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
      description:
        "Name the float input that follows the timeline. Time stays at zero.",
    },
    startValue: { ...props.startValue, label: "Start value" },
    endValue: { ...props.endValue, label: "End value" },
    speed: { ...props.speed, description: "Set to 0 for a still frame." },
  },
};
