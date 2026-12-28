import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { assert, expect, test } from "vitest";
import { buildPlayerSite } from "../test-utils/player-site";

test.each(["Box", "Rive"] as const)(
  "loads Rive's local WASM only on demand on a %s page",
  async (component) => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
    );
    const { output, scripts, open } = await buildPlayerSite(component);
    const entries = scripts.filter((file) => file.isEntry);
    const encoded = wasm.toString("base64");
    const bundledRuntime = scripts.some((file) =>
      Object.keys(file.modules).some((id) => id.includes("/@rive-app/canvas/"))
    );
    const nameTables = scripts.filter((file) =>
      Object.keys(file.modules).some((id) =>
        id.includes("/colord/plugins/names.")
      )
    );
    expect(nameTables.length).toBe(component === "Rive" ? 1 : 0);
    expect(nameTables.some((file) => file.isEntry)).toBe(false);
    expect(bundledRuntime).toBe(component === "Rive");
    const fullChunks = scripts.filter((file) =>
      Object.keys(file.modules).some((id) => id.includes("/@rive-app/webgl2/"))
    );
    expect(fullChunks.length > 0).toBe(component === "Rive");
    expect(fullChunks.some((file) => file.isEntry)).toBe(false);
    expect(entries.some((file) => file.code.includes(encoded))).toBe(false);
    expect(scripts.some((file) => file.code.includes(encoded))).toBe(
      component === "Rive"
    );
    if (component === "Rive") {
      const data = await readFile(
        "src/fixtures/rive/multiple_state_machines.riv"
      );
      const browser = await chromium.launch();
      try {
        for (const [renderer, expected, excluded] of [
          ["Canvas", "/@rive-app/canvas/", "/@rive-app/webgl2/"],
          ["WebGL2", "/@rive-app/webgl2/", "/@rive-app/canvas/"],
        ]) {
          const { page, requests } = await open(browser, {
            props: { renderer },
            data,
          });
          await page
            .getByRole("button", { name: "Play" })
            .waitFor({ timeout: 10000 });
          const downloaded = scripts.filter((file) =>
            requests.includes(file.fileName)
          );
          expect(requests.sort()).toEqual(
            ["animation", ...downloaded.map((file) => file.fileName)].sort()
          );
          const modules = downloaded.flatMap((file) =>
            Object.keys(file.modules)
          );
          expect(modules.some((id) => id.includes(expected))).toBe(true);
          expect(modules.some((id) => id.includes(excluded))).toBe(false);
          await page.close();
        }
      } finally {
        await browser.close();
      }
    }
    if (component === "Box") {
      expect(output.some((file) => file.fileName.endsWith(".wasm"))).toBe(
        false
      );
    }
  },
  60_000
);

test("the full renderer loads on demand without downloading Canvas", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/webgl2/rive.wasm")
  );
  const modulePath = fileURLToPath(
    new URL("./rive-full-player.ts", import.meta.url)
  );
  const result = await build({
    configFile: false,
    logLevel: "silent",
    resolve: { conditions: ["webstudio", "browser"] },
    build: { write: false, rollupOptions: { input: "virtual:full-rive" } },
    plugins: [
      {
        name: "test-full-rive",
        resolveId: (id) => (id === "virtual:full-rive" ? id : undefined),
        load: (id) =>
          id === "virtual:full-rive"
            ? `globalThis.loadRive = () => import(${JSON.stringify(modulePath)});`
            : undefined,
      },
    ],
  });
  assert("output" in result);
  const scripts = result.output.filter((file) => file.type === "chunk");
  const encoded = wasm.toString("base64");
  expect(
    scripts.some((file) => file.isEntry && file.code.includes(encoded))
  ).toBe(false);
  expect(
    scripts.some((file) => !file.isEntry && file.code.includes(encoded))
  ).toBe(true);
  expect(
    scripts.some((file) =>
      Object.keys(file.modules).some((id) => id.includes("/@rive-app/canvas/"))
    )
  ).toBe(false);
}, 60_000);
