import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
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
      for (const [moduleName, expected, excluded] of [
        ["/rive-player.ts", "/@rive-app/canvas/", "/@rive-app/webgl2/"],
        ["/rive-full-player.ts", "/@rive-app/webgl2/", "/@rive-app/canvas/"],
      ]) {
        const wrapper = scripts.find((file) =>
          Object.keys(file.modules).some((id) => id.endsWith(moduleName))
        );
        assert(wrapper);
        const visited = new Set<string>();
        const visit = (name: string) => {
          if (visited.has(name)) {
            return;
          }
          visited.add(name);
          scripts
            .find((file) => file.fileName === name)
            ?.imports.forEach(visit);
        };
        visit(wrapper.fileName);
        const modules = scripts
          .filter((file) => visited.has(file.fileName))
          .flatMap((file) => Object.keys(file.modules));
        expect(modules.some((id) => id.includes(expected))).toBe(true);
        expect(modules.some((id) => id.includes(excluded))).toBe(false);
      }
    }
    if (component === "Box") {
      expect(
        result.output.some((file) => file.fileName.endsWith(".wasm"))
      ).toBe(false);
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
