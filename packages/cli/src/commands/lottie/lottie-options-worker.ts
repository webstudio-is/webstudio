import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import {
  getLottieOptions,
  loadLottieData,
} from "@webstudio-is/sdk-components-react/lottie-options";
import { DotLottie } from "@lottiefiles/dotlottie-web";

// Keep WASM local and disable the runtime's CDN fallback.
const wasm = await readFile(
  createRequire(import.meta.url).resolve(
    "@lottiefiles/dotlottie-web/dotlottie-player.wasm"
  )
);
DotLottie.setWasmUrl(`data:application/wasm;base64,${wasm.toString("base64")}`);
await DotLottie.preload();

const file: Blob = workerData;
const player = new DotLottie({
  canvas: { width: 1, height: 1 },
  autoplay: false,
  volume: 0,
});
try {
  await loadLottieData(player, file.arrayBuffer());
  parentPort?.postMessage(getLottieOptions(player));
} finally {
  player.destroy();
}
