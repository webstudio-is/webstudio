import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { expect, test } from "vitest";

test.each(["Box", "Lottie"])(
  "ships the player only on demand in a %s site",
  async (component) => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve(
        "@lottiefiles/dotlottie-web/dotlottie-player.wasm"
      )
    );
    const encoded = wasm.toString("base64");
    const playerFiles: string[] = [];
    let validatorSize = 0;
    let lightweightSize = 0;
    let archiveSize = 0;
    let fullFile = "";
    let archiveFile = "";
    let lightweightImports: string[] = [];
    let lightweightDynamicImports: string[] = [];
    await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["webstudio", "browser"] },
      build: {
        write: false,
        rollupOptions: {
          input: "virtual:site",
          external: [
            "react",
            "react/jsx-runtime",
            "@webstudio-is/react-sdk",
            "@webstudio-is/react-sdk/runtime",
            "@webstudio-is/sdk/runtime",
          ],
        },
      },
      plugins: [
        {
          name: "test-site",
          resolveId: (id) => (id === "virtual:site" ? id : undefined),
          load: (id) =>
            id === "virtual:site"
              ? `
            import { ${component} } from "@webstudio-is/sdk-components-react/components";
            window.component = ${component};
          `
              : undefined,
          generateBundle(_, bundle) {
            for (const file of Object.values(bundle)) {
              if (file.type === "asset") {
                if (file.fileName.endsWith(".wasm")) {
                  playerFiles.push("asset");
                }
              } else {
                if (
                  Object.keys(file.modules).some((id) =>
                    id.endsWith("/lottie-validator.js")
                  )
                ) {
                  expect(file.isDynamicEntry).toBe(true);
                  validatorSize = gzipSync(file.code).length;
                  expect(file.imports).toEqual([]);
                  expect(file.dynamicImports).toEqual([]);
                }
                if (file.code.includes(encoded)) {
                  playerFiles.push(file.isDynamicEntry ? "lazy" : "initial");
                  fullFile = file.fileName;
                }
                if (
                  Object.keys(file.modules).some((id) =>
                    id.endsWith("/lottie-light-player.ts")
                  )
                ) {
                  expect(file.isDynamicEntry).toBe(true);
                  lightweightSize = gzipSync(file.code).length;
                  lightweightImports = file.imports;
                  lightweightDynamicImports = file.dynamicImports;
                }
                if (
                  Object.keys(file.modules).some((id) =>
                    id.includes("/dotlottie-js/dist/index.browser.js")
                  )
                ) {
                  expect(file.isDynamicEntry).toBe(true);
                  archiveSize = gzipSync(file.code).length;
                  archiveFile = file.fileName;
                }
              }
            }
          },
        },
      ],
    });
    expect(playerFiles).toEqual(component === "Box" ? [] : ["lazy"]);
    if (component === "Lottie") {
      expect(validatorSize).toBeGreaterThan(0);
      expect(lightweightSize).toBeGreaterThan(0);
      expect(archiveSize).toBeGreaterThan(0);
      expect(validatorSize + lightweightSize + archiveSize).toBeLessThan(
        100 * 1024
      );
      expect(lightweightImports).not.toContain(archiveFile);
      expect(lightweightDynamicImports).not.toContain(archiveFile);
      expect([
        ...lightweightImports,
        ...lightweightDynamicImports,
      ]).not.toContain(fullFile);
    } else {
      expect(validatorSize + lightweightSize + archiveSize).toBe(0);
    }
  },
  20_000
);

test("bundles the archive reader for SSR without native image libraries", async () => {
  await build({
    configFile: false,
    logLevel: "silent",
    ssr: { noExternal: true },
    build: { ssr: "src/lottie-archive.ts", write: false },
  });
});
