import type { DotLottie } from "@lottiefiles/dotlottie-web";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

export const getLottieOptions = (
  player: DotLottie
): PropOptions | undefined => {
  const options = player.manifest?.animations.map(({ id }) => id);
  if (options && options.length > 1) {
    return { animationId: { options, value: player.activeAnimationId } };
  }
};
