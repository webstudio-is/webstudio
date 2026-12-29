import { RiveIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/rive.props";
import {
  playerObject,
  playerProps,
  playerSelect,
  playerSource,
} from "../player-meta";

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
    modelProperties: playerObject("Model properties"),
    stateMachineInputs: playerObject("State machine inputs"),
    group: { ...playerProps.group, label: "Group" },
    timeline: { ...props.timeline, label: "Timeline" },
    src: playerSource(".riv"),
    artboard: playerSelect("Artboard"),
    stateMachine: playerSelect("State machine"),
    number: playerSelect("Number"),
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
