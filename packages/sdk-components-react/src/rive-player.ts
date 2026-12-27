import { Layout, Rive, RiveFile, RuntimeLoader } from "@rive-app/canvas";

import { readRiveFile } from "./rive-options";

RuntimeLoader.setWasmUrl(
  new URL("@rive-app/canvas/rive.wasm?inline", import.meta.url).href
);
RuntimeLoader.setWasmFallbackUrl(null);

export const loadRiveFile = async (buffer: ArrayBuffer) => ({
  ...(await readRiveFile(RiveFile, buffer)),
  Rive,
  Layout,
});
