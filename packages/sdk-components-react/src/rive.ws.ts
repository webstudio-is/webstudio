import { riveInputRow, rivePropertyRow } from "./rive-options";
import { RiveIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/rive.props";
import { playerProps } from "./player-meta";

// Picker wording is a placeholder pending review in PR #6816.
export const meta: WsComponentMeta = {
  icon: RiveIcon,
  category: "media",
  label: "Rive",
  description: "Play an interactive animation from a Rive file.",
  contentModel: { category: "instance", children: [] },
  presetStyle: { div },
  initialProps: [
    "group",
    "animation",
    "timeline",
    "src",
    "alt",
    "modelProperties",
    "stateMachineInputs",
    "artboard",
    "stateMachine",
    "autoplay",
    "controls",
    "fit",
    "alignment",
    "number",
    "value",
    "startValue",
    "endValue",
    "renderer",
  ],
  props: {
    ...props,
    ...playerProps,
    modelProperties: {
      type: "object",
      control: "object",
      required: false,
      label: "Model properties",
      properties: {},
      legacyNamespace: rivePropertyRow.aliases[0],
      rowFields: rivePropertyRow.rowFields,
    },
    stateMachineInputs: {
      type: "object",
      control: "object",
      required: false,
      label: "State machine inputs",
      properties: {},
      rowFields: riveInputRow.rowFields,
    },
    group: {
      ...playerProps.group,
      label: "Group",
      ancestorReference: {
        ...playerProps.group.ancestorReference,
        rowNamespace: [
          rivePropertyRow.namespace,
          ...rivePropertyRow.aliases,
          riveInputRow.namespace,
        ],
      },
    },
    timeline: { ...props.timeline, label: "Timeline" },
    src: {
      label: "Source",
      type: "string",
      control: "file",
      required: false,
      accept: ".riv",
      contentMode: true,
    },
    artboard: {
      label: "Artboard",
      type: "string",
      control: "select",
      required: false,
      options: [],
    },
    stateMachine: {
      label: "State machine",
      type: "string",
      control: "select",
      required: false,
      options: [],
    },
    number: {
      label: "Number",
      type: "string",
      control: "select",
      required: false,
      options: [],
    },
    alt: {
      ...props.alt,
      label: "Alt",
      description: undefined,
      contentMode: true,
    },
    autoplay: { ...props.autoplay, label: "Autoplay", description: undefined },
    controls: {
      ...props.controls,
      label: "Show playback control",
      description: undefined,
    },
    fit: { ...props.fit, label: "Fit" },
    alignment: { ...props.alignment, label: "Alignment" },
    value: { ...props.value, label: "Value", description: undefined },
    startValue: { ...props.startValue, label: "Start value" },
    endValue: { ...props.endValue, label: "End value" },
    renderer: {
      label: "Renderer",
      type: "string",
      control: "select",
      required: false,
      options: ["Canvas", "WebGL2"],
      defaultValue: "Canvas",
      description:
        "Canvas downloads about 1.4 MB (gzip) but may not render features such as artboard paints. WebGL2 downloads about 1.7 MB, renders more features, and requires WebGL2. GPU Canvas content is not supported. Using both on a page downloads both. Sizes exclude the Rive file.",
    },
  },
};
