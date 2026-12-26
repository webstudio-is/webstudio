// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { createPortal } from "react-dom";
import { PageSettingsTitle } from "./page-settings-title";
import { PageSettingsMeta } from "./page-settings-meta";
import { PageSettingsCanonicalLink } from "./page-settings-canonical-link";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.head.innerHTML = "";
});

const Head = ({ slug }: { slug: string }) => (
  <>
    <PageSettingsTitle>{`Title ${slug}`}</PageSettingsTitle>
    <PageSettingsMeta
      url={`https://example.com/projects/${slug}`}
      pageMeta={{
        title: `Title ${slug}`,
        description: `Description ${slug}`,
        custom: [],
      }}
      imageLoader={({ src }) => src}
      assetBaseUrl="/assets/"
    />
    <PageSettingsCanonicalLink href={`https://example.com/projects/${slug}`} />
  </>
);

test("head tags follow props when the same route stays mounted", () => {
  // server-rendered head tags that React did not create
  document.head.innerHTML = `
    <title>Title a</title>
    <meta name="description" content="Description a">
    <meta property="og:title" content="Title a">
    <link rel="canonical" href="https://example.com/projects/a">
  `;
  const container = document.createElement("div");
  root = createRoot(container);
  const render = (slug: string) =>
    act(() => root?.render(<Head slug={slug} />));

  render("a");
  expect(document.title).toBe("Title a");

  render("b");
  expect(document.title).toBe("Title b");
  expect(
    document.head
      .querySelector('meta[name="description"]')
      ?.getAttribute("content")
  ).toBe("Description b");
  expect(
    document.head
      .querySelector('meta[property="og:title"]')
      ?.getAttribute("content")
  ).toBe("Title b");
  expect(
    document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
  ).toBe("https://example.com/projects/b");
  expect(document.head.querySelectorAll("title")).toHaveLength(1);
  expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(
    1
  );
});

test("PageSettingsTitle adds no second title when HeadTitle already rendered one", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  // a <title> rendered by React in head before PageSettingsTitle's first effect, like HeadTitle/HeadSlot
  const Head = ({ slug }: { slug: string }) => (
    <>
      {createPortal(<title>Title a</title>, document.head)}
      <PageSettingsTitle>{`Title ${slug}`}</PageSettingsTitle>
    </>
  );
  const render = (slug: string) =>
    act(() => root?.render(<Head slug={slug} />));

  render("a");
  expect(document.head.querySelectorAll("title")).toHaveLength(1);

  render("b");
  expect(document.head.querySelectorAll("title")).toHaveLength(1);
});
