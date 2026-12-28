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
  },
  60000
);
