import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { chromium, type Route } from "playwright";
import { build } from "vite";
import { assert, expect, test } from "vitest";

test.each(["Box", "Lottie"])(
  "ships the player only on demand in a %s site",
  async (component) => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve(
        "@lottiefiles/dotlottie-web/dotlottie-player.wasm"
      )
    );
    const encoded = wasm.toString("base64");
    const scripts = new Map<string, string>();
    let entry = "";
    let validator = "";
    let lightweight = "";
    let archive = "";
    let full = "";
    const result = await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["webstudio", "browser"] },
      build: {
        write: false,
        rollupOptions: { input: "virtual:site" },
      },
      plugins: [
        {
          name: "test-site",
          resolveId: (id) => (id === "virtual:site" ? id : undefined),
          load: (id) =>
            id === "virtual:site"
              ? `
            import { createElement } from "react";
            import { createRoot } from "react-dom/client";
            import { ${component} } from "@webstudio-is/sdk-components-react/components";
            createRoot(document.querySelector("main")).render(createElement(${component}, {
              player: location.search.slice(1), src: "/animation", autoplay: false
            }));
          `
              : undefined,
        },
      ],
    });
    assert("output" in result);
    for (const file of result.output) {
      if (file.type === "asset") {
        expect(file.fileName.endsWith(".wasm")).toBe(false);
        continue;
      }
      scripts.set(file.fileName, file.code);
      if (file.isEntry) {
        entry = file.fileName;
      }
      const modules = Object.keys(file.modules);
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
      expect([validator, lightweight, archive, full]).toEqual(["", "", "", ""]);
      return;
    }
    const json = await readFile("src/fixtures/lottie/layer-order.json");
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
        ["Lightweight", zip, [lightweight, archive], lightweight],
        ["Full", zip, [full], full],
      ] as const) {
        const page = await browser.newPage();
        const requests: string[] = [];
        let blocked: Route | undefined;
        await page.route("https://site.test/**", async (route) => {
          const path = new URL(route.request().url()).pathname.slice(1);
          if (!path) {
            return route.fulfill({
              contentType: "text/html",
              body: `<main></main><script type="module" src="/${entry}"></script>`,
            });
          }
          requests.push(path);
          if (path === "animation") {
            return route.fulfill({ body: data });
          }
          if (path === hold) {
            blocked = route;
            return;
          }
          return route.fulfill({
            contentType: "text/javascript",
            body: scripts.get(path),
          });
        });
        await page.goto(`https://site.test/?${player}`, {
          waitUntil: "domcontentloaded",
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
          await blocked!.fulfill({
            contentType: "text/javascript",
            body: scripts.get(hold),
          });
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
    build: { ssr: "src/lottie-archive.ts", write: false },
  });
});
