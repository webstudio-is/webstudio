import { defineConfig } from "vitest/config";
import { createBrowserTestConfig } from "../../scripts/vitest-browser-workspace";

const baseConfig = createBrowserTestConfig();
const conditions = ["webstudio-private", "webstudio"];

export default defineConfig({
  ...baseConfig,
  resolve: {
    conditions,
  },
  ssr: {
    resolve: {
      conditions,
    },
  },
  test: {
    passWithNoTests: true,
    workspace: baseConfig.test.workspace.map((project) =>
      project.test.name === "browser"
        ? {
            ...project,
            test: {
              ...project.test,
              browser: {
                ...project.test.browser,
                instances: [{ browser: "chromium" }, { browser: "firefox" }],
                fileParallelism: false,
              },
            },
          }
        : project
    ),
  },
  server: {
    watch: {
      ignored: [],
    },
  },
});
