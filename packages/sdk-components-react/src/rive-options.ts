import type { RiveFile } from "@rive-app/canvas";
import type { ViewModelInstance } from "@rive-app/canvas/rive_advanced.mjs";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

export const readRiveFile = async (
  File: typeof RiveFile,
  buffer: ArrayBuffer
) => {
  let missingAsset = false;
  const source = new File({
    buffer,
    enableRiveAssetCDN: false,
    assetLoader: (_asset, bytes) => {
      if (bytes.length === 0) {
        missingAsset = true;
      }
      return false;
    },
  });
  try {
    await source.init();
    // Hold our own reference while players are replaced or attached to the file.
    const file = source.getInstance();
    if (!file || missingAsset) {
      throw new Error();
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
