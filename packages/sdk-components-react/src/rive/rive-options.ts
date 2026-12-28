import type { FileAsset, RiveFile } from "@rive-app/canvas";
import type {
  StateMachineInstance,
  ViewModelInstance,
} from "@rive-app/canvas/rive_advanced.mjs";
import type { PropMeta } from "@webstudio-is/sdk";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

const rowFields = ["group", "animation", "start", "end"];
export const rivePropertyRow = {
  namespace: "modelProperties",
  aliases: ["rive"],
  rowFields,
  fields: ["path", "name", "object", ...rowFields, "value"],
} as const;

export const riveInputRow = {
  namespace: "stateMachineInputs",
  rowFields,
  fields: ["path", "object", ...rowFields, "value"],
} as const;

// StateMachineInputType values from the pinned runtime; keep the runtime lazy.
export const riveInputTypes = new Map([
  [56, "number"],
  [58, "trigger"],
  [59, "boolean"],
]);

const propertyKeys = new Map<string, string>([
  ["number", "number"],
  ["string", "riveString"],
  ["boolean", "riveBoolean"],
  ["color", "riveColor"],
  ["enumType", "riveEnum"],
  ["trigger", "riveTrigger"],
  ["artboard", "riveArtboard"],
]);

export const getRivePropertyTypes = (options: PropOptions) => {
  const properties = new Map<string, string>();
  for (const [type, key] of propertyKeys) {
    for (const name of options[key]?.options ?? []) {
      properties.set(name, type);
    }
  }
  return properties;
};

export const getModelProperties = (
  options: PropOptions,
  legacyNumber?: string
) => {
  const properties: Record<string, PropMeta> = Object.create(null);
  for (const [path, type] of getRivePropertyTypes(options)) {
    if (path === legacyNumber) {
      continue;
    }
    const keys = path.split("/");
    const name = keys.pop()!;
    let fields = properties;
    for (const key of keys) {
      const child: PropMeta = (fields[key] ??= {
        type: "object",
        control: "object",
        required: false,
        properties: Object.create(null),
      });
      if (child.control === "object") {
        fields = child.properties;
      }
    }
    const choices =
      type === "enumType"
        ? options["riveEnum:" + path]?.options
        : type === "artboard"
          ? options.artboard?.options
          : undefined;
    fields[name] = choices?.length
      ? { required: false, type: "string", control: "select", options: choices }
      : type === "trigger" || type === "boolean"
        ? { required: false, type: "boolean", control: "boolean" }
        : type === "number"
          ? { required: false, type: "number", control: "number" }
          : {
              required: false,
              type: "string",
              control: type === "color" ? "color" : "text",
            };
  }
  return properties;
};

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

const collectProperties = ({
  model,
  prefix,
  ancestors,
  options,
}: {
  model: ViewModelInstance;
  prefix: string;
  ancestors: Set<string>;
  options: PropOptions;
}) => {
  const name = model.getViewModelName();
  if (ancestors.has(name)) {
    return;
  }
  ancestors.add(name);
  for (const prop of model.getProperties()) {
    // The runtime treats '/' as a path separator and has no escape syntax.
    if (!prop.name || prop.name.includes("/")) {
      continue;
    }
    const path = prefix + prop.name;
    if (prop.type === "viewModel") {
      const child = model.viewModel(prop.name);
      if (child) {
        try {
          collectProperties({
            model: child,
            prefix: path + "/",
            ancestors,
            options,
          });
        } finally {
          child.unref();
        }
      }
    } else {
      const key = propertyKeys.get(prop.type);
      if (!key) {
        continue;
      }
      options[key].options.push(path);
      if (prop.type === "enumType") {
        options[`riveEnum:${path}`] = {
          options: model.enum(prop.name)?.values ?? [],
        };
      }
    }
  }
  ancestors.delete(name);
};

export const getRiveOptions = (
  file: ReturnType<RiveFile["getInstance"]>,
  artboardName?: string,
  inputs?: {
    StateMachineInstance: typeof StateMachineInstance;
    stateMachine?: string;
  }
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
      const options: PropOptions = {
        artboard: { options: artboards, value: artboardName || selected?.name },
        stateMachine: {
          options: machines,
          value: inputs?.stateMachine || machines[0],
        },
      };
      for (const key of propertyKeys.values()) {
        options[key] = { options: [] };
      }
      if (instance) {
        collectProperties({
          model: instance,
          prefix: "",
          ancestors: new Set(),
          options,
        });
      }
      const properties: Record<string, PropMeta> = Object.create(null);
      options.stateMachineTrigger = { options: [] };
      if (selected && inputs) {
        const machineName = inputs.stateMachine || machines[0];
        const machine = machineName && selected.stateMachineByName(machineName);
        if (machine) {
          const state = new inputs.StateMachineInstance(machine, selected);
          try {
            for (let index = 0; index < state.inputCount(); index++) {
              const input = state.input(index);
              const type = riveInputTypes.get(input.type);
              if (!type || !input.name) {
                continue;
              }
              properties[input.name] =
                type === "number"
                  ? { type: "number", control: "number", required: false }
                  : { type: "boolean", control: "boolean", required: false };
              if (type === "trigger") {
                options.stateMachineTrigger.options.push(input.name);
              }
            }
          } finally {
            state.delete();
          }
        }
      }
      options.stateMachineInputs = { options: [], properties };
      options.modelProperties = {
        options: [],
        properties: getModelProperties(options),
      };
      return options;
    } finally {
      instance?.unref();
    }
  } finally {
    selected?.delete();
  }
};
