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
    "id",
    "class",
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
    "group",
    "animation",
    "timeline",
  ],
  props: {
    ...props,
    ...playerProps,
    alt: {
      ...props.alt,
      description: undefined,
      label: "Alt text",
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
