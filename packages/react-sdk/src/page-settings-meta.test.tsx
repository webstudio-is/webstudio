import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactSdkContext, defaultReactSdkContext } from "./context";
import {
  markServerCanonicalRendered,
  PageSettingsCanonicalLink,
} from "./page-settings-canonical-link";
import { PageSettingsTitle } from "./page-settings-title";
import { PageSettingsMeta } from "./page-settings-meta";

test("custom Open Graph metadata replaces defaults without removing other custom values", () => {
  const html = renderToStaticMarkup(
    <PageSettingsMeta
      url="https://example.com/article"
      siteName="Example"
      imageLoader={() => {
        throw new Error("Overridden asset should not be loaded");
      }}
      assetBaseUrl="/assets/"
      pageMeta={{
        title: "Page title",
        description: "Page description",
        socialImageAssetName: "default.png",
        socialImageUrl: "fallback.png",
        custom: [
          { property: "og:type", content: "article" },
          { property: "twitter:card", content: "summary" },
          { property: "og:url", content: "https://canonical.example/article" },
          { property: "og:image", content: "https://example.com/first.png" },
          { property: "og:image", content: "https://example.com/second.png" },
        ],
      }}
    />
  );

  expect(html).toContain('property="og:type" content="article"');
  expect(html).not.toContain('property="og:type" content="website"');
  expect(html).toContain(
    'property="og:url" content="https://canonical.example/article"'
  );
  expect(html).not.toContain(
    'property="og:url" content="https://example.com/article"'
  );
  expect(html).not.toContain("fallback.png");
  expect(html).toContain('property="twitter:card" content="summary"');
  expect(html).not.toContain("summary_large_image");
  expect(html.match(/property="og:image"/g)).toHaveLength(2);
  expect(html).toContain('name="description" content="Page description"');
});

test("server canonical overrides stay scoped to the page that rendered them", () => {
  const page = { ...defaultReactSdkContext };
  markServerCanonicalRendered(page);
  const render = (context: typeof page) =>
    renderToStaticMarkup(
      <ReactSdkContext.Provider value={context}>
        <PageSettingsTitle>Article</PageSettingsTitle>
        <PageSettingsCanonicalLink href="/article" />
      </ReactSdkContext.Provider>
    );
  expect(render(page)).toBe("<title>Article</title>");
  expect(render({ ...defaultReactSdkContext })).toContain(
    'rel="canonical" href="/article"'
  );
});

test("the social asset takes priority over a URL and sets the default Twitter card", () => {
  const html = renderToStaticMarkup(
    <PageSettingsMeta
      host="example.com"
      imageLoader={({ src }) => src}
      assetBaseUrl="/assets/"
      pageMeta={{
        title: "Article",
        socialImageAssetName: "image.png",
        socialImageUrl: "fallback.png",
        custom: [],
      }}
    />
  );
  expect(html).toContain(
    'property="og:image" content="https://example.com/assets/image.png"'
  );
  expect(html).not.toContain("fallback.png");
  expect(html).toContain(
    'property="twitter:card" content="summary_large_image"'
  );
});
