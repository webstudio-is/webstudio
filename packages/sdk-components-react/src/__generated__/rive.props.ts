import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  alt: {
    required: false,
    control: "text",
    type: "string",
    description: "Replacement text for use when images are not available",
  },
  animation: { required: false, control: "text", type: "string" },
  artboard: { required: false, control: "text", type: "string" },
  autoplay: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
    description:
      "Hint that the media resource can be started automatically when the page is loaded",
  },
  controls: {
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
    description: "Show user agent controls",
  },
  endValue: { required: false, control: "number", type: "number" },
  fit: {
    required: false,
    control: "select",
    type: "string",
    defaultValue: "contain",
    options: [
      "contain",
      "cover",
      "fill",
      "none",
      "fitWidth",
      "fitHeight",
      "scaleDown",
    ],
  },
  group: { required: false, control: "text", type: "string" },
  number: { required: false, control: "text", type: "string" },
  src: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the resource",
  },
  startValue: { required: false, control: "number", type: "number" },
  stateMachine: { required: false, control: "text", type: "string" },
  timeline: { required: false, control: "boolean", type: "boolean" },
  value: {
    required: false,
    control: "number",
    type: "number",
    description: "Value of the form control",
  },
};
