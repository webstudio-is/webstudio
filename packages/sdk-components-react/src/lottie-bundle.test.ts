import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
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
              } else if (file.code.includes(encoded)) {
                playerFiles.push(file.isDynamicEntry ? "lazy" : "initial");
              }
            }
          },
        },
      ],
    });
    expect(playerFiles).toEqual(component === "Box" ? [] : ["lazy"]);
  }
);
