import {
  playerPlayState,
  playerProgress,
  playerProps,
  playerSource,
} from "./player-meta";
import { VideoIcon } from "@webstudio-is/icons/svg";
import type { WsComponentMeta } from "@webstudio-is/sdk";

import { props } from "./__generated__/video.props";

export const meta: WsComponentMeta = {
  icon: VideoIcon,
  presetStyle: {
    video: [
      {
        property: "max-width",
        value: { type: "unit", unit: "%", value: 100 },
      },
    ],
  },
  initialProps: [
    "id",
    "class",
    "width",
    "height",
    "src",
    "autoPlay",
    "controls",
    "loop",
    "muted",
    "preload",
    "playsInline",
    "progress",
    "playState",
  ],
  props: {
    ...props,
    ...playerProps,
    progress: playerProgress,
    playState: playerPlayState,
    // Automatically generated props don't have the right control.
    src: playerSource(".mp4,.webm,.mpg,.mpeg,.mov"),
    width: {
      type: "number",
      control: "number",
      required: false,
      contentMode: false,
    },
    height: {
      type: "number",
      control: "number",
      required: false,
      contentMode: false,
    },
  },
};
