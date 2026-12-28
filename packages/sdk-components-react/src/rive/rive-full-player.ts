import * as runtime from "@rive-app/webgl2";
import type * as CanvasRuntime from "@rive-app/canvas";
import { loadRiveFileWithRuntime } from "./rive-player-core";

runtime.RuntimeLoader.setWasmUrl(
  new URL("@rive-app/webgl2/rive.wasm?inline", import.meta.url).href
);
runtime.RuntimeLoader.setWasmFallbackUrl(null);

// Rive publishes the same API for both renderers, but their classes have
// separate private TypeScript members.
export const loadFullRiveFile = (buffer: ArrayBuffer, signal: AbortSignal) =>
  loadRiveFileWithRuntime(
    runtime as unknown as typeof CanvasRuntime,
    buffer,
    signal
  );
