import type { ImageLoader } from "@webstudio-is/image";
import type { PageMeta } from "@webstudio-is/sdk";
import { markPageSetting, PageSettingsHead } from "./page-settings-head";

export const PageSettingsMeta = ({
  url,
  host,
  siteName,
  pageMeta,
  imageLoader,
  assetBaseUrl,
}: {
  url?: string;
  host?: string;
  siteName?: string;
  pageMeta: PageMeta;
  imageLoader: ImageLoader;
  assetBaseUrl: string;
}) => {
  const metas: // | { title: string }
  { property?: string; name?: string; content: string }[] = [];

  if (url !== undefined) {
    metas.push({
      property: "og:url",
      content: url,
    });
  }

  if (pageMeta.title) {
    metas.push({
      property: "og:title",
      content: pageMeta.title,
    });
  }

  metas.push({ property: "og:type", content: "website" });

  if (siteName) {
    metas.push({
      property: "og:site_name",
      content: siteName,
    });
  }

  if (pageMeta.excludePageFromSearch) {
    metas.push({
      name: "robots",
      content: "noindex, nofollow",
    });
  }

  if (pageMeta.description) {
    metas.push({
      name: "description",
      content: pageMeta.description,
    });
    metas.push({
      property: "og:description",
      content: pageMeta.description,
    });
  }

  if (pageMeta.socialImageAssetName) {
    const origin = host ? `https://${host}` : "";
    metas.push({
      property: "og:image",
      content: `${origin}${imageLoader({
        src: `${assetBaseUrl}${pageMeta.socialImageAssetName}`,
        // Do not transform social image (not enough information do we need to do this)
        format: "raw",
      })}`,
    });
  } else if (pageMeta.socialImageUrl) {
    metas.push({
      property: "og:image",
      content: pageMeta.socialImageUrl,
    });
  }

  const customProperties = new Set(
    pageMeta.custom.map((meta) => meta.property)
  );
  const pageMetas = metas.filter(
    (meta) =>
      meta.property === undefined || !customProperties.has(meta.property)
  );
  pageMetas.push(...pageMeta.custom);

  const isTwitterCardSizeDefined = pageMeta.custom.some(
    (meta) => meta.property === "twitter:card"
  );
  if (
    (pageMeta.socialImageAssetName !== undefined ||
      pageMeta.socialImageUrl !== undefined) &&
    isTwitterCardSizeDefined === false
  ) {
    pageMetas.push({
      property: "twitter:card",
      content: "summary_large_image",
    });
  }

  return pageMetas.map((meta, index) => {
    const selector = meta.name
      ? `meta[name="${meta.name}"]`
      : `meta[property="${meta.property}"]`;
    return (
      <PageSettingsHead key={`${selector}:${index}`} selector={selector}>
        <meta ref={markPageSetting} {...meta} />
      </PageSettingsHead>
    );
  });
};
