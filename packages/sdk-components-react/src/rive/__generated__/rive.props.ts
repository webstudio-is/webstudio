import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  alignment: {
    required: false,
    control: "select",
    type: "string",
    defaultValue: "center",
    options: [
      "center",
      "top left",
      "top",
      "top right",
      "left",
      "right",
      "bottom left",
      "bottom",
      "bottom right",
    ],
  },
  alt: {
    required: false,
    control: "text",
    type: "string",
    description: "Replacement text for use when images are not available",
  },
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
  renderer: {
    required: false,
    control: "radio",
    type: "string",
    options: ["Canvas", "WebGL2"],
  },
  src: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the resource",
  },
  stateMachine: { required: false, control: "text", type: "string" },
};
