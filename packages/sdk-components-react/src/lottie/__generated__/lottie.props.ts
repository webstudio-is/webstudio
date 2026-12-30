import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  alt: {
    required: false,
    control: "text",
    type: "string",
    description: "Replacement text for use when images are not available",
  },
  animation: { required: false, control: "text", type: "string" },
  animationId: { required: false, control: "text", type: "string" },
  autoplay: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
    description:
      "Hint that the media resource can be started automatically when the page is loaded",
  },
  direction: {
    required: false,
    control: "radio",
    type: "string",
    defaultValue: "forward",
    options: ["forward", "reverse"],
    description: "",
  },
  endFrame: { required: false, control: "number", type: "number" },
  fit: {
    required: false,
    control: "select",
    type: "string",
    defaultValue: "contain",
    options: ["contain", "cover", "fill", "none", "fit-width", "fit-height"],
  },
  group: { required: false, control: "text", type: "string" },
  loop: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
    description: "Whether to loop the media resource",
  },
  player: {
    required: false,
    control: "radio",
    type: "string",
    defaultValue: "Full",
    options: ["Auto", "Lightweight", "Full"],
  },
  playState: {
    required: false,
    control: "radio",
    type: "string",
    options: ["running", "paused"],
  },
  progress: { required: false, control: "number", type: "number" },
  speed: {
    required: false,
    control: "number",
    type: "number",
    defaultValue: 1,
  },
  src: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the resource",
  },
  startFrame: { required: false, control: "number", type: "number" },
  stateMachine: { required: false, control: "text", type: "string" },
  timeline: { required: false, control: "boolean", type: "boolean" },
};
