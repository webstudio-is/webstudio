import type { WebstudioFragment } from "@webstudio-is/sdk";
import { builderApi } from "../builder-api";
import { startGlobalProgress } from "../global-progress";
import { builderRuntimeContext } from "@webstudio-is/project-build/runtime";
import { produce, enablePatches, type Patch, applyPatches } from "immer";

enablePatches();
const extractSrcProps = (
  data: WebstudioFragment
): [propId: string, href: string][] => {
  const imageComponentsSet = new Set(
    data.instances
      .filter(
        (instance) =>
          instance.type === "instance" && instance.component === "Image"
      )
      .map((instance) => instance.id)
  );

  const srcProps: [propId: string, href: string][] = [];
  for (const prop of data.props) {
    if (
      prop.type === "string" &&
      prop.name === "src" &&
      imageComponentsSet.has(prop.instanceId)
    ) {
      try {
        const url = new URL(prop.value);
        // upload raw images from inception
        if (url.hostname === "preview.webstudio.ai") {
          url.search = "";
          url.searchParams.set("format", "raw");
        }
        srcProps.push([prop.id, url.href]);
      } catch {
        // ignore when invalid url
      }
    }
  }

  return srcProps;
};

const extractUrlProps = (data: WebstudioFragment) => {
  const changes: Patch[] = [];
  const urls: string[] = [];

  produce(
    data,
    (draft) => {
      const images = draft.styles
        .filter((style) => style.property === "backgroundImage")
        .map((style) => style.value)
        .filter((value) => value.type === "layers")
        .flatMap((layer) => layer.value)
        .filter((value) => value.type === "image");

      for (const image of images) {
        if (image.value.type === "url") {
          const url = image.value.url;

          urls.push(url);

          image.value = {
            type: "asset",
            value: url,
          };
        }
      }
    },
    (patches) => {
      changes.push(...patches);
    }
  );

  const applyUrlToIdChanges = (
    sourceData: WebstudioFragment,
    urlToId: Map<string, string>
  ): WebstudioFragment => {
    // Convert urls to ids in patches and apply them
    const transformedPatched = JSON.parse(
      JSON.stringify(changes),
      (_key, value) => {
        if (typeof value === "string") {
          if (urlToId.has(value)) {
            return urlToId.get(value);
          }
        }
        return value;
      }
    );

    return applyPatches(sourceData, transformedPatched);
  };

  return { urls, applyUrlToIdChanges };
};

/**
 *
 * Similar to normalizeProps, where asset properties are replaced with values,
 * here we replace the image src string property with the asset.
 */
export const denormalizeSrcProps = async (
  data: WebstudioFragment,
  uploadImages = builderApi.uploadImages,
  generateId: (instanceId: string, propName: string) => string = () =>
    builderRuntimeContext.createId()
): Promise<WebstudioFragment> => {
  const srcProps = extractSrcProps(data);
  const { urls, applyUrlToIdChanges } = extractUrlProps(data);

  const uploadUrls = [...srcProps.map(([, value]) => value), ...urls];
  let assetUrlToIds = new Map<string, string>();
  if (uploadUrls.length > 0) {
    const progress = startGlobalProgress(10);
    try {
      assetUrlToIds = await uploadImages(uploadUrls, {
        onProgress: progress.set,
      });
      if (assetUrlToIds.size === 0) {
        progress.fail();
      } else {
        progress.complete();
      }
    } catch (error) {
      progress.fail();
      throw error;
    }
  }

  const srcPropIdToAssetId = new Map(
    srcProps.map(([id, url]) => [id, assetUrlToIds.get(url)] as const)
  );

  let result = applyUrlToIdChanges(data, assetUrlToIds);

  result = {
    ...result,

    props: result.props
      .map((prop) => {
        if (prop.type === "string" && prop.name === "src") {
          const assetId = srcPropIdToAssetId.get(prop.id);

          if (assetId === undefined) {
            return prop;
          }

          // @todo: add width and height props
          const assetWithSizeProps: WebstudioFragment["props"] = [
            {
              ...prop,
              type: "asset",
              value: assetId,
            },
            {
              id: generateId(prop.instanceId, "width"),
              name: "width",
              instanceId: prop.instanceId,
              type: "asset",
              value: assetId,
            },
            {
              id: generateId(prop.instanceId, "height"),
              name: "height",
              instanceId: prop.instanceId,
              type: "asset",
              value: assetId,
            },
          ];
          return assetWithSizeProps;
        }

        return prop;
      })
      .flat(),
  };

  return result;
};
