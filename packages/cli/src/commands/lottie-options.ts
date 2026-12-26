import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import { getLottieOptions } from "@webstudio-is/sdk-components-react/lottie-options";

// Loaded on demand by the CLI. Keep WASM local and disable the runtime's CDN fallback.
const wasm = await readFile(
  createRequire(import.meta.url).resolve(
    "@lottiefiles/dotlottie-web/dotlottie-player.wasm"
  )
);
DotLottie.setWasmUrl(`data:application/wasm;base64,${wasm.toString("base64")}`);
await DotLottie.preload();

export const readLottieOptions = async (data: Blob) => {
  // Let the same player detect JSON vs archive, without giving it a network URL.
  const src = URL.createObjectURL(data);
  const player = new DotLottie({
    canvas: { width: 1, height: 1 },
    src,
    autoplay: false,
    volume: 0,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      player.addEventListener("load", () => resolve());
      player.addEventListener("loadError", reject);
    });
    return getLottieOptions(player);
  } finally {
    player.destroy();
    URL.revokeObjectURL(src);
  }
};
