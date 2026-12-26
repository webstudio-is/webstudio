import type { DotLottie } from "@lottiefiles/dotlottie-web";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

export const getLottieOptions = (
  player: Pick<DotLottie, "manifest" | "activeAnimationId">
): PropOptions | undefined => {
  const options = player.manifest?.animations.map(({ id }) => id);
  if (options && options.length > 1) {
    return { animationId: { options, value: player.activeAnimationId } };
  }
};

// Both the browser and the CLI load local bytes. A truncated archive can
// return without a load or loadError event, so check the synchronous result.
export const loadLottieData = async (
  player: DotLottie,
  source: Promise<ArrayBuffer>,
  animationId?: string
) => {
  const [bytes] = await Promise.all([
    source,
    new Promise<void>((resolve, reject) => {
      if (player.isReady) {
        resolve();
        return;
      }
      player.addEventListener("ready", () => resolve());
      player.addEventListener("loadError", reject);
    }),
  ]);
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    data = bytes;
  }
  player.load({ data, animationId, autoplay: false, volume: 0 });
  if (!player.isLoaded) {
    throw new Error();
  }
};
