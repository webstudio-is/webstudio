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
    group: { ...playerProps.group, label: "Group" },
    player: {
      ...props.player,
      label: "Player",
      description:
        "Auto chooses a player for the animation. Lightweight downloads less data. Choose Full if the animation doesn’t look right.",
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
