import { defineConfig } from "vite";

const isBareImport = (id: string) =>
  id.startsWith("@") || id.includes(".") === false;

export default defineConfig({
  build: {
    lib: {
      entry: ["src/runtime/components.ts", "src/metas.ts", "src/templates.ts"],
      formats: ["es"],
    },
    rollupOptions: {
      external: isBareImport,
      output: {
        dir: "lib",
      },
    },
  },
});
