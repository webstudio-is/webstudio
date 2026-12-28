import type { Manifest } from "@lottiefiles/dotlottie-web";

export type LottieAnimation = {
  data: unknown;
  manifest?: Manifest;
  activeAnimationId?: string;
};
