import { defineConfig } from "vite";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type ExportConditions = {
  webstudio?: string;
  "webstudio-private"?: string;
};

const packageJson = JSON.parse(
  readFileSync(path.join(process.cwd(), "package.json"), "utf8")
) as { exports: Record<string, ExportConditions> };

const entries = Object.values(packageJson.exports).map((conditions) => {
  const entry = conditions.webstudio;
  if (entry === undefined) {
    throw new Error('Package export is missing the "webstudio" condition');
  }
  if (
    conditions["webstudio-private"] !== undefined &&
    existsSync(path.join(process.cwd(), conditions["webstudio-private"]))
  ) {
    return conditions["webstudio-private"];
  }
  return entry;
});

const isBareImport = (id: string) =>
  id.startsWith("\0") === false &&
  id.startsWith(".") === false &&
  path.isAbsolute(id) === false;

export default defineConfig({
  build: {
    lib: {
      entry: entries,
    },
    rollupOptions: {
      external: isBareImport,
      output: [
        {
          preserveModules: true,
          preserveModulesRoot: "src",
          format: "es",
          dir: "lib",
        },
      ],
    },
  },
});
