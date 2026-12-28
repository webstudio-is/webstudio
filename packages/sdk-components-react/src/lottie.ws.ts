import {
  lottiePropertyFields,
  lottiePropertyNamespaces,
} from "./lottie-options";
import { playerProps } from "./player-meta";
import { LottieIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";
import { div } from "@webstudio-is/sdk/normalize.css";
import { props } from "./__generated__/lottie.props";

export const meta: WsComponentMeta = {
  icon: LottieIcon,
  category: "media",
  label: "Lottie",
  description: "Play a Lottie animation from a JSON or .lottie file.",
  contentModel: { category: "instance", children: [] },
  presetStyle: { div },
  initialProps: [
    "group",
    "animation",
    "timeline",
    "src",
    "animationId",
    "stateMachine",
    "inputs",
    "slots",
    "alt",
    "autoplay",
    "loop",
    "speed",
    "direction",
    "fit",
    "startFrame",
    "endFrame",
    "player",
  ],
  props: {
    ...props,
    ...playerProps,
    group: {
      ...playerProps.group,
      label: "Group",
      ancestorReference: {
        ...playerProps.group.ancestorReference,
        rowNamespace: [...lottiePropertyNamespaces],
      },
    },
    player: {
      ...props.player,
      label: "Player",
      description:
        "Auto selects a player based on the animation. Lightweight downloads about 80 KB, but may not support features such as expressions. Full downloads about 675 KB and supports more animation features. Try Full if the animation doesn’t look right. Sizes are compressed and exclude the animation file.",
    },
    alt: {
      ...props.alt,
      description: undefined,
      label: "Alt",
      contentMode: true,
    },
    autoplay: { ...props.autoplay, description: undefined, label: "Autoplay" },
    loop: { ...props.loop, description: undefined, label: "Loop" },
    speed: { ...props.speed, label: "Speed" },
    direction: { ...props.direction, label: "Direction" },
    fit: { ...props.fit, label: "Fit" },
    startFrame: { ...props.startFrame, label: "Start frame" },
    endFrame: { ...props.endFrame, label: "End frame" },
    src: {
      label: "Source",
      type: "string",
      control: "file",
      required: false,
      accept: ".json,.lottie",
      contentMode: true,
    },
    stateMachine: {
      label: "State machine",
      type: "string",
      control: "select",
      required: false,
      options: [],
    },
    inputs: {
      label: "Inputs",
      type: "object",
      control: "object",
      required: false,
      properties: {},
      rowFields: lottiePropertyFields,
    },
    slots: {
      label: "Slots",
      type: "object",
      control: "object",
      required: false,
      properties: {},
      rowFields: lottiePropertyFields,
    },
    animationId: {
      label: "Animation",
      type: "string",
      control: "select",
      required: false,
      options: [],
      contentMode: true,
    },
  },
};
