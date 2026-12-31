import { readFile, rm, writeFile } from "node:fs/promises";
import { execa } from "execa";

type PreviewProcessConfig = {
  command: string;
  args: string[];
  cwd?: string;
  ownerFile?: string;
};

const parseConfig = (): PreviewProcessConfig => {
  const value = process.argv[2];
  if (value === undefined) {
    throw new Error("Preview process supervisor configuration is missing.");
  }
  const config = JSON.parse(value) as Partial<PreviewProcessConfig>;
  if (
    typeof config.command !== "string" ||
    Array.isArray(config.args) === false ||
    config.args.some((value) => typeof value !== "string") ||
    (config.cwd !== undefined && typeof config.cwd !== "string") ||
    (config.ownerFile !== undefined && typeof config.ownerFile !== "string")
  ) {
    throw new Error("Preview process supervisor configuration is invalid.");
  }
  return config as PreviewProcessConfig;
};

const main = async () => {
  const config = parseConfig();
  if (process.connected === false) {
    return;
  }
  const child = execa(config.command, config.args, {
    cwd: config.cwd,
    env: process.env,
    stdio: "inherit",
    killDescendants: true,
    reject: false,
  });
  const clearOwnerFile = async () => {
    if (config.ownerFile === undefined) {
      return;
    }
    const owner = await readFile(config.ownerFile, "utf8")
      .then((value) => JSON.parse(value) as { supervisorPid?: unknown })
      .catch(() => undefined);
    if (owner?.supervisorPid === process.pid) {
      await rm(config.ownerFile, { force: true }).catch(() => undefined);
    }
  };
  let ownerFileReady = Promise.resolve();
  let stoppedByOwner = false;
  let childFinished = false;
  const sendResult = (message: object) =>
    new Promise<void>((resolve) => {
      if (process.connected === false || process.send === undefined) {
        resolve();
        return;
      }
      try {
        process.send(message, () => resolve());
      } catch {
        resolve();
      }
    });
  const stop = () => {
    if (stoppedByOwner || childFinished) {
      return;
    }
    stoppedByOwner = true;
    child.kill("SIGKILL");
  };
  process.once("disconnect", stop);
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"] as const) {
    process.once(signal, stop);
  }
  if (config.ownerFile !== undefined) {
    ownerFileReady = writeFile(
      config.ownerFile,
      JSON.stringify({
        supervisorPid: process.pid,
        previewPid: child.pid,
        previewDirectory: config.cwd,
      })
    ).catch(() => undefined);
  }
  const result = await child;
  childFinished = true;
  try {
    await ownerFileReady;
    if (result.exitCode !== undefined || result.signal !== undefined) {
      await sendResult({
        type: "preview-child-exit",
        code: result.exitCode ?? null,
        signal: result.signal ?? null,
      });
    } else {
      if (stoppedByOwner === false) {
        console.error(
          `Could not start the generated preview process: ${result.originalMessage ?? result.message}`
        );
      }
      await sendResult({
        type: "preview-child-error",
        ...(typeof result.code === "string" ? { code: result.code } : {}),
      });
    }
    await clearOwnerFile();
  } finally {
    process.exitCode = stoppedByOwner
      ? 0
      : result.signal !== undefined
        ? 1
        : (result.exitCode ?? 1);
    if (process.connected) {
      process.disconnect();
    }
  }
};

if (process.argv[1] !== undefined) {
  await main();
}
