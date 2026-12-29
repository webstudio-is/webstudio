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
    "group",
    "shader",
    "src",
    "animation",
    "timeline",
    "parameter",
    "startValue",
    "endValue",
    "code",
    "parameters",
    "parameterOverrides",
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
      description:
        "Choose a preset, load a .frag asset or URL with File, or paste code with Inline.",
      options: ["Inline", "File", ...Object.keys(paperEffects)],
      defaultValue: "Inline",
    },
    src: {
      ...playerSource(".frag"),
      description:
        "Select a .frag file or enter a URL. External hosts must allow requests from the Builder and your published site.",
    },
    group: {
      ...playerProps.group,
      label: "Group",
      description:
        "Choose an Animation Group above the shader to control playback. Choose None to run it independently.",
    },
    animation: {
      ...playerProps.animation,
      description: "Choose which animation in the group controls the shader.",
    },
    timeline: {
      ...props.timeline,
      description:
        "Turn on to match a shader input to the animation’s progress. Turn off to play and pause the shader with the group.",
    },
    parameterOverrides: {
      required: false,
      type: "object",
      control: "object",
      label: "Parameters",
      description:
        "Change individual inputs without editing the shader. Connect a number or color to an Animation Group to animate it.",
      properties: {},
      rowFields: playerPropertyFields,
    },
    code: {
      required: false,
      control: "code",
      type: "string",
      language: "glsl",
      label: "Fragment",
      description:
        "Paste WebGL2 fragment shader code. Start with #version 300 es and include main() and a vec4 output.",
    },
    parameters: {
      required: false,
      control: "code",
      type: "string",
      language: "json",
      label: "Parameters",
      defaultValue: "{}",
      description:
        'Set input names and values as JSON, for example {"amount": 0.5, "color": [1, 0, 0]}.',
    },
    parameter: {
      ...props.parameter,
      label: "Parameter",
      description:
        "Enter the name of a float input, or use u_time to control time in seconds.",
    },
    startValue: {
      ...props.startValue,
      label: "Start value",
      description: "Set the input value at the start of the animation.",
    },
    endValue: {
      ...props.endValue,
      label: "End value",
      description: "Set the input value at the end of the animation.",
    },
    speed: {
      ...numberProp,
      defaultValue: 1,
      description: "Set how quickly the shader plays. Use 0 for a still frame.",
    },
    frame: {
      ...numberProp,
      defaultValue: 0,
      label: "Frame",
      description:
        "Set the starting time in milliseconds. Set Speed to 0 to hold this frame.",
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
      description:
        "Limit how many pixels the shader draws. Lower values can improve performance but reduce detail.",
    },
  },
};
