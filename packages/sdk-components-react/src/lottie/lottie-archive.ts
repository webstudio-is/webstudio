import type {
  AnimationData,
  Manifest,
  ManifestV1,
} from "@dotlottie/dotlottie-js/index.browser";
import { strFromU8, unzip } from "fflate";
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
  const archive = new Uint8Array(source);
  // Only inflate the manifest and the selected entry. fflate uses a worker
  // for large entries, so stop it when the source changes.
  const readJson = async (path: string, entries?: string[]) => {
    signal.throwIfAborted();
    const bytes = await new Promise<Uint8Array | undefined>(
      (resolve, reject) => {
        const abort = () => {
          terminate();
          reject(signal.reason);
        };
        const terminate = unzip(
          archive,
          {
            filter: ({ name }) => {
              entries?.push(name);
              return name === path;
            },
          },
          (error, files) => {
            signal.removeEventListener("abort", abort);
            if (error) {
              reject(error);
              return;
            }
            resolve(files[path]);
          }
        );
        signal.addEventListener("abort", abort, { once: true });
      }
    );
    signal.throwIfAborted();
    if (!bytes) {
      throw new Error();
    }
    return JSON.parse(strFromU8(bytes));
  };
  const entries: string[] = [];
  const manifest: Manifest | ManifestV1 = await readJson(
    "manifest.json",
    entries
  );
  if (!manifest || !Array.isArray(manifest.animations)) {
    throw new Error();
  }
  const choices = {
    initial: "initial" in manifest ? manifest.initial : undefined,
    stateMachines:
      "stateMachines" in manifest && Array.isArray(manifest.stateMachines)
        ? manifest.stateMachines.filter(
            (entry) => typeof entry?.id === "string" && entry.id.length > 0
          )
        : undefined,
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
  const folder = manifest.version === "2" ? "a/" : "animations/";
  // dotlottie-js removes the first ".json" anywhere in the filename and
  // keeps the last match. Also allow canonical names for IDs containing ".json".
  let path = `${folder}${activeAnimationId}.json`;
  for (let index = entries.length - 1; index >= 0; index--) {
    const name = entries[index];
    if (
      name.startsWith(folder) &&
      name.slice(folder.length).replace(".json", "") === activeAnimationId
    ) {
      path = name;
      break;
    }
  }
  const selected: AnimationData = await readJson(path);
  if (inlineAssets && (selected.assets?.length || selected.fonts)) {
    // Use the browser entry so SSR bundlers don't include native image libraries.
    const {
      inlineImageAssets,
      inlineAudioAssets,
      inlineVideoAssets,
      inlineFontAssets,
      getImage,
    } = await import("@dotlottie/dotlottie-js/index.browser");
    const animations = { [activeAnimationId]: selected };
    for (const inline of [
      inlineImageAssets,
      inlineAudioAssets,
      inlineVideoAssets,
      inlineFontAssets,
    ]) {
      signal.throwIfAborted();
      await inline(archive, animations);
    }
    signal.throwIfAborted();
    // The archive reader can leave filename-based images unresolved.
    for (const asset of selected.assets ?? []) {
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
