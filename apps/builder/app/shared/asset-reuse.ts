import type { Asset } from "@webstudio-is/sdk";

export const isLocallyReusableAsset = ({
  asset,
  existingAsset,
  projectId,
  sourceOrigin,
  currentOrigin = window.location.origin,
}: {
  asset: Pick<Asset, "id" | "name" | "type">;
  existingAsset: Asset | undefined;
  projectId: string;
  sourceOrigin: string | undefined;
  currentOrigin?: string;
}): boolean => {
  if (
    existingAsset === undefined ||
    existingAsset.projectId !== projectId ||
    existingAsset.name !== asset.name ||
    existingAsset.type !== asset.type
  ) {
    return false;
  }
  if (sourceOrigin === undefined) {
    return true;
  }
  try {
    return new URL(sourceOrigin).origin === currentOrigin;
  } catch {
    return false;
  }
};

export const hasNonReusableAssets = ({
  assets,
  existingAssets,
  projectId,
  sourceOrigin,
  currentOrigin = window.location.origin,
}: {
  assets: readonly Asset[];
  existingAssets: ReadonlyMap<Asset["id"], Asset>;
  projectId: string;
  sourceOrigin: string | undefined;
  currentOrigin?: string;
}) =>
  assets.some(
    (asset) =>
      isLocallyReusableAsset({
        asset,
        existingAsset: existingAssets.get(asset.id),
        projectId,
        sourceOrigin,
        currentOrigin,
      }) === false
  );
