import { decodeUtf8 } from "@webstudio-is/content-engine/byte-stream";
import type { Manifest as ArchiveManifest } from "@dotlottie/dotlottie-js/index.browser";
import type { PropMeta } from "@webstudio-is/sdk";
import type { LightweightPlayer } from "./lottie-light-player";
import type { Data, DotLottie, Manifest } from "@lottiefiles/dotlottie-web";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import type { LottieAnimation } from "./lottie-player-types";

export const lottiePropertyFields = ["group", "animation", "start", "end"];
export const lottiePropertyNamespaces = ["inputs", "slots"] as const;

export const lottieAutoDescriptions = {
  checking: "Checking animation…",
  lightweight: "Selected: Lightweight.",
  full: "Selected: Full. This animation contains settings that haven’t been verified with Lightweight.",
  unavailable: "Could not check this animation. Auto uses Full.",
};

// Keep machine IDs that match the built-in choices selectable.
const machineOption = (id: string) =>
  id === "Auto" || id === "None" || id.startsWith("#") ? "#" + id : id;

export const resolveLottieMachine = (
  manifest: (Manifest & Pick<ArchiveManifest, "initial">) | null | undefined,
  selection?: string
) => {
  const machines = manifest?.stateMachines;
  if (!selection || selection === "None" || !machines?.length) {
    return;
  }
  if (selection === "Auto") {
    const initial = manifest?.initial?.stateMachine;
    return machines.find(({ id }) => id === initial)?.id ?? machines[0].id;
  }
  return machines.find(({ id }) => machineOption(id) === selection)?.id;
};

export const getLottieInputs = (player: DotLottie, machine: string) => {
  const types = new Map<string, string>();
  const json = player.stateMachineGet(machine);
  if (!json) {
    return types;
  }
  try {
    const inputs = JSON.parse(json)?.inputs;
    if (Array.isArray(inputs)) {
      for (const input of inputs) {
        if (typeof input?.name === "string" && typeof input.type === "string") {
          types.set(input.name, input.type);
        }
      }
    }
  } catch {
    // An unreadable machine must not hide the rest of the archive choices.
  }
  return types;
};

export const getLottieOptions = (
  player: DotLottie | LightweightPlayer,
  selection?: string
): PropOptions => {
  const options: PropOptions = {};
  const manifest = player.manifest;
  if (manifest && manifest.animations.length > 1) {
    options.animationId = {
      options: manifest.animations.map(({ id }) => id),
      value: player.activeAnimationId,
    };
  }
  if (manifest?.stateMachines?.length) {
    options.stateMachine = {
      options: [
        "None",
        "Auto",
        ...manifest.stateMachines.map(({ id }) => machineOption(id)),
      ],
      value: selection || "None",
    };
  }
  if (!("stateMachineGet" in player)) {
    return options;
  }
  const machine = resolveLottieMachine(manifest, selection);
  const inputs: Record<string, PropMeta> = Object.create(null);
  if (machine) {
    for (const [name, type] of getLottieInputs(player, machine)) {
      if (type === "Numeric") {
        inputs[name] = { type: "number", control: "number", required: false };
      } else if (type === "String") {
        inputs[name] = { type: "string", control: "text", required: false };
      } else if (type === "Event" || type === "Boolean") {
        inputs[name] = { type: "boolean", control: "boolean", required: false };
      }
    }
  }
  if (Object.keys(inputs).length) {
    options.inputs = { options: [], properties: inputs };
  }
  const slots: Record<string, PropMeta> = Object.create(null);
  for (const name of player.getSlotIds()) {
    const type = player.getSlotType(name);
    if (type === "color") {
      slots[name] = { type: "string", control: "color", required: false };
    } else if (type === "scalar") {
      slots[name] = { type: "number", control: "number", required: false };
    } else if (type === "text") {
      slots[name] = { type: "string", control: "text", required: false };
    }
  }
  if (Object.keys(slots).length) {
    options.slots = { options: [], properties: slots };
  }
  return options;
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
  stateMachine?: string;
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
  const supported =
    supportsLightweight(animation.data) &&
    !resolveLottieMachine(animation.manifest, source.stateMachine);
  return { animation, supported, errors: supportsLightweight.errors };
};

export const describeLottieCompatibility = async (
  data: unknown,
  errors: Awaited<ReturnType<typeof inspectLottieData>>["errors"]
) => {
  if (!errors) {
    return lottieAutoDescriptions.full;
  }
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
