import { gzipSync } from "node:zlib";
import { buildSiteScripts } from "./test-utils/player-site";
import { assert, expect, test } from "vitest";

test.each(["Box", "Shader"] as const)(
  "loads the licensed renderer only on demand for %s",
  async (component) => {
    const { scripts } = await buildSiteScripts(`
      import { ${component} } from "@webstudio-is/sdk-components-react/components";
      import { jsx } from "react/jsx-runtime";
      window.component = jsx(${component}, {});
    `);
    const paper = scripts.filter((file) =>
      file.moduleIds.some((id) => id.endsWith("/__generated__/paper.js"))
    );
    const masks = scripts.filter((file) =>
      file.moduleIds.some((id) => id.endsWith("/__generated__/paper-mask.js"))
    );
    const descriptions = scripts.filter((file) =>
      file.moduleIds.some((id) =>
        id.endsWith("/__generated__/paper-descriptions.ts")
      )
    );
    if (component === "Box") {
      expect(masks).toHaveLength(0);
      expect(paper).toHaveLength(0);
      expect(descriptions).toHaveLength(0);
      return;
    }
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0].isDynamicEntry).toBe(true);
    expect(masks).toHaveLength(1);
    const [mask] = masks;
    expect(mask.isDynamicEntry).toBe(true);
    expect(mask.code).not.toContain("#version 300 es");
    expect(paper).toHaveLength(1);
    const [chunk] = paper;
    expect(chunk.isDynamicEntry).toBe(true);
    expect(chunk.code).toContain("Copyright 2026 Paper");
    expect(chunk.code).toContain("Apache License");

    expect(gzipSync(chunk.code).length).toBeLessThan(12 * 1024);
    const effect = scripts.find((file) =>
      file.moduleIds.some((id) =>
        id.endsWith("/paper-effects/mesh-gradient.ts")
      )
    );
    assert(effect);
    expect(effect.isDynamicEntry).toBe(true);
    const chunks = new Map(scripts.map((file) => [file.fileName, file]));
    const dependencies = new Set<string>();
    const collect = (fileName: string) => {
      if (dependencies.has(fileName)) {
        return;
      }
      dependencies.add(fileName);
      chunks.get(fileName)?.imports.forEach(collect);
    };
    const entry = scripts.find((file) => file.isEntry);
    assert(entry);
    collect(entry.fileName);
    expect(dependencies.has(descriptions[0].fileName)).toBe(false);
    dependencies.clear();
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
