import type { Meta, StoryObj } from "@storybook/react";
import { StorySection } from "@webstudio-is/design-system";
import { AssetManager as AssetManagerComponent } from "./asset-manager";
import {
  ALLOWED_FILE_TYPES,
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
} from "@webstudio-is/sdk";
import type { Asset, AllowedFileExtension } from "@webstudio-is/sdk";
import { $assets } from "~/shared/sync/data-stores";
import { useEffect } from "react";

// Create mock assets for every file type
const createMockAssets = (): Asset[] => {
  const extensions = Object.keys(ALLOWED_FILE_TYPES).filter(
    (ext) =>
      !IMAGE_EXTENSIONS.includes(ext as AllowedFileExtension) &&
      !VIDEO_EXTENSIONS.includes(ext as AllowedFileExtension)
  );
  const assets: Asset[] = [];

  extensions.forEach((ext, index) => {
    assets.push({
      id: `asset-${index}`,
      name: `example-file.${ext}`,
      type: "file" as const, // Use "file" type to show icons instead of trying to load images
      format: ext,
      size: 1024 * (index + 1),
      meta: {},
      createdAt: new Date().toISOString(),
      projectId: "mock-project",
      description: `Example ${ext.toUpperCase()} file`,
    });
  });

  return assets;
};

export default {
  title: "Asset Manager",
  component: AssetManagerComponent,
} satisfies Meta;

const AssetManagerStory = ({ formats }: { formats?: string[] }) => {
  useEffect(() => {
    const assets = createMockAssets().filter(
      (asset) => formats === undefined || formats.includes(asset.format)
    );
    $assets.set(new Map(assets.map((asset) => [asset.id, asset])));
  }, [formats]);

  return (
    <StorySection title="Asset Manager">
      <div style={{ width: 400, display: "flex" }}>
        <AssetManagerComponent />
      </div>
    </StorySection>
  );
};

export const AssetManager: StoryObj = {
  render: () => <AssetManagerStory />,
};

export const LottieFile: StoryObj = {
  render: () => <AssetManagerStory formats={["lottie", "json"]} />,
};
