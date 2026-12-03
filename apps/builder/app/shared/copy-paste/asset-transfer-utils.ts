import { getAssetUrl, type WebstudioFragment } from "@webstudio-is/sdk";
import { importFragmentAssets } from "@webstudio-is/project-build/runtime";
import type { builderApi } from "../builder-api";

const assetTransferError =
  "Could not transfer assets from the source Webstudio deployment. Make sure it is reachable and try again.";

export const mapImportProgress = (
  value: number,
  phaseStart: number,
  phaseEnd: number
) => {
  const normalized = Math.max(0, Math.min(1, (value - 10) / 85));
  return Math.round(phaseStart + normalized * (phaseEnd - phaseStart));
};

export const transferFragmentAssets = async ({
  sourceOrigin,
  projectId,
  fragments,
  importAssets,
  onProgress,
}: {
  sourceOrigin: string | undefined;
  projectId: string;
  fragments: WebstudioFragment[];
  importAssets: typeof builderApi.importAssets;
  onProgress?: (value: number) => void;
}) => {
  try {
    const result = await importFragmentAssets(fragments, (assets) => {
      const sources = assets.map((asset) => ({
        asset,
        url:
          sourceOrigin === undefined
            ? undefined
            : getAssetUrl(asset, sourceOrigin).href,
      }));
      if (onProgress === undefined) {
        return importAssets(projectId, sources);
      }
      return importAssets(projectId, sources, { onProgress });
    });
    return { success: true, ...result } as const;
  } catch {
    return { success: false, error: assetTransferError } as const;
  }
};
