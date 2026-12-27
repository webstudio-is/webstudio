import { decodeUtf8 } from "@webstudio-is/content-engine/byte-stream";
import type { Data, DotLottie } from "@lottiefiles/dotlottie-web";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import type { LottieAnimation } from "./lottie-player-types";

export const lottieAutoDescriptions = {
  checking: "Checking animation…",
  lightweight: "Selected: Lightweight.",
  full: "Selected: Full. This animation contains settings that haven’t been verified with Lightweight.",
  unavailable: "Could not check this animation. Auto uses Full.",
};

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

export class LottieArchiveInspectionError extends Error {}

type LottieSource = {
  data: Data | Promise<Data>;
  signal: AbortSignal;
  animationId?: string;
};

export const readLottieAnimation = async ({
  data,
  signal,
  animationId,
  inlineAssets,
}: LottieSource & { inlineAssets: boolean }): Promise<LottieAnimation> => {
  const source = await data;
  signal.throwIfAborted();
  if (!(source instanceof ArrayBuffer)) {
    return { data: source };
  }
  const { readLottieArchive } =
    await import("@webstudio-is/sdk-components-react/lottie-archive");
  try {
    return await readLottieArchive({
      source,
      signal,
      animationId,
      inlineAssets,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new LottieArchiveInspectionError("", { cause: error });
  }
};

export const inspectLottieData = async (source: LottieSource) => {
  const [animation, { default: supportsLightweight }] = await Promise.all([
    readLottieAnimation({ ...source, inlineAssets: false }),
    import("./__generated__/lottie-validator.js"),
  ]);
  source.signal.throwIfAborted();
  const supported = supportsLightweight(animation.data);
  return { animation, supported, errors: supportsLightweight.errors };
};

export const describeLottieCompatibility = async (
  data: unknown,
  errors: Awaited<ReturnType<typeof inspectLottieData>>["errors"]
) => {
  const { getLottieCompatibilityReason } =
    await import("@webstudio-is/sdk-components-react/lottie-compatibility-reason");
  const features = {
    expression: "Expressions",
    "3d": "3D settings",
    mask: "Masks",
    effect: "Effects",
    unknown: "Other unverified settings",
  };
  const reason = getLottieCompatibilityReason(data, errors);
  return `${lottieAutoDescriptions.full} ${features[reason]}.`;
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
