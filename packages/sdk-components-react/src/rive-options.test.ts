import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import rive from "@rive-app/canvas";
import { expect, test } from "vitest";
import { getHostedAssetUrl, readRiveFile } from "./rive-options";

test("inspects files with hosted assets without downloading them", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("./fixtures/rive/hosted_font_file.riv", import.meta.url)
  );
  const { source, file } = await readRiveFile(
    rive.RiveFile,
    Uint8Array.from(bytes).buffer
  );
  try {
    expect(file.artboardCount()).toBeGreaterThan(0);
  } finally {
    source.cleanup();
  }
  const referenced = await readFile(
    new URL("./fixtures/rive/out_of_band.riv", import.meta.url)
  );
  await expect(
    readRiveFile(rive.RiveFile, Uint8Array.from(referenced).buffer)
  ).rejects.toThrow();
});

test("allows only Rive's asset endpoints", () => {
  for (const host of ["public.rive.app", "public.uat.rive.app"]) {
    const base = `https://${host}/cdn/uuid`;
    expect(getHostedAssetUrl(base, "a/b")).toBe(base + "/a%2Fb");
    expect(getHostedAssetUrl(base, "")).toBeUndefined();
  }
  expect(
    getHostedAssetUrl("https://example.com/cdn/uuid", "asset")
  ).toBeUndefined();
  expect(
    getHostedAssetUrl("https://public.rive.app/other", "asset")
  ).toBeUndefined();
});
