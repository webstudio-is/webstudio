import { defineConfig } from "vitest/config";
import { createBrowserTestConfig } from "../../scripts/vitest-browser-workspace";

const config = createBrowserTestConfig();
config.optimizeDeps.include.push(
  "@dotlottie/dotlottie-js/index.browser",
  "colord",
  "colord/plugins/names"
);

export default defineConfig(config);
