// Use the browser entry so SSR bundlers don't include native image libraries.
import {
  getManifest,
  getAnimations,
  getImage,
} from "@dotlottie/dotlottie-js/index.browser";
import type { LottieAnimation } from "./lottie-player-types";

export const readLottieArchive = async ({
  source,
  signal,
  animationId,
  inlineAssets,
}: {
  source: ArrayBuffer;
  signal: AbortSignal;
  animationId?: string;
  inlineAssets: boolean;
}): Promise<LottieAnimation> => {
  signal.throwIfAborted();
  const archive = new Uint8Array(source);
  const manifest = await getManifest(archive);
  signal.throwIfAborted();
  if (!manifest || !Array.isArray(manifest.animations)) {
    throw new Error();
  }
  const choices = {
    animations: manifest.animations.map(({ id }) => ({ id })),
  };
  const ids = choices.animations.map(({ id }) => id);
  const initial =
    "initial" in manifest ? manifest.initial?.animation : undefined;
  const activeAnimationId = ids.includes(animationId ?? "")
    ? animationId
    : ids.includes(initial ?? "")
      ? initial
      : ids[0];
  if (!activeAnimationId) {
    throw new Error();
  }
  const animations = await getAnimations(
    archive,
    { inlineAssets },
    ({ name }) => name === activeAnimationId
  );
  signal.throwIfAborted();
  const selected = animations[activeAnimationId];
  if (inlineAssets && selected?.assets) {
    // The archive reader can leave filename-based images unresolved.
    for (const asset of selected.assets) {
      if (
        "p" in asset &&
        typeof asset.p === "string" &&
        "u" in asset &&
        asset.e !== 1
      ) {
        const image = await getImage(archive, asset.p);
        signal.throwIfAborted();
        if (image) {
          asset.p = image;
          asset.u = "";
          asset.e = 1;
        }
      }
    }
  }
  return { data: selected, manifest: choices, activeAnimationId };
};
