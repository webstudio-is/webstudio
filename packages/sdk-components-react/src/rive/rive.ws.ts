import { RiveIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/rive.props";
import {
  animationPlayerProps,
  stateMachineInputs,
  playerObject,
  playerSelect,
  playerSource,
} from "../shared/player-meta";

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
    ...animationPlayerProps(props),
    modelProperties: playerObject(
      "Model properties",
      "Change values exposed by the Rive file’s data model."
    ),
    stateMachineInputs: stateMachineInputs("State machine inputs"),
    src: playerSource(".riv", "Choose a .riv file or enter its URL."),
    artboard: playerSelect(
      "Artboard",
      "Choose which artboard to display from the Rive file."
    ),
    controls: {
      ...props.controls,
      label: "Show playback control",
      description: "Let visitors pause and resume the animation.",
    },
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
