import type { FileAsset, RiveFile } from "@rive-app/canvas";
import type { ViewModelInstance } from "@rive-app/canvas/rive_advanced.mjs";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

const hostedAssetBases = new Set([
  "https://public.rive.app/cdn/uuid",
  "https://public.uat.rive.app/cdn/uuid",
]);

export const getHostedAssetUrl = (base: unknown, uuid: string) => {
  if (uuid && typeof base === "string" && hostedAssetBases.has(base)) {
    return base + "/" + encodeURIComponent(uuid);
  }
};

export const readRiveFile = async (
  File: typeof RiveFile,
  buffer: ArrayBuffer,
  loadHostedAsset?: (asset: FileAsset, url: string) => Promise<void>
) => {
  let missingAsset = false;
  const hosted = new Map<FileAsset, string>();
  const source = new File({
    buffer,
    enableRiveAssetCDN: false,
    assetLoader: (asset, bytes) => {
      if (bytes.length > 0) {
        return false;
      }
      // The pinned runtime exposes the file's CDN base on its native asset.
      const native = "nativeFileAsset" in asset && asset.nativeFileAsset;
      const base =
        native && typeof native === "object" && "cdnBaseUrl" in native
          ? native.cdnBaseUrl
          : undefined;
      const url = getHostedAssetUrl(base, asset.cdnUuid);
      if (url) {
        hosted.set(asset, url);
      } else {
        missingAsset = true;
      }
      return true;
    },
  });
  try {
    await source.init();
    // Hold our own reference while players are replaced or attached to the file.
    const file = source.getInstance();
    if (!file || missingAsset) {
      throw new Error();
    }
    // Inspection needs only the artboards and properties inside the file.
    if (loadHostedAsset) {
      // Keep native assets alive until every concurrent decoder has settled.
      const results = await Promise.allSettled(
        Array.from(hosted, ([asset, url]) => loadHostedAsset(asset, url))
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure) {
        throw failure.reason;
      }
    }
    return { source, file };
  } catch (error) {
    source.cleanup();
    throw error;
  }
};

const collectNumbers = (
  model: ViewModelInstance,
  prefix: string,
  ancestors: Set<string>
): string[] => {
  const name = model.getViewModelName();
  if (ancestors.has(name)) {
    return [];
  }
  ancestors.add(name);
  const numbers: string[] = [];
  for (const prop of model.getProperties()) {
    // The runtime treats '/' as a path separator and has no escape syntax.
    if (!prop.name || prop.name.includes("/")) {
      continue;
    }
    const path = prefix + prop.name;
    if (prop.type === "number") {
      numbers.push(path);
    } else if (prop.type === "viewModel") {
      const child = model.viewModel(prop.name);
      if (child) {
        try {
          numbers.push(...collectNumbers(child, path + "/", ancestors));
        } finally {
          child.unref();
        }
      }
    }
  }
  ancestors.delete(name);
  return numbers;
};

export const getRiveOptions = (
  file: ReturnType<RiveFile["getInstance"]>,
  artboardName?: string
): PropOptions => {
  if (!file) {
    throw new Error();
  }
  const artboards = Array.from({ length: file.artboardCount() }, (_, i) => {
    const artboard = file.artboardByIndex(i);
    try {
      return artboard.name;
    } finally {
      artboard.delete();
    }
  });
  const selected = artboardName
    ? file.artboardByName(artboardName)
    : file.defaultArtboard();
  try {
    const machines = selected
      ? Array.from(
          { length: selected.stateMachineCount() },
          (_, i) => selected.stateMachineByIndex(i).name
        )
      : [];
    const model = selected && file.defaultArtboardViewModel(selected);
    const instance = model?.defaultInstance() ?? model?.instance();
    try {
      return {
        artboard: { options: artboards, value: artboardName || selected?.name },
        stateMachine: { options: machines, value: machines[0] },
        number: {
          options: instance ? collectNumbers(instance, "", new Set()) : [],
        },
      };
    } finally {
      instance?.unref();
    }
  } finally {
    selected?.delete();
  }
};
