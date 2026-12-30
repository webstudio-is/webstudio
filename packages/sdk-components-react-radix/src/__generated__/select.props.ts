import type { PropMeta } from "@webstudio-is/sdk";

export const propsSelect: Record<string, PropMeta> = {
  autoComplete: {
    required: false,
    control: "text",
    type: "string",
    description: "Hint for form autofill feature",
  },
  defaultValue: {
    required: false,
    control: "text",
    type: "string",
    description: "Set the value of the option selected initially.",
  },
  dir: {
    required: false,
    control: "radio",
    type: "string",
    options: ["ltr", "rtl"],
    description: "The text directionality of the element",
  },
  disabled: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Whether the form control is disabled",
  },
  form: {
    required: false,
    control: "text",
    type: "string",
    description: "Associates the element with a form element",
  },
  name: {
    required: false,
    control: "text",
    type: "string",
    description:
      "Name of the element to use for form submission and in the form.elements API",
  },
  open: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Open or close the list of options.",
  },
  required: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Whether the control is required for form submission",
  },
  value: {
    required: false,
    control: "text",
    type: "string",
    description: "Current value of the element",
  },
};
export const propsSelectTrigger: Record<string, PropMeta> = {};
export const propsSelectValue: Record<string, PropMeta> = {
  placeholder: {
    required: false,
    control: "text",
    type: "string",
    description: "User-visible label to be placed within the form control",
  },
};
export const propsSelectContent: Record<string, PropMeta> = {
  align: {
    required: false,
    control: "radio",
    type: "string",
    options: ["center", "start", "end"],
    description:
      "Align the content with the start, center or end of the trigger.",
  },
  alignOffset: {
    required: false,
    control: "number",
    type: "number",
    description:
      "The offset in pixels from the “start“ or “end“ alignment options.",
  },
  arrowPadding: {
    required: false,
    control: "number",
    type: "number",
    description:
      "This setting has no effect because the component has no arrow.",
  },
  avoidCollisions: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Adjust the position to keep the content in view.",
  },
  hideWhenDetached: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Hide the content when the trigger is out of view.",
  },
  sideOffset: {
    required: false,
    control: "number",
    type: "number",
    description: "The distance in pixels between the Content and the Trigger.",
  },
  sticky: {
    required: false,
    control: "radio",
    type: "string",
    options: ["partial", "always"],
    description:
      "Choose whether the content can move away from the trigger to stay in view.",
  },
  updatePositionStrategy: {
    required: false,
    control: "radio",
    type: "string",
    options: ["always", "optimized"],
    description:
      "Choose whether to update the position as needed or on every animation frame.",
  },
};
export const propsSelectViewport: Record<string, PropMeta> = {
  nonce: {
    required: false,
    control: "text",
    type: "string",
    description:
      "Cryptographic nonce used in Content Security Policy checks [CSP]",
  },
};
export const propsSelectItem: Record<string, PropMeta> = {
  disabled: {
    required: false,
    control: "boolean",
    type: "boolean",
    description: "Whether the form control is disabled",
  },
  textValue: {
    required: false,
    control: "text",
    type: "string",
    description: "Set the text visitors can type to find this option.",
  },
  value: {
    required: true,
    control: "text",
    type: "string",
    description: "Current value of the element",
  },
};
export const propsSelectItemIndicator: Record<string, PropMeta> = {};
export const propsSelectItemText: Record<string, PropMeta> = {};
