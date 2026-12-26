import type { DotLottie } from "@lottiefiles/dotlottie-web";

export type LottiePlayer = Pick<
  DotLottie,
  | "activeAnimationId"
  | "destroy"
  | "layout"
  | "loop"
  | "manifest"
  | "pause"
  | "play"
  | "resetSegment"
  | "resize"
  | "setFrame"
  | "setLayout"
  | "setLoop"
  | "setSegment"
  | "setSpeed"
  | "totalFrames"
> & { setMode(mode: "forward" | "reverse"): void };
