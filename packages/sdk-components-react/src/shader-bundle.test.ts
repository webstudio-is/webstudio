import { gzipSync } from "node:zlib";
import { build } from "vite";
import { assert, expect, test } from "vitest";

test.each(["Box", "Shader"])(
  "loads the licensed renderer only on demand for %s",
  async (component) => {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      resolve: { conditions: ["webstudio", "browser"] },
      build: { write: false, rollupOptions: { input: "virtual:site" } },
      plugins: [
        {
          name: "shader-site",
          resolveId: (id) => (id === "virtual:site" ? id : undefined),
          load: (id) =>
            id === "virtual:site"
              ? `import { ${component} } from "@webstudio-is/sdk-components-react/components";
        import {jsx} from "react/jsx-runtime";
        window.component = jsx(${component},{});`
              : undefined,
        },
      ],
    });
    assert("output" in result);
    const paper = result.output.filter(
      (file) =>
        file.type === "chunk" &&
        file.moduleIds.some((id) => id.endsWith("/__generated__/paper.js"))
    );
    const masks = result.output.filter(
      (file) =>
        file.type === "chunk" &&
        file.moduleIds.some((id) => id.endsWith("/__generated__/paper-mask.js"))
    );
    if (component === "Box") {
      expect(masks).toHaveLength(0);
      expect(paper).toHaveLength(0);
      return;
    }
    expect(masks).toHaveLength(1);
    const [mask] = masks;
    assert(mask.type === "chunk");
    expect(mask.isDynamicEntry).toBe(true);
    expect(mask.code).not.toContain("#version 300 es");
    expect(paper).toHaveLength(1);
    const [chunk] = paper;
    assert(chunk.type === "chunk");
    expect(chunk.isDynamicEntry).toBe(true);
    expect(chunk.code).toContain("Copyright 2026 Paper");
    expect(chunk.code).toContain("Apache License");

    expect(gzipSync(chunk.code).length).toBeLessThan(12 * 1024);
    const effect = result.output.find(
      (file) =>
        file.type === "chunk" &&
        file.moduleIds.some((id) =>
          id.endsWith("/paper-effects/mesh-gradient.ts")
        )
    );
    assert(effect?.type === "chunk");
    expect(effect.isDynamicEntry).toBe(true);
    const chunks = new Map(
      result.output
        .filter((file) => file.type === "chunk")
        .map((file) => [file.fileName, file])
    );
    const dependencies = new Set<string>();
    const collect = (fileName: string) => {
      if (dependencies.has(fileName)) {
        return;
      }
      dependencies.add(fileName);
      chunks.get(fileName)?.imports.forEach(collect);
    };
    collect(effect.fileName);
    const loaded = [...dependencies]
      .map((name) => chunks.get(name)?.code ?? "")
      .join("\n");
    expect(loaded).toContain("u_grainMixer");
    expect(loaded).not.toContain("u_swirlIterations");
    expect(effect.code).toContain("Apache License");
  },
  60000
);
