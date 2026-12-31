import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { getStyleDeclKey, type Asset, type StyleDecl } from "@webstudio-is/sdk";
import { $authPermit } from "~/shared/nano-states";
import { $styles, resetDataStores } from "~/shared/sync/data-stores";
import { createAssetManagerTestRenderer } from "./test-utils";
import { AssetDeleteDialog, AssetSettings } from "./asset-settings";

const renderer = createAssetManagerTestRenderer();

test.each([
  { name: "collection.json", format: "json", isCollectionFile: true },
  { name: "custom-template.mdx", format: "mdx", isCollectionFile: true },
  { name: "entry.mdx", format: "mdx", isCollectionFile: false },
])(
  "protects collection files from deletion in settings: $name",
  ({ name, format, isCollectionFile }) => {
    const onDelete = vi.fn();
    const onOpenChange = vi.fn();
    $authPermit.set("build");
    renderer.render(
      <TooltipProvider>
        <AssetSettings
          open
          asset={{ ...assetBase, name, format, type: "file", meta: {} }}
          isCollectionFile={isCollectionFile}
          onDelete={onDelete}
          onOpenChange={onOpenChange}
        >
          <button>Anchor</button>
        </AssetSettings>
      </TooltipProvider>
    );
    // The accessible action name identifies the control, not incidental prose.
    const button = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Delete"
    )!;
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expect(button.disabled).toBe(isCollectionFile);
    act(() => button.click());
    expect(onDelete).toHaveBeenCalledTimes(isCollectionFile ? 0 : 1);
    expect(onOpenChange).toHaveBeenCalledTimes(isCollectionFile ? 0 : 1);
  }
);

type ImageAsset = Extract<Asset, { type: "image" }>;
const assetBase = {
  id: "asset",
  projectId: "project",
  size: 100,
  createdAt: "2026-01-15T12:00:00.000Z",
  updatedAt: "2026-02-15T12:00:00.000Z",
} as const;
const createImageAsset = (values: Partial<ImageAsset> = {}): ImageAsset => ({
  ...assetBase,
  name: "image.png",
  format: "png",
  type: "image",
  meta: { width: 100, height: 100 },
  ...values,
});
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
afterEach(() => {
  renderer.cleanup();
  resetDataStores();
  $authPermit.set("build");
});

test("describes an unused asset in the delete confirmation", () => {
  renderer.render(
    <AssetDeleteDialog
      open
      onOpenChange={vi.fn()}
      asset={{
        ...assetBase,
        name: "document.pdf",
        format: "pdf",
        type: "file",
        meta: {},
      }}
    />
  );

  expect(document.body.textContent).toContain("Delete “document.pdf”?");
  expect(document.body.textContent).not.toContain("cannot be undone");
  expect(document.activeElement?.textContent).toBe("Delete");
});

test("uses an auto-growing textarea for the asset description", () => {
  renderer.render(
    <TooltipProvider>
      <AssetSettings
        open
        onOpenChange={vi.fn()}
        asset={createImageAsset({
          description: "A useful description",
        })}
      >
        <button>Anchor</button>
      </AssetSettings>
    </TooltipProvider>
  );

  const description = document.querySelector<HTMLTextAreaElement>(
    "#asset-manager-description"
  );
  expect(description?.value).toBe("A useful description");
  expect(description?.rows).toBe(1);
  expect(
    document.querySelector('label[for="asset-manager-description"]')
  ).toBeInstanceOf(HTMLLabelElement);
  expect(document.body.textContent).toContain("Asset settings");
  const settingsIndicator = document.querySelector<HTMLElement>(
    "[data-asset-settings-usage-indicator]"
  );
  const thumbnailIndicator = document.querySelector<HTMLElement>(
    "[data-asset-thumbnail-indicator]"
  );
  expect(settingsIndicator).toBeInstanceOf(HTMLElement);
  expect(settingsIndicator?.className).toBe(thumbnailIndicator?.className);
  expect(document.body.textContent).toContain("Created");
  expect(document.body.textContent).toContain("Last modified");
  expect(document.body.textContent).toContain("Jan 15, 2026");
  expect(document.body.textContent).toContain("Feb 15, 2026");
  expect(
    Array.from(document.querySelectorAll("label"), (label) => label.textContent)
  ).toEqual(["Name", "Folder", "Description", "ID"]);
});

test("lets users edit the complete asset filename", () => {
  renderer.render(
    <TooltipProvider>
      <AssetSettings open onOpenChange={vi.fn()} asset={createImageAsset()}>
        <button>Anchor</button>
      </AssetSettings>
    </TooltipProvider>
  );

  expect(
    document.querySelector<HTMLInputElement>("#asset-manager-filename")?.value
  ).toBe("image.png");
  expect(
    document.querySelector("#asset-manager-filename-extension")
  ).toBeNull();
});

test("closes asset settings before replacing an asset", () => {
  const onOpenChange = vi.fn();
  const onReplace = vi.fn();
  renderer.render(
    <TooltipProvider>
      <AssetSettings
        open
        onOpenChange={onOpenChange}
        onReplace={onReplace}
        asset={createImageAsset()}
      >
        <button>Anchor</button>
      </AssetSettings>
    </TooltipProvider>
  );

  act(() => {
    document
      .querySelector<HTMLButtonElement>('[aria-label="Replace asset"]')
      ?.click();
  });

  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onReplace).toHaveBeenCalledOnce();
});

test("keeps asset metadata read-only in View mode", () => {
  $authPermit.set("view");
  renderer.render(
    <TooltipProvider>
      <AssetSettings
        open
        onOpenChange={vi.fn()}
        asset={createImageAsset({ description: "A useful description" })}
      >
        <button>Anchor</button>
      </AssetSettings>
    </TooltipProvider>
  );

  expect(
    document.querySelector<HTMLInputElement>("#asset-manager-filename")
      ?.readOnly
  ).toBe(true);
  expect(
    document.querySelector<HTMLTextAreaElement>("#asset-manager-description")
      ?.readOnly
  ).toBe(true);
});

test("preserves camelCase @keyframes names and hyphenates regular properties in asset delete usages", () => {
  const imageAsset = createImageAsset({ id: "hero-asset", name: "hero.png" });
  const bgDecl: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "backgroundImage",
    value: { type: "image", value: { type: "asset", value: imageAsset.id } },
  };
  const keyframeDecl: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            "background-image": {
              type: "image",
              value: { type: "asset", value: imageAsset.id },
            },
          },
        },
      ],
    },
  };
  $styles.set(
    new Map([
      [getStyleDeclKey(bgDecl), bgDecl],
      [getStyleDeclKey(keyframeDecl), keyframeDecl],
    ])
  );

  renderer.render(
    <AssetDeleteDialog open onOpenChange={vi.fn()} asset={imageAsset} />
  );

  expect(document.body.textContent).toContain('"background-image" style');
  expect(document.body.textContent).toContain('"@keyframes fadeIn" style');
  expect(document.body.textContent).not.toContain('"@keyframes fade-in"');
});
