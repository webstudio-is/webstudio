import { expect, test, vi } from "vitest";
import { collectionConfigFilename } from "@webstudio-is/content-engine";
import { assetResourceLimits } from "@webstudio-is/sdk/asset-resource-limits";
import { createDefaultPages } from "./index";
import {
  executePageTransfer,
  getStaticAssetResourceDependencies,
  planPageTransfer,
  previewPageTransfer,
  projectPageCopyAssets,
  type PageTransferData,
} from "./transfer";
import {
  blockComponent,
  contentBlockSourceProp,
  createDefaultStructuredAssetQueryResourceConfiguration,
  createStructuredAssetQueryResourceBody,
  formatAssetName,
  parseStructuredAssetQueryResourceBody,
  type Asset,
  type AssetFolder,
  type WebstudioFragment,
} from "@webstudio-is/sdk";

const image: Asset = {
  id: "source-image",
  projectId: "source",
  type: "image",
  name: "hero_storage.png",
  filename: "hero",
  size: 32,
  format: "png",
  createdAt: "2026-11-17T00:00:00.000Z",
  description: null,
  meta: { width: 10, height: 10 },
};
const fragment: WebstudioFragment = {
  children: [],
  instances: [],
  assets: [],
  dataSources: [],
  resources: [],
  props: [],
  breakpoints: [],
  styleSourceSelections: [],
  styleSources: [],
  styles: [],
};
const page = createDefaultPages({
  homePageId: "page",
  rootInstanceId: "root",
}).pages.get("page")!;
const item: PageTransferData = {
  type: "page",
  page: { ...page, meta: { ...page.meta, socialImageAssetId: image.id } },
  rootFragment: fragment,
  bodyFragment: { ...fragment, assets: [image] },
};
const fixture = {
  item,
  sameStorage: true,
  sameProject: false,
  hasRenderedScope: false,
  supportsRelinkFilename: true,
  source: { assets: [image], folders: [] },
  target: { assets: [], folders: [] },
  targetProjectId: "destination",
  readDocument: async () => {
    throw new Error("Unexpected document read");
  },
};

test("a same-storage copy stages an alias with no binary upload", async () => {
  const plan = await planPageTransfer(fixture);
  const upload = vi.fn(async () => {
    throw new Error("Unexpected upload");
  });
  const relink = vi.fn(async (plans: typeof plan.assets) =>
    plans.map(({ target }) => target)
  );
  const result = await executePageTransfer({
    plan,
    createFolder: async () => {
      throw new Error("Unexpected folder");
    },
    stageAssets: (plans) =>
      projectPageCopyAssets({ plans, sameStorage: true, relink, upload }),
    readTarget: async () => ({
      assets: plan.assets.map(({ target }) => target),
      folders: [],
    }),
    commit: async (item) => ({
      pageId: item.page.id,
      imageId: item.page.meta.socialImageAssetId,
    }),
  });
  expect(result).toEqual({ pageId: "page", imageId: image.id });
  expect(relink).toHaveBeenCalledOnce();
  expect(upload).not.toHaveBeenCalled();
  expect(plan.assets[0].target).toMatchObject({
    id: image.id,
    projectId: "destination",
    name: image.name,
  });
});

test("same-storage cross-project copy reuses matching assets across null/undefined descriptions while relinking differing storage names with a unique display filename", async () => {
  const existingMatch: Asset = {
    ...image,
    id: "target-existing-image",
    projectId: "destination",
    description: undefined,
  };
  const reusedPlan = await planPageTransfer({
    ...fixture,
    target: { assets: [existingMatch], folders: [] },
  });
  expect(reusedPlan.assets).toEqual([
    {
      source: image,
      target: existingMatch,
      reuse: true,
    },
  ]);

  const differingStorageAsset: Asset = {
    ...existingMatch,
    name: "different_storage.png",
  };
  const renamedPlan = await planPageTransfer({
    ...fixture,
    target: { assets: [differingStorageAsset], folders: [] },
  });
  expect(renamedPlan.assets).toEqual([
    {
      source: image,
      target: {
        ...image,
        projectId: "destination",
        filename: "hero copy",
      },
      reuse: false,
    },
  ]);

  await expect(
    planPageTransfer({
      ...fixture,
      sameStorage: false,
      target: { assets: [differingStorageAsset], folders: [] },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });
});

test("same-storage copy preserves source Manrope font bytes with a unique display filename on display-name collision", async () => {
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const sourceFont: Asset = {
    id: "pRaz3YYsLphShSe9wkWky",
    projectId: "800a57a7-de7a-49a1-976d-37522ca21d74",
    type: "font",
    format: "woff2",
    name: `${displayBasename}_sourceStorageKey12345.woff2`,
    filename: displayBasename,
    size: 42_128,
    createdAt: "2026-11-17T00:00:00.000Z",
    description: null,
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const destinationFont: Asset = {
    ...sourceFont,
    id: "kE6tkV-xtVqEs97HKCD3j",
    projectId: "3274ebde-fa97-421c-83a3-8dfafff69c53",
    name: `${displayBasename}_destStorageKey6789012.woff2`,
    filename: undefined,
  };
  const fontPageItem: PageTransferData = {
    type: "page",
    page: {
      ...page,
      meta: { ...page.meta, socialImageAssetId: sourceFont.id },
    },
    rootFragment: fragment,
    bodyFragment: {
      ...fragment,
      instances: [
        { id: "root", type: "instance", component: "Box", children: [] },
      ],
      props: [
        {
          id: "font-prop",
          instanceId: "root",
          name: "src",
          type: "asset",
          value: sourceFont.id,
        },
      ],
      assets: [sourceFont],
    },
  };
  const plan = await planPageTransfer({
    ...fixture,
    item: fontPageItem,
    targetProjectId: destinationFont.projectId,
    source: { assets: [sourceFont], folders: [] },
    target: { assets: [destinationFont], folders: [] },
  });
  expect(plan.assets).toEqual([
    {
      source: sourceFont,
      target: {
        ...sourceFont,
        projectId: destinationFont.projectId,
        filename: `${displayBasename} copy`,
      },
      reuse: false,
    },
  ]);
  expect(formatAssetName(plan.assets[0].target)).toBe(
    `${displayBasename} copy.woff2`
  );

  const relink = vi.fn(async (plans: typeof plan.assets) =>
    plans.map(({ target }) => target)
  );
  const upload = vi.fn(async () => {
    throw new Error("Unexpected upload");
  });
  const result = await executePageTransfer({
    plan,
    createFolder: async () => {
      throw new Error("Unexpected folder");
    },
    stageAssets: (plans) =>
      projectPageCopyAssets({ plans, sameStorage: true, relink, upload }),
    readTarget: async () => ({
      assets: [destinationFont, plan.assets[0].target],
      folders: [],
    }),
    commit: async (committed) => ({
      pageId: committed.page.id,
      assets: committed.bodyFragment.assets,
    }),
  });
  expect(relink).toHaveBeenCalledWith([
    expect.objectContaining({
      source: sourceFont,
      target: expect.objectContaining({
        id: sourceFont.id,
        name: sourceFont.name,
        filename: `${displayBasename} copy`,
      }),
    }),
  ]);
  expect(upload).not.toHaveBeenCalled();
  expect(result.pageId).toBe(page.id);
});

test("same-storage renaming avoids colliding with other copied assets and destination unique basenames", async () => {
  const sourceHeroCopy: Asset = {
    ...image,
    id: "source-hero-copy",
    name: "hero_copy_storage.png",
    filename: "hero copy",
  };
  const destinationHero: Asset = {
    ...image,
    id: "dest-hero",
    projectId: "destination",
    name: "dest_hero_storage.png",
  };
  const otherFolder: AssetFolder = {
    id: "other-folder",
    projectId: "destination",
    name: "Other",
    createdAt: image.createdAt,
  };
  const uniqueInOtherFolder: Asset = {
    ...image,
    id: "dest-other-copy2",
    projectId: "destination",
    folderId: otherFolder.id,
    name: "other_copy2_storage.png",
    filename: "hero copy 2",
  };
  const plan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      bodyFragment: { ...fragment, assets: [image, sourceHeroCopy] },
    },
    source: { assets: [image, sourceHeroCopy], folders: [] },
    target: {
      assets: [destinationHero, uniqueInOtherFolder],
      folders: [otherFolder],
    },
  });
  expect(plan.assets.map(({ target }) => formatAssetName(target))).toEqual([
    "hero copy 3.png",
    "hero copy.png",
  ]);
});

test("same-storage renaming produces valid bounded names when source basename already ends in copy N and candidates collide", async () => {
  const shortSource: Asset = {
    ...image,
    id: "source-hero-copy2",
    name: "hero_copy2_storage.png",
    filename: "hero copy 2",
  };
  const shortDestColliding: Asset = {
    ...shortSource,
    id: "dest-hero-copy2",
    projectId: "destination",
    name: "dest_hero_copy2_storage.png",
    filename: "hero copy 2",
  };
  const shortDestCollidingCopy: Asset = {
    ...shortSource,
    id: "dest-hero-copy2-copy",
    projectId: "destination",
    name: "dest_hero_copy2_copy_storage.png",
    filename: "hero copy 2 copy",
  };
  const shortPlan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      page: {
        ...page,
        meta: { ...page.meta, socialImageAssetId: shortSource.id },
      },
      bodyFragment: { ...fragment, assets: [shortSource] },
    },
    source: { assets: [shortSource], folders: [] },
    target: {
      assets: [shortDestColliding, shortDestCollidingCopy],
      folders: [],
    },
  });
  expect(shortPlan.assets[0]).toMatchObject({
    reuse: false,
    target: {
      filename: "hero copy 2 copy 2",
    },
  });
  expect(formatAssetName(shortPlan.assets[0].target)).toBe(
    "hero copy 2 copy 2.png"
  );

  const maxBasenameLength = Math.min(
    255,
    assetResourceLimits.assetFilenameCharacters - ".woff2".length
  );
  const boundedSourceBasename = `${"a".repeat(maxBasenameLength - " copy 2".length)} copy 2`;
  const boundedSource: Asset = {
    id: "source-font-copy2",
    projectId: "source",
    type: "font",
    format: "woff2",
    name: `${boundedSourceBasename}_sourceStorage.woff2`,
    filename: boundedSourceBasename,
    size: 42_128,
    createdAt: image.createdAt,
    description: null,
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const boundedDestColliding: Asset = {
    ...boundedSource,
    id: "dest-font-copy2",
    projectId: "destination",
    name: `${boundedSourceBasename.slice(0, 40)}_destStorage.woff2`,
    filename: boundedSourceBasename,
  };
  const boundedDestCopy1: Asset = {
    ...boundedSource,
    id: "dest-font-copy2-copy1",
    projectId: "destination",
    name: "dest_font_copy1_storage.woff2",
    filename: `${boundedSourceBasename.slice(0, maxBasenameLength - " copy".length)} copy`,
  };
  const boundedDestCopy3: Asset = {
    ...boundedSource,
    id: "dest-font-copy2-copy3",
    projectId: "destination",
    name: "dest_font_copy3_storage.woff2",
    filename: `${boundedSourceBasename.slice(0, maxBasenameLength - " copy 3".length)} copy 3`,
  };
  const boundedPlan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      page: {
        ...page,
        meta: { ...page.meta, socialImageAssetId: boundedSource.id },
      },
      bodyFragment: { ...fragment, assets: [boundedSource] },
    },
    source: { assets: [boundedSource], folders: [] },
    target: {
      assets: [boundedDestColliding, boundedDestCopy1, boundedDestCopy3],
      folders: [],
    },
  });
  const expectedBoundedFilename = `${boundedSourceBasename.slice(0, maxBasenameLength - " copy 4".length)} copy 4`;
  expect(boundedPlan.assets[0]).toMatchObject({
    reuse: false,
    target: {
      filename: expectedBoundedFilename,
    },
  });
  expect(formatAssetName(boundedPlan.assets[0].target)).toBe(
    `${expectedBoundedFilename}.woff2`
  );
  expect(
    formatAssetName(boundedPlan.assets[0].target).length
  ).toBeLessThanOrEqual(assetResourceLimits.assetFilenameCharacters);
});

test("repeated same-storage copy and retry reuse an existing unique relinked alias even when target ID differs", async () => {
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const sourceFont: Asset = {
    id: "pRaz3YYsLphShSe9wkWky",
    projectId: "source",
    type: "font",
    format: "woff2",
    name: `${displayBasename}_sourceStorageKey12345.woff2`,
    filename: displayBasename,
    size: 42_128,
    createdAt: "2026-11-17T00:00:00.000Z",
    description: null,
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const collidingDestFont: Asset = {
    ...sourceFont,
    id: sourceFont.id,
    projectId: "destination",
    name: `${displayBasename}_destStorageKey6789012.woff2`,
    filename: undefined,
  };
  const fontPageItem: PageTransferData = {
    type: "page",
    page: {
      ...page,
      meta: { ...page.meta, socialImageAssetId: sourceFont.id },
    },
    rootFragment: fragment,
    bodyFragment: {
      ...fragment,
      children: [{ type: "id", value: "root" }],
      instances: [
        { id: "root", type: "instance", component: "Box", children: [] },
      ],
      props: [
        {
          id: "font-prop",
          instanceId: "root",
          name: "src",
          type: "asset",
          value: sourceFont.id,
        },
      ],
      assets: [sourceFont],
    },
  };

  // First copy creates a renamed alias with a new target ID because source ID is occupied.
  const firstPlan = await planPageTransfer({
    ...fixture,
    item: fontPageItem,
    source: { assets: [sourceFont], folders: [] },
    target: { assets: [collidingDestFont], folders: [] },
    createAssetId: () => "relinked-alias-id",
  });
  expect(firstPlan.assets).toEqual([
    {
      source: sourceFont,
      target: {
        ...sourceFont,
        id: "relinked-alias-id",
        projectId: "destination",
        filename: `${displayBasename} copy`,
      },
      reuse: false,
    },
  ]);

  const relinkedAlias = firstPlan.assets[0].target;
  // Retry / repeated copy sees the relinked alias in target and reuses it instead of creating copy 2.
  const retryPlan = await planPageTransfer({
    ...fixture,
    item: fontPageItem,
    source: { assets: [sourceFont], folders: [] },
    target: { assets: [collidingDestFont, relinkedAlias], folders: [] },
  });
  expect(retryPlan.assets).toEqual([
    {
      source: sourceFont,
      target: relinkedAlias,
      reuse: true,
    },
  ]);
  const preview = previewPageTransfer(retryPlan);
  expect(preview.page.meta.socialImageAssetId).toBe(relinkedAlias.id);
  expect(preview.bodyFragment.props).toEqual([
    expect.objectContaining({ value: relinkedAlias.id }),
  ]);

  const relink = vi.fn(async () => {
    throw new Error("Unexpected relink on reuse");
  });
  const upload = vi.fn(async () => {
    throw new Error("Unexpected upload");
  });
  const result = await executePageTransfer({
    plan: retryPlan,
    createFolder: async () => {
      throw new Error("Unexpected folder");
    },
    stageAssets: (plans) =>
      projectPageCopyAssets({ plans, sameStorage: true, relink, upload }),
    readTarget: async () => ({
      assets: [collidingDestFont, relinkedAlias],
      folders: [],
    }),
    commit: async (committed) => ({
      pageId: committed.page.id,
      socialImageAssetId: committed.page.meta.socialImageAssetId,
      propAssetId: committed.bodyFragment.props[0]?.value,
    }),
  });
  expect(relink).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  expect(result).toEqual({
    pageId: page.id,
    socialImageAssetId: relinkedAlias.id,
    propAssetId: relinkedAlias.id,
  });
});

test("same-storage alias reuse requires a unique matching asset in the same folder with compatible metadata", async () => {
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const sourceFolder: AssetFolder = {
    id: "source-fonts",
    projectId: "source",
    name: "Fonts",
    createdAt: image.createdAt,
  };
  const targetFolder: AssetFolder = {
    ...sourceFolder,
    id: "target-fonts",
    projectId: "destination",
  };
  const otherFolder: AssetFolder = {
    id: "other-fonts",
    projectId: "destination",
    name: "Archive",
    createdAt: image.createdAt,
  };
  const sourceFont: Asset = {
    id: "source-font",
    projectId: "source",
    folderId: sourceFolder.id,
    type: "font",
    format: "woff2",
    name: `${displayBasename}_sourceStorage.woff2`,
    filename: displayBasename,
    size: 42_128,
    createdAt: image.createdAt,
    description: null,
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const collidingDest: Asset = {
    ...sourceFont,
    id: "dest-colliding",
    projectId: "destination",
    folderId: targetFolder.id,
    name: `${displayBasename}_destStorage.woff2`,
    filename: undefined,
  };
  const compatibleAlias: Asset = {
    ...sourceFont,
    id: "alias-1",
    projectId: "destination",
    folderId: targetFolder.id,
    filename: `${displayBasename} copy`,
    description: undefined,
  };
  const fontItem: PageTransferData = {
    type: "page",
    page,
    rootFragment: fragment,
    bodyFragment: { ...fragment, assets: [sourceFont] },
  };

  // Ambiguous: two compatible matching aliases in the same folder -> do not reuse either.
  const secondCompatibleAlias: Asset = {
    ...compatibleAlias,
    id: "alias-2",
    filename: `${displayBasename} copy 2`,
  };
  const ambiguousPlan = await planPageTransfer({
    ...fixture,
    item: fontItem,
    source: { assets: [sourceFont], folders: [sourceFolder] },
    target: {
      assets: [collidingDest, compatibleAlias, secondCompatibleAlias],
      folders: [targetFolder],
    },
  });
  expect(ambiguousPlan.assets[0]).toMatchObject({
    reuse: false,
    target: {
      filename: `${displayBasename} copy 3`,
    },
  });

  // Different folder: alias in another folder is not reused.
  const aliasInOtherFolder: Asset = {
    ...compatibleAlias,
    folderId: otherFolder.id,
  };
  const wrongFolderPlan = await planPageTransfer({
    ...fixture,
    item: fontItem,
    source: { assets: [sourceFont], folders: [sourceFolder] },
    target: {
      assets: [collidingDest, aliasInOtherFolder],
      folders: [targetFolder, otherFolder],
    },
  });
  expect(wrongFolderPlan.assets[0]).toMatchObject({
    reuse: false,
    target: {
      folderId: targetFolder.id,
      filename: `${displayBasename} copy 2`,
    },
  });

  // Incompatible metadata (description / meta / size) is not reused, and leaves a unique compatible alias reusable.
  const incompatibleDescriptionAlias: Asset = {
    ...compatibleAlias,
    id: "alias-incompatible-desc",
    filename: `${displayBasename} copy 2`,
    description: "Edited",
  };
  const incompatibleMetaAlias: Asset = {
    ...compatibleAlias,
    id: "alias-incompatible-meta",
    filename: `${displayBasename} copy 3`,
    meta: { family: "Manrope", style: "normal", weight: 700 },
  };
  const filteredUniquePlan = await planPageTransfer({
    ...fixture,
    item: fontItem,
    source: { assets: [sourceFont], folders: [sourceFolder] },
    target: {
      assets: [
        collidingDest,
        compatibleAlias,
        incompatibleDescriptionAlias,
        incompatibleMetaAlias,
      ],
      folders: [targetFolder],
    },
  });
  expect(filteredUniquePlan.assets[0]).toEqual({
    source: sourceFont,
    target: compatibleAlias,
    reuse: true,
  });

  const onlyIncompatiblePlan = await planPageTransfer({
    ...fixture,
    item: fontItem,
    source: { assets: [sourceFont], folders: [sourceFolder] },
    target: {
      assets: [collidingDest, incompatibleDescriptionAlias],
      folders: [targetFolder],
    },
  });
  expect(onlyIncompatiblePlan.assets[0]).toMatchObject({
    reuse: false,
    target: {
      filename: `${displayBasename} copy`,
    },
  });
});

test("older destination without relink filename capability fails safely with PAGE_COPY_ASSET_CONFLICT on collision and projectPageCopyAssets rejects stripped filename responses", async () => {
  const collidingTarget: Asset = {
    ...image,
    id: "target-other",
    projectId: "destination",
    name: "other_storage.png",
  };
  await expect(
    planPageTransfer({
      ...fixture,
      supportsRelinkFilename: false,
      target: { assets: [collidingTarget], folders: [] },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });

  // Omitted capability flag also fails closed.
  const { supportsRelinkFilename: _omitted, ...legacyFixture } = fixture;
  await expect(
    planPageTransfer({
      ...legacyFixture,
      target: { assets: [collidingTarget], folders: [] },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });

  // Exact unrenamed match still reuses safely without relink filename capability.
  const exactTarget: Asset = {
    ...image,
    id: "target-exact",
    projectId: "destination",
  };
  const exactPlan = await planPageTransfer({
    ...fixture,
    supportsRelinkFilename: false,
    target: { assets: [exactTarget], folders: [] },
  });
  expect(exactPlan.assets[0]).toEqual({
    source: image,
    target: exactTarget,
    reuse: true,
  });

  // Stripped filename in relink result is rejected.
  const plan = await planPageTransfer({
    ...fixture,
    target: { assets: [collidingTarget], folders: [] },
  });
  await expect(
    projectPageCopyAssets({
      plans: plan.assets,
      sameStorage: true,
      relink: async (plans) =>
        plans.map(({ target }) => ({ ...target, filename: undefined })),
      upload: async () => {
        throw new Error("Unexpected upload");
      },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH" });
});

test("same-storage copy retains PAGE_COPY_ASSET_CONFLICT instead of renaming collection protocol files or document dependencies", async () => {
  const collectionFolder: AssetFolder = {
    id: "source-collection",
    projectId: "source",
    name: "Blog",
    createdAt: image.createdAt,
  };
  const targetCollectionFolder: AssetFolder = {
    ...collectionFolder,
    id: "target-collection",
    projectId: "destination",
  };
  const sourceConfig: Asset = {
    ...image,
    id: "source-config",
    folderId: collectionFolder.id,
    type: "file",
    format: "json",
    name: "collection_source.json",
    filename: "collection",
    meta: {},
  };
  const targetConfig: Asset = {
    ...sourceConfig,
    id: "target-config",
    folderId: targetCollectionFolder.id,
    projectId: "destination",
    name: "collection_target.json",
  };
  const sourceEntry: Asset = {
    ...image,
    id: "source-entry",
    folderId: collectionFolder.id,
    type: "file",
    format: "mdx",
    name: "post_source.mdx",
    filename: "post",
    meta: {},
  };
  const targetEntry: Asset = {
    ...sourceEntry,
    id: "target-entry",
    folderId: targetCollectionFolder.id,
    projectId: "destination",
    name: "post_target.mdx",
  };

  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        page,
        bodyFragment: { ...fragment, assets: [sourceConfig] },
      },
      source: { assets: [sourceConfig], folders: [collectionFolder] },
      target: { assets: [targetConfig], folders: [targetCollectionFolder] },
      readDocument: async () => JSON.stringify({ template: "template.mdx" }),
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });

  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        page,
        bodyFragment: { ...fragment, assets: [sourceEntry] },
      },
      source: {
        assets: [sourceConfig, sourceEntry],
        folders: [collectionFolder],
      },
      target: {
        assets: [{ ...targetConfig, name: sourceConfig.name }, targetEntry],
        folders: [targetCollectionFolder],
      },
      readDocument: async () => "# Post",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });

  const documentAsset: Asset = {
    ...image,
    id: "source-doc",
    type: "file",
    format: "md",
    name: "guide_source.md",
    filename: "guide",
    meta: {},
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        page,
        bodyFragment: { ...fragment, assets: [documentAsset] },
      },
      source: { assets: [documentAsset, image], folders: [] },
      target: {
        assets: [
          {
            ...image,
            id: "target-other-hero",
            projectId: "destination",
            name: "different_storage.png",
          },
        ],
        folders: [],
      },
      readDocument: async () => "![Hero](./hero.png)",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });
});

test("a cross-storage copy points a literal Content Block source at the uploaded document", async () => {
  const sourceDocument: Asset = {
    ...image,
    id: "source-document",
    name: "article_storage.mdx",
    filename: "article",
    type: "file",
    format: "mdx",
    meta: {},
  };
  const source = {
    id: "block-source",
    instanceId: "block",
    name: contentBlockSourceProp,
    type: "expression" as const,
    value: JSON.stringify(sourceDocument.id),
  };
  const unrelated = { ...source, id: "image-source", instanceId: "image" };
  const plan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      page,
      bodyFragment: {
        ...fragment,
        children: [
          { type: "id", value: "block" },
          { type: "id", value: "image" },
        ],
        instances: [
          {
            type: "instance",
            id: "block",
            component: blockComponent,
            children: [],
          },
          { type: "instance", id: "image", component: "Image", children: [] },
        ],
        assets: [sourceDocument],
        props: [source, unrelated],
      },
    },
    sameStorage: false,
    source: { assets: [sourceDocument], folders: [] },
    readDocument: async () => "# Article",
    createAssetId: () => "planned-document",
  });
  const uploaded = { ...plan.assets[0].target, id: "uploaded-document" };
  const result = await executePageTransfer({
    plan,
    createFolder: async () => {
      throw new Error("Unexpected folder");
    },
    stageAssets: async () => new Map([[sourceDocument.id, uploaded]]),
    readTarget: async () => ({ assets: [uploaded], folders: [] }),
    commit: async ({ page, bodyFragment }) => ({
      pageId: page.id,
      props: bodyFragment.props,
    }),
  });
  expect(result.props).toEqual([
    { ...source, value: JSON.stringify(uploaded.id) },
    unrelated,
  ]);
  expect(previewPageTransfer(plan).bodyFragment.props).toEqual([
    { ...source, value: '"planned-document"' },
    unrelated,
  ]);
});

test("a rendered dynamic Content Block source is rejected before cross-storage staging", async () => {
  const document: Asset = {
    ...image,
    id: "rendered-document",
    type: "file",
    name: "rendered_storage.mdx",
    filename: "rendered",
    format: "mdx",
    meta: {},
  };
  const renderedFragment: WebstudioFragment = {
    ...fragment,
    children: [{ type: "id", value: "block" }],
    instances: [
      {
        type: "instance",
        id: "block",
        component: blockComponent,
        children: [],
      },
    ],
    assets: [document],
    props: [
      {
        id: "block-source",
        instanceId: "block",
        name: contentBlockSourceProp,
        type: "expression",
        value: "$ws$dataSource$documentId",
      },
    ],
  };
  const readDocument = vi.fn(async () => "# Rendered document");
  const input = {
    ...fixture,
    item: { ...item, page, bodyFragment: renderedFragment },
    source: { assets: [document], folders: [] },
    hasRenderedScope: true,
    readDocument,
  };

  await expect(
    planPageTransfer({ ...input, sameStorage: false })
  ).rejects.toMatchObject({
    code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
  });
  expect(readDocument).not.toHaveBeenCalled();

  await expect(
    planPageTransfer({ ...input, sameStorage: true })
  ).resolves.toBeDefined();

  await expect(
    planPageTransfer({
      ...input,
      sameStorage: true,
      target: {
        assets: [
          { ...document, id: "existing-document", projectId: "destination" },
        ],
        folders: [],
      },
    })
  ).rejects.toMatchObject({
    code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
  });
});

test("cross-storage page copies upload collection.json after its folder files", async () => {
  const config: Asset = {
    ...image,
    id: "source-config",
    folderId: "source-collection",
    type: "file",
    format: "json",
    name: "posts_storage.json",
    filename: "collection",
    meta: {},
  };
  const entry: Asset = {
    ...image,
    id: "source-entry",
    folderId: "source-collection",
    type: "file",
    format: "mdx",
    name: "first-post_storage.mdx",
    filename: "first-post",
    meta: {},
  };
  const plans = [config, entry].map((source) => ({
    source,
    target: { ...source, id: `target-${source.id}`, projectId: "destination" },
    reuse: false,
  }));
  const uploaded: string[] = [];

  await projectPageCopyAssets({
    plans,
    sameStorage: false,
    relink: async () => [],
    upload: async ({ source, target }) => {
      uploaded.push(source.id);
      return target;
    },
  });

  expect(formatAssetName(config)).toBe(collectionConfigFilename);
  expect(uploaded).toEqual([entry.id, config.id]);
});

test("a change to the destination asset catalog prevents page insertion", async () => {
  const plan = await planPageTransfer(fixture);
  const commit = vi.fn(async () => ({ pageId: "should-not-commit" }));
  await expect(
    executePageTransfer({
      plan,
      createFolder: async () => {
        throw new Error("Unexpected folder");
      },
      stageAssets: async (plans) =>
        new Map(plans.map(({ source, target }) => [source.id, target])),
      readTarget: async () => ({
        assets: [{ ...plan.assets[0].target, name: "changed.png" }],
        folders: [],
      }),
      commit,
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_STALE" });
  expect(commit).not.toHaveBeenCalled();
});

test("same-storage copying rejects an Asset ID collision that requires changing a JSON document", async () => {
  const document: Asset = {
    ...image,
    id: "document",
    name: "content_storage.json",
    filename: "content",
    type: "file",
    format: "json",
    meta: {},
  };
  const unrelated: Asset = {
    ...image,
    projectId: "destination",
    name: "other_storage.png",
    filename: "other",
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: { ...fragment, assets: [document] } },
      source: { assets: [image, document], folders: [] },
      target: { assets: [unrelated], folders: [] },
      readDocument: async () => JSON.stringify({ image: image.id }),
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });
});

test("a normalized folder collision cannot silently change the canonical path", async () => {
  const folder = {
    id: "source-folder",
    projectId: "source",
    name: "Images",
    createdAt: image.createdAt,
  };
  const nested = { ...image, folderId: folder.id };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: { ...fragment, assets: [nested] } },
      source: { assets: [nested], folders: [folder] },
      target: {
        assets: [],
        folders: [
          {
            ...folder,
            id: "target-folder",
            projectId: "destination",
            name: "images",
          },
        ],
      },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_ASSET_CONFLICT" });
});

test("cross-storage copies include and remap assets selected by a fixed Assets query", async () => {
  const folder = {
    id: "source-folder",
    projectId: "source",
    name: "Gallery",
    createdAt: image.createdAt,
  };
  const queriedAsset: Asset = {
    ...image,
    id: "query-image",
    folderId: folder.id,
    name: "gallery_storage.png",
    filename: "gallery",
  };
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "gallery-resource",
    name: "Gallery assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        all: [
          {
            field: ["id"],
            operator: "eq",
            value: JSON.stringify(queriedAsset.id),
          },
          {
            field: ["folderId"],
            operator: "eq",
            value: JSON.stringify(folder.id),
          },
          {
            field: ["name"],
            operator: "eq",
            value: JSON.stringify("gallery.png"),
          },
        ],
      },
    }),
  };
  const plan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      bodyFragment: { ...fragment, resources: [resource] },
    },
    sameStorage: false,
    source: { assets: [image, queriedAsset], folders: [folder] },
    target: {
      assets: [
        {
          ...image,
          id: "unrelated-target-image",
          projectId: "destination",
          folderId: "target-folder",
          name: "other_storage.png",
          filename: "other",
        },
      ],
      folders: [
        {
          ...folder,
          id: "target-folder",
          projectId: "destination",
        },
      ],
    },
  });

  expect(plan.assets.map(({ source }) => source.id)).toContain(queriedAsset.id);
  const preview = previewPageTransfer(plan);
  const query = parseStructuredAssetQueryResourceBody(
    preview.bodyFragment.resources[0].body
  );
  expect(query?.where).toEqual({
    field: ["id"],
    operator: "eq",
    value: JSON.stringify(
      plan.assets.find(({ source }) => source.id === queriedAsset.id)?.target.id
    ),
  });
});

test.each([
  { field: "folderId", stagedIds: new Map() },
  {
    field: "size",
    stagedIds: new Map([
      ["a-source", "z-target"],
      ["b-source", "a-target"],
    ]),
  },
] as const)(
  "cross-storage copies reject changed fixed-query order when sorted by $field",
  async ({ field }) => {
    const firstFolder = {
      id: "a-source-folder",
      projectId: "source",
      name: "First",
      createdAt: image.createdAt,
    };
    const secondFolder = {
      ...firstFolder,
      id: "b-source-folder",
      name: "Second",
    };
    const first: Asset = {
      ...image,
      id: "a-source",
      name: "first_storage.png",
      filename: "first",
      folderId: firstFolder.id,
    };
    const second: Asset = {
      ...image,
      id: "b-source",
      name: "second_storage.png",
      filename: "second",
      folderId: secondFolder.id,
    };
    const configuration =
      createDefaultStructuredAssetQueryResourceConfiguration();
    const resource = {
      id: "ordered-gallery-resource",
      name: "Ordered gallery assets",
      control: "system" as const,
      method: "post" as const,
      url: '"/$resources/assets"',
      headers: [],
      body: createStructuredAssetQueryResourceBody({
        ...configuration,
        where: {
          field: ["id"],
          operator: "in",
          value: JSON.stringify([first.id, second.id]),
        },
        sort: [{ field: [field], direction: "asc" }],
      }),
    };

    await expect(
      planPageTransfer({
        ...fixture,
        item: {
          ...item,
          page: {
            ...item.page,
            meta: { ...item.page.meta, socialImageAssetId: undefined },
          },
          bodyFragment: { ...fragment, resources: [resource] },
        },
        sameStorage: false,
        source: {
          assets: [first, second],
          folders: [firstFolder, secondFolder],
        },
        createAssetId: (() => {
          const ids = [
            "planned-first-folder",
            "planned-first-asset",
            "planned-second-folder",
            "planned-second-asset",
          ];
          return () => ids.shift()!;
        })(),
      })
    ).rejects.toMatchObject({
      code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
    });
  }
);

test("same-storage copies preserve fixed-query order by Markdown properties", async () => {
  const first: Asset = {
    ...image,
    id: "a-source",
    name: "first_storage.png",
    filename: "first",
    type: "file",
    format: "md",
    meta: {},
  };
  const second: Asset = {
    ...image,
    id: "b-source",
    name: "second_storage.png",
    filename: "second",
    type: "file",
    format: "md",
    meta: {},
  };
  const targetAssets = [
    { ...first, id: "z-target", projectId: "destination" },
    { ...second, id: "a-target", projectId: "destination" },
  ];
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "ordered-gallery-resource",
    name: "Ordered gallery assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        field: ["id"],
        operator: "in",
        value: JSON.stringify([first.id, second.id]),
      },
      sort: [{ field: ["properties", "title"], direction: "asc" }],
    }),
  };

  const plan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      page: {
        ...item.page,
        meta: { ...item.page.meta, socialImageAssetId: undefined },
      },
      bodyFragment: { ...fragment, resources: [resource] },
    },
    source: { assets: [first, second], folders: [] },
    target: { assets: targetAssets, folders: [] },
    readDocument: async (asset) =>
      asset.id === first.id
        ? "---\ntitle: Alpha\n---\n"
        : "---\ntitle: Beta\n---\n",
  });
  const commit = vi.fn(async (item: PageTransferData) => ({
    pageId: item.page.id,
  }));
  const result = await executePageTransfer({
    plan,
    createFolder: async () => {
      throw new Error("Unexpected folder");
    },
    stageAssets: async (plans) =>
      new Map(plans.map(({ source, target }) => [source.id, target])),
    readTarget: async () => ({ assets: targetAssets, folders: [] }),
    commit,
  });
  expect(result.pageId).toBe(item.page.id);
  expect(commit).toHaveBeenCalledOnce();
});

test("same-storage JSON property limits use the runtime query fallback", async () => {
  const first: Asset = {
    ...image,
    id: "a-source",
    name: "first_storage.json",
    filename: "first",
    type: "file",
    format: "json",
    meta: {},
  };
  const second: Asset = {
    ...first,
    id: "b-source",
    name: "second_storage.json",
    filename: "second",
  };
  const targetAssets = [
    { ...first, id: "z-target", projectId: "destination" },
    { ...second, id: "a-target", projectId: "destination" },
  ];
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "ordered-json-resource",
    name: "Ordered JSON assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        field: ["id"],
        operator: "in",
        value: JSON.stringify([first.id, second.id]),
      },
      sort: [{ field: ["properties", "title"], direction: "asc" }],
    }),
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        page: {
          ...item.page,
          meta: { ...item.page.meta, socialImageAssetId: undefined },
        },
        bodyFragment: { ...fragment, resources: [resource] },
      },
      source: { assets: [first, second], folders: [] },
      target: { assets: targetAssets, folders: [] },
      readDocument: async () =>
        JSON.stringify(
          Object.fromEntries(
            Array.from({ length: 257 }, (_, index) => [`field${index}`, index])
          )
        ),
    })
  ).rejects.toMatchObject({
    code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
  });
});

test("cross-storage copies reject Assets queries with empty nested filters", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "dynamic-gallery-resource",
    name: "Dynamic gallery assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        any: [
          {
            all: [],
          },
          {
            field: ["id"],
            operator: "eq",
            value: JSON.stringify(image.id),
          },
        ],
      },
    }),
  };

  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        bodyFragment: { ...fragment, resources: [resource] },
      },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });
});

test("cross-storage copies reject dynamic Assets query filters", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "dynamic-gallery-resource",
    name: "Dynamic gallery assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        any: [
          {
            field: ["id"],
            operator: "eq",
            value: JSON.stringify(image.id),
          },
          {
            field: ["name"],
            operator: "eq",
            value: "$ws$dataSource$assetName",
          },
        ],
      },
    }),
  };

  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        bodyFragment: { ...fragment, resources: [resource] },
      },
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });
});

test.each(["first", "last"] as const)(
  "cross-storage copies reject ambiguous %s Assets queries",
  async (result) => {
    const folder = {
      id: "source-folder",
      projectId: "source",
      name: "Gallery",
      createdAt: image.createdAt,
    };
    const configuration =
      createDefaultStructuredAssetQueryResourceConfiguration();
    const resource = {
      id: "ambiguous-resource",
      name: "Ambiguous assets",
      control: "system" as const,
      method: "post" as const,
      url: '"/$resources/assets"',
      headers: [],
      body: createStructuredAssetQueryResourceBody({
        ...configuration,
        result,
        where: {
          field: ["folderId"],
          operator: "eq",
          value: JSON.stringify(folder.id),
        },
      }),
    };
    const assets = [
      {
        ...image,
        id: "first-image",
        name: "first_storage.png",
        filename: "first",
        folderId: folder.id,
      },
      {
        ...image,
        id: "second-image",
        name: "second_storage.png",
        filename: "second",
        folderId: folder.id,
      },
    ];

    await expect(
      planPageTransfer({
        ...fixture,
        item: {
          ...item,
          bodyFragment: { ...fragment, resources: [resource] },
        },
        source: { assets, folders: [folder] },
      })
    ).rejects.toMatchObject({
      code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
    });
  }
);

test("copied queries replace their filters instead of exceeding the filter limit", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "full-filter-resource",
    name: "Filtered assets",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        all: Array.from({ length: 32 }, () => ({
          field: ["id"],
          operator: "eq",
          value: JSON.stringify(image.id),
        })),
      },
    }),
  };
  const plan = await planPageTransfer({
    ...fixture,
    item: {
      ...item,
      bodyFragment: { ...fragment, resources: [resource] },
    },
  });
  const query = parseStructuredAssetQueryResourceBody(
    previewPageTransfer(plan).bodyFragment.resources[0].body
  );

  expect(query?.where).toEqual({
    field: ["id"],
    operator: "eq",
    value: JSON.stringify(plan.assets[0].target.id),
  });
});

test("dynamic Content Blocks only transfer direct asset ID paths from fixed queries", async () => {
  const document: Asset = {
    ...image,
    id: "queryDocument",
    type: "file",
    name: "document_storage.md",
    filename: "document",
    format: "md",
    meta: {},
  };
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const resource = {
    id: "documents-resource",
    name: "Documents",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      result: "one",
      where: {
        all: [
          {
            field: ["id"],
            operator: "eq",
            value: JSON.stringify(document.id),
          },
        ],
      },
    }),
  };
  const blockFragment = (source: string): WebstudioFragment => ({
    ...fragment,
    children: [{ type: "id", value: "block" }],
    instances: [
      { type: "instance", id: "block", component: "ws:block", children: [] },
    ],
    props: [
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "expression",
        value: source,
      },
      {
        id: "query-meta-use",
        instanceId: "block",
        name: "title",
        type: "expression",
        value: "$ws$dataSource$queryData.meta.totalCount > 0",
      },
      {
        id: "query-condition-only-use",
        instanceId: "block",
        name: "title",
        type: "expression",
        value: "($ws$dataSource$queryData.data ? labels : defaults)[language]",
      },
    ],
    dataSources: [
      {
        id: "queryData",
        type: "resource",
        name: "Documents",
        resourceId: resource.id,
        scopeInstanceId: "block",
      },
    ],
    resources: [resource],
  });
  const plan = (source: string, hasRenderedScope = false) =>
    planPageTransfer({
      ...fixture,
      hasRenderedScope,
      item: {
        ...item,
        bodyFragment: blockFragment(source),
      },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    });
  const collectionResource = {
    ...resource,
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      output: { mode: "all", includeMetadata: true },
      where: {
        field: ["id"],
        operator: "eq",
        value: JSON.stringify(document.id),
      },
    }),
  };
  const collectionFragment: WebstudioFragment = {
    ...fragment,
    children: [{ type: "id", value: "collection" }],
    instances: [
      {
        type: "instance",
        id: "collection",
        component: "ws:collection",
        children: [{ type: "id", value: "block" }],
      },
      {
        type: "instance",
        id: "block",
        component: "ws:block",
        children: [],
      },
    ],
    props: [
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "expression",
        value: "$ws$dataSource$item.id",
      },
      {
        id: "collection-data",
        instanceId: "collection",
        name: "data",
        type: "expression",
        value: "$ws$dataSource$queryData.data",
      },
      {
        id: "collection-item",
        instanceId: "collection",
        name: "item",
        type: "parameter",
        value: "item",
      },
    ],
    dataSources: [
      {
        id: "queryData",
        type: "resource",
        name: "Documents",
        resourceId: resource.id,
        scopeInstanceId: "collection",
      },
      {
        id: "item",
        type: "parameter",
        name: "collectionItem",
        scopeInstanceId: "collection",
      },
    ],
    resources: [collectionResource],
  };

  await expect(
    plan('$ws$dataSource$queryData ? "uncopied-a" : "uncopied-b"')
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });
  await expect(
    plan("$ws$dataSource$queryData.data.description")
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const directPlan = await plan("$ws$dataSource$queryData.data.id");
  expect(directPlan.assets.map(({ source }) => source.id)).toContain(
    document.id
  );
  await expect(
    plan("$ws$dataSource$queryData.data.id", true)
  ).resolves.toBeDefined();

  const collectionPlan = await planPageTransfer({
    ...fixture,
    item: { ...item, bodyFragment: collectionFragment },
    sameStorage: false,
    source: { assets: [image, document], folders: [] },
    readDocument: async () => "A copied document.",
  });
  expect(collectionPlan.assets.map(({ source }) => source.id)).toContain(
    document.id
  );

  const itemKeyCollectionFragment: WebstudioFragment = {
    ...collectionFragment,
    props: [
      ...collectionFragment.props.filter(
        (prop) => prop.id !== "collection-item"
      ),
      {
        id: "collection-item-key",
        instanceId: "collection",
        name: "itemKey",
        type: "parameter",
        value: "itemKey",
      },
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "expression",
        value: "$ws$dataSource$itemKey",
      },
    ],
    dataSources: [
      ...collectionFragment.dataSources
        .filter((dataSource) => dataSource.id !== "item")
        .map((dataSource) =>
          dataSource.id === "queryData"
            ? { ...dataSource, scopeInstanceId: "page-body" }
            : dataSource
        ),
      {
        id: "itemKey",
        type: "parameter",
        name: "collectionItemKey",
        scopeInstanceId: "collection",
      },
    ],
    resources: [
      {
        ...collectionResource,
        body: createStructuredAssetQueryResourceBody({
          ...configuration,
          where: {
            field: ["id"],
            operator: "eq",
            value: JSON.stringify(document.id),
          },
        }),
      },
    ],
  };
  const itemKeyPlan = await planPageTransfer({
    ...fixture,
    item: { ...item, bodyFragment: itemKeyCollectionFragment },
    sameStorage: false,
    source: { assets: [image, document], folders: [] },
    readDocument: async () => "A copied document.",
  });
  expect(itemKeyPlan.assets.map(({ source }) => source.id)).toContain(
    document.id
  );

  const fallbackCollectionFragment = {
    ...itemKeyCollectionFragment,
    props: [
      ...itemKeyCollectionFragment.props.filter(
        (prop) => prop.id !== "collection-data" && prop.id !== "block-source"
      ),
      {
        id: "collection-data",
        instanceId: "collection",
        name: "data",
        type: "expression" as const,
        value: "($ws$dataSource$queryData ?? fallback).data",
      },
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "expression" as const,
        value: '"static-source"',
      },
    ],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: fallbackCollectionFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).resolves.toBeDefined();

  const itemKeyComparisonFragment = {
    ...fallbackCollectionFragment,
    props: [
      ...fallbackCollectionFragment.props,
      {
        id: "compare-item-key",
        instanceId: "collection",
        name: "data-active",
        type: "expression" as const,
        value: `$ws$dataSource$itemKey === "${document.id}"`,
      },
    ],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: itemKeyComparisonFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const computedCollectionFragment = {
    ...fallbackCollectionFragment,
    props: [
      ...fallbackCollectionFragment.props.filter(
        (prop) => prop.id !== "collection-data"
      ),
      {
        id: "collection-data",
        instanceId: "collection",
        name: "data",
        type: "expression" as const,
        value: "$ws$dataSource$queryData[field]",
      },
      {
        id: "compare-computed-item-key",
        instanceId: "collection",
        name: "data-active",
        type: "expression" as const,
        value: `$ws$dataSource$itemKey === "${document.id}"`,
      },
    ],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: computedCollectionFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const noIdResource = {
    ...collectionResource,
    id: "no-id-resource",
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      output: { mode: "fields", includeMetadata: false, fields: [["url"]] },
      result: "many",
      where: {
        field: ["id"],
        operator: "eq",
        value: JSON.stringify(image.id),
      },
    }),
  };
  const mixedProjectionFragment: WebstudioFragment = {
    ...itemKeyCollectionFragment,
    props: [
      ...itemKeyCollectionFragment.props.filter(
        (prop) =>
          prop.id !== "collection-data" &&
          prop.id !== "collection-item-key" &&
          prop.id !== "block-source"
      ),
      {
        id: "collection-data",
        instanceId: "collection",
        name: "data",
        type: "expression",
        value:
          "condition ? $ws$dataSource$queryData.data : $ws$dataSource$otherQuery.data",
      },
      {
        id: "collection-item",
        instanceId: "collection",
        name: "item",
        type: "parameter",
        value: "item",
      },
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "expression",
        value: '"static-source"',
      },
      {
        id: "compare-mixed-query-id",
        instanceId: "collection",
        name: "data-active",
        type: "expression",
        value: `$ws$dataSource$item.id === "${document.id}"`,
      },
    ],
    dataSources: [
      ...itemKeyCollectionFragment.dataSources.filter(
        (dataSource) => dataSource.id !== "itemKey"
      ),
      {
        id: "item",
        type: "parameter",
        name: "collectionItem",
        scopeInstanceId: "collection",
      },
      {
        id: "otherQuery",
        type: "resource",
        name: "Other documents",
        resourceId: noIdResource.id,
        scopeInstanceId: "page-body",
      },
    ],
    resources: [collectionResource, noIdResource],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: mixedProjectionFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const saveItemKeyFragment = {
    ...itemKeyCollectionFragment,
    props: [
      ...itemKeyCollectionFragment.props,
      {
        id: "save-item-key",
        instanceId: "block",
        name: "onClick",
        type: "action" as const,
        value: [
          {
            type: "execute" as const,
            args: [],
            code: "selected = $ws$dataSource$itemKey;",
          },
        ],
      },
    ],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: saveItemKeyFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).resolves.toBeDefined();

  const itemKeyMembershipFragment = {
    ...itemKeyCollectionFragment,
    props: [
      ...itemKeyCollectionFragment.props,
      {
        id: "item-key-membership",
        instanceId: "collection",
        name: "data-active",
        type: "expression" as const,
        value: `[
          "${document.id}",
          "${image.id}",
        ].includes($ws$dataSource$itemKey)`,
      },
    ],
  };
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: itemKeyMembershipFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const singleIdComparisonFragment = blockFragment(
    "$ws$dataSource$queryData.data.id"
  );
  singleIdComparisonFragment.props.push({
    id: "compare-single-id",
    instanceId: "block",
    name: "title",
    type: "expression",
    value: `$ws$dataSource$queryData.data.id === "${document.id}"`,
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: singleIdComparisonFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const staticBlockWithManyQuery = () => {
    const result = blockFragment("$ws$dataSource$queryData.data.id");
    result.props = [
      ...result.props.filter((prop) => prop.id !== "block-source"),
      {
        id: "block-source",
        instanceId: "block",
        name: "src",
        type: "string",
        value: document.id,
      },
    ];
    result.resources = [collectionResource];
    return result;
  };
  const unsafeConsumerFragment = staticBlockWithManyQuery();
  unsafeConsumerFragment.props.push({
    id: "stale-map-lookup",
    instanceId: "block",
    name: "title",
    type: "expression",
    value: '$ws$dataSource$queryData.data["queryDocument"].name',
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: unsafeConsumerFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const dotLookupFragment = staticBlockWithManyQuery();
  dotLookupFragment.props.push({
    id: "stale-dot-lookup",
    instanceId: "block",
    name: "title",
    type: "expression",
    value: "$ws$dataSource$queryData.data.queryDocument.name",
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: dotLookupFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const dynamicFieldLookupFragment = staticBlockWithManyQuery();
  dynamicFieldLookupFragment.instances[0].children = [
    {
      type: "expression",
      value: '$ws$dataSource$queryData[field]["queryDocument"].url',
    },
  ];
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: dynamicFieldLookupFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const staleTextFragment = staticBlockWithManyQuery();
  staleTextFragment.instances[0].children = [
    {
      type: "expression",
      value: "$ws$dataSource$queryData.data.queryDocument.name",
    },
  ];
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: staleTextFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const requestBodyFragment = staticBlockWithManyQuery();
  requestBodyFragment.resources.push({
    id: "request-resource",
    name: "Request",
    control: "system",
    method: "post",
    url: '"https://example.com"',
    headers: [],
    body: '{ photo: $ws$dataSource$queryData.data["queryDocument"].url, count: 1 }',
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: requestBodyFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const actionFragment = staticBlockWithManyQuery();
  actionFragment.props.push({
    id: "stale-action-lookup",
    instanceId: "block",
    name: "onClick",
    type: "action",
    value: [
      {
        type: "execute",
        args: [],
        code: 'selected = $ws$dataSource$queryData.data; selected["queryDocument"].url',
      },
    ],
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: actionFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  for (const code of [
    "state = { photos: $ws$dataSource$queryData.data };",
    "selected = $ws$dataSource$queryData;",
  ]) {
    const wrappedMapFragment = staticBlockWithManyQuery();
    wrappedMapFragment.props.push({
      id: "wrapped-map-action",
      instanceId: "block",
      name: "onClick",
      type: "action",
      value: [{ type: "execute", args: [], code }],
    });
    await expect(
      planPageTransfer({
        ...fixture,
        item: { ...item, bodyFragment: wrappedMapFragment },
        sameStorage: false,
        source: { assets: [image, document], folders: [] },
        readDocument: async () => "A copied document.",
      })
    ).rejects.toMatchObject({
      code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED",
    });
  }

  const fallbackFragment = staticBlockWithManyQuery();
  fallbackFragment.instances[0].children = [
    {
      type: "expression",
      value: '($ws$dataSource$queryData.data ?? {})["queryDocument"].url',
    },
  ];
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: fallbackFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const unrelatedFallbackKeyFragment = staticBlockWithManyQuery();
  unrelatedFallbackKeyFragment.instances[0].children = [
    {
      type: "expression",
      value: `($ws$dataSource$queryData ?? {}).data["${image.id}"].url`,
    },
  ];
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: unrelatedFallbackKeyFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).resolves.toBeDefined();

  const resourceFallbackFragment = staticBlockWithManyQuery();
  resourceFallbackFragment.instances[0].children = [
    {
      type: "expression",
      value: '($ws$dataSource$queryData ?? {}).data["queryDocument"].url',
    },
  ];
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: resourceFallbackFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const assignedResourceFallbackFragment = staticBlockWithManyQuery();
  assignedResourceFallbackFragment.props.push({
    id: "assigned-resource-fallback",
    instanceId: "block",
    name: "onClick",
    type: "action",
    value: [
      {
        type: "execute",
        args: [],
        code: 'selected = ($ws$dataSource$queryData ?? {}).data; selected["queryDocument"].url',
      },
    ],
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: assignedResourceFallbackFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });

  const scalarResourceActionFragment = staticBlockWithManyQuery();
  scalarResourceActionFragment.props.push({
    id: "scalar-resource-action",
    instanceId: "block",
    name: "onClick",
    type: "action",
    value: [
      {
        type: "execute",
        args: [],
        code: "isLoaded = !!$ws$dataSource$queryData.data;",
      },
    ],
  });
  await expect(
    planPageTransfer({
      ...fixture,
      item: { ...item, bodyFragment: scalarResourceActionFragment },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).resolves.toBeDefined();

  await expect(
    planPageTransfer({
      ...fixture,
      item: {
        ...item,
        page: {
          ...item.page,
          meta: {
            ...item.page.meta,
            description: '$ws$dataSource$queryData.data["queryDocument"].name',
          },
        },
        bodyFragment: staticBlockWithManyQuery(),
      },
      sameStorage: false,
      source: { assets: [image, document], folders: [] },
      readDocument: async () => "A copied document.",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });
});

test("supports sameProject dynamic Content Block with hasRenderedScope: false, markdown-body-ref filtering, and variable asset ID remapping", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const markdownDoc = {
    id: "doc-md",
    projectId: fixture.targetProjectId,
    name: "post.md",
    filename: "post",
    type: "file" as const,
    format: "md",
    size: 20,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: {},
  };
  const siblingPng = {
    id: "sibling-png",
    projectId: fixture.targetProjectId,
    name: "hero.png",
    filename: "hero",
    type: "image" as const,
    format: "png",
    size: 20,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 10, height: 10 },
  };
  const markdownBodyRefQuery = createStructuredAssetQueryResourceBody({
    ...configuration,
    content: { mode: "markdown-body-ref" },
    where: {
      field: ["id"],
      operator: "in",
      value: JSON.stringify(["doc-md", "sibling-png"]),
    },
  });
  const deps = getStaticAssetResourceDependencies(
    [
      {
        ...item.bodyFragment,
        resources: [
          {
            id: "md-query",
            name: "MD Query",
            control: "system",
            method: "post",
            url: '"/$resources/assets"',
            headers: [],
            body: markdownBodyRefQuery,
          },
        ],
      },
    ],
    [markdownDoc, siblingPng]
  );
  expect(deps.get("md-query")?.assets.map(({ id }) => id)).toEqual(["doc-md"]);

  const dynamicSameProjectPlan = await planPageTransfer({
    ...fixture,
    sameProject: true,
    hasRenderedScope: false,
    item: {
      ...item,
      page: { ...page, meta: { ...page.meta, socialImageAssetId: undefined } },
      bodyFragment: {
        ...item.bodyFragment,
        assets: [],
        instances: [
          {
            type: "instance",
            id: page.rootInstanceId,
            component: "ws:element",
            tag: "body",
            children: [{ type: "id", value: "block-1" }],
          },
          {
            type: "instance",
            id: "block-1",
            component: blockComponent,
            children: [],
          },
        ],
        props: [
          {
            id: "block-source",
            instanceId: "block-1",
            name: "source",
            type: "expression",
            value: "$ws$dataSource$dynamicVar",
          },
        ],
        dataSources: [
          {
            id: "dynamicVar",
            type: "variable",
            name: "dynamicVar",
            value: { type: "string", value: "doc-md" },
          },
        ],
      },
    },
    source: { assets: [markdownDoc], folders: [] },
    target: { assets: [markdownDoc], folders: [] },
    readDocument: async () => "# Post",
  });
  expect(dynamicSameProjectPlan).toBeDefined();

  const remapped = await planPageTransfer({
    ...fixture,
    sameStorage: false,
    item: {
      ...item,
      page: { ...page, meta: { ...page.meta, socialImageAssetId: undefined } },
      bodyFragment: {
        ...item.bodyFragment,
        assets: [siblingPng],
        dataSources: [
          {
            id: "assetVar",
            type: "variable",
            name: "assetVar",
            value: { type: "string", value: siblingPng.id },
          },
        ],
      },
    },
    source: { assets: [siblingPng], folders: [] },
    target: { assets: [], folders: [] },
    readDocument: async () => "",
    createAssetId: () => "remapped-png-id",
  });
  const remappedItem = previewPageTransfer(remapped);
  expect(remappedItem.type).toBe("page");
  if (remappedItem.type === "page") {
    expect(remappedItem.bodyFragment.dataSources[0]).toMatchObject({
      id: "assetVar",
      value: { type: "string", value: "remapped-png-id" },
    });
  }

  // :root-scoped Assets query with encoded spaces/hyphens rejects direct asset-ID lookup
  // and keeps fragment ownership isolated per page.
  const rootQueryResource = {
    id: "root-query-res",
    name: "Root Query",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      output: { mode: "all", includeMetadata: true },
      where: {
        field: ["id"],
        operator: "in",
        value: JSON.stringify([siblingPng.id]),
      },
    }),
  };
  await expect(
    planPageTransfer({
      ...fixture,
      sameStorage: false,
      item: {
        ...item,
        page: {
          ...page,
          meta: { ...page.meta, socialImageAssetId: undefined },
        },
        rootFragment: {
          ...item.rootFragment,
          dataSources: [
            {
              id: "rootQueryDs",
              type: "resource",
              name: "Blog Posts-1",
              resourceId: rootQueryResource.id,
            },
          ],
          resources: [rootQueryResource],
        },
        bodyFragment: {
          ...item.bodyFragment,
          assets: [siblingPng],
          instances: [
            {
              type: "instance",
              id: page.rootInstanceId,
              component: "ws:element",
              tag: "body",
              children: [
                {
                  type: "expression",
                  value: `Blog$32$Posts$45$1.data["${siblingPng.id}"]`,
                },
              ],
            },
          ],
        },
      },
      source: { assets: [siblingPng], folders: [] },
      target: { assets: [], folders: [] },
      readDocument: async () => "",
      createAssetId: () => "remapped-png-id",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" });
});

test("createDataSourceResolver resolves encoded :root Assets query names even when bodyFragment has a same-named local variable", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const siblingPng: Asset = {
    id: "root-query-png",
    projectId: "source",
    name: "hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: 120,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 100, height: 100 },
  };
  const rootQueryResource = {
    id: "root-query-res",
    name: "Blog Posts-1",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        field: ["id"],
        operator: "in",
        value: JSON.stringify([siblingPng.id]),
      },
    }),
  };

  const plan = await planPageTransfer({
    ...fixture,
    sameStorage: false,
    item: {
      ...item,
      page: { ...page, meta: { ...page.meta, socialImageAssetId: undefined } },
      rootFragment: {
        ...item.rootFragment,
        dataSources: [
          {
            id: "rootQueryDs",
            type: "resource",
            name: "Blog Posts-1",
            resourceId: rootQueryResource.id,
          },
        ],
        resources: [rootQueryResource],
      },
      bodyFragment: {
        ...item.bodyFragment,
        assets: [siblingPng],
        dataSources: [
          {
            id: "shadowVar",
            type: "variable",
            name: "Blog Posts-1",
            value: { type: "string", value: "local-only" },
          },
        ],
        instances: [
          {
            type: "instance",
            id: page.rootInstanceId,
            component: "ws:element",
            tag: "body",
            children: [{ type: "id", value: "block-1" }],
          },
          {
            type: "instance",
            id: "block-1",
            component: "@webstudio-is/sdk-components-react:content-block",
            children: [],
          },
        ],
        props: [
          {
            id: "prop-source",
            instanceId: "block-1",
            name: "source",
            type: "expression",
            value: "Blog$32$Posts$45$1.data[0].id",
          },
        ],
      },
    },
    source: { assets: [siblingPng], folders: [] },
    target: { assets: [], folders: [] },
    readDocument: async () => "",
    createAssetId: () => "remapped-png-id",
  });
  expect(plan.assets.map((asset) => asset.target.id)).toEqual([
    "remapped-png-id",
  ]);
});

test("executePageTransfer checks target revision before interpreting post-stage query order mismatch", async () => {
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  const first: Asset = {
    id: "first-post",
    projectId: "source",
    name: "a.md",
    filename: "a",
    type: "file",
    format: "md",
    size: 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: {},
  };
  const second: Asset = {
    ...first,
    id: "second-post",
    name: "b.md",
    filename: "b",
  };
  const resource = {
    id: "query-res",
    name: "Posts",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      ...configuration,
      where: {
        field: ["id"],
        operator: "in",
        value: JSON.stringify([first.id, second.id]),
      },
      sort: [{ field: ["id"], direction: "asc" }],
    }),
  };
  const ids = ["a-planned-first", "b-planned-second"];
  const plan = await planPageTransfer({
    ...fixture,
    sameStorage: false,
    item: {
      ...item,
      page: { ...page, meta: { ...page.meta, socialImageAssetId: undefined } },
      bodyFragment: {
        ...item.bodyFragment,
        assets: [first, second],
        resources: [resource],
      },
    },
    source: { assets: [first, second], folders: [] },
    target: { assets: [], folders: [] },
    readDocument: async () => "# post",
    createAssetId: () => ids.shift()!,
  });

  // Note: if concurrent collaborator modified target catalog, readTarget fails with PAGE_COPY_STALE before order mismatch.
  await expect(
    executePageTransfer({
      plan,
      createFolder: async (folder) => folder,
      stageAssets: async (plans) =>
        new Map(
          plans.map(({ source, target }) => [
            source.id,
            {
              ...target,
              id: source.id === first.id ? "z-staged-first" : "a-staged-second",
            },
          ])
        ),
      readTarget: async () => ({ assets: [], folders: [] }),
      commit: vi.fn(),
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_STALE" });
});

test("getRelativeTransferPath preserves asset filename when it matches an ancestor folder segment", async () => {
  const { getRelativeTransferPath } = await import("./transfer");
  expect(getRelativeTransferPath("docs/guide/page.md", "docs/guide")).toBe(
    "../guide"
  );
  expect(getRelativeTransferPath("docs/guide/sub/page.md", "docs/guide")).toBe(
    "../../guide"
  );
  expect(getRelativeTransferPath("docs/a.md", "docs/b.png")).toBe("b.png");
});

test("planPageTransfer wraps raw JSON/Markdown parser errors in PAGE_COPY_DOCUMENT_UNSUPPORTED", async () => {
  const brokenJson: Asset = {
    id: "broken-json",
    projectId: "source",
    name: "data.json",
    filename: "data",
    type: "file",
    format: "json",
    size: 10,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: {},
  };
  await expect(
    planPageTransfer({
      ...fixture,
      sameStorage: false,
      item: {
        ...item,
        page: {
          ...page,
          meta: { ...page.meta, socialImageAssetId: undefined },
        },
        bodyFragment: {
          ...item.bodyFragment,
          assets: [brokenJson],
        },
      },
      source: { assets: [brokenJson], folders: [] },
      target: { assets: [], folders: [] },
      readDocument: async () => "{not valid json",
      createAssetId: () => "dest-json",
    })
  ).rejects.toMatchObject({ code: "PAGE_COPY_DOCUMENT_UNSUPPORTED" });
});
