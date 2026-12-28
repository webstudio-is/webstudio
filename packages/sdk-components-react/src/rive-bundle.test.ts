import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { build } from "vite";
import { assert, expect, test } from "vitest";

test.each(["Box", "Rive"])(
  "loads Rive's local WASM only on demand on a %s page",
  async (component) => {
    const wasm = await readFile(
      createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
    );
    const result = await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["webstudio", "browser"] },
      build: { write: false, rollupOptions: { input: "virtual:site" } },
      plugins: [
        {
          name: "test-site",
          resolveId: (id) => (id === "virtual:site" ? id : undefined),
          load: (id) =>
            id === "virtual:site"
              ? `import { ${component} } from "@webstudio-is/sdk-components-react/components"; globalThis.page = ${component};`
              : undefined,
        },
      ],
    });
    assert("output" in result);
    const scripts = result.output.filter((file) => file.type === "chunk");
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
    expect(entries.some((file) => file.code.includes(encoded))).toBe(false);
    expect(scripts.some((file) => file.code.includes(encoded))).toBe(
      component === "Rive"
    );
    if (component === "Box") {
      expect(
        result.output.some((file) => file.fileName.endsWith(".wasm"))
      ).toBe(false);
    }
  },
  60_000
);
