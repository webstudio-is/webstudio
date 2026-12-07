import { arrayBuffer } from "node:stream/consumers";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { expect, test, vi } from "vitest";
import { PostgresAssetRepository } from "@webstudio-is/asset-uploader/server";
import {
  detectAssetType,
  getAssetContentHash,
  getFileNameParts,
  validateFileName,
  type Asset,
} from "@webstudio-is/sdk";
import {
  AuthorizationError,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import {
  action as trpcRouteAction,
  config as trpcRouteConfig,
} from "~/routes/trpc.$";
import { appRouter } from "./trcp-router.server";
import {
  createImportBatchAssetsHandler,
  importBatchAssetsInput,
  type ImportBatchAssetsInput,
} from "./page-copy-import.server";
import { getTrpcResponseMeta } from "./trpc-response-meta.server";

const timestamp = "2026-11-17T00:00:00.000Z";

const createTestContext = (overrides: Partial<AppContext> = {}): AppContext =>
  ({
    authorization: {
      type: "user",
      userId: "user-1",
      isLoggedInToBuilder: async () => true,
    },
    apiClient: {
      type: "browser",
      version: undefined,
      contractVersion: undefined,
    },
    postgrest: { client: {} },
    ...overrides,
  }) as unknown as AppContext;

const createImportFixture = ({
  preExistingAssets = [],
  maxUploadSize = 1024 * 1024,
  fetchResource,
  sourceFetchTimeoutMs,
  batchImportTimeoutMs,
  assertApiProjectPermit = async () => undefined,
  hasProjectPermit = async () => true,
}: {
  preExistingAssets?: Asset[];
  maxUploadSize?: number;
  fetchResource?: typeof import("./safe-resource-fetch.server").safeResourceFetch;
  sourceFetchTimeoutMs?: number;
  batchImportTimeoutMs?: number;
  assertApiProjectPermit?: (
    context: AppContext,
    projectId: string,
    permit: string
  ) => Promise<void>;
  hasProjectPermit?: (
    input: { projectId: string; permit: string },
    context: AppContext
  ) => Promise<boolean>;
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

  const handler = createImportBatchAssetsHandler({
    assertApiProjectPermit: assertApiProjectPermit as never,
    hasProjectPermit: hasProjectPermit as never,
    loadAssets: async () => ({
      assets: [...storedAssets.values()],
      assetFolders: [],
    }),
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

  const callImport = (
    assets: Array<{
      sourceId: string;
      url: string;
      type: "image" | "font" | "file" | "video";
      filename: string;
      deduplicate?: boolean;
      preserveFilename?: boolean;
      dimensions?: { width: number; height: number };
    }>,
    options: {
      signal?: AbortSignal;
      ctx?: AppContext;
    } = {}
  ) => {
    const parsed = importBatchAssetsInput.parse({
      projectId: "destination",
      assets,
    }) as ImportBatchAssetsInput;
    const ctx = options.ctx ?? createTestContext({ signal: options.signal });
    return handler({ ctx, input: parsed });
  };

  return {
    handler,
    callImport,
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

test("batch import fetches once per unique URL with bounded concurrency <= 4, processes repeated URLs sequentially, omits credentials, and preserves sourceId order", async () => {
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

  const { callImport, events, storedAssets } = createImportFixture({
    fetchResource,
  });

  const body = await callImport([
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
  ]);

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

  const { callImport } = createImportFixture({ fetchResource });

  await expect(
    callImport([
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
    ])
  ).rejects.toMatchObject({
    code: "INTERNAL_SERVER_ERROR",
    message: "Failed to fetch source asset (502)",
  });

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
    callImport,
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

  await expect(
    callImport([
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
    ])
  ).rejects.toMatchObject({
    code: "INTERNAL_SERVER_ERROR",
    message: "Failed to fetch source asset (500)",
  });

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

  const { callImport, storedAssets, deleteAssetsWithClient, uploadFile } =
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

  const batchA = callImport([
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

  const batchBBody = await callImport([
    {
      sourceId: "b-1",
      url: "https://source.example/first.png",
      type: "image",
      filename: "first.png",
      deduplicate: true,
      preserveFilename: true,
    },
  ]);
  expect(batchBBody.assets[0]?.asset.id).toBe(createdDedupId);

  releaseSecondFetch();
  await expect(batchA).rejects.toMatchObject({
    code: "INTERNAL_SERVER_ERROR",
    message: "Failed to fetch source asset (502)",
  });
  expect(deleteAssetsWithClient).not.toHaveBeenCalled();
  expect(storedAssets.has(createdDedupId!)).toBe(true);
});

test("rejects unsupported schemes, credentials, oversized responses, and private IP targets", async () => {
  const { callImport, fetchResource } = createImportFixture({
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

  await expect(
    callImport([
      {
        sourceId: "s1",
        url: "ftp://source.example/hero.png",
        type: "image",
        filename: "hero.png",
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(fetchResource).not.toHaveBeenCalled();

  await expect(
    callImport([
      {
        sourceId: "s1",
        url: "https://user:pass@source.example/hero.png",
        type: "image",
        filename: "hero.png",
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(fetchResource).not.toHaveBeenCalled();

  await expect(
    callImport([
      {
        sourceId: "s1",
        url: "https://source.example/redirect-to-ftp",
        type: "image",
        filename: "hero.png",
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });

  await expect(
    callImport([
      {
        sourceId: "s1",
        url: "https://source.example/large.png",
        type: "image",
        filename: "large.png",
      },
    ])
  ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });

  const { safeResourceFetch } = await import("./safe-resource-fetch.server");
  const { callImport: callWithRealSafeFetch } = createImportFixture({
    fetchResource: safeResourceFetch,
  });
  await expect(
    callWithRealSafeFetch([
      {
        sourceId: "s1",
        url: "http://127.0.0.1:65530/hero.png",
        type: "image",
        filename: "hero.png",
      },
    ])
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Host is not publicly routable",
  });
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
    callImport,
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

  await expect(
    callImport([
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
    ])
  ).rejects.toMatchObject({
    code: "INTERNAL_SERVER_ERROR",
    message: "Failed to fetch source asset (502)",
  });

  expect(deleteAssetsWithClient).toHaveBeenCalledOnce();
  expect(deleteAssetsWithClient).toHaveBeenCalledWith(
    { projectId: "destination", ids: ["dest-asset-1"] },
    expect.anything()
  );
  expect(storedAssets.has(concurrentAsset.id)).toBe(true);
  expect(storedAssets.has("dest-asset-1")).toBe(false);
});

test("allows edit-only users and browser share tokens with edit permit while rejecting view-only and anonymous callers before fetching", async () => {
  const checkedPermits: string[] = [];
  let userPermits = new Set<"view" | "edit" | "build">(["view", "edit"]);

  const { callImport, fetchResource } = createImportFixture({
    assertApiProjectPermit: async (_ctx, _projectId, permit) => {
      checkedPermits.push(`api:${permit}`);
      if (userPermits.has(permit as "view" | "edit" | "build") === false) {
        throw new AuthorizationError("Forbidden");
      }
    },
    hasProjectPermit: async ({ permit }) => {
      checkedPermits.push(`permit:${permit}`);
      return userPermits.has(permit as "view" | "edit" | "build");
    },
  });

  const sampleAssets = [
    {
      sourceId: "s1",
      url: "https://source.example/hero.png",
      type: "image" as const,
      filename: "hero.png",
    },
  ];

  // Edit-only builder user succeeds with "edit" permit.
  const userResult = await callImport(sampleAssets, {
    ctx: createTestContext({
      authorization: {
        type: "user",
        userId: "user-1",
        sessionCreatedAt: 0,
        isLoggedInToBuilder: async () => true,
      },
    }),
  });
  expect(userResult.assets).toHaveLength(1);
  expect(checkedPermits).toEqual(["api:edit"]);

  // Browser share token with "edit" permit succeeds (Content Edit Mode paste).
  checkedPermits.length = 0;
  const browserShareResult = await callImport(sampleAssets, {
    ctx: createTestContext({
      authorization: {
        type: "token",
        authToken: "share-token",
        ownerId: "owner-1",
      },
      apiClient: {
        type: "browser",
        version: undefined,
        contractVersion: undefined,
      },
    }),
  });
  expect(browserShareResult.assets).toHaveLength(1);
  expect(checkedPermits).toEqual(["permit:edit"]);

  // Non-browser API token uses assertApiProjectPermit(..., "edit").
  checkedPermits.length = 0;
  const apiTokenResult = await callImport(sampleAssets, {
    ctx: createTestContext({
      authorization: {
        type: "token",
        authToken: "api-token",
        ownerId: "owner-1",
      },
      apiClient: {
        type: "unknown",
        version: undefined,
        contractVersion: undefined,
      },
    }),
  });
  expect(apiTokenResult.assets).toHaveLength(1);
  expect(checkedPermits).toEqual(["api:edit"]);

  // View-only user and browser share token are rejected before fetching.
  userPermits = new Set(["view"]);
  vi.mocked(fetchResource).mockClear();

  await expect(
    callImport(sampleAssets, {
      ctx: createTestContext({
        authorization: {
          type: "user",
          userId: "user-1",
          sessionCreatedAt: 0,
          isLoggedInToBuilder: async () => true,
        },
      }),
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  await expect(
    callImport(sampleAssets, {
      ctx: createTestContext({
        authorization: {
          type: "token",
          authToken: "share-token",
          ownerId: "owner-1",
        },
        apiClient: {
          type: "browser",
          version: undefined,
          contractVersion: undefined,
        },
      }),
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  await expect(
    callImport(sampleAssets, {
      ctx: createTestContext({
        authorization: { type: "anonymous" },
      }),
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  expect(fetchResource).not.toHaveBeenCalled();
});

test("processes one URL group sequentially for identical URLs while preserving sourceId mapping and deterministic filenames", async () => {
  const { callImport, events, fetchResource } = createImportFixture();

  const body = await callImport([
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

  expect(fetchResource).toHaveBeenCalledTimes(2);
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
  await expect(
    fixture1.callImport(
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
      { signal: betweenItemsAbort.signal }
    )
  ).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });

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

  await expect(
    fixture2.callImport(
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
      { signal: sameGroupAbort.signal }
    )
  ).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });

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

  const { callImport, deleteAssetsWithClient, storedAssets } =
    createImportFixture({
      fetchResource,
      batchImportTimeoutMs: 20,
    });

  await expect(
    callImport([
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
    ])
  ).rejects.toMatchObject({ code: "TIMEOUT" });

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

  const { callImport } = createImportFixture({
    maxUploadSize: 10,
    fetchResource,
  });

  const okResult = await callImport([
    {
      sourceId: "ok",
      url: "https://source.example/ok.png",
      type: "image",
      filename: "ok.png",
    },
  ]);
  expect(okResult.assets).toHaveLength(1);
  expect(normalCancelSpy).not.toHaveBeenCalled();

  await expect(
    callImport([
      {
        sourceId: "over",
        url: "https://source.example/oversized.png",
        type: "image",
        filename: "oversized.png",
      },
    ])
  ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  expect(cancelSpy).toHaveBeenCalledOnce();
});

test("rejects malformed redirect Location headers with TRPCError rather than uncaught TypeError", async () => {
  const { callImport } = createImportFixture({
    fetchResource: vi.fn(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "http://[::1" },
      });
    }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });

  await expect(
    callImport([
      {
        sourceId: "s1",
        url: "https://source.example/redirect-bad-location",
        type: "image",
        filename: "hero.png",
      },
    ])
  ).rejects.toSatisfy(
    (error: unknown) =>
      error instanceof TRPCError &&
      error.code === "INTERNAL_SERVER_ERROR" &&
      error.message ===
        "Too many or invalid redirects while fetching source asset"
  );
});

test("uses getBrowserAssetFormat for .mov video fallback and rejects mismatched non-video extensions", async () => {
  const { callImport, fetchResource, uploadFile } = createImportFixture();

  const movBody = await callImport([
    {
      sourceId: "src-mov",
      url: "https://source.example/cgi/asset/clip.mov?format=raw",
      type: "video",
      filename: "clip.mov",
      dimensions: { width: 1920, height: 1080 },
    },
  ]);
  expect(movBody.assets[0]?.asset).toMatchObject({
    type: "video",
    format: "quicktime",
    meta: { width: 1920, height: 1080 },
  });

  vi.mocked(fetchResource).mockClear();
  uploadFile.mockClear();

  await expect(
    callImport([
      {
        sourceId: "src-bad-video",
        url: "https://source.example/cgi/asset/photo.png?format=raw",
        type: "video",
        filename: "photo.png",
        dimensions: { width: 640, height: 480 },
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(fetchResource).not.toHaveBeenCalled();
  expect(uploadFile).not.toHaveBeenCalled();

  await expect(
    callImport([
      {
        sourceId: "src-exe-video",
        url: "https://source.example/cgi/asset/bad.exe?format=raw",
        type: "video",
        filename: "bad.exe",
        dimensions: { width: 640, height: 480 },
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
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
    requestAbort.abort();
    return new Response(openBody, { status: 200 });
  }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch;

  const { callImport } = createImportFixture({ fetchResource });

  await expect(
    callImport(
      [
        {
          sourceId: "s1",
          url: "https://source.example/stream.png",
          type: "image",
          filename: "stream.png",
        },
      ],
      { signal: requestAbort.signal }
    )
  ).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });
  expect(cancelSpy).toHaveBeenCalledOnce();
});

test("validates CLI API contract, batch input bounds, tRPC CSRF/CORS protection, and private no-store response metadata", async () => {
  const { callImport } = createImportFixture();

  // Outdated CLI client receives PRECONDITION_FAILED.
  await expect(
    callImport(
      [
        {
          sourceId: "s1",
          url: "https://source.example/hero.png",
          type: "image",
          filename: "hero.png",
        },
      ],
      {
        ctx: createTestContext({
          apiClient: {
            type: "cli",
            version: "0.0.1",
            contractVersion: "outdated",
          },
        }),
      }
    )
  ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

  // Input schema enforces min 1, max 500, and unique sourceIds.
  expect(
    importBatchAssetsInput.safeParse({ projectId: "dest", assets: [] }).success
  ).toBe(false);
  expect(
    importBatchAssetsInput.safeParse({
      projectId: "dest",
      assets: [
        {
          sourceId: "dup",
          url: "https://source.example/a.png",
          type: "image",
          filename: "a.png",
        },
        {
          sourceId: "dup",
          url: "https://source.example/b.png",
          type: "image",
          filename: "b.png",
        },
      ],
    }).success
  ).toBe(false);
  expect(
    importBatchAssetsInput.safeParse({
      projectId: "dest",
      assets: Array.from({ length: 501 }, (_, index) => ({
        sourceId: `s-${index}`,
        url: `https://source.example/${index}.png`,
        type: "image" as const,
        filename: `${index}.png`,
      })),
    }).success
  ).toBe(false);

  // /trpc route blocks cross-origin cookie and CSRF-less cookie mutations.
  await expect(
    trpcRouteAction({
      params: { $: "build.importAssets" },
      context: {},
      request: new Request("https://builder.example/trpc/build.importAssets", {
        method: "POST",
        headers: {
          "sec-fetch-site": "cross-site",
          cookie: "session=abc",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    })
  ).rejects.toSatisfy(
    (error: unknown) => error instanceof Response && error.status === 403
  );

  await expect(
    trpcRouteAction({
      params: { $: "build.importAssets" },
      context: {},
      request: new Request("https://builder.example/trpc/build.importAssets", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    })
  ).rejects.toSatisfy(
    (error: unknown) => error instanceof Response && error.status === 403
  );

  // appRouter wires build.importAssets over tRPC batch HTTP transport and applies private no-store headers.
  const trpcResponse = await fetchRequestHandler({
    req: new Request(
      "https://builder.example/trpc/build.importAssets?batch=1",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          "0": {
            projectId: "dest",
            assets: [],
          },
        }),
      }
    ),
    router: appRouter,
    endpoint: "/trpc",
    batching: { enabled: true },
    responseMeta: (opts) =>
      getTrpcResponseMeta({ ...opts, isProduction: true }),
    createContext: () => createTestContext(),
  });
  expect(trpcResponse.status).toBe(400);
  expect(trpcResponse.headers.get("Cache-Control")).toBe(
    "private, no-store, max-age=0"
  );
  expect(trpcRouteConfig.maxDuration).toBe(150);
});

test("reuses original filename for content-hash deduplication when preserveFilename is false and rejects mismatched types upfront", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const contentHash = await getAssetContentHash(bytes);
  const existingVideo: Asset = {
    id: "existing-video",
    projectId: "dest",
    name: "clip.mp4",
    filename: "clip",
    type: "video",
    format: "mp4",
    size: bytes.byteLength,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 100, height: 100 },
  };
  const { callImport, createUploadTicket, contentHashToAssetId } =
    createImportFixture({
      preExistingAssets: [existingVideo],
      fetchResource: vi.fn(
        async () => new Response(bytes, { status: 200 })
      ) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
    });
  contentHashToAssetId.set(contentHash, existingVideo.id);

  const reused = await callImport([
    {
      sourceId: "src-video",
      url: "https://source.example/clip.mp4",
      type: "video",
      filename: "clip.mp4",
      deduplicate: true,
      preserveFilename: false,
    },
  ]);
  expect(reused.assets[0]?.asset.id).toBe("existing-video");
  expect(createUploadTicket.mock.calls[0]?.[0]).toMatchObject({
    filename: "clip.mp4",
  });

  await expect(
    callImport([
      {
        sourceId: "src-bad",
        url: "https://source.example/image.png",
        type: "file",
        filename: "image.png",
        deduplicate: true,
        preserveFilename: false,
      },
    ])
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

test("canReuseOriginalName matches createUploadTicket root identity (ignores subfolder, non-null description, and matches renamed storage keys)", async () => {
  const bytes = new Uint8Array([9, 8, 7, 6]);
  const conflictingRootImage: Asset = {
    id: "root-conflict-image",
    projectId: "dest",
    name: "hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: bytes.byteLength + 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 100, height: 100 },
  };
  const subfolderImage: Asset = {
    id: "subfolder-image",
    projectId: "dest",
    folderId: "folder-1",
    name: "hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: bytes.byteLength,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 100, height: 100 },
  };
  const describedRootImage: Asset = {
    id: "described-root-image",
    projectId: "dest",
    name: "hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: bytes.byteLength,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: "custom description",
    meta: { width: 100, height: 100 },
  };

  // Subfolder match + conflicting root asset must NOT reuse "hero.png" -> deduplicates to "hero_1.png".
  const subfolderCase = createImportFixture({
    preExistingAssets: [conflictingRootImage, subfolderImage],
    fetchResource: vi.fn(
      async () => new Response(bytes, { status: 200 })
    ) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });
  await subfolderCase.callImport([
    {
      sourceId: "src-image",
      url: "https://source.example/hero.png",
      type: "image",
      filename: "hero.png",
      deduplicate: true,
      preserveFilename: false,
    },
  ]);
  expect(subfolderCase.createUploadTicket.mock.calls[0]?.[0]).toMatchObject({
    filename: "hero_1.png",
  });

  // Root asset with non-null description must NOT reuse "hero.png".
  const descriptionCase = createImportFixture({
    preExistingAssets: [describedRootImage],
    fetchResource: vi.fn(
      async () => new Response(bytes, { status: 200 })
    ) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });
  await descriptionCase.callImport([
    {
      sourceId: "src-image",
      url: "https://source.example/hero.png",
      type: "image",
      filename: "hero.png",
      deduplicate: true,
      preserveFilename: false,
    },
  ]);
  expect(descriptionCase.createUploadTicket.mock.calls[0]?.[0]).toMatchObject({
    filename: "hero_1.png",
  });

  // Root asset with renamed storage key but matching display identity DOES reuse "hero.png".
  const renamedStorageImage: Asset = {
    id: "renamed-storage-image",
    projectId: "dest",
    name: "stored-1-hero.png",
    filename: "hero",
    type: "image",
    format: "png",
    size: bytes.byteLength,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 100, height: 100 },
  };
  const renamedCase = createImportFixture({
    preExistingAssets: [renamedStorageImage],
    fetchResource: vi.fn(
      async () => new Response(bytes, { status: 200 })
    ) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });
  await renamedCase.callImport([
    {
      sourceId: "src-image",
      url: "https://source.example/hero.png",
      type: "image",
      filename: "hero.png",
      deduplicate: true,
      preserveFilename: false,
    },
  ]);
  expect(renamedCase.createUploadTicket.mock.calls[0]?.[0]).toMatchObject({
    filename: "hero.png",
  });
});

test("importBatchAssets chunks rollback deletes and logs per-chunk failures without masking original error", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const deletedChunks: string[][] = [];
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  let importedCount = 0;
  const longPrefix = "a".repeat(240);
  const items = Array.from({ length: 40 }, (_, index) => ({
    sourceId: `src-${index}`,
    url: `https://source.example/file-${index}.png`,
    type: "image" as const,
    filename: `file-${index}.png`,
    deduplicate: false,
    preserveFilename: false,
  }));

  const fixture = createImportFixture({
    fetchResource: vi.fn(async (url) => {
      if (String(url).endsWith("file-39.png")) {
        // Ensure earlier uploads complete and register rollback IDs before failing the last item.
        await new Promise((resolve) => setTimeout(resolve, 25));
        return new Response(null, { status: 500 });
      }
      return new Response(bytes, { status: 200 });
    }) as unknown as typeof import("./safe-resource-fetch.server").safeResourceFetch,
  });
  fixture.uploadFile.mockImplementation(async (name) => {
    const index = importedCount++;
    return {
      id: `${longPrefix}-${index}`,
      projectId: "destination",
      name,
      filename: `file-${index}`,
      type: "image",
      format: "png",
      size: bytes.byteLength,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 10, height: 10 },
    };
  });
  fixture.deleteAssetsWithClient.mockImplementation(async ({ ids }) => {
    deletedChunks.push(ids);
    if (deletedChunks.length === 1) {
      throw new Error("chunk 1 delete failed");
    }
  });

  await expect(fixture.callImport(items)).rejects.toMatchObject({
    code: "INTERNAL_SERVER_ERROR",
  });
  expect(deletedChunks.length).toBeGreaterThan(1);
  expect(deletedChunks.flat()).toHaveLength(39);
  expect(consoleError).toHaveBeenCalled();
  consoleError.mockRestore();
});
