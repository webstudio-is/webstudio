import { type Root, hydrateRoot } from "react-dom/client";
import type { OnRenderClientSync } from "vike/types";
import { registerThemeRuntimeApi } from "@webstudio-is/sdk/theme-runtime";

if (typeof window !== "undefined") {
  registerThemeRuntimeApi();
}

let root: Root;

export const onRenderClient: OnRenderClientSync = (pageContext) => {
  const lang = pageContext.data.pageMeta.language || "en";
  const Head = pageContext.config.Head ?? (() => <></>);
  const Page = pageContext.Page ?? (() => <></>);
  const htmlContent = (
    <>
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <Head data={pageContext.data} />
        {/* avoid hydrating custom code on client, it will duplicate all scripts */}
      </head>
      <Page data={pageContext.data} />
    </>
  );
  if (root === undefined) {
    root = hydrateRoot(document.documentElement, htmlContent);
    return;
  }
  document.documentElement.lang = lang;
  root.render(htmlContent);
};
