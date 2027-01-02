import type { ImageLoader } from "@webstudio-is/image";
import type { PageMeta } from "@webstudio-is/sdk";
import { type MetaTag, PageSettingsHead } from "./page-settings-head";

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
  const { title, description, socialImageAssetName, socialImageUrl, custom } =
    pageMeta;
  const customProperties = new Set(custom.map((meta) => meta.property));
  const metas: MetaTag[] = [];
  const addDefault = (property: string, content: string | undefined) => {
    if (content !== undefined && !customProperties.has(property)) {
      metas.push({ property, content });
    }
  };

  addDefault("og:url", url);
  addDefault("og:title", title || undefined);
  addDefault("og:type", "website");
  addDefault("og:site_name", siteName || undefined);

  if (pageMeta.excludePageFromSearch) {
    metas.push({ name: "robots", content: "noindex, nofollow" });
  }
  if (description) {
    metas.push({ name: "description", content: description });
    addDefault("og:description", description);
  }

  if (socialImageAssetName && !customProperties.has("og:image")) {
    const origin = host ? `https://${host}` : "";
    const src = imageLoader({
      src: `${assetBaseUrl}${socialImageAssetName}`,
      format: "raw",
    });
    metas.push({ property: "og:image", content: origin + src });
  } else {
    addDefault("og:image", socialImageUrl || undefined);
  }

  metas.push(...custom);
  if (socialImageAssetName !== undefined || socialImageUrl !== undefined) {
    addDefault("twitter:card", "summary_large_image");
  }

  return metas.map((meta, index) => (
    <PageSettingsHead
      key={`${meta.name ?? meta.property}:${index}`}
      tag="meta"
      {...meta}
    />
  ));
};
