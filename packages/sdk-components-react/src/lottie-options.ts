import { decodeUtf8 } from "@webstudio-is/content-engine/byte-stream";
import type { Data, DotLottie } from "@lottiefiles/dotlottie-web";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

export const getLottieOptions = (
  player: Pick<DotLottie, "manifest" | "activeAnimationId">
): PropOptions | undefined => {
  const options = player.manifest?.animations.map(({ id }) => id);
  if (options && options.length > 1) {
    return { animationId: { options, value: player.activeAnimationId } };
  }
};

export const decodeLottieData = (bytes: ArrayBuffer): Data => {
  try {
    return JSON.parse(decodeUtf8(new Uint8Array(bytes)));
  } catch {
    return bytes;
  }
};

// Both the browser and the CLI load local bytes. A truncated archive can
// return without a load or loadError event, so check the synchronous result.
export const loadLottieData = async (
  player: DotLottie,
  source: Promise<ArrayBuffer> | Data,
  animationId?: string
) => {
  const [data] = await Promise.all([
    source instanceof Promise ? source.then(decodeLottieData) : source,
    new Promise<void>((resolve, reject) => {
      if (player.isReady) {
        resolve();
        return;
      }
      player.addEventListener("ready", () => resolve());
      player.addEventListener("loadError", reject);
    }),
  ]);
  player.load({ data, animationId, autoplay: false, volume: 0 });
  if (!player.isLoaded) {
    throw new Error();
  }
};
