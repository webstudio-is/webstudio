import { expect, test, vi } from "vitest";
import { collectionConfigFilename } from "@webstudio-is/content-engine";
import {
  getFileNameParts,
  type Asset,
  type AssetFolder,
} from "@webstudio-is/sdk";
import { AssetUploadCountLimitError } from "@webstudio-is/asset-uploader/server";
import type { loadDevBuildByProjectId } from "@webstudio-is/project-build/server";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import env from "~/env/env.server";
import {
  getGrantedAssetRevisions,
  isPageCopyGrantExpired,
  readPageCopyGrant,
  signPageCopyGrant,
} from "./page-copy-grant.server";
import type { loadRawBuildById } from "@webstudio-is/project-build/server";
import { createDefaultPages } from "@webstudio-is/project-build";
import { buildPatchTransaction } from "@webstudio-is/protocol/schema";
import {
  getPageCopyAssetCatalogRevision,
  createPageTransferItem,
} from "@webstudio-is/project-build/transfer";
import { createPageCopyData } from "@webstudio-is/project-build/runtime";
import { createBuilderStateFromCompactBuild } from "@webstudio-is/project-build/state";
import type { WebstudioData } from "@webstudio-is/sdk";
import { publicApiContractVersion } from "@webstudio-is/protocol";
import {
  createPageCopyDestinationAction,
  createPageCopyDestinationLoader,
} from "./page-copy-destination-route.server";

const timestamp = "2026-11-17T00:00:00.000Z";
const sourceFolder: AssetFolder = {
  id: "source-folder",
  projectId: "source",
  name: "Images",
  createdAt: timestamp,
};
const destinationFolder: AssetFolder = {
  ...sourceFolder,
  id: "destination-folder",
  projectId: "destination",
};
const asset: Asset = {
  id: "source-asset",
  projectId: "source",
  folderId: sourceFolder.id,
  type: "file",
  format: "json",
  name: "document_storage.json",
  filename: "document",
  size: 1,
  createdAt: timestamp,
  description: null,
  meta: {},
};

const fixture = ({
  sourceAsset = asset,
  targetAssets = [],
  blockCapacity = false,
}: {
  sourceAsset?: Asset;
  targetAssets?: Asset[];
  blockCapacity?: boolean;
} = {}) => {
  const events: string[] = [];
  let fileIsDeleted = true;
  const insert = vi.fn(async () => {
    events.push("asset-insert");
    return { error: null };
  });
  const restoreFiles = vi.fn(async () => {
    events.push("file-restore");
    return { data: [{ name: sourceAsset.name }], error: null };
  });
  const context = {
    postgrest: {
      client: {
        from: (table: string) =>
          table === "File"
            ? {
                update: (values: { isDeleted: boolean }) => {
                  fileIsDeleted = values.isDeleted;
                  return {
                    in: () => ({
                      eq: () => ({ select: restoreFiles }),
                    }),
                  };
                },
              }
            : { insert },
      },
    },
  } as unknown as AppContext;
  const pages = createDefaultPages({
    homePageId: "home",
    rootInstanceId: "body",
  });
  const compactBuild = {
    id: "destination-build",
    projectId: "destination",
    version: 8,
    createdAt: timestamp,
    updatedAt: timestamp,
    deployment: undefined,
    marketplaceProduct: undefined,
    pages,
    instances: [
      { id: "body", type: "instance", component: "Body", children: [] },
    ],
    assets: [],
    breakpoints: [],
    props: [],
    styleSources: [],
    styleSourceSelections: [],
    styles: [],
    dataSources: [],
    resources: [],
    projectSettings: { meta: {}, compiler: {} },
  } as Awaited<ReturnType<typeof loadDevBuildByProjectId>>;
  const rawBuild = {
    id: "destination-build",
    projectId: "destination",
    version: 8,
    deployment: null,
  } as Awaited<ReturnType<typeof loadRawBuildById>>;
  const patchBuild = vi.fn(async () => ({
    status: "ok" as const,
    version: 9,
    build: rawBuild,
  }));
  const action = createPageCopyDestinationAction({
    authorize: async () => ({ projectId: "destination", context }),
    checkCsrf: async () => undefined,
    loadBuild: async () => compactBuild,
    loadRawBuild: async () => rawBuild,
    patchBuild,
    loadAssets: async (projectId) =>
      projectId === "source"
        ? { assets: [sourceAsset], assetFolders: [sourceFolder] }
        : { assets: targetAssets, assetFolders: [destinationFolder] },
    loadFolders: async () => [destinationFolder],
    readGrant: async (grant) =>
      grant !== "source-grant"
        ? readPageCopyGrant(grant)
        : {
            projectId: "source",
            pageId: "page",
            buildId: "source-build",
            version: 4,
            assetIds: [sourceAsset.id],
            assetRevisions: getGrantedAssetRevisions(
              [sourceAsset],
              [sourceFolder]
            ),
            purpose: "webstudio.page-copy.read.v2",
            exp: 2_000_000_000,
          },
    isGrantExpired: isPageCopyGrantExpired,
    isCurrentGrant: async () => true,
    assertCapacity: async () => {
      if (blockCapacity) {
        throw new AssetUploadCountLimitError(1);
      }
    },
    createAssetStore: () => ({
      async readFile() {
        return {
          data: (async function* () {
            yield new TextEncoder().encode("{");
          })(),
        };
      },
      async uploadFile() {
        throw new Error("Same-storage alias uploaded bytes");
      },
    }),
  });
  const transfer = (
    folderId = destinationFolder.id,
    expectedVersion = 8,
    grant = "source-grant"
  ) =>
    action({
      params: {},
      context: {},
      request: new Request(
        "https://destination.example/rest/page-copy/destination?projectId=destination",
        {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            kind: "relink",
            grant,
            expectedVersion,
            assets: [
              {
                sourceId: sourceAsset.id,
                expectedName: sourceAsset.name,
                targetId: "target-asset",
                folderId,
              },
            ],
          }),
        }
      ),
    });
  return {
    insert,
    restoreFiles,
    events,
    isFileDeleted: () => fileIsDeleted,
    transfer,
    action,
    compactBuild,
    patchBuild,
  };
};

test("links the existing File only into a destination-owned folder", async () => {
  const { insert, restoreFiles, events, isFileDeleted, transfer } = fixture();
  expect((await transfer(sourceFolder.id)).status).toBe(409);
  expect(insert).not.toHaveBeenCalled();
  expect(restoreFiles).not.toHaveBeenCalled();
  expect((await transfer(undefined, 7)).status).toBe(409);
  expect(insert).not.toHaveBeenCalled();
  expect(restoreFiles).not.toHaveBeenCalled();
  const result = await transfer();
  expect(result.status).toBe(200);
  expect(insert).toHaveBeenCalledWith([
    expect.objectContaining({
      name: asset.name,
      projectId: "destination",
      folderId: destinationFolder.id,
    }),
  ]);
  expect(restoreFiles).toHaveBeenCalledOnce();
  expect(events).toEqual(["asset-insert", "file-restore"]);
  expect(isFileDeleted()).toBe(false);
});

test("reports relink grant expiry before inserting aliases and keeps unrelated failures generic", async () => {
  const { insert, transfer } = fixture();
  const oldSecret = env.AUTH_SECRET;
  env.AUTH_SECRET = "page-copy-test-secret";
  const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
  try {
    const source = {
      projectId: "source",
      pageId: "page",
      buildId: "source-build",
      version: 4,
    };
    const [scoped, unscoped] = await Promise.all([
      signPageCopyGrant({
        ...source,
        assetRevisions: getGrantedAssetRevisions([asset], [sourceFolder]),
      }),
      signPageCopyGrant({ ...source, assetRevisions: {} }),
    ]);
    expect(scoped).toBeDefined();
    expect(unscoped).toBeDefined();
    now.mockReturnValue(1_800_000_301_000);
    const expired = await transfer(undefined, undefined, scoped);
    expect(expired.status).toBe(403);
    expect(await expired.json()).toEqual({ code: "PAGE_COPY_GRANT_EXPIRED" });

    for (const grant of [unscoped, "invalid-grant"]) {
      const denied = await transfer(undefined, undefined, grant);
      expect(denied.status).toBe(403);
      expect(await denied.text()).toBe("");
    }
    expect(insert).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
    env.AUTH_SECRET = oldSecret;
  }
});

test("rejects a same-storage alias when the destination has exhausted its capacity", async () => {
  const { insert, transfer } = fixture({ blockCapacity: true });
  expect((await transfer()).ok).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});

test("rejects an invalid collection manifest before inserting its aliases", async () => {
  const { insert, transfer } = fixture({
    sourceAsset: {
      ...asset,
      filename: getFileNameParts(collectionConfigFilename).basename,
    },
  });
  expect((await transfer()).ok).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});

test("commits semantic page insertion without changing the public raw patch restriction", async () => {
  const { action, compactBuild, patchBuild } = fixture();
  const data = createBuilderStateFromCompactBuild(
    compactBuild
  ) as WebstudioData;
  const page = compactBuild.pages.pages.get("home")!;
  const item = createPageTransferItem(
    createPageCopyData({ data, page }),
    new Map()
  );
  const pageId = "AAAAAAAAAAAAAAAAAAAAA";
  const transactionId = "BBBBBBBBBBBBBBBBBBBBB";
  const assetCatalogRevision = await getPageCopyAssetCatalogRevision(
    [],
    new Map([[destinationFolder.id, destinationFolder]])
  );
  const result = await action({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "commit",
          transactionId,
          pageId,
          transfer: { item, targetFolderId: compactBuild.pages.rootFolderId },
          guard: {
            buildId: compactBuild.id,
            baseVersion: 8,
            assetCatalogRevision,
          },
        }),
      }
    ),
  });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ pageId, version: 9 });
  expect(patchBuild).toHaveBeenCalledWith(
    expect.objectContaining({
      transactions: [expect.objectContaining({ id: transactionId })],
    }),
    expect.anything()
  );
  const call = patchBuild.mock.calls[0] as unknown as [
    {
      transactions: {
        payload: {
          namespace: string;
          patches: { op: string; path: string[] }[];
        }[];
      }[];
    },
  ];
  const [transaction] = call[0].transactions;
  expect(transaction.payload).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        namespace: "pages",
        patches: expect.arrayContaining([
          expect.objectContaining({ op: "add", path: ["pages", pageId] }),
        ]),
      }),
      expect.objectContaining({ namespace: "instances" }),
    ])
  );
  expect(buildPatchTransaction.safeParse(transaction).success).toBe(false);
});

test("malformed destination JSON returns a generic error without logging body content", async () => {
  const { action } = fixture();
  const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const response = await action({
      params: {},
      context: {},
      request: new Request(
        "https://destination.example/rest/page-copy/destination?projectId=destination",
        {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: '{"grant":"malformed-capability',
        }
      ),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "PAGE_COPY_INVALID_INPUT" });
    expect(logger).not.toHaveBeenCalled();
  } finally {
    logger.mockRestore();
  }
});

test("rejects legacy REST kind=import input and keeps build permit for relink, reserve, and commit", async () => {
  const checkedPermits: Array<string | undefined> = [];
  const { action } = fixture();
  const buildAction = createPageCopyDestinationAction({
    authorize: async (_req, permit) => {
      checkedPermits.push(permit);
      return {
        projectId: "destination",
        context: { postgrest: { client: {} } } as unknown as AppContext,
      };
    },
    checkCsrf: async () => undefined,
  });

  const legacyImportResponse = await action({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "import",
          assets: [
            {
              sourceId: "s1",
              url: "https://source.example/hero.png",
              type: "image",
              filename: "hero.png",
            },
          ],
        }),
      }
    ),
  });
  expect(legacyImportResponse.status).toBe(400);
  expect(await legacyImportResponse.json()).toEqual({
    code: "PAGE_COPY_INVALID_INPUT",
  });

  const invalidResponse = await buildAction({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "invalid" }),
      }
    ),
  });
  expect(invalidResponse.status).toBe(400);
  expect(checkedPermits).toEqual(["build"]);
});

test("relink reuses an existing asset when description is undefined vs null while rejecting different descriptions", async () => {
  const sourceAssetWithNullDescription: Asset = {
    ...asset,
    description: null,
  };
  const existingUndefinedDescription: Asset = {
    ...asset,
    id: "target-reused-asset",
    projectId: "destination",
    folderId: destinationFolder.id,
    description: undefined,
  };
  const { action } = fixture({
    sourceAsset: sourceAssetWithNullDescription,
    targetAssets: [existingUndefinedDescription],
  });

  const reusedResponse = await action({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "relink",
          grant: "source-grant",
          expectedVersion: 8,
          assets: [
            {
              sourceId: sourceAssetWithNullDescription.id,
              expectedName: sourceAssetWithNullDescription.name,
              targetId: existingUndefinedDescription.id,
              folderId: destinationFolder.id,
            },
          ],
        }),
      }
    ),
  });
  expect(reusedResponse.status).toBe(200);
  expect(await reusedResponse.json()).toEqual({
    created: [],
    reused: [existingUndefinedDescription],
  });

  const mismatchedFixture = fixture({
    sourceAsset: sourceAssetWithNullDescription,
    targetAssets: [
      {
        ...existingUndefinedDescription,
        description: "different caption",
      },
    ],
  });
  const conflictResponse = await mismatchedFixture.action({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "relink",
          grant: "source-grant",
          expectedVersion: 8,
          assets: [
            {
              sourceId: sourceAssetWithNullDescription.id,
              expectedName: sourceAssetWithNullDescription.name,
              targetId: existingUndefinedDescription.id,
              folderId: destinationFolder.id,
            },
          ],
        }),
      }
    ),
  });
  expect(conflictResponse.status).toBe(409);
  expect(await conflictResponse.json()).toEqual({
    code: "PAGE_COPY_ASSET_CONFLICT",
  });
});

test("relink accepts a unique display filename on same-storage logical collision while rejecting unsafe or unprovoked renames", async () => {
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const sourceFont: Asset = {
    id: "pRaz3YYsLphShSe9wkWky",
    projectId: "source",
    type: "font",
    format: "woff2",
    name: `${displayBasename}_sourceStorage123456.woff2`,
    filename: displayBasename,
    size: 42_128,
    createdAt: timestamp,
    description: null,
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const destinationFont: Asset = {
    ...sourceFont,
    id: "kE6tkV-xtVqEs97HKCD3j",
    projectId: "destination",
    name: `${displayBasename}_destStorage7890123.woff2`,
    filename: undefined,
  };
  const sendRelink = (
    action: ReturnType<typeof fixture>["action"],
    assets: Array<{
      sourceId: string;
      expectedName: string;
      targetId: string;
      folderId?: string;
      filename?: string;
    }>
  ) =>
    action({
      params: {},
      context: {},
      request: new Request(
        "https://destination.example/rest/page-copy/destination?projectId=destination",
        {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            kind: "relink",
            grant: "source-grant",
            expectedVersion: 8,
            assets,
          }),
        }
      ),
    });

  const renamedFixture = fixture({
    sourceAsset: sourceFont,
    targetAssets: [destinationFont],
  });
  const okResponse = await sendRelink(renamedFixture.action, [
    {
      sourceId: sourceFont.id,
      expectedName: sourceFont.name,
      targetId: sourceFont.id,
      filename: `${displayBasename} copy`,
    },
  ]);
  expect(okResponse.status).toBe(200);
  expect(await okResponse.json()).toEqual({
    created: [
      {
        ...sourceFont,
        projectId: "destination",
        folderId: undefined,
        filename: `${displayBasename} copy`,
      },
    ],
    reused: [],
  });
  expect(renamedFixture.insert).toHaveBeenCalledWith([
    expect.objectContaining({
      id: sourceFont.id,
      name: sourceFont.name,
      filename: `${displayBasename} copy`,
    }),
  ]);

  // Reject unprovoked rename when destination has no collision.
  const noCollisionFixture = fixture({ sourceAsset: sourceFont });
  const unprovokedResponse = await sendRelink(noCollisionFixture.action, [
    {
      sourceId: sourceFont.id,
      expectedName: sourceFont.name,
      targetId: sourceFont.id,
      filename: `${displayBasename} copy`,
    },
  ]);
  expect(unprovokedResponse.status).toBe(409);
  expect(await unprovokedResponse.json()).toEqual({
    code: "PAGE_COPY_ASSET_CONFLICT",
  });
  expect(noCollisionFixture.insert).not.toHaveBeenCalled();

  // Reject renaming collection protocol files even when colliding.
  const collectionConfigSource: Asset = {
    ...asset,
    filename: getFileNameParts(collectionConfigFilename).basename,
  };
  const collectionConfigDest: Asset = {
    ...collectionConfigSource,
    id: "dest-collection-config",
    projectId: "destination",
    folderId: destinationFolder.id,
    name: "other_collection.json",
  };
  const collectionFixture = fixture({
    sourceAsset: collectionConfigSource,
    targetAssets: [collectionConfigDest],
  });
  const collectionResponse = await sendRelink(collectionFixture.action, [
    {
      sourceId: collectionConfigSource.id,
      expectedName: collectionConfigSource.name,
      targetId: "target-collection-config",
      folderId: destinationFolder.id,
      filename: "collection copy",
    },
  ]);
  expect(collectionResponse.status).toBe(409);
  expect(await collectionResponse.json()).toEqual({
    code: "PAGE_COPY_ASSET_CONFLICT",
  });
  expect(collectionFixture.insert).not.toHaveBeenCalled();

  // Reject invalid filename payloads.
  const invalidFilenameResponse = await sendRelink(renamedFixture.action, [
    {
      sourceId: sourceFont.id,
      expectedName: sourceFont.name,
      targetId: sourceFont.id,
      filename: "../evil",
    },
  ]);
  expect(invalidFilenameResponse.status).toBe(400);
  expect(await invalidFilenameResponse.json()).toEqual({
    code: "PAGE_COPY_INVALID_INPUT",
  });
});

test("destination GET probe advertises supportsRelinkFilename capability", async () => {
  const { compactBuild } = fixture();
  const loader = createPageCopyDestinationLoader({
    authorize: async () => ({
      projectId: "destination",
      context: {} as AppContext,
    }),
    getStorageScope: () => "shared-scope",
    loadBuild: async () => compactBuild,
  });
  const response = await loader({
    params: {},
    context: {},
    request: new Request(
      "https://destination.example/rest/page-copy/destination?projectId=destination&pageId=home",
      {
        headers: { "sec-fetch-site": "same-origin" },
      }
    ),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    storageScope: "shared-scope",
    contractVersion: publicApiContractVersion,
    buildId: compactBuild.id,
    version: compactBuild.version,
    supportsRelinkFilename: true,
    pageExists: true,
  });
});
