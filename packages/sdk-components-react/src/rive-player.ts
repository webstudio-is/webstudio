import {
  Layout,
  Rive,
  RiveFile,
  RuntimeLoader,
  decodeFont,
  decodeImage,
  type FontAsset,
  type ImageAsset,
} from "@rive-app/canvas";

import { extend } from "colord";
import namesPlugin from "colord/plugins/names";
import { readRiveFile } from "./rive-options";

// Keep the CSS name table in the on-demand Rive chunk.
extend([namesPlugin]);

RuntimeLoader.setWasmUrl(
  new URL("@rive-app/canvas/rive.wasm?inline", import.meta.url).href
);
RuntimeLoader.setWasmFallbackUrl(null);

export const loadRiveFile = async (
  buffer: ArrayBuffer,
  signal: AbortSignal
) => ({
  ...(await readRiveFile(RiveFile, buffer, async (asset, url) => {
    const response = await fetch(url, {
      signal,
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok) {
      throw new Error();
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) {
      throw new Error();
    }
    signal.throwIfAborted();
    if (asset.isFont) {
      const font = await decodeFont(bytes);
      try {
        signal.throwIfAborted();
        if (font.nativeFont.ptr() === 0) {
          throw new Error();
        }
        (asset as FontAsset).setFont(font);
      } finally {
        font.unref();
      }
    } else if (asset.isImage) {
      const image = await decodeImage(bytes);
      try {
        await image.decoded;
        signal.throwIfAborted();
        (asset as ImageAsset).setRenderImage(image);
      } finally {
        image.unref();
      }
    } else {
      asset.decode(bytes);
    }
  })),
  Rive,
  Layout,
  StateMachineInstance: (await RuntimeLoader.awaitInstance())
    .StateMachineInstance,
});
