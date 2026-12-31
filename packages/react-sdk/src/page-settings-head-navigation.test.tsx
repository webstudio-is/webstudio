// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from "vitest";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import type { PageMeta } from "@webstudio-is/sdk";
import type { ReactNode } from "react";
import { PageSettingsTitle } from "./page-settings-title";
import { PageSettingsMeta } from "./page-settings-meta";
import { PageSettingsCanonicalLink } from "./page-settings-canonical-link";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

beforeEach(() => {
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  document.head.innerHTML = "";
});

const render = (node: ReactNode) => act(() => root.render(node));
const attributes = (selector: string, attribute: string) =>
  Array.from(document.head.querySelectorAll(selector), (tag) =>
    tag.getAttribute(attribute)
  );

const Metadata = ({ url, ...pageMeta }: PageMeta & { url?: string }) => (
  <PageSettingsMeta
    url={url}
    pageMeta={pageMeta}
    imageLoader={({ src }) => src}
    assetBaseUrl="/assets/"
  />
);

const Head = ({ slug }: { slug: string }) => (
  <>
    <PageSettingsTitle>{`Title ${slug}`}</PageSettingsTitle>
    <Metadata
      url={`https://example.com/projects/${slug}`}
      title={`Title ${slug}`}
      description={`Description ${slug}`}
      custom={[]}
    />
    <PageSettingsCanonicalLink href={`https://example.com/projects/${slug}`} />
  </>
);

const expectHead = (title: string, canonical: string) => {
  expect(document.title).toBe(title);
  expect(document.head.querySelectorAll("title")).toHaveLength(1);
  expect(attributes('meta[property="og:title"]', "content")).toEqual([title]);
  expect(attributes('link[rel="canonical"]', "href")).toEqual([canonical]);
};

test("head tags follow props when the same route stays mounted", () => {
  // server-rendered head tags that React did not create
  document.head.innerHTML = `
    <title>Title a</title>
    <meta name="description" content="Description a">
    <meta property="og:title" content="Title a">
    <link rel="canonical" href="https://example.com/projects/a">
  `;
  for (const slug of ["a", "b", "a"]) {
    render(<Head slug={slug} />);
    expectHead(`Title ${slug}`, `https://example.com/projects/${slug}`);
    expect(attributes('meta[name="description"]', "content")).toEqual([
      `Description ${slug}`,
    ]);
  }
});

test("Head Slot image wins when the next article omits its description", () => {
  for (const slug of ["a", "b", "a"]) {
    render(
      <>
        <meta key={slug} property="og:image" content="override.png" />
        <Metadata
          title={slug}
          description={slug === "a" ? "first" : ""}
          socialImageUrl="default.png"
          custom={[]}
        />
      </>
    );
    expect(attributes('meta[property="og:image"]', "content")).toEqual([
      "override.png",
    ]);
    expect(attributes('meta[name="description"]', "content")).toEqual(
      slug === "a" ? ["first"] : []
    );
  }
});

test("Head Slot takes priority on mount and when overrides change", () => {
  for (const slug of ["a", "b", "c", "d"]) {
    const override = slug !== "c";
    render(
      <>
        {override && (
          <>
            <title>Override</title>
            <meta property="og:title" content="Override" />
            <link rel="canonical" href="/override" />
          </>
        )}
        <Head slug={slug} />
      </>
    );
    expectHead(
      override ? "Override" : `Title ${slug}`,
      override ? "/override" : `https://example.com/projects/${slug}`
    );
  }
});

test("adding another custom image preserves both values", () => {
  for (const images of [["a.png"], ["b.png", "c.png"], ["d.png"]]) {
    render(
      <Metadata
        title="Article"
        custom={images.map((content) => ({ property: "og:image", content }))}
      />
    );
    expect(attributes('meta[property="og:image"]', "content")).toEqual(images);
  }
});

test("custom properties are matched as literal attribute values", () => {
  const property = 'article:"topic"';
  render(
    <Metadata title="Article" custom={[{ property, content: "Travel" }]} />
  );
  expect(attributes('meta[content="Travel"]', "property")).toEqual([property]);
});
