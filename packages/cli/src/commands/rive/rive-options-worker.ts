import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import rive from "@rive-app/canvas";
import {
  getRiveOptions,
  readRiveFile,
} from "@webstudio-is/sdk-components-react/rive-options";

const {
  file,
  selection,
  stateMachine,
}: { file: Blob; selection?: string; stateMachine?: string } = workerData;
const wasm = await readFile(
  createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
);
rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
rive.RuntimeLoader.setWasmFallbackUrl(null);
const { source, file: native } = await readRiveFile(
  rive.RiveFile,
  await file.arrayBuffer()
);
try {
  parentPort?.postMessage(
    getRiveOptions(native, selection, {
      StateMachineInstance: (await rive.RuntimeLoader.awaitInstance())
        .StateMachineInstance,
      stateMachine,
    })
  );
} finally {
  source.cleanup();
}
