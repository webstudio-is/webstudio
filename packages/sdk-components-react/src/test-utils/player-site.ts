import type { Browser } from "playwright";
import { build } from "vite";
import { assert } from "vitest";

export const buildSiteScripts = async (source: string) => {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    resolve: { conditions: ["webstudio", "browser"] },
    build: { write: false, rollupOptions: { input: "virtual:site" } },
    plugins: [
      {
        name: "test-site",
        resolveId: (id) => (id === "virtual:site" ? id : undefined),
        load: (id) => (id === "virtual:site" ? source : undefined),
      },
    ],
  });
  assert("output" in result);
  const scripts = result.output.filter((file) => file.type === "chunk");
  return { output: result.output, scripts };
};

export const buildPlayerSite = async (component: "Box" | "Rive" | "Lottie") => {
  const { output, scripts } = await buildSiteScripts(`
    import { createElement } from "react";
    import { createRoot } from "react-dom/client";
    import { ${component} } from "@webstudio-is/sdk-components-react/components";
    createRoot(document.querySelector("main")).render(createElement(${component},
      JSON.parse(decodeURIComponent(location.search.slice(1)))
    ));
  `);
  const entry = scripts.find((file) => file.isEntry)!.fileName;
  const open = async (
    browser: Browser,
    {
      props = {},
      data,
      hold,
    }: {
      props?: Record<string, string | boolean>;
      data?: Buffer;
      hold?: string;
    } = {}
  ) => {
    const page = await browser.newPage();
    const requests: string[] = [];
    let resume!: () => void;
    const released = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://site.test") {
        requests.push(url.href);
        return route.abort();
      }
      const path = url.pathname.slice(1);
      if (!path) {
        return route.fulfill({
          contentType: "text/html",
          body: `<main></main><script type="module" src="/${entry}"></script>`,
        });
      }
      requests.push(path);
      if (path === "animation") {
        return route.fulfill({ body: data });
      }
      if (path === hold) {
        await released;
      }
      return route.fulfill({
        contentType: "text/javascript",
        body: scripts.find((file) => file.fileName === path)?.code,
      });
    });
    const query = encodeURIComponent(
      JSON.stringify(
        data ? { ...props, src: "/animation", autoplay: false } : props
      )
    );
    await page.goto(`https://site.test/?${query}`, {
      waitUntil: "domcontentloaded",
    });
    return { page, requests, resume };
  };
  return { output, scripts, entry, open };
};
