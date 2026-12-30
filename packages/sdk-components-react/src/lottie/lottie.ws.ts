import {
  playerDescriptions,
  playerObject,
  playerProgress,
  playerSelect,
  playerSource,
} from "../player-meta";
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
    "src",
    "alt",
    "progress",
    "isPaused",
    "animationId",
    "stateMachine",
    "inputs",
    "slots",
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
    progress: playerProgress,
    isPaused: {
      ...props.isPaused,
      label: "Paused",
      description: "Play or pause the animation. This overrides Autoplay.",
    },
    player: {
      ...props.player,
      label: "Player",
      description:
        "Auto selects a player based on the animation. Lightweight downloads about 80 KB, but may not support features such as expressions. Full downloads about 675 KB and supports more animation features. Try Full if the animation doesn’t look right. Sizes are compressed and exclude the animation file.",
    },
    alt: {
      ...props.alt,
      description: playerDescriptions.alt,
      label: "Alt",
      contentMode: true,
    },
    autoplay: {
      ...props.autoplay,
      label: "Autoplay",
      description: playerDescriptions.autoplay,
    },
    loop: {
      ...props.loop,
      label: "Loop",
      description: "Repeat the animation when it ends.",
    },
    speed: {
      ...props.speed,
      label: "Speed",
      description:
        "Set the playback speed. Use 1 for normal speed or 2 for double speed.",
    },
    direction: {
      ...props.direction,
      label: "Direction",
      description: "Play the animation forward or in reverse.",
    },
    fit: { ...props.fit, label: "Fit", description: playerDescriptions.fit },
    startFrame: {
      ...props.startFrame,
      label: "Start frame",
      description: "Set the first frame of the playback range.",
    },
    endFrame: {
      ...props.endFrame,
      label: "End frame",
      description: "Set the last frame of the playback range.",
    },
    src: playerSource(
      ".json,.lottie",
      "Choose a .json or .lottie file or enter its URL."
    ),
    stateMachine: playerSelect(
      "State machine",
      playerDescriptions.stateMachine
    ),
    inputs: playerObject("Inputs", playerDescriptions.inputs),
    slots: playerObject(
      "Slots",
      "Override colors, numbers or text exposed by the animation."
    ),
    animationId: {
      ...playerSelect(
        "Animation",
        "Choose which animation to play from the .lottie file."
      ),
      contentMode: true,
    },
  },
};
