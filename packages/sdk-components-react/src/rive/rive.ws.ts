import { RiveIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/rive.props";
import {
  playerDescriptions,
  playerObject,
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
    "renderer",
  ],
  props: {
    ...props,
    modelProperties: playerObject(
      "Model properties",
      "Change values exposed by the Rive file’s data model."
    ),
    stateMachineInputs: playerObject(
      "State machine inputs",
      playerDescriptions.inputs
    ),
    src: playerSource(".riv", "Choose a .riv file or enter its URL."),
    artboard: playerSelect(
      "Artboard",
      "Choose which artboard to display from the Rive file."
    ),
    stateMachine: playerSelect(
      "State machine",
      playerDescriptions.stateMachine
    ),
    alt: {
      ...props.alt,
      label: "Alt",
      description: playerDescriptions.alt,
      contentMode: true,
    },
    autoplay: {
      ...props.autoplay,
      label: "Autoplay",
      description: playerDescriptions.autoplay,
    },
    controls: {
      ...props.controls,
      label: "Show playback control",
      description: "Let visitors pause and resume the animation.",
    },
    fit: { ...props.fit, label: "Fit", description: playerDescriptions.fit },
    alignment: {
      ...props.alignment,
      label: "Alignment",
      description: "Position the animation inside the available space.",
    },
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
