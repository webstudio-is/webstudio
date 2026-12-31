import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import {
  getLottieOptions,
  loadLottieData,
  decodeLottieData,
  inspectLottieData,
  describeLottieCompatibility,
  LottieArchiveInspectionError,
  lottieAutoDescriptions,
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

const {
  file,
  selection: animationId,
  stateMachine,
}: { file: Blob; selection?: string; stateMachine?: string } = workerData;
const player = new DotLottie({
  canvas: { width: 1, height: 1 },
  autoplay: false,
  volume: 0,
});
try {
  const data = decodeLottieData(await file.arrayBuffer());
  let description = lottieAutoDescriptions.unavailable;
  try {
    const inspection = await inspectLottieData({
      data,
      animationId,
      stateMachine,
      signal: new AbortController().signal,
    });
    description = inspection.supported
      ? lottieAutoDescriptions.lightweight
      : await describeLottieCompatibility(
          inspection.animation.data,
          inspection.errors
        );
  } catch (error) {
    if (!(error instanceof LottieArchiveInspectionError)) {
      throw error;
    }
    // The full player can decode some archives the inspector cannot.
  }
  await loadLottieData(player, data, animationId);
  parentPort?.postMessage({
    ...getLottieOptions(player, stateMachine),
    player: { options: [], description },
  });
} finally {
  player.destroy();
}
