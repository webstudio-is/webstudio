import { Worker } from "node:worker_threads";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";

const source = new URL(import.meta.url).pathname.endsWith(".ts");
export const readComponentOptions = async ({
  file,
  component,
  selection,
  stateMachine,
  signal,
}: {
  file: Blob;
  component: "lottie" | "rive";
  selection?: string;
  stateMachine?: string;
  signal: AbortSignal;
}) => {
  const workerUrl = new URL(
    source
      ? `./${component}/${component}-options-worker.ts`
      : `./${component}-options-worker.js`,
    import.meta.url
  );
  signal.throwIfAborted();
  // Synchronous WASM parsing must not block cancellation or other MCP requests.
  const worker = new Worker(workerUrl, {
    workerData: { file, selection, stateMachine },
    execArgv: source
      ? ["--conditions=webstudio", "--experimental-strip-types"]
      : [],
    stdout: true,
    stderr: true,
  });
  const abort = () => worker.terminate();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await new Promise<PropOptions | undefined>(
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
