import { PlayIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/rive.props";
import { playerProps } from "./player-meta";

// Picker icon and wording are placeholders pending review in PR #6816.
export const meta: WsComponentMeta = {
  icon: PlayIcon,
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
    "artboard",
    "stateMachine",
    "alt",
    "autoplay",
    "controls",
    "fit",
    "number",
    "value",
    "startValue",
    "endValue",
  ],
  props: {
    ...props,
    ...playerProps,
    group: { ...playerProps.group, label: "Group" },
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
    value: { ...props.value, label: "Value", description: undefined },
    startValue: { ...props.startValue, label: "Start value" },
    endValue: { ...props.endValue, label: "End value" },
  },
};
