import { Worker } from "node:worker_threads";
import type { getLottieOptions } from "@webstudio-is/sdk-components-react/lottie-options";

const source = new URL(import.meta.url).pathname.endsWith(".ts");
const workerUrl = new URL(
  source ? "./lottie-options-worker.ts" : "./lottie-options-worker.js",
  import.meta.url
);

export const readLottieOptions = async (
  data: Blob,
  signal: AbortSignal,
  animationId?: string
) => {
  signal.throwIfAborted();
  // Synchronous WASM parsing must not block cancellation or other MCP requests.
  const worker = new Worker(workerUrl, {
    workerData: { file: data, animationId },
    execArgv: source
      ? ["--conditions=webstudio", "--experimental-strip-types"]
      : [],
    stdout: true,
    stderr: true,
  });
  const abort = () => worker.terminate();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await new Promise<ReturnType<typeof getLottieOptions>>(
      (resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", () => reject(new Error()));
      }
    );
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
    await worker.terminate();
  }
};
