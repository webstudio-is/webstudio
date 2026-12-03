import { expect, test, vi } from "vitest";
import { arrayBuffer } from "node:stream/consumers";
import { collectionConfigFilename } from "@webstudio-is/content-engine";
import {
  detectAssetType,
  getAssetContentHash,
  getFileNameParts,
  validateFileName,
  type Asset,
  type AssetFolder,
} from "@webstudio-is/sdk";
import {
  AssetUploadCountLimitError,
  PostgresAssetRepository,
} from "@webstudio-is/asset-uploader/server";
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
import { createPageCopyDestinationAction } from "./page-copy-destination-route.server";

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
  blockCapacity = false,
}: {
  sourceAsset?: Asset;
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
    return { data: [{ name: asset.name }], error: null };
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
        : { assets: [], assetFolders: [destinationFolder] },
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

const createImportFixture = ({
  preExistingAssets = [],
  maxUploadSize = 1024 * 1024,
  fetchResource,
  sourceFetchTimeoutMs,
  batchImportTimeoutMs,
}: {
  preExistingAssets?: Asset[];
  maxUploadSize?: number;
  fetchResource?: typeof import("./safe-resource-fetch.server").safeResourceFetch;
  sourceFetchTimeoutMs?: number;
  batchImportTimeoutMs?: number;
} = {}) => {
  const events: string[] = [];
  const storedAssets = new Map<string, Asset>(
    preExistingAssets.map((item) => [item.id, item])
  );
  const contentHashToAssetId = new Map<string, string>();
  const reservations = new Map<
    string,
    { assetId: string; name: string; filename: string; contentHash?: string }
  >();
  let nextId = 0;

  const context = {
    postgrest: { client: {} },
  } as unknown as AppContext;
  const compactBuild = {
    id: "destination-build",
    projectId: "destination",
    version: 8,
    createdAt: timestamp,
    updatedAt: timestamp,
    deployment: undefined,
    marketplaceProduct: undefined,
    pages: createDefaultPages({ homePageId: "home", rootInstanceId: "body" }),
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

  const deleteAssetsWithClient = vi.fn(
    async ({ ids }: { projectId: string; ids: string[] }) => {
      events.push(`delete:${ids.join(",")}`);
      for (const id of ids) {
        storedAssets.delete(id);
      }
    }
  );
  const deleteAssetUploadReservationWithClient = vi.fn(
    async ({ assetId }: { projectId: string; assetId: string }) => {
      events.push(`cleanup-reservation:${assetId}`);
      reservations.delete(assetId);
    }
  );
  const createUploadTicket = vi.fn(
    async (input: {
      projectId: string;
      type: string;
      filename: string;
      displayFilename?: string;
      contentHash?: string;
    }) => {
      events.push(`ticket:${input.filename}`);
      if (input.contentHash !== undefined) {
        const existingId = contentHashToAssetId.get(input.contentHash);
        const existing =
          existingId === undefined ? undefined : storedAssets.get(existingId);
        if (existing !== undefined) {
          return {
            assetId: existing.id,
            name: existing.name,
            deduplicated: true as const,
            asset: existing,
          };
        }
      }
      nextId += 1;
      const assetId = `dest-asset-${nextId}`;
      const name = `stored-${nextId}-${input.filename}`;
      reservations.set(assetId, {
        assetId,
        name,
        filename:
          input.displayFilename ?? getFileNameParts(input.filename).basename,
        contentHash: input.contentHash,
      });
      return {
        assetId,
        name,
        deduplicated: false as const,
      };
    }
  );
  const uploadFile = vi.fn(
    async (
      name: string,
      data: ReadableStream<Uint8Array>,
      _store: unknown,
      _ctx: AppContext,
      assetInfoFallback:
        | { width: number; height: number; format: string }
        | undefined,
      _override: unknown,
      onUploadError?: (name: string) => Promise<void>
    ): Promise<Asset> => {
      events.push(`upload:${name}`);
      const reservation = [...reservations.values()].find(
        (candidate) => candidate.name === name
      );
      if (reservation === undefined) {
        throw new Error(`Missing reservation for ${name}`);
      }
      try {
        const bytes = new Uint8Array(await arrayBuffer(data));
        const { extension } = validateFileName(name);
        const detectedType = detectAssetType(name);
        if (name.includes("fail-upload")) {
          throw new Error("Simulated S3 failure");
        }
        const created: Asset =
          detectedType === "video" && assetInfoFallback !== undefined
            ? {
                id: reservation.assetId,
                projectId: "destination",
                name,
                filename: reservation.filename,
                type: "video",
                format: assetInfoFallback.format,
                size: bytes.byteLength,
                createdAt: timestamp,
                description: null,
                meta: {
                  width: assetInfoFallback.width,
                  height: assetInfoFallback.height,
                },
              }
            : detectedType === "image"
              ? {
                  id: reservation.assetId,
                  projectId: "destination",
                  name,
                  filename: reservation.filename,
                  type: "image",
                  format: extension,
                  size: bytes.byteLength,
                  createdAt: timestamp,
                  description: null,
                  meta: { width: 100, height: 100 },
                }
              : {
                  id: reservation.assetId,
                  projectId: "destination",
                  name,
                  filename: reservation.filename,
                  type: "file",
                  format: extension,
                  size: bytes.byteLength,
                  createdAt: timestamp,
                  description: null,
                  meta: {},
                };
        storedAssets.set(created.id, created);
        if (reservation.contentHash !== undefined) {
          contentHashToAssetId.set(reservation.contentHash, created.id);
        }
        reservations.delete(reservation.assetId);
        return created;
      } catch (error) {
        await onUploadError?.(name);
        throw error;
      }
    }
  );

  for (const preExisting of preExistingAssets) {
    contentHashToAssetId.set(`pre-hash-${preExisting.id}`, preExisting.id);
  }

  const defaultFetchResource = vi.fn(async (url: string) => {
    events.push(`fetch:${url}`);
    return new Response(new TextEncoder().encode(`bytes-for:${url}`), {
      status: 200,
    });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const action = createPageCopyDestinationAction({
    authorize: async () => ({ projectId: "destination", context }),
    checkCsrf: async () => undefined,
    loadBuild: async () => compactBuild,
    loadRawBuild: async () => rawBuild,
    patchBuild: async () => ({
      status: "ok" as const,
      version: 9,
      build: rawBuild,
    }),
    loadAssets: async () => ({
      assets: [...storedAssets.values()],
      assetFolders: [],
    }),
    loadFolders: async () => [],
    readGrant: async () => undefined,
    isGrantExpired: async () => false,
    isCurrentGrant: async () => true,
    assertCapacity: async () => undefined,
    createAssetStore: () => ({
      async readFile() {
        throw new Error("Unused");
      },
      async uploadFile() {
        throw new Error("Unused");
      },
    }),
    fetchResource: fetchResource ?? defaultFetchResource,
    getMaxUploadSize: () => maxUploadSize,
    ...(sourceFetchTimeoutMs === undefined ? {} : { sourceFetchTimeoutMs }),
    ...(batchImportTimeoutMs === undefined ? {} : { batchImportTimeoutMs }),
    createAssetRepository: ({ projectId, context, assetStore }) =>
      new PostgresAssetRepository({
        projectId,
        context,
        assetStore,
        dependencies: {
          hasProjectPermit: async () => true,
          createUploadTicket: createUploadTicket as never,
          uploadFile: uploadFile as never,
          deleteAssetsWithClient: deleteAssetsWithClient as never,
          deleteAssetUploadReservationWithClient:
            deleteAssetUploadReservationWithClient as never,
          loadAssetsByProjectWithClient: async () => [...storedAssets.values()],
          loadAssetUploadReservationsByProjectWithClient: async () => [],
        },
      }),
  });

  const sendImport = (
    assets: Array<{
      sourceId: string;
      url: string;
      type: "image" | "font" | "file" | "video";
      filename: string;
      deduplicate?: boolean;
      preserveFilename?: boolean;
      dimensions?: { width: number; height: number };
    }>,
    headers: Record<string, string> = {},
    signal?: AbortSignal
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
            ...headers,
          },
          body: JSON.stringify({ kind: "import", assets }),
          signal,
        }
      ),
    });

  return {
    sendImport,
    events,
    storedAssets,
    contentHashToAssetId,
    deleteAssetsWithClient,
    deleteAssetUploadReservationWithClient,
    createUploadTicket,
    uploadFile,
    fetchResource: fetchResource ?? defaultFetchResource,
  };
};

test("batch import fetches once per unique URL with bounded concurrency <= 4, processes repeated URLs sequentially, strips incoming auth, and preserves sourceId order", async () => {
  let activeFetches = 0;
  let maxConcurrentFetches = 0;
  let startedFetches = 0;
  let releaseFour!: () => void;
  const fourGate = new Promise<void>((resolve) => {
    releaseFour = resolve;
  });

  const fetchResource = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("manual");
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-auth-token")).toBeNull();

    startedFetches += 1;
    const callNumber = startedFetches;
    activeFetches += 1;
    maxConcurrentFetches = Math.max(maxConcurrentFetches, activeFetches);
    try {
      if (activeFetches === 4) {
        releaseFour();
      } else if (callNumber <= 4) {
        await fourGate;
      }
      return new Response(new TextEncoder().encode(`content:${url}`), {
        status: 200,
      });
    } finally {
      activeFetches -= 1;
    }
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport, events, storedAssets } = createImportFixture({
    fetchResource,
  });

  const response = await sendImport(
    [
      {
        sourceId: "src-img-1",
        url: "https://source.example/cgi/image/hero.png?format=raw",
        type: "image",
        filename: "hero.png",
        deduplicate: true,
        preserveFilename: true,
      },
      {
        sourceId: "src-doc-1",
        url: "https://source.example/cgi/asset/post.md?format=raw",
        type: "file",
        filename: "post.md",
        deduplicate: false,
        preserveFilename: false,
      },
      {
        sourceId: "src-doc-2",
        url: "https://source.example/cgi/asset/post.md?format=raw",
        type: "file",
        filename: "post.md",
        deduplicate: false,
        preserveFilename: false,
      },
      {
        sourceId: "src-video",
        url: "https://source.example/cgi/asset/demo.mp4?format=raw",
        type: "video",
        filename: "demo.mp4",
        deduplicate: true,
        preserveFilename: false,
        dimensions: { width: 1280, height: 720 },
      },
      {
        sourceId: "src-img-2",
        url: "https://source.example/cgi/image/banner.png?format=raw",
        type: "image",
        filename: "banner.png",
        deduplicate: true,
        preserveFilename: true,
      },
      {
        sourceId: "src-img-3",
        url: "https://source.example/cgi/image/footer.png?format=raw",
        type: "image",
        filename: "footer.png",
        deduplicate: true,
        preserveFilename: true,
      },
    ],
    {
      cookie: "session=secret-cookie",
      authorization: "Bearer secret-token",
      "x-auth-token": "secret-api-token",
    }
  );

  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    assets: Array<{ sourceId: string; asset: Asset }>;
  };
  expect(body.assets).toHaveLength(6);
  expect(fetchResource).toHaveBeenCalledTimes(5);
  expect(maxConcurrentFetches).toBeGreaterThan(1);
  expect(maxConcurrentFetches).toBeLessThanOrEqual(4);
  expect(storedAssets.size).toBe(6);
  expect(body.assets.map((entry) => entry.sourceId)).toEqual([
    "src-img-1",
    "src-doc-1",
    "src-doc-2",
    "src-video",
    "src-img-2",
    "src-img-3",
  ]);
  expect(body.assets[1].asset.id).not.toBe(body.assets[2].asset.id);
  expect(body.assets[1].asset.filename).toBe("post");
  expect(body.assets[2].asset.filename).toBe("post_1");
  expect(body.assets[3].asset).toMatchObject({
    type: "video",
    meta: { width: 1280, height: 720 },
  });
  const doc1UploadIndex = events.findIndex((event) =>
    event.endsWith("-post.md")
  );
  const doc2TicketIndex = events.indexOf("ticket:post_1.md");
  expect(doc1UploadIndex).toBeGreaterThan(-1);
  expect(doc2TicketIndex).toBeGreaterThan(doc1UploadIndex);
});

test("aborts sibling fetches on first failure, awaits all running groups before returning, and propagates the first failure", async () => {
  let slowSettled = false;
  let queuedFetched = false;
  let activeCount = 0;
  let releaseReady!: () => void;
  const readyGate = new Promise<void>((resolve) => {
    releaseReady = resolve;
  });

  const fetchResource = vi.fn(async (url: string, init?: RequestInit) => {
    activeCount += 1;
    if (activeCount === 4) {
      releaseReady();
    }
    if (url.includes("queued-5.png")) {
      queuedFetched = true;
      return new Response(new TextEncoder().encode("queued"), { status: 200 });
    }
    if (url.includes("fail.png")) {
      await readyGate;
      return new Response("upstream failure", { status: 502 });
    }
    await new Promise<void>((resolve) => {
      const onAbort = () => resolve();
      if (init?.signal?.aborted) {
        resolve();
        return;
      }
      init?.signal?.addEventListener("abort", onAbort, { once: true });
    });
    if (url.includes("slow-1.png")) {
      await new Promise((resolve) => setTimeout(resolve, 15));
      slowSettled = true;
    }
    throw new DOMException("Aborted", "AbortError");
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport } = createImportFixture({ fetchResource });

  const response = await sendImport([
    {
      sourceId: "s1",
      url: "https://source.example/slow-1.png",
      type: "image",
      filename: "slow-1.png",
    },
    {
      sourceId: "s2",
      url: "https://source.example/slow-2.png",
      type: "image",
      filename: "slow-2.png",
    },
    {
      sourceId: "s3",
      url: "https://source.example/slow-3.png",
      type: "image",
      filename: "slow-3.png",
    },
    {
      sourceId: "s4",
      url: "https://source.example/fail.png",
      type: "image",
      filename: "fail.png",
    },
    {
      sourceId: "s5",
      url: "https://source.example/queued-5.png",
      type: "image",
      filename: "queued-5.png",
    },
  ]);

  expect(response.status).toBe(502);
  expect(slowSettled).toBe(true);
  expect(queuedFetched).toBe(false);
});

test("cleans up only safe non-deduplicated newly created assets on partial batch failure", async () => {
  const reusedBytes = new TextEncoder().encode("already-in-destination");
  const reusedHash = await getAssetContentHash(reusedBytes);
  const preExistingAsset: Asset = {
    id: "pre-existing-asset",
    projectId: "destination",
    name: "existing-hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: reusedBytes.byteLength,
    createdAt: timestamp,
    description: null,
    meta: { width: 100, height: 100 },
  };
  let completedSafeUploads = 0;
  let releaseFail!: () => void;
  const failGate = new Promise<void>((resolve) => {
    releaseFail = resolve;
  });
  const fetchResource = vi.fn(async (url: string) => {
    if (url.includes("existing.png")) {
      return new Response(reusedBytes, { status: 200 });
    }
    if (url.includes("new-dedup.png")) {
      return new Response(new TextEncoder().encode("new-dedup-bytes"), {
        status: 200,
      });
    }
    if (url.includes("new-non-dedup.png")) {
      return new Response(new TextEncoder().encode("new-non-dedup-bytes"), {
        status: 200,
      });
    }
    await failGate;
    return new Response("upstream failure", { status: 500 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const {
    sendImport,
    storedAssets,
    contentHashToAssetId,
    deleteAssetsWithClient,
    uploadFile,
  } = createImportFixture({
    preExistingAssets: [preExistingAsset],
    fetchResource,
  });
  contentHashToAssetId.set(reusedHash, preExistingAsset.id);

  let nonDedupAssetId: string | undefined;
  let dedupAssetId: string | undefined;
  const baseUpload = uploadFile.getMockImplementation()!;
  uploadFile.mockImplementation(async (...args) => {
    const created = await baseUpload(...args);
    if (created.name.includes("new-non-dedup.png")) {
      nonDedupAssetId = created.id;
    } else if (created.name.includes("new-dedup.png")) {
      dedupAssetId = created.id;
    }
    completedSafeUploads += 1;
    if (completedSafeUploads === 2) {
      releaseFail();
    }
    return created;
  });

  const response = await sendImport([
    {
      sourceId: "src-reused",
      url: "https://source.example/existing.png",
      type: "image",
      filename: "hero.png",
      deduplicate: true,
      preserveFilename: true,
    },
    {
      sourceId: "src-created-dedup",
      url: "https://source.example/new-dedup.png",
      type: "image",
      filename: "new-dedup.png",
      deduplicate: true,
      preserveFilename: true,
    },
    {
      sourceId: "src-created-non-dedup",
      url: "https://source.example/new-non-dedup.png",
      type: "image",
      filename: "new-non-dedup.png",
      deduplicate: false,
      preserveFilename: true,
    },
    {
      sourceId: "src-failing",
      url: "https://source.example/broken.png",
      type: "image",
      filename: "broken.png",
      deduplicate: true,
      preserveFilename: true,
    },
  ]);

  expect(response.status).toBe(502);
  expect(nonDedupAssetId).toBeDefined();
  expect(dedupAssetId).toBeDefined();
  expect(deleteAssetsWithClient).toHaveBeenCalledOnce();
  expect(deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: [nonDedupAssetId] },
    expect.anything()
  );
  expect(storedAssets.has(preExistingAsset.id)).toBe(true);
  expect(storedAssets.has(dedupAssetId!)).toBe(true);
  expect(storedAssets.has(nonDedupAssetId!)).toBe(false);
});

test("preserves a completed deduplicated asset when a concurrent request deduplicates onto it before a later item fails", async () => {
  const sharedBytes = new TextEncoder().encode("shared-dedup-bytes");
  let releaseSecondFetch!: () => void;
  const secondFetchGate = new Promise<void>((resolve) => {
    releaseSecondFetch = resolve;
  });
  let releaseUploaded!: () => void;
  const uploadedGate = new Promise<void>((resolve) => {
    releaseUploaded = resolve;
  });

  const fetchResource = vi.fn(async (url: string) => {
    if (url.includes("first.png")) {
      return new Response(sharedBytes, { status: 200 });
    }
    await secondFetchGate;
    return new Response("upstream failure", { status: 502 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport, storedAssets, deleteAssetsWithClient, uploadFile } =
    createImportFixture({ fetchResource });

  const baseUpload = uploadFile.getMockImplementation()!;
  let createdDedupId: string | undefined;
  uploadFile.mockImplementation(async (...args) => {
    const created = await baseUpload(...args);
    if (created.name.includes("first.png")) {
      createdDedupId = created.id;
      releaseUploaded();
    }
    return created;
  });

  const batchA = sendImport([
    {
      sourceId: "a-1",
      url: "https://source.example/first.png",
      type: "image",
      filename: "first.png",
      deduplicate: true,
      preserveFilename: true,
    },
    {
      sourceId: "a-2",
      url: "https://source.example/broken.png",
      type: "image",
      filename: "broken.png",
      deduplicate: true,
      preserveFilename: true,
    },
  ]);

  await uploadedGate;

  // Concurrent Batch B arrives while Batch A is still in flight and deduplicates onto Batch A's completed asset.
  const batchB = await sendImport([
    {
      sourceId: "b-1",
      url: "https://source.example/first.png",
      type: "image",
      filename: "first.png",
      deduplicate: true,
      preserveFilename: true,
    },
  ]);
  expect(batchB.status).toBe(200);
  const batchBBody = (await batchB.json()) as {
    assets: Array<{ sourceId: string; asset: Asset }>;
  };
  expect(batchBBody.assets[0]?.asset.id).toBe(createdDedupId);

  // Now Batch A's second item fails.
  releaseSecondFetch();
  const batchAResponse = await batchA;
  expect(batchAResponse.status).toBe(502);
  expect(deleteAssetsWithClient).not.toHaveBeenCalled();
  expect(storedAssets.has(createdDedupId!)).toBe(true);
});

test("rejects unsupported schemes, credentials, oversized responses, and private IP targets", async () => {
  const { sendImport, fetchResource } = createImportFixture({
    maxUploadSize: 10,
    fetchResource: vi.fn(async (url: string) => {
      if (url.includes("redirect-to-ftp")) {
        return new Response(null, {
          status: 302,
          headers: { location: "ftp://source.example/secret.png" },
        });
      }
      return new Response(new Uint8Array(32), { status: 200 });
    }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });

  const ftpResponse = await sendImport([
    {
      sourceId: "s1",
      url: "ftp://source.example/hero.png",
      type: "image",
      filename: "hero.png",
    },
  ]);
  expect(ftpResponse.status).toBe(400);
  expect(fetchResource).not.toHaveBeenCalled();

  const credResponse = await sendImport([
    {
      sourceId: "s1",
      url: "https://user:pass@source.example/hero.png",
      type: "image",
      filename: "hero.png",
    },
  ]);
  expect(credResponse.status).toBe(400);
  expect(fetchResource).not.toHaveBeenCalled();

  const redirectSchemeResponse = await sendImport([
    {
      sourceId: "s1",
      url: "https://source.example/redirect-to-ftp",
      type: "image",
      filename: "hero.png",
    },
  ]);
  expect(redirectSchemeResponse.status).toBe(400);

  const oversizedResponse = await sendImport([
    {
      sourceId: "s1",
      url: "https://source.example/large.png",
      type: "image",
      filename: "large.png",
    },
  ]);
  expect(oversizedResponse.status).toBe(413);

  const { safeResourceFetch } = await import("./safe-resource-fetch.server");
  const { sendImport: sendWithRealSafeFetch } = createImportFixture({
    fetchResource: safeResourceFetch,
  });
  const privateIpResponse = await sendWithRealSafeFetch([
    {
      sourceId: "s1",
      url: "http://127.0.0.1:65530/hero.png",
      type: "image",
      filename: "hero.png",
    },
  ]);
  expect(privateIpResponse.status).toBe(400);
});

test("does not roll back concurrently created deduplicated assets from another request", async () => {
  const concurrentBytes = new TextEncoder().encode("concurrent-upload-bytes");
  const concurrentHash = await getAssetContentHash(concurrentBytes);
  const concurrentAsset: Asset = {
    id: "concurrent-asset",
    projectId: "destination",
    name: "concurrent.png",
    filename: "concurrent",
    type: "image",
    format: "png",
    size: concurrentBytes.byteLength,
    createdAt: timestamp,
    description: null,
    meta: { width: 100, height: 100 },
  };

  let createdConcurrent = false;
  let storedAssetsRef: Map<string, Asset> | undefined;
  let contentHashToAssetIdRef: Map<string, string> | undefined;

  let releaseBroken!: () => void;
  const brokenGate = new Promise<void>((resolve) => {
    releaseBroken = resolve;
  });
  let completedSafe = 0;

  const fetchResource = vi.fn(async (url: string) => {
    if (url.includes("concurrent.png")) {
      if (!createdConcurrent) {
        createdConcurrent = true;
        // Simulate another request creating the asset after this request's loadAssets snapshot.
        storedAssetsRef?.set(concurrentAsset.id, concurrentAsset);
        contentHashToAssetIdRef?.set(concurrentHash, concurrentAsset.id);
      }
      return new Response(concurrentBytes, { status: 200 });
    }
    if (url.includes("mine.png")) {
      return new Response(new TextEncoder().encode("my-batch-bytes"), {
        status: 200,
      });
    }
    await brokenGate;
    return new Response("upstream failure", { status: 502 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const {
    sendImport,
    storedAssets,
    contentHashToAssetId,
    deleteAssetsWithClient,
    uploadFile,
  } = createImportFixture({ fetchResource });
  storedAssetsRef = storedAssets;
  contentHashToAssetIdRef = contentHashToAssetId;

  const baseUpload = uploadFile.getMockImplementation()!;
  uploadFile.mockImplementation(async (...args) => {
    const asset = await baseUpload(...args);
    completedSafe += 1;
    if (completedSafe === 1) {
      releaseBroken();
    }
    return asset;
  });

  const response = await sendImport([
    {
      sourceId: "src-mine",
      url: "https://source.example/mine.png",
      type: "image",
      filename: "mine.png",
      deduplicate: false,
      preserveFilename: true,
    },
    {
      sourceId: "src-concurrent",
      url: "https://source.example/concurrent.png",
      type: "image",
      filename: "concurrent.png",
      deduplicate: true,
      preserveFilename: true,
    },
    {
      sourceId: "src-failing",
      url: "https://source.example/broken.png",
      type: "image",
      filename: "broken.png",
      deduplicate: true,
      preserveFilename: true,
    },
  ]);

  expect(response.status).toBe(502);
  expect(deleteAssetsWithClient).toHaveBeenCalledOnce();
  expect(deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: ["dest-asset-1"] },
    expect.anything()
  );
  expect(storedAssets.has(concurrentAsset.id)).toBe(true);
  expect(storedAssets.has("dest-asset-1")).toBe(false);
});

test("allows edit-only users for import while retaining build authorization for relink, reserve, and commit", async () => {
  const checkedPermits: string[] = [];
  let userPermits = new Set<"view" | "edit" | "build">(["view", "edit"]);

  const context = { postgrest: { client: {} } } as unknown as AppContext;
  const compactBuild = {
    id: "destination-build",
    projectId: "destination",
    version: 8,
    createdAt: timestamp,
    updatedAt: timestamp,
    deployment: undefined,
    marketplaceProduct: undefined,
    pages: createDefaultPages({ homePageId: "home", rootInstanceId: "body" }),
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

  const createdAsset: Asset = {
    id: "dest-asset-1",
    projectId: "destination",
    name: "stored-hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: 4,
    createdAt: timestamp,
    description: null,
    meta: { width: 10, height: 10 },
  };
  const fetchResource = vi.fn(
    async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
  );

  const action = createPageCopyDestinationAction({
    authorizeApiProject: async (_req, _projectId, permit) => {
      checkedPermits.push(`api:${permit}`);
      if (userPermits.has(permit as "view" | "edit" | "build") === false) {
        throw new Response(null, { status: 403, statusText: "Forbidden" });
      }
      return context;
    },
    hasProjectPermit: async ({ permit }) => {
      checkedPermits.push(`permit:${permit}`);
      return userPermits.has(permit as "view" | "edit" | "build");
    },
    checkCsrf: async () => undefined,
    loadBuild: async () => compactBuild,
    loadRawBuild: async () => rawBuild,
    loadAssets: async () => ({ assets: [], assetFolders: [] }),
    loadFolders: async () => [],
    fetchResource:
      fetchResource as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
    getMaxUploadSize: () => 1024 * 1024,
    createAssetStore: () => ({
      async readFile() {
        throw new Error("Unused");
      },
      async uploadFile() {
        throw new Error("Unused");
      },
    }),
    createAssetRepository: ({ projectId, context, assetStore }) =>
      new PostgresAssetRepository({
        projectId,
        context,
        assetStore,
        dependencies: {
          hasProjectPermit: async ({ permit }) =>
            userPermits.has(permit as "view" | "edit" | "build"),
          createUploadTicket: async () => ({
            assetId: createdAsset.id,
            name: createdAsset.name,
            deduplicated: false as const,
          }),
          uploadFile: async () => createdAsset,
          deleteAssetsWithClient: async () => undefined,
          deleteAssetUploadReservationWithClient: async () => undefined,
          loadAssetsByProjectWithClient: async () => [],
          loadAssetUploadReservationsByProjectWithClient: async () => [],
        },
      }),
  });

  const postBody = (body: unknown) =>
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
          body: JSON.stringify(body),
        }
      ),
    });

  // Edit-only user succeeds on kind: "import".
  const importRes = await postBody({
    kind: "import",
    assets: [
      {
        sourceId: "s1",
        url: "https://source.example/hero.png",
        type: "image",
        filename: "hero.png",
      },
    ],
  });
  expect(importRes.status).toBe(200);
  expect(checkedPermits).toEqual(["api:edit", "permit:edit"]);

  // Edit-only user is rejected on reserve, relink, and commit.
  const reserveRes = await postBody({
    kind: "reserve",
    assetId: "a1",
    filename: "hero.png",
    type: "image",
  });
  expect(reserveRes.status).toBe(403);

  const relinkRes = await postBody({
    kind: "relink",
    grant: "grant-token",
    expectedVersion: 8,
    assets: [],
  });
  expect(relinkRes.status).toBe(403);

  const data = createBuilderStateFromCompactBuild(
    compactBuild
  ) as WebstudioData;
  const page = compactBuild.pages.pages.get("home")!;
  const item = createPageTransferItem(
    createPageCopyData({ data, page }),
    new Map()
  );
  const commitRes = await postBody({
    kind: "commit",
    transactionId: "BBBBBBBBBBBBBBBBBBBBB",
    pageId: "AAAAAAAAAAAAAAAAAAAAA",
    transfer: { item, targetFolderId: compactBuild.pages.rootFolderId },
    guard: {
      buildId: compactBuild.id,
      baseVersion: 8,
      assetCatalogRevision: "rev",
    },
  });
  expect(commitRes.status).toBe(403);

  // View-only user is rejected on kind: "import" before fetching.
  userPermits = new Set(["view"]);
  fetchResource.mockClear();
  const viewOnlyImportRes = await postBody({
    kind: "import",
    assets: [
      {
        sourceId: "s1",
        url: "https://source.example/hero.png",
        type: "image",
        filename: "hero.png",
      },
    ],
  });
  expect(viewOnlyImportRes.status).toBe(403);
  expect(fetchResource).not.toHaveBeenCalled();
});

test("processes one URL group at a time to bound memory while preserving sourceId mapping and deterministic filenames", async () => {
  const { sendImport, events, fetchResource } = createImportFixture();

  const response = await sendImport([
    {
      sourceId: "src-a-1",
      url: "https://source.example/doc-a.md",
      type: "file",
      filename: "doc.md",
      deduplicate: false,
      preserveFilename: false,
    },
    {
      sourceId: "src-b-1",
      url: "https://source.example/doc-b.md",
      type: "file",
      filename: "doc.md",
      deduplicate: false,
      preserveFilename: false,
    },
    {
      sourceId: "src-a-2",
      url: "https://source.example/doc-a.md",
      type: "file",
      filename: "doc.md",
      deduplicate: false,
      preserveFilename: false,
    },
  ]);

  expect(response.status).toBe(200);
  expect(fetchResource).toHaveBeenCalledTimes(2);
  const body = (await response.json()) as {
    assets: Array<{ sourceId: string; asset: Asset }>;
  };
  expect(body.assets.map((entry) => entry.sourceId)).toEqual([
    "src-a-1",
    "src-b-1",
    "src-a-2",
  ]);
  expect(body.assets.map((entry) => entry.asset.filename)).toEqual([
    "doc",
    "doc_1",
    "doc_2",
  ]);
  expect(
    events.indexOf("fetch:https://source.example/doc-a.md")
  ).toBeGreaterThan(-1);
  expect(
    events.indexOf("fetch:https://source.example/doc-b.md")
  ).toBeGreaterThan(-1);
  // Repeated URL group items run sequentially while preserving deterministic filenames.
  const firstDocUploadIndex = events.findIndex((event) =>
    event.endsWith("-doc.md")
  );
  const thirdDocTicketIndex = events.indexOf("ticket:doc_2.md");
  expect(firstDocUploadIndex).toBeGreaterThan(-1);
  expect(thirdDocTicketIndex).toBeGreaterThan(firstDocUploadIndex);
});

test("propagates request abort between items and cleans up only this batch's safe non-deduplicated assets", async () => {
  const preExistingAsset: Asset = {
    id: "pre-existing",
    projectId: "destination",
    name: "keep.png",
    filename: "keep",
    type: "image",
    format: "png",
    size: 4,
    createdAt: timestamp,
    description: null,
    meta: { width: 1, height: 1 },
  };
  const betweenItemsAbort = new AbortController();
  let releaseTwo!: () => void;
  const twoGate = new Promise<void>((resolve) => {
    releaseTwo = resolve;
  });
  const fetchWithAbortAfterFirst = vi.fn(
    async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (url.includes("one.png")) {
        return new Response(new TextEncoder().encode("first"), { status: 200 });
      }
      await twoGate;
      betweenItemsAbort.abort();
      throw new DOMException("Aborted", "AbortError");
    }
  ) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const fixture1 = createImportFixture({
    preExistingAssets: [preExistingAsset],
    fetchResource: fetchWithAbortAfterFirst,
  });
  const baseUpload1 = fixture1.uploadFile.getMockImplementation()!;
  fixture1.uploadFile.mockImplementationOnce(async (...args) => {
    const asset = await baseUpload1(...args);
    releaseTwo();
    return asset;
  });
  const res1 = await fixture1.sendImport(
    [
      {
        sourceId: "s1",
        url: "https://source.example/one.png",
        type: "image",
        filename: "one.png",
        deduplicate: false,
      },
      {
        sourceId: "s2",
        url: "https://source.example/two.png",
        type: "image",
        filename: "two.png",
        deduplicate: false,
      },
    ],
    {},
    betweenItemsAbort.signal
  );
  expect(res1.status).toBe(499);
  expect(fixture1.deleteAssetsWithClient).toHaveBeenCalledOnce();
  expect(fixture1.deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: ["dest-asset-1"] },
    expect.anything()
  );
  expect(fixture1.storedAssets.has(preExistingAsset.id)).toBe(true);
  expect(fixture1.storedAssets.has("dest-asset-1")).toBe(false);

  // Also test abort already triggered before second item within the same URL group.
  const sameGroupAbort = new AbortController();
  const fixture2 = createImportFixture({
    preExistingAssets: [preExistingAsset],
    fetchResource: vi.fn(async () => {
      return new Response(new TextEncoder().encode("shared"), { status: 200 });
    }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });
  const origUpload = fixture2.uploadFile.getMockImplementation()!;
  fixture2.uploadFile.mockImplementationOnce(async (...args) => {
    const asset = await origUpload(...args);
    sameGroupAbort.abort();
    return asset;
  });

  const res2 = await fixture2.sendImport(
    [
      {
        sourceId: "s1",
        url: "https://source.example/shared.md",
        type: "file",
        filename: "shared.md",
        deduplicate: false,
      },
      {
        sourceId: "s2",
        url: "https://source.example/shared.md",
        type: "file",
        filename: "shared.md",
        deduplicate: false,
      },
    ],
    {},
    sameGroupAbort.signal
  );
  expect(res2.status).toBe(499);
  expect(fixture2.createUploadTicket).toHaveBeenCalledOnce();
  expect(fixture2.deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: ["dest-asset-1"] },
    expect.anything()
  );
  expect(fixture2.storedAssets.has(preExistingAsset.id)).toBe(true);
});

test("enforces batch import deadline and cleans up safe newly created assets on timeout", async () => {
  const fetchResource = vi.fn(async (url: string) => {
    if (url.includes("one.png")) {
      return new Response(new TextEncoder().encode(url), { status: 200 });
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    return new Response(new TextEncoder().encode(url), { status: 200 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport, deleteAssetsWithClient, storedAssets } =
    createImportFixture({
      fetchResource,
      batchImportTimeoutMs: 20,
    });

  const response = await sendImport([
    {
      sourceId: "s1",
      url: "https://source.example/one.png",
      type: "image",
      filename: "one.png",
      deduplicate: false,
    },
    {
      sourceId: "s2",
      url: "https://source.example/two.png",
      type: "image",
      filename: "two.png",
      deduplicate: false,
    },
  ]);

  expect(response.status).toBe(504);
  expect(deleteAssetsWithClient).toHaveBeenCalledOnce();
  expect(deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: ["dest-asset-1"] },
    expect.anything()
  );
  expect(storedAssets.size).toBe(0);
});

test("cancels underlying stream reader when size limiter rejects an over-limit chunked body", async () => {
  const cancelSpy = vi.fn(async () => undefined);
  const normalCancelSpy = vi.fn(async () => undefined);
  const fetchResource = vi.fn(async (url: string) => {
    if (url.includes("oversized.png")) {
      let chunkCount = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunkCount += 1;
          if (chunkCount <= 3) {
            controller.enqueue(new Uint8Array(6));
          } else {
            controller.close();
          }
        },
        cancel: cancelSpy,
      });
      return new Response(body, { status: 200 });
    }
    const normalBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4));
        controller.close();
      },
      cancel: normalCancelSpy,
    });
    return new Response(normalBody, { status: 200 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport } = createImportFixture({
    maxUploadSize: 10,
    fetchResource,
  });

  const okResponse = await sendImport([
    {
      sourceId: "ok",
      url: "https://source.example/ok.png",
      type: "image",
      filename: "ok.png",
    },
  ]);
  expect(okResponse.status).toBe(200);
  expect(normalCancelSpy).not.toHaveBeenCalled();

  const overLimitResponse = await sendImport([
    {
      sourceId: "over",
      url: "https://source.example/oversized.png",
      type: "image",
      filename: "oversized.png",
    },
  ]);
  expect(overLimitResponse.status).toBe(413);
  expect(cancelSpy).toHaveBeenCalledOnce();
});

test("returns 502 for malformed redirect Location headers", async () => {
  const { sendImport } = createImportFixture({
    fetchResource: vi.fn(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "http://[::1" },
      });
    }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });

  const response = await sendImport([
    {
      sourceId: "s1",
      url: "https://source.example/redirect-bad-location",
      type: "image",
      filename: "hero.png",
    },
  ]);

  expect(response.status).toBe(502);
});

test("uses getBrowserAssetFormat for .mov video fallback and rejects mismatched non-video extensions", async () => {
  const { sendImport, fetchResource, uploadFile } = createImportFixture();

  const movResponse = await sendImport([
    {
      sourceId: "src-mov",
      url: "https://source.example/cgi/asset/clip.mov?format=raw",
      type: "video",
      filename: "clip.mov",
      dimensions: { width: 1920, height: 1080 },
    },
  ]);
  expect(movResponse.status).toBe(200);
  const movBody = (await movResponse.json()) as {
    assets: Array<{ sourceId: string; asset: Asset }>;
  };
  expect(movBody.assets[0]?.asset).toMatchObject({
    type: "video",
    format: "quicktime",
    meta: { width: 1920, height: 1080 },
  });

  vi.mocked(fetchResource).mockClear();
  uploadFile.mockClear();

  const mismatchedImageAsVideo = await sendImport([
    {
      sourceId: "src-bad-video",
      url: "https://source.example/cgi/asset/photo.png?format=raw",
      type: "video",
      filename: "photo.png",
      dimensions: { width: 640, height: 480 },
    },
  ]);
  expect(mismatchedImageAsVideo.status).toBe(400);
  expect(fetchResource).not.toHaveBeenCalled();
  expect(uploadFile).not.toHaveBeenCalled();

  const disallowedExtAsVideo = await sendImport([
    {
      sourceId: "src-exe-video",
      url: "https://source.example/cgi/asset/bad.exe?format=raw",
      type: "video",
      filename: "bad.exe",
      dimensions: { width: 640, height: 480 },
    },
  ]);
  expect(disallowedExtAsVideo.status).toBe(400);
  expect(fetchResource).not.toHaveBeenCalled();
  expect(uploadFile).not.toHaveBeenCalled();
});

test("cancels open response body when abort happens immediately before body iteration", async () => {
  const cancelSpy = vi.fn(async () => undefined);
  const requestAbort = new AbortController();
  const fetchResource = vi.fn(async () => {
    const openBody = new ReadableStream<Uint8Array>({
      start() {},
      cancel: cancelSpy,
    });
    // Abort immediately after fetch resolves and right before body iteration begins.
    requestAbort.abort();
    return new Response(openBody, { status: 200 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { sendImport } = createImportFixture({ fetchResource });

  const response = await sendImport(
    [
      {
        sourceId: "s1",
        url: "https://source.example/stream.png",
        type: "image",
        filename: "stream.png",
      },
    ],
    {},
    requestAbort.signal
  );

  expect(response.status).toBe(499);
  expect(cancelSpy).toHaveBeenCalledOnce();
});
