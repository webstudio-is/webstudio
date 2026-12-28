import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { chromium } from "playwright";
import { build } from "vite";
import { expect, test } from "vitest";
import { buildPlayerSite } from "../test-utils/player-site";

test.each(["Box", "Lottie"] as const)(
  "ships the player only on demand in a %s site",
  async (component) => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve(
        "@lottiefiles/dotlottie-web/dotlottie-player.wasm"
      )
    );
    const encoded = wasm.toString("base64");
    const scripts = new Map<string, string>();
    let validator = "";
    let lightweight = "";
    let archive = "";
    let full = "";
    let names = "";
    const { output, entry, open } = await buildPlayerSite(component);
    for (const file of output) {
      if (file.type === "asset") {
        expect(file.fileName.endsWith(".wasm")).toBe(false);
        continue;
      }
      scripts.set(file.fileName, file.code);
      const modules = Object.keys(file.modules);
      if (modules.some((id) => id.includes("/colord/plugins/names."))) {
        names = file.fileName;
      }
      if (modules.some((id) => id.endsWith("/lottie-validator.js"))) {
        validator = file.fileName;
      }
      if (modules.some((id) => id.endsWith("/lottie-light-player.ts"))) {
        lightweight = file.fileName;
      }
      if (modules.some((id) => id.endsWith("/lottie-archive.ts"))) {
        archive = file.fileName;
      }
      if (file.code.includes(encoded)) {
        full = file.fileName;
      }
    }
    if (component === "Box") {
      expect([validator, lightweight, archive, full, names]).toEqual([
        "",
        "",
        "",
        "",
        "",
      ]);
      const browser = await chromium.launch();
      try {
        const { page, requests } = await open(browser);
        await page.locator("main > div").waitFor({ state: "attached" });
        expect(requests).toEqual([entry]);
      } finally {
        await browser.close();
      }
      return;
    }
    expect(names).toBe(full);
    const json = await readFile("src/fixtures/lottie/layer-order.json");
    // An unverified exporter version forces Auto to use the full player.
    const unverified = Buffer.from(
      JSON.stringify({ ...JSON.parse(json.toString()), v: "5.12.2" })
    );
    const zip = Buffer.from(
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({
            version: "2",
            animations: [{ id: "layers" }, { id: "unused" }],
          })
        ),
        // Cross fflate's 512 KiB worker threshold without changing the animation.
        "a/layers.json": Buffer.concat([json, Buffer.alloc(512 * 1024, 32)]),
        "a/unused.json": strToU8("invalid"),
      })
    );
    const browser = await chromium.launch();
    try {
      for (const [player, data, expected, hold] of [
        ["Auto", zip, [validator, archive, lightweight], validator],
        ["Auto", json, [validator, lightweight]],
        ["Auto", unverified, [validator, full]],
        ["Lightweight", zip, [lightweight, archive], lightweight],
        ["Full", zip, [full], full],
      ] as const) {
        const { page, requests, resume } = await open(browser, {
          props: { player },
          data,
          hold,
        });
        if (hold) {
          // A slow validator or player chunk must not delay the source or ZIP reader.
          await expect
            .poll(() => [...requests])
            .toEqual(
              expect.arrayContaining(
                hold === full
                  ? [full, "animation"]
                  : [hold, archive, "animation"]
              )
            );
          resume();
        }
        await page.waitForFunction(
          () => {
            const canvas = document.querySelector("canvas");
            return (
              canvas &&
              canvas
                .getContext("2d")
                ?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1)
                .data[3] === 255
            );
          },
          undefined,
          { timeout: 5000 }
        );
        expect(requests.sort()).toEqual(
          [entry, "animation", ...expected].sort()
        );
        await page.close();
      }
    } finally {
      await browser.close();
    }
    const size = (name: string) => gzipSync(scripts.get(name)!).length;
    expect(size(validator) + size(lightweight) + size(archive)).toBeLessThan(
      80 * 1024
    );
    expect(size(archive)).toBeLessThan(6 * 1024);
  },
  60_000
);

test("bundles the archive reader for SSR without native image libraries", async () => {
  await build({
    configFile: false,
    logLevel: "silent",
    ssr: { noExternal: true },
    build: { ssr: "src/lottie/lottie-archive.ts", write: false },
  });
});
