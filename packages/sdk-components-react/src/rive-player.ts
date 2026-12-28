import * as runtime from "@rive-app/canvas";
import { loadRiveFileWithRuntime } from "./rive-player-core";

runtime.RuntimeLoader.setWasmUrl(
  new URL("@rive-app/canvas/rive.wasm?inline", import.meta.url).href
);
runtime.RuntimeLoader.setWasmFallbackUrl(null);

export const loadRiveFile = (buffer: ArrayBuffer, signal: AbortSignal) =>
  loadRiveFileWithRuntime(runtime, buffer, signal);
