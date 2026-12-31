import { afterEach, beforeEach, describe, test, expect, vi } from "vitest";
import { globalProgress } from "@webstudio-is/design-system";
import { assetType, type Asset } from "@webstudio-is/sdk";
import { createAssetFolderFixture } from "@webstudio-is/sdk/testing";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import { $authToken } from "~/shared/nano-states";
import {
  $assetFolders,
  $assets,
  $pages,
  $project,
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { __testing__, importAssets } from "./upload-assets";

const {
  createSemaphore,
  createUploadTicket,
  deduplicateAssetName,
  getFilesData,
  getUniqueFilesData,
  safeSetAsset,
  submitAssetUpload,
  uploadAssets,
} = __testing__;
const request = vi.fn<typeof fetch>();

registerContainers();

describe("upload-assets", () => {
  beforeEach(() => {
    globalProgress.reset();
    request.mockReset();
    $authToken.set(undefined);
    $project.set(undefined);
    $assetFolders.set(new Map());
    $assets.set(new Map());
    $pages.set(createDefaultPages({ rootInstanceId: "body" }));
    serverSyncStore.transactionManager.currentStack = [];
    serverSyncStore.transactionManager.undoneStack = [];
    serverSyncStore.popAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalProgress.reset();
  });

  test("commits a server-validated collection template repair", () => {
    const configAsset: Asset = {
      id: "config",
      projectId: "project-id",
      name: "collection.json",
      filename: "collection",
      folderId: "posts",
      type: "file",
      format: "json",
      size: 1,
      createdAt: "2026-09-06T00:00:00.000Z",
      meta: {},
    };
    const templateAsset: Asset = {
      ...configAsset,
      id: "template",
      name: "template.mdx",
      filename: "template",
      format: "mdx",
    };
    $project.set({ id: "project-id" } as Project);
    $assetFolders.set(
      new Map([
        [
          "posts",
          createAssetFolderFixture({
            id: "posts",
            name: "Posts",
          }),
        ],
      ])
    );
    $assets.set(new Map([[configAsset.id, configAsset]]));

    safeSetAsset(templateAsset, "project-id");

    expect($assets.get().get(templateAsset.id)).toEqual(templateAsset);
  });

  test("requests upload tickets without client-supplied asset ids", async () => {
    request.mockResolvedValue(
      new Response(
        JSON.stringify({
          assetId: "server-asset-id",
          name: "upload-name",
          deduplicated: false,
        })
      )
    );

    await expect(
      createUploadTicket({
        authToken: "token",
        projectId: "project-id",
        folderId: "folder-id",
        fileOrUrl: new File(["content"], "image.png", { type: "image/png" }),
        assetType: "image",
        request,
      })
    ).resolves.toEqual({
      assetId: "server-asset-id",
      name: "upload-name",
      deduplicated: false,
    });

    expect(request).toHaveBeenCalledOnce();
    const [_url, init] = request.mock.calls[0] as [
      string,
      { body: FormData; headers: Headers },
    ];
    expect(init.body.has("assetId")).toBe(false);
    expect(init.body.get("projectId")).toBe("project-id");
    expect(init.body.get("folderId")).toBe("folder-id");
    expect(init.body.get("type")).toBe("image");
    expect(init.body.get("filename")).toBe("image.png");
    expect(init.body.get("displayFilename")).toBe("image");
    expect(init.body.get("contentHash")).toBeNull();
    expect(init.headers.get("x-auth-token")).toBe("token");
  });

  test.each(assetType.options)(
    "reserves %s assets without changing their type",
    async (type) => {
      request.mockResolvedValue(
        Response.json({
          assetId: "server-asset-id",
          name: "upload-name",
          deduplicated: false,
        })
      );

      await createUploadTicket({
        authToken: "token",
        projectId: "project-id",
        fileOrUrl: new File(["content"], `asset.${type}`),
        assetType: type,
        request,
      });

      const [, init] = request.mock.calls[0] as [string, { body: FormData }];
      expect(init.body.get("type")).toBe(type);
    }
  );

  test("keeps the display name separate from the sanitized storage name", async () => {
    request.mockResolvedValue(
      new Response(
        JSON.stringify({
          assetId: "server-asset-id",
          name: "upload-name",
          deduplicated: false,
        })
      )
    );

    await createUploadTicket({
      authToken: undefined,
      projectId: "project-id",
      fileOrUrl: new File(["content"], "Campaign photo.png", {
        type: "image/png",
      }),
      assetType: "image",
      request,
    });

    const [, init] = request.mock.calls[0] as [string, { body: FormData }];
    expect(init.body.get("filename")).toBe("Campaign_photo.png");
    expect(init.body.get("displayFilename")).toBe("Campaign photo");
  });

  test("keeps collection filenames independent across folders", async () => {
    $assets.set(
      new Map([
        [
          "other-template",
          {
            id: "other-template",
            projectId: "project-id",
            name: "template-storage.mdx",
            filename: "template",
            folderId: "other-folder",
            type: "file",
            format: "mdx",
            size: 1,
            description: null,
            createdAt: "2026-09-03T00:00:00.000Z",
            meta: {},
          } satisfies Asset,
        ],
      ])
    );
    request.mockResolvedValue(
      Response.json({
        assetId: "new-template",
        name: "upload-name",
        deduplicated: false,
      })
    );

    await createUploadTicket({
      authToken: "token",
      projectId: "project-id",
      folderId: "new-folder",
      fileOrUrl: new File([], "template.mdx", { type: "text/mdx" }),
      assetType: "file",
      request,
    });

    const [, init] = request.mock.calls[0] as [string, { body: FormData }];
    expect(init.body.get("filename")).toBe("template.mdx");
  });

  test("imports every asset type through the production upload queue", async () => {
    $project.set({ id: "target-project" } as Project);
    $assets.set(new Map());
    const sources: Asset[] = [
      {
        id: "font",
        projectId: "source-project",
        name: "brand.woff2",
        type: "font",
        format: "woff2",
        size: 1,
        createdAt: "2026-01-01",
        description: "Brand font",
        meta: { family: "Brand", style: "normal", weight: 400 },
      },
      {
        id: "video",
        projectId: "source-project",
        name: "demo.mp4",
        type: "video",
        format: "mp4",
        size: 1,
        createdAt: "2026-01-01",
        meta: { width: 1920, height: 1080 },
      },
      {
        id: "file",
        projectId: "source-project",
        name: "guide.pdf",
        type: "file",
        format: "pdf",
        size: 1,
        createdAt: "2026-01-01",
        meta: {},
      },
    ];
    const importedById = new Map(
      sources.map((asset) => [
        `imported-${asset.id}`,
        { ...asset, id: `imported-${asset.id}`, projectId: "target-project" },
      ])
    );
    const upload: NonNullable<
      NonNullable<Parameters<typeof importAssets>[2]>["upload"]
    > = vi.fn(async (type, [url]) => {
      return new Map([[url, `imported-${type}`]]);
    });
    const waitForUpload = vi.fn(async (assetId: string) => {
      const asset = importedById.get(assetId);
      if (asset === undefined) {
        throw new Error("Missing imported test asset");
      }
      return asset;
    });

    await expect(
      importAssets(
        "target-project",
        sources.map((asset) => ({
          asset,
          url: `https://source.example.com/${asset.name}`,
        })),
        { upload, waitForUpload }
      )
    ).resolves.toEqual(
      new Map(
        sources.map((asset) => [
          asset.id,
          importedById.get(`imported-${asset.id}`),
        ])
      )
    );

    expect(upload).toHaveBeenNthCalledWith(
      1,
      "font",
      [new URL("https://source.example.com/brand.woff2")],
      { preserveFilename: true, projectId: "target-project" }
    );
    expect(upload).toHaveBeenNthCalledWith(
      2,
      "video",
      [new URL("https://source.example.com/demo.mp4")],
      { dimensions: { width: 1920, height: 1080 }, projectId: "target-project" }
    );
    expect(upload).toHaveBeenNthCalledWith(
      3,
      "file",
      [new URL("https://source.example.com/guide.pdf")],
      { projectId: "target-project" }
    );
  });

  test("batches same-type imports so server URL uploads can run concurrently", async () => {
    $project.set({ id: "target-project" } as Project);
    const sources: Asset[] = ["hero.png", "logo.png"].map((name, index) => ({
      id: `source-${index}`,
      projectId: "source-project",
      name,
      type: "image" as const,
      format: "png",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 1, height: 1 },
    }));
    const targetAssets = new Map(
      sources.map((asset) => [
        `target-${asset.id}`,
        { ...asset, id: `target-${asset.id}`, projectId: "target-project" },
      ])
    );
    const upload = vi.fn(
      async (_type, urls: URL[]) =>
        new Map(
          urls.map((url) => [
            url,
            `target-source-${url.pathname.endsWith("hero.png") ? 0 : 1}`,
          ])
        )
    );
    const waitForUpload = vi.fn(async (assetId: string) => {
      const asset = targetAssets.get(assetId);
      if (asset === undefined) {
        throw new Error("Missing imported test asset");
      }
      return asset;
    });

    await expect(
      importAssets(
        "target-project",
        sources.map((asset) => ({
          asset,
          url: `https://source.example.com/${asset.name}`,
        })),
        { upload, waitForUpload }
      )
    ).resolves.toEqual(
      new Map(
        sources.map((asset) => [
          asset.id,
          targetAssets.get(`target-${asset.id}`),
        ])
      )
    );

    expect(upload).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledWith(
      "image",
      [
        new URL("https://source.example.com/hero.png"),
        new URL("https://source.example.com/logo.png"),
      ],
      { preserveFilename: true, projectId: "target-project" }
    );
    expect(waitForUpload).toHaveBeenCalledTimes(2);
  });

  test("uploads server-fetched URLs with bounded concurrency", async () => {
    $project.set({ id: "target-project" } as Project);
    const assetIdsByUploadName = new Map<string, string>();
    let activeUploads = 0;
    let maximumConcurrentUploads = 0;
    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const filename = String(init.body.get("filename"));
        const assetId = `asset-${filename}`;
        const uploadName = `upload-${filename}`;
        assetIdsByUploadName.set(uploadName, assetId);
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }

      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1);
      const assetId =
        uploadName === undefined
          ? undefined
          : assetIdsByUploadName.get(uploadName);
      if (assetId === undefined || uploadName === undefined) {
        throw new Error(`Unexpected upload request: ${String(requestInfo)}`);
      }
      activeUploads += 1;
      maximumConcurrentUploads = Math.max(
        maximumConcurrentUploads,
        activeUploads
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeUploads -= 1;
      const filename = uploadName.replace("upload-", "");
      const asset: Asset = {
        id: assetId,
        projectId: "target-project",
        name: filename,
        type: "image",
        format: "png",
        size: 1,
        createdAt: "2026-01-01",
        description: null,
        meta: { width: 1, height: 1 },
      };
      return Response.json({ uploadedAssets: [asset], deduplicated: false });
    });

    const urls = Array.from(
      { length: 7 },
      (_, index) => new URL(`https://source.example.com/image-${index}.png`)
    );
    const imported = await uploadAssets(
      "image",
      urls,
      { preserveFilename: true },
      { request }
    );

    expect(imported.size).toBe(urls.length);
    expect(maximumConcurrentUploads).toBe(4);
  });

  test("never exceeds bounded concurrency of 4 across queued waiters and overlapping callers", async () => {
    const runWithSlot = createSemaphore(4);
    let active = 0;
    let maxActive = 0;
    const releaseHolders: (() => void)[] = [];

    const startTask = (hold: boolean) =>
      runWithSlot(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        if (hold) {
          await new Promise<void>((resolve) => {
            releaseHolders.push(resolve);
          });
        } else {
          await Promise.resolve();
        }
        active -= 1;
      });

    const firstFour = [
      startTask(true),
      startTask(true),
      startTask(true),
      startTask(true),
    ];
    const fifthWaiter = startTask(false);

    await vi.waitFor(() => {
      expect(releaseHolders).toHaveLength(4);
    });
    expect(active).toBe(4);

    // Release one holder and schedule a sixth caller right between release()
    // waking the fifth waiter and the fifth waiter's microtask resuming.
    releaseHolders.shift()!();
    const sixthCaller = new Promise<void>((resolve, reject) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          startTask(true).then(resolve, reject);
        });
      });
    });

    await vi.waitFor(() => {
      expect(releaseHolders.length).toBeGreaterThanOrEqual(4);
    });
    for (const release of releaseHolders.splice(0)) {
      release();
    }
    await Promise.all([...firstFour, fifthWaiter, sixthCaller]);
    expect(maxActive).toBe(4);
    expect(active).toBe(0);
  });

  test("aborts remaining import groups and does not upload to the new project after a project switch", async () => {
    $project.set({ id: "target-project" } as Project);
    const imageAsset: Asset = {
      id: "source-image",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 1, height: 1 },
    };
    const fontAsset: Asset = {
      id: "source-font",
      projectId: "source-project",
      name: "brand.woff2",
      type: "font",
      format: "woff2",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: { family: "Brand", style: "normal", weight: 400 },
    };

    let resolveFirstGroup!: (value: Map<URL, string>) => void;
    const upload = vi.fn(
      (
        _type: Parameters<typeof uploadAssets>[0],
        urls: URL[],
        options: Parameters<typeof uploadAssets>[2]
      ) => {
        if (upload.mock.calls.length === 1) {
          expect(options?.projectId).toBe("target-project");
          return new Promise<Map<URL, string>>((resolve) => {
            resolveFirstGroup = resolve;
          });
        }
        return Promise.resolve(
          new Map(urls.map((url) => [url, "should-not-run"]))
        );
      }
    );
    const waitForUpload = vi.fn();

    const pendingImport = importAssets(
      "target-project",
      [
        { asset: imageAsset, url: "https://source.example.com/hero.png" },
        { asset: fontAsset, url: "https://source.example.com/brand.woff2" },
      ],
      { upload, waitForUpload }
    );

    await vi.waitFor(() => {
      expect(upload).toHaveBeenCalledOnce();
    });

    // Switch project while group one is still pending.
    $project.set({ id: "other-project" } as Project);
    resolveFirstGroup(
      new Map([[new URL("https://source.example.com/hero.png"), "target-img"]])
    );

    await expect(pendingImport).rejects.toThrow(
      "Project changed while importing assets"
    );
    expect(upload).toHaveBeenCalledOnce();
    expect(waitForUpload).not.toHaveBeenCalled();
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });

    // Also verify uploadAssets refuses to upload when captured projectId differs from $project.
    const skipped = await uploadAssets(
      "font",
      [new URL("https://source.example.com/brand.woff2")],
      { preserveFilename: true, projectId: "target-project" },
      { request }
    );
    expect(skipped.size).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });

  test("keeps local File uploads serial across overlapping calls", async () => {
    $project.set({ id: "target-project" } as Project);
    const events: string[] = [];
    let activeRequests = 0;
    let maxConcurrentRequests = 0;
    request.mockImplementation(async (requestInfo, init) => {
      activeRequests += 1;
      maxConcurrentRequests = Math.max(maxConcurrentRequests, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 10));
      try {
        if (init?.body instanceof FormData) {
          const filename = String(init.body.get("filename"));
          events.push(`ticket:${filename}`);
          return Response.json({
            assetId: `asset-${filename}`,
            name: `upload-${filename}`,
            deduplicated: false,
          });
        }
        const uploadName = new URL(
          String(requestInfo),
          window.location.origin
        ).pathname
          .split("/")
          .at(-1)!;
        const filename = uploadName.replace("upload-", "");
        events.push(`upload:${filename}`);
        return Response.json({
          uploadedAssets: [
            {
              id: `asset-${filename}`,
              projectId: "target-project",
              name: filename,
              type: "image",
              format: "png",
              size: 4,
              createdAt: "2026-01-01",
              description: null,
              meta: { width: 1, height: 1 },
            } satisfies Asset,
          ],
          deduplicated: false,
        });
      } finally {
        activeRequests -= 1;
      }
    });

    const firstFile = new File(["first"], "first.png", { type: "image/png" });
    const secondFile = new File(["second"], "second.png", {
      type: "image/png",
    });

    const [firstResult, secondResult] = await Promise.all([
      uploadAssets("image", [firstFile], {}, { request }),
      uploadAssets("image", [secondFile], {}, { request }),
    ]);

    expect(firstResult.get(firstFile)).toBe("asset-first.png");
    expect(secondResult.get(secondFile)).toBe("asset-second.png");
    expect(maxConcurrentRequests).toBe(1);
    expect(events).toEqual([
      "ticket:first.png",
      "upload:first.png",
      "ticket:second.png",
      "upload:second.png",
    ]);
  });

  test("deduplicates overlapping concurrent URL uploads and keeps filenames distinct when not preserved", async () => {
    $project.set({ id: "target-project" } as Project);
    const ticketFilenames: string[] = [];
    let releaseTicket!: () => void;
    const ticketGate = new Promise<void>((resolve) => {
      releaseTicket = resolve;
    });
    const assetsByUploadName = new Map<string, Asset>();

    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const filename = String(init.body.get("filename"));
        ticketFilenames.push(filename);
        await ticketGate;
        const assetId = `asset-${ticketFilenames.length}-${filename}`;
        const uploadName = `upload-${ticketFilenames.length}-${filename}`;
        assetsByUploadName.set(uploadName, {
          id: assetId,
          projectId: "target-project",
          name: filename,
          type: "image",
          format: "png",
          size: 1,
          createdAt: "2026-01-01",
          description: null,
          meta: { width: 1, height: 1 },
        });
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      const asset = assetsByUploadName.get(uploadName);
      if (asset === undefined) {
        throw new Error(`Unexpected upload request: ${String(requestInfo)}`);
      }
      return Response.json({ uploadedAssets: [asset], deduplicated: false });
    });

    const sharedUrl = new URL("https://source.example.com/photo.png");
    const otherSameNameUrl = new URL("https://other.example.com/photo.png");

    const firstCall = uploadAssets("image", [sharedUrl], {}, { request });
    const secondCall = uploadAssets(
      "image",
      [new URL(sharedUrl.href), otherSameNameUrl],
      {},
      { request }
    );

    await vi.waitFor(() => {
      expect(ticketFilenames).toHaveLength(2);
    });
    expect(ticketFilenames).toEqual(["photo.png", "photo_1.png"]);
    releaseTicket();

    const [firstResult, secondResult] = await Promise.all([
      firstCall,
      secondCall,
    ]);
    expect(firstResult.get(sharedUrl)).toBe(
      secondResult.get([...secondResult.keys()][0]!)
    );
    expect(secondResult.size).toBe(2);
  });

  test("deduplicates overlapping queued URL uploads without double uploading", async () => {
    const projectId = "queued-url-dedup-project";
    $project.set({ id: projectId } as Project);
    const ticketFilenames: string[] = [];
    const uploadedNames: string[] = [];
    let releaseBlockedSlots!: () => void;
    const blockedSlotsGate = new Promise<void>((resolve) => {
      releaseBlockedSlots = resolve;
    });
    const assetsByUploadName = new Map<string, Asset>();

    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const filename = String(init.body.get("filename"));
        ticketFilenames.push(filename);
        if (filename !== "shared.png") {
          await blockedSlotsGate;
        }
        const assetId = `asset-${filename}`;
        const uploadName = `upload-${filename}`;
        assetsByUploadName.set(uploadName, {
          id: assetId,
          projectId,
          name: filename,
          type: "image",
          format: "png",
          size: 1,
          createdAt: "2026-01-01",
          description: null,
          meta: { width: 1, height: 1 },
        });
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      uploadedNames.push(uploadName);
      const asset = assetsByUploadName.get(uploadName);
      if (asset === undefined) {
        throw new Error(`Unexpected upload request: ${String(requestInfo)}`);
      }
      return Response.json({ uploadedAssets: [asset], deduplicated: false });
    });

    const sharedUrl = new URL("https://source.example.com/shared.png");
    const overlappingSharedUrl = new URL(sharedUrl.href);
    const firstBatch = uploadAssets(
      "image",
      [
        new URL("https://source.example.com/1.png"),
        new URL("https://source.example.com/2.png"),
        new URL("https://source.example.com/3.png"),
        new URL("https://source.example.com/4.png"),
        sharedUrl,
      ],
      {},
      { request }
    );

    // Wait until all 4 URL semaphore slots are occupied so sharedUrl is still queued.
    await vi.waitFor(() => {
      expect(ticketFilenames).toHaveLength(4);
    });

    const secondCall = uploadAssets(
      "image",
      [overlappingSharedUrl],
      {},
      { request }
    );

    const revokeObjectURL = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    await vi.waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalledWith(overlappingSharedUrl.href);
    });

    releaseBlockedSlots();

    const [firstResult, secondResult] = await Promise.all([
      firstBatch,
      secondCall,
    ]);

    expect(
      ticketFilenames.filter((name) => name === "shared.png")
    ).toHaveLength(1);
    expect(
      uploadedNames.filter((name) => name === "upload-shared.png")
    ).toHaveLength(1);
    expect(firstResult.get(sharedUrl)).toBe("asset-shared.png");
    expect(secondResult.get(overlappingSharedUrl)).toBe("asset-shared.png");
  });

  test("deduplicates overlapping queued File uploads without double uploading", async () => {
    $project.set({ id: "target-project" } as Project);
    const ticketFilenames: string[] = [];
    const uploadedNames: string[] = [];
    let releaseFirstFile!: () => void;
    const firstFileGate = new Promise<void>((resolve) => {
      releaseFirstFile = resolve;
    });
    const assetsByUploadName = new Map<string, Asset>();

    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const filename = String(init.body.get("filename"));
        ticketFilenames.push(filename);
        const assetId = `asset-${filename}`;
        const uploadName = `upload-${filename}`;
        assetsByUploadName.set(uploadName, {
          id: assetId,
          projectId: "target-project",
          name: filename,
          type: "image",
          format: "png",
          size: 4,
          createdAt: "2026-01-01",
          description: null,
          meta: { width: 1, height: 1 },
        });
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      uploadedNames.push(uploadName);
      if (uploadName === "upload-first.png") {
        await firstFileGate;
      }
      const asset = assetsByUploadName.get(uploadName);
      if (asset === undefined) {
        throw new Error(`Unexpected upload request: ${String(requestInfo)}`);
      }
      return Response.json({ uploadedAssets: [asset], deduplicated: false });
    });

    const firstFile = new File(["one"], "first.png", { type: "image/png" });
    const sharedFile = new File(["shared"], "shared.png", {
      type: "image/png",
    });
    const overlappingSharedFile = new File(["shared"], "shared.png", {
      type: "image/png",
    });

    const firstCall = uploadAssets(
      "image",
      [firstFile, sharedFile],
      {},
      { request }
    );

    await vi.waitFor(() => {
      expect(uploadedNames).toContain("upload-first.png");
    });

    const secondCall = uploadAssets(
      "image",
      [overlappingSharedFile],
      {},
      { request }
    );

    // Let secondCall finish hashing overlappingSharedFile while first.png still holds the serial queue.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ticketFilenames).toEqual(["first.png"]);

    releaseFirstFile();

    const [firstResult, secondResult] = await Promise.all([
      firstCall,
      secondCall,
    ]);

    expect(
      ticketFilenames.filter((name) => name === "shared.png")
    ).toHaveLength(1);
    expect(
      uploadedNames.filter((name) => name === "upload-shared.png")
    ).toHaveLength(1);
    expect(firstResult.get(sharedFile)).toBe("asset-shared.png");
    expect(secondResult.get(overlappingSharedFile)).toBe("asset-shared.png");
  });

  test("does not return deleted asset IDs from failed uploads to caller or overlapping waiters", async () => {
    $project.set({ id: "target-project" } as Project);
    let releaseSubmitUpload!: () => void;
    const submitUploadGate = new Promise<void>((resolve) => {
      releaseSubmitUpload = resolve;
    });
    let submitCalls = 0;

    request.mockImplementation(async (_requestInfo, init) => {
      if (init?.body instanceof FormData) {
        return Response.json({
          assetId: "deleted-asset-id",
          name: "upload-fail.png",
          deduplicated: false,
        });
      }
      submitCalls += 1;
      await submitUploadGate;
      return Response.json({ errors: "Storage failed" });
    });

    const firstUrl = new URL("https://source.example.com/fail.png");
    const secondUrl = new URL(firstUrl.href);

    const firstCall = uploadAssets("image", [firstUrl], {}, { request });
    await vi.waitFor(() => {
      expect(submitCalls).toBe(1);
    });

    // Overlapping caller arrives while first upload is in $uploadingFilesDataStore and inFlightUploadsByKey.
    const secondCall = uploadAssets("image", [secondUrl], {}, { request });
    await new Promise((resolve) => setTimeout(resolve, 20));

    releaseSubmitUpload();

    const [firstResult, secondResult] = await Promise.all([
      firstCall,
      secondCall,
    ]);

    expect(firstResult.size).toBe(0);
    expect(secondResult.size).toBe(0);
    expect($assets.get().has("deleted-asset-id")).toBe(false);
  });

  test("returns an empty map and fails progress when uploadedAssets response is empty", async () => {
    $project.set({ id: "target-project" } as Project);
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });
    request.mockImplementation(async (_requestInfo, init) => {
      if (init?.body instanceof FormData) {
        return Response.json({
          assetId: "empty-result-id",
          name: "upload-empty.png",
          deduplicated: false,
        });
      }
      return Response.json({ uploadedAssets: [], deduplicated: false });
    });

    try {
      const result = await uploadAssets(
        "image",
        [new URL("https://source.example.com/empty.png")],
        {},
        { request }
      );
      expect(result.size).toBe(0);
      expect(seenValues).not.toContain(100);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });

  test("returns an empty map and fails progress when project switches mid-upload before completion", async () => {
    $project.set({ id: "target-project" } as Project);
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });
    let releaseSubmitUpload!: () => void;
    const submitUploadGate = new Promise<void>((resolve) => {
      releaseSubmitUpload = resolve;
    });
    let submitStarted = false;

    request.mockImplementation(async (_requestInfo, init) => {
      if (init?.body instanceof FormData) {
        return Response.json({
          assetId: "switched-project-asset",
          name: "upload-switched.png",
          deduplicated: false,
        });
      }
      submitStarted = true;
      await submitUploadGate;
      return Response.json({
        uploadedAssets: [
          {
            id: "switched-project-asset",
            projectId: "target-project",
            name: "switched.png",
            type: "image",
            format: "png",
            size: 1,
            createdAt: "2026-01-01",
            description: null,
            meta: { width: 1, height: 1 },
          } satisfies Asset,
        ],
        deduplicated: false,
      });
    });

    try {
      const pending = uploadAssets(
        "image",
        [new URL("https://source.example.com/switched.png")],
        {},
        { request }
      );
      await vi.waitFor(() => {
        expect(submitStarted).toBe(true);
      });

      $project.set({ id: "other-project" } as Project);
      releaseSubmitUpload();

      const result = await pending;
      expect(result.size).toBe(0);
      expect($assets.get().has("switched-project-asset")).toBe(false);
      expect(seenValues).not.toContain(100);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });

  test("scopes in-flight deduplication and filename reservations by destination project", async () => {
    const ticketRequests: { projectId: string; filename: string }[] = [];
    let releaseProjectATicket!: () => void;
    const projectATicketGate = new Promise<void>((resolve) => {
      releaseProjectATicket = resolve;
    });
    let releaseProjectAUpload!: () => void;
    const projectAUploadGate = new Promise<void>((resolve) => {
      releaseProjectAUpload = resolve;
    });
    let holdProjectATicket = true;

    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const projectId = String(init.body.get("projectId"));
        const filename = String(init.body.get("filename"));
        ticketRequests.push({ projectId, filename });
        if (projectId === "project-a" && holdProjectATicket) {
          await projectATicketGate;
        }
        return Response.json({
          assetId: `asset-${projectId}`,
          name: `upload-${projectId}`,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      const projectId = uploadName.replace("upload-", "");
      if (projectId === "project-a") {
        await projectAUploadGate;
      }
      return Response.json({
        uploadedAssets: [
          {
            id: `asset-${projectId}`,
            projectId,
            name: "photo.png",
            type: "image",
            format: "png",
            size: 1,
            createdAt: "2026-01-01",
            description: null,
            meta: { width: 1, height: 1 },
          } satisfies Asset,
        ],
        deduplicated: false,
      });
    });

    const sharedUrl = new URL("https://source.example.com/photo.png");

    // 1) Project A is awaiting createUploadTicket; switch to B and upload same URL to root.
    $project.set({ id: "project-a" } as Project);
    const projectATicketCall = uploadAssets(
      "image",
      [sharedUrl],
      {},
      { request }
    );
    await vi.waitFor(() => {
      expect(ticketRequests).toHaveLength(1);
    });

    $project.set({ id: "project-b" } as Project);
    const projectBCall = uploadAssets(
      "image",
      [new URL(sharedUrl.href)],
      {},
      { request }
    );
    const projectBResult = await projectBCall;
    expect([...projectBResult.values()]).toEqual(["asset-project-b"]);
    expect(ticketRequests).toEqual([
      { projectId: "project-a", filename: "photo.png" },
      { projectId: "project-b", filename: "photo.png" },
    ]);

    releaseProjectATicket();
    await projectATicketCall;

    // 2) Project A enters $uploadingFilesDataStore (awaiting submitAssetUpload), then switch to B.
    holdProjectATicket = false;
    const secondUrl = new URL("https://source.example.com/second.png");
    $project.set({ id: "project-a" } as Project);
    const projectAUploadCall = uploadAssets(
      "image",
      [secondUrl],
      {},
      { request }
    );
    await vi.waitFor(() => {
      expect(
        request.mock.calls.some(([info]) =>
          String(info).includes("upload-project-a")
        )
      ).toBe(true);
    });

    $project.set({ id: "project-b" } as Project);
    const projectBSecondUrl = new URL(secondUrl.href);
    const projectBSecondResult = await uploadAssets(
      "image",
      [projectBSecondUrl],
      {},
      { request }
    );
    expect(projectBSecondResult.get(projectBSecondUrl)).toBe("asset-project-b");
    expect(ticketRequests[3]).toEqual({
      projectId: "project-b",
      filename: "second.png",
    });

    releaseProjectAUpload();
    await projectAUploadCall;
  });

  test("reports global progress for uploads and cleans up on error or overlapping completion", async () => {
    $project.set({ id: "target-project" } as Project);
    let rejectFirstUpload!: (reason: unknown) => void;
    request.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirstUpload = reject;
        })
    );

    const failedUpload = uploadAssets(
      "image",
      [new URL("https://source.example.com/fail.png")],
      {},
      { request }
    );
    await vi.waitFor(() => {
      expect(globalProgress.getSnapshot().activeCount).toBe(1);
    });
    expect(globalProgress.getSnapshot().value).toBeGreaterThan(0);

    rejectFirstUpload(new Error("Network error"));
    await failedUpload;
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });

    let releaseA!: () => void;
    let releaseB!: () => void;
    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        const filename = String(init.body.get("filename"));
        return Response.json({
          assetId: `asset-${filename}`,
          name: `upload-${filename}`,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      if (uploadName === "upload-a.png") {
        await new Promise<void>((resolve) => {
          releaseA = resolve;
        });
      } else {
        await new Promise<void>((resolve) => {
          releaseB = resolve;
        });
      }
      const filename = uploadName.replace("upload-", "");
      return Response.json({
        uploadedAssets: [
          {
            id: `asset-${filename}`,
            projectId: "target-project",
            name: filename,
            type: "image",
            format: "png",
            size: 1,
            createdAt: "2026-01-01",
            description: null,
            meta: { width: 1, height: 1 },
          } satisfies Asset,
        ],
        deduplicated: false,
      });
    });

    const uploadA = uploadAssets(
      "image",
      [new URL("https://source.example.com/a.png")],
      { preserveFilename: true },
      { request }
    );
    const uploadB = uploadAssets(
      "image",
      [new URL("https://source.example.com/b.png")],
      { preserveFilename: true },
      { request }
    );

    await vi.waitFor(() => {
      expect(releaseA).toBeTypeOf("function");
      expect(releaseB).toBeTypeOf("function");
    });
    expect(globalProgress.getSnapshot().activeCount).toBe(2);

    releaseA();
    await uploadA;
    expect(globalProgress.getSnapshot().activeCount).toBe(1);
    expect(globalProgress.getSnapshot().value).toBeGreaterThan(0);

    releaseB();
    await uploadB;
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
  });

  test("uploads cross-deployment assets when destination metadata matches", async () => {
    $project.set({ id: "target-project" } as Project);
    const sourceAsset = {
      id: "shared-id",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 100 },
    } satisfies Asset;
    const existingAsset = {
      ...sourceAsset,
      projectId: "target-project",
    } satisfies Asset;
    const importedAsset = {
      ...sourceAsset,
      id: "imported-id",
      projectId: "target-project",
    } satisfies Asset;
    $assets.set(new Map([[existingAsset.id, existingAsset]]));
    const upload = vi.fn(async (_type, [url]: URL[]) => {
      return new Map([[url, importedAsset.id]]);
    });
    const waitForUpload = vi.fn(async () => importedAsset);

    await expect(
      importAssets(
        "target-project",
        [
          {
            asset: sourceAsset,
            url: "https://source.example.com/cgi/image/hero.png?format=raw",
          },
        ],
        { upload, waitForUpload }
      )
    ).resolves.toEqual(new Map([[sourceAsset.id, importedAsset]]));

    expect(upload).toHaveBeenCalledOnce();
    expect(waitForUpload).toHaveBeenCalledWith(importedAsset.id);
  });

  test.each(["md", "mdx", "json"])(
    "imports mutable %s documents without deduplicating them",
    async (format) => {
      $project.set({ id: "target-project" } as Project);
      const sourceAsset = {
        id: "article",
        projectId: "source-project",
        name: `article.${format}`,
        type: "file",
        format,
        size: 1,
        createdAt: "2026-01-01",
        description: null,
        meta: {},
      } satisfies Asset;
      const importedAsset = {
        ...sourceAsset,
        id: "article-copy",
        projectId: "target-project",
      } satisfies Asset;
      const upload = vi.fn(async (_type, [url]: URL[]) => {
        return new Map([[url, importedAsset.id]]);
      });
      const waitForUpload = vi.fn(async () => importedAsset);
      const url = new URL(`https://source.example.com/article.${format}`);

      await importAssets(
        "target-project",
        [{ asset: sourceAsset, url: url.href }],
        { upload, waitForUpload }
      );

      expect(upload).toHaveBeenCalledWith("file", [url], {
        deduplicate: false,
        projectId: "target-project",
      });
    }
  );

  test("uploads mutable sources sharing a URL as distinct destination assets when deduplicate is false", async () => {
    $project.set({ id: "target-project" } as Project);
    const sharedUrl = "https://source.example.com/post.md";
    const sources: Asset[] = ["source-1", "source-2"].map((id) => ({
      id,
      projectId: "source-project",
      name: "post.md",
      type: "file",
      format: "md",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: {},
    }));
    let nextAssetIndex = 0;
    const assetsByUploadName = new Map<string, Asset>();
    request.mockImplementation(async (requestInfo, init) => {
      if (init?.body instanceof FormData) {
        expect(init.body.has("sourceUrl")).toBe(false);
        expect(init.body.has("contentHash")).toBe(false);
        nextAssetIndex += 1;
        const assetId = `target-asset-${nextAssetIndex}`;
        const uploadName = `upload-${nextAssetIndex}-${String(init.body.get("filename"))}`;
        assetsByUploadName.set(uploadName, {
          id: assetId,
          projectId: "target-project",
          name: String(init.body.get("filename")),
          type: "file",
          format: "md",
          size: 1,
          createdAt: "2026-01-01",
          description: null,
          meta: {},
        });
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }
      const uploadName = new URL(
        String(requestInfo),
        window.location.origin
      ).pathname
        .split("/")
        .at(-1)!;
      const asset = assetsByUploadName.get(uploadName);
      if (asset === undefined) {
        throw new Error(`Unexpected upload request: ${String(requestInfo)}`);
      }
      return Response.json({ uploadedAssets: [asset], deduplicated: false });
    });

    const imported = await importAssets(
      "target-project",
      sources.map((asset) => ({ asset, url: sharedUrl })),
      {
        upload: (type, urls, options) =>
          uploadAssets(type, urls, options, { request }),
      }
    );

    expect(nextAssetIndex).toBe(2);
    const firstImported = imported.get("source-1");
    const secondImported = imported.get("source-2");
    expect(firstImported?.id).toBeDefined();
    expect(secondImported?.id).toBeDefined();
    expect(firstImported?.id).not.toBe(secondImported?.id);
    expect(new Set([firstImported?.id, secondImported?.id])).toEqual(
      new Set(["target-asset-1", "target-asset-2"])
    );
  });

  test("reuses matching assets from the current deployment", async () => {
    $project.set({ id: "target-project" } as Project);
    const existingAsset = {
      id: "existing-id",
      projectId: "target-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 1,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 100 },
    } satisfies Asset;
    $assets.set(new Map([[existingAsset.id, existingAsset]]));
    const upload = vi.fn();
    const waitForUpload = vi.fn();

    await expect(
      importAssets(
        "target-project",
        [
          {
            asset: existingAsset,
            url: `${window.location.origin}/cgi/image/hero.png?format=raw`,
          },
        ],
        { upload, waitForUpload }
      )
    ).resolves.toEqual(new Map([[existingAsset.id, existingAsset]]));

    expect(upload).not.toHaveBeenCalled();
    expect(waitForUpload).not.toHaveBeenCalled();
  });

  test("requests content deduplication when importing an image again", async () => {
    $project.set({ id: "target-project" } as Project);
    const sourceAsset = {
      id: "source-image",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 4,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 100 },
    } satisfies Asset;
    const targetAsset = {
      ...sourceAsset,
      id: "target-image",
      projectId: "target-project",
      name: "stored-hero.png",
    } satisfies Asset;
    $assets.set(new Map([[targetAsset.id, targetAsset]]));
    const url = "https://source.example.com/cgi/image/hero.png?format=raw";
    const upload = vi.fn(
      async (
        _type: string,
        [sourceUrl]: URL[],
        _options?: { preserveFilename?: boolean }
      ) => new Map([[sourceUrl, targetAsset.id]])
    );
    const waitForUpload = vi.fn(async () => targetAsset);

    const imported = await importAssets(
      "target-project",
      [{ asset: sourceAsset, url }],
      { upload, waitForUpload }
    );

    expect(imported.get(sourceAsset.id)).toEqual(targetAsset);
    expect(upload).toHaveBeenCalledOnce();
    const [type, [sourceUrl], options] = upload.mock.calls[0];
    expect(type).toBe("image");
    expect(sourceUrl.href).toBe(url);
    expect(options).toEqual({
      preserveFilename: true,
      projectId: "target-project",
    });
  });

  test("passes the existing browser content hash to the shared upload ticket", async () => {
    const existingAsset: Asset = {
      id: "existing-asset-id",
      projectId: "project-id",
      name: "existing-name",
      filename: "image",
      type: "image",
      format: "png",
      size: 7,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 1, height: 1 },
    };
    request.mockResolvedValue(
      new Response(
        JSON.stringify({
          assetId: "existing-asset-id",
          name: "existing-name",
          deduplicated: true,
          asset: existingAsset,
        })
      )
    );

    await expect(
      createUploadTicket({
        authToken: "token",
        projectId: "project-id",
        fileOrUrl: new File(["content"], "image.png", {
          type: "image/png",
        }),
        contentHash: "a".repeat(64),
        assetType: "image",
        request,
      })
    ).resolves.toEqual({
      assetId: "existing-asset-id",
      name: "existing-name",
      deduplicated: true,
      asset: existingAsset,
    });

    const [, init] = request.mock.calls[0] as [string, { body: FormData }];
    expect(init.body.get("contentHash")).toBe("a".repeat(64));
  });

  test("can reserve an independent asset with identical content", async () => {
    request.mockResolvedValue(
      Response.json({
        assetId: "new-asset-id",
        name: "new-name",
        deduplicated: false,
      })
    );

    await createUploadTicket({
      authToken: "token",
      projectId: "project-id",
      fileOrUrl: new File([], "empty.mdx", { type: "text/mdx" }),
      contentHash: "a".repeat(64),
      deduplicate: false,
      assetType: "file",
      request,
    });

    const [, init] = request.mock.calls[0] as [string, { body: FormData }];
    expect(init.body.get("contentHash")).toBeNull();
  });

  test("reports non-error upload failures", async () => {
    request.mockRejectedValue("network down");
    const onCompleted = vi.fn();
    const onError = vi.fn();

    await submitAssetUpload({
      authToken: undefined,
      uploadName: "upload-name",
      fileOrUrl: new URL("https://example.com/image.png"),
      onCompleted,
      onError,
      request,
    });

    expect(onCompleted).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("network down");
  });

  test("marks URL uploads separately from JSON file uploads", async () => {
    request.mockResolvedValue(
      Response.json({ uploadedAssets: [{ id: "asset" }] })
    );

    await submitAssetUpload({
      authToken: undefined,
      uploadName: "upload-name",
      fileOrUrl: new URL("https://example.com/image.png"),
      onCompleted: vi.fn(),
      onError: vi.fn(),
      request,
    });

    const [, init] = request.mock.calls[0] as [string, { headers: Headers }];
    expect(init.headers.get("x-webstudio-asset-source")).toBe("url");
  });

  test("passes source video dimensions with URL uploads", async () => {
    request.mockResolvedValue(
      Response.json({ uploadedAssets: [{ id: "asset" }] })
    );

    await submitAssetUpload({
      authToken: undefined,
      uploadName: "video.mp4",
      fileOrUrl: new URL("https://example.com/video.mp4"),
      width: 1920,
      height: 1080,
      onCompleted: vi.fn(),
      onError: vi.fn(),
      request,
    });

    expect(request.mock.calls[0]?.[0]).toBe(
      "/rest/assets/uploads/video.mp4?width=1920&height=1080"
    );
  });

  test("keeps the selected folder throughout upload preparation", async () => {
    const [fileData] = await getFilesData(
      "image",
      [new URL("https://example.com/image.png")],
      "folder-id"
    );

    expect(fileData).toMatchObject({
      source: "url",
      folderId: "folder-id",
      url: "https://example.com/image.png",
    });
  });

  test("prepares one content hash for fingerprinting and server deduplication", async () => {
    const [fileData] = await getFilesData(
      "image",
      [new File(["hello"], "image.png", { type: "image/png" })],
      undefined,
      () => "blob:test"
    );

    const contentHash =
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    expect(fileData).toMatchObject({
      source: "file",
      contentHash,
      fingerprintId: JSON.stringify(["image.png", contentHash]),
    });
  });

  test("sends the source URL and stable filename for server content deduplication", async () => {
    const existingAsset: Asset = {
      id: "existing",
      projectId: "target-project",
      name: "hero.svg",
      type: "image",
      format: "svg",
      size: 4,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 100 },
    };
    $assets.set(new Map([[existingAsset.id, existingAsset]]));
    request.mockResolvedValue(
      Response.json({
        assetId: "existing",
        name: "hero.svg",
        deduplicated: true,
        asset: existingAsset,
      })
    );
    await createUploadTicket({
      authToken: "token",
      projectId: "target-project",
      fileOrUrl: new URL(
        "https://source.example.com/cgi/asset/hero.svg?format=raw"
      ),
      preserveFilename: true,
      assetType: "image",
      request,
    });
    const [_url, init] = request.mock.calls[0] as [string, { body: FormData }];
    expect(init.body.get("filename")).toBe("hero.svg");
    expect(init.body.get("sourceUrl")).toBe(
      "https://source.example.com/cgi/asset/hero.svg?format=raw"
    );
  });

  test("preserves identical file content with different filenames", async () => {
    const filesData = await getFilesData(
      "image",
      [
        new File(["same"], "first.png", { type: "image/png" }),
        new File(["same"], "second.png", { type: "image/png" }),
      ],
      undefined,
      (file) => `blob:${file instanceof File ? file.name : "unknown"}`
    );
    const revokeObjectURL = vi.fn();

    const uniqueFilesData = getUniqueFilesData(filesData, revokeObjectURL);

    expect(uniqueFilesData.size).toBe(2);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  test("deduplicates identical content with the same filename", async () => {
    let objectUrlIndex = 0;
    const filesData = await getFilesData(
      "image",
      [
        new File(["same"], "image.png", { type: "image/png" }),
        new File(["same"], "image.png", { type: "image/png" }),
      ],
      undefined,
      () => `blob:${objectUrlIndex++}`
    );
    const revokeObjectURL = vi.fn();

    const uniqueFilesData = getUniqueFilesData(filesData, revokeObjectURL);

    expect(uniqueFilesData.size).toBe(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:1");
  });

  test("keeps identical content with the same filename in different folders", async () => {
    const filesData = await getFilesData(
      "image",
      [
        new File(["same"], "image.png", { type: "image/png" }),
        new File(["same"], "image.png", { type: "image/png" }),
      ],
      "folder-a",
      (file) => `blob:${file instanceof File ? file.name : "unknown"}`
    );
    filesData[1].folderId = "folder-b";
    const revokeObjectURL = vi.fn();

    const uniqueFilesData = getUniqueFilesData(filesData, revokeObjectURL);

    expect(uniqueFilesData.size).toBe(2);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  test("releases object URLs discarded during deduplication", async () => {
    const url = new URL("https://example.com/image.png");
    const filesData = await getFilesData("image", [url, url]);
    const revokeObjectURL = vi.fn();

    const uniqueFilesData = getUniqueFilesData(filesData, revokeObjectURL);

    expect(uniqueFilesData.size).toBe(1);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith(url.href);
  });

  describe("deduplicateAssetName", () => {
    test("returns original name when no duplicates exist", () => {
      const existingNames = new Set(["other-file.png", "another-file.jpg"]);
      const result = deduplicateAssetName("unique-file.png", existingNames);
      expect(result).toBe("unique-file.png");
    });

    test("adds suffix when duplicate exists", () => {
      const existingNames = new Set(["duplicate.png"]);
      const result = deduplicateAssetName("duplicate.png", existingNames);
      expect(result).toBe("duplicate_1.png");
    });

    test("increments suffix for multiple duplicates", () => {
      const existingNames = new Set(["file.png", "file_1.png", "file_2.png"]);
      const result = deduplicateAssetName("file.png", existingNames);
      expect(result).toBe("file_3.png");
    });

    test("handles names without extension", () => {
      const existingNames = new Set<string>();
      const result = deduplicateAssetName("no-extension", existingNames);
      expect(result).toBe("no-extension");
    });

    test("adds suffix to duplicate names without extension", () => {
      const existingNames = new Set(["no-extension"]);
      const result = deduplicateAssetName("no-extension", existingNames);
      expect(result).toBe("no-extension_1");
    });

    test("treats a dotfile as a name without an extension", () => {
      expect(deduplicateAssetName(".env", new Set([".env"]))).toBe(".env_1");
    });

    test("preserves extension casing", () => {
      expect(deduplicateAssetName("photo.PNG", new Set(["photo.PNG"]))).toBe(
        "photo_1.PNG"
      );
    });

    test("handles empty existing names set", () => {
      const existingNames = new Set<string>();
      const result = deduplicateAssetName("file.jpg", existingNames);
      expect(result).toBe("file.jpg");
    });

    test("handles complex file extensions", () => {
      const existingNames = new Set(["archive.tar.gz"]);
      const result = deduplicateAssetName("archive.tar.gz", existingNames);
      expect(result).toBe("archive.tar_1.gz");
    });

    test("finds first available suffix with gaps", () => {
      const existingNames = new Set(["file.png", "file_2.png", "file_3.png"]);
      const result = deduplicateAssetName("file.png", existingNames);
      expect(result).toBe("file_1.png");
    });
  });

  test("imports multiple legacy cross-origin assets in one destination batch request and syncs once", async () => {
    $project.set({ id: "target-project" } as Project);
    const localAsset: Asset = {
      id: "local-asset",
      projectId: "target-project",
      name: "local.png",
      type: "image",
      format: "png",
      size: 10,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 10, height: 10 },
    };
    $assets.set(new Map([[localAsset.id, localAsset]]));

    const remoteImage: Asset = {
      id: "src-img",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 20,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 50 },
    };
    const remoteDoc: Asset = {
      id: "src-doc",
      projectId: "source-project",
      name: "post.md",
      type: "file",
      format: "md",
      size: 30,
      createdAt: "2026-01-01",
      description: null,
      meta: {},
    };
    const remoteVideo: Asset = {
      id: "src-vid",
      projectId: "source-project",
      name: "clip.mp4",
      type: "video",
      format: "mp4",
      size: 40,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 1920, height: 1080 },
    };

    const importedImage: Asset = {
      ...remoteImage,
      id: "dest-img",
      projectId: "target-project",
    };
    const importedDoc: Asset = {
      ...remoteDoc,
      id: "dest-doc",
      projectId: "target-project",
    };
    const importedVideo: Asset = {
      ...remoteVideo,
      id: "dest-vid",
      projectId: "target-project",
    };

    let releaseBatch!: (response: Response) => void;
    request.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          releaseBatch = resolve;
        })
    );

    const seenProgress: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenProgress.push(globalProgress.getSnapshot().value);
    });

    try {
      const pending = importAssets(
        "target-project",
        [
          {
            asset: localAsset,
            url: `${window.location.origin}/cgi/image/local.png?format=raw`,
          },
          {
            asset: remoteImage,
            url: "https://source.example.com/cgi/image/hero.png?format=raw",
          },
          {
            asset: remoteDoc,
            url: "https://source.example.com/cgi/asset/post.md?format=raw",
          },
          {
            asset: remoteVideo,
            url: "https://source.example.com/cgi/asset/clip.mp4?format=raw",
          },
        ],
        { request }
      );

      await vi.waitFor(() => {
        expect(releaseBatch).toBeTypeOf("function");
      });
      expect(globalProgress.getSnapshot().activeCount).toBe(1);
      expect(globalProgress.getSnapshot().value).toBe(25);

      releaseBatch(
        Response.json([
          {
            result: {
              data: {
                assets: [
                  { sourceId: remoteImage.id, asset: importedImage },
                  { sourceId: remoteDoc.id, asset: importedDoc },
                  { sourceId: remoteVideo.id, asset: importedVideo },
                ],
              },
            },
          },
        ])
      );

      const result = await pending;
      expect(request).toHaveBeenCalledOnce();
      const [requestUrl, requestInit] = request.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(requestUrl).toBe("/trpc/build.importAssets?batch=1");
      expect(requestInit.method).toBe("POST");
      expect(new Headers(requestInit.headers).get("x-auth-token")).toBeNull();
      expect(JSON.parse(String(requestInit.body))).toEqual({
        "0": {
          projectId: "target-project",
          assets: [
            {
              sourceId: remoteImage.id,
              url: "https://source.example.com/cgi/image/hero.png?format=raw",
              type: "image",
              filename: "hero.png",
              deduplicate: true,
              preserveFilename: true,
            },
            {
              sourceId: remoteDoc.id,
              url: "https://source.example.com/cgi/asset/post.md?format=raw",
              type: "file",
              filename: "post.md",
              deduplicate: false,
              preserveFilename: false,
            },
            {
              sourceId: remoteVideo.id,
              url: "https://source.example.com/cgi/asset/clip.mp4?format=raw",
              type: "video",
              filename: "clip.mp4",
              deduplicate: true,
              preserveFilename: false,
              dimensions: { width: 1920, height: 1080 },
            },
          ],
        },
      });
      expect(result).toEqual(
        new Map<Asset["id"], Asset>([
          [localAsset.id, localAsset],
          [remoteImage.id, importedImage],
          [remoteDoc.id, importedDoc],
          [remoteVideo.id, importedVideo],
        ])
      );
      expect($assets.get().get(importedImage.id)).toEqual(importedImage);
      expect($assets.get().get(importedDoc.id)).toEqual(importedDoc);
      expect($assets.get().get(importedVideo.id)).toEqual(importedVideo);
      expect(serverSyncStore.transactionManager.currentStack).toHaveLength(1);
      expect(seenProgress).toEqual([10, 25, 95, 100]);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 100,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });

  test("forwards x-auth-token on batch import request when $authToken is set", async () => {
    $project.set({ id: "target-project" } as Project);
    $authToken.set("share-token");
    const sourceAsset: Asset = {
      id: "src-img",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 20,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 50 },
    };
    const importedAsset: Asset = {
      ...sourceAsset,
      id: "dest-img",
      projectId: "target-project",
    };

    request.mockResolvedValueOnce(
      Response.json([
        {
          result: {
            data: {
              assets: [{ sourceId: sourceAsset.id, asset: importedAsset }],
            },
          },
        },
      ])
    );

    try {
      await importAssets(
        "target-project",
        [
          {
            asset: sourceAsset,
            url: "https://source.example.com/cgi/image/hero.png?format=raw",
          },
        ],
        { request }
      );

      expect(request).toHaveBeenCalledOnce();
      const [, requestInit] = request.mock.calls[0] as [string, RequestInit];
      const headers = new Headers(requestInit.headers);
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(headers.get("x-auth-token")).toBe("share-token");
    } finally {
      $authToken.set(undefined);
    }
  });

  test("aborts batch import request and skips Builder store sync when project switches", async () => {
    $project.set({ id: "project-a" } as Project);
    const sourceAsset: Asset = {
      id: "src-img",
      projectId: "source-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 20,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 50 },
    };

    let capturedSignal: AbortSignal | null | undefined;
    let releaseBatch!: (response: Response) => void;
    request.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((resolve) => {
          capturedSignal = init?.signal;
          releaseBatch = resolve;
        })
    );

    const pending = importAssets(
      "project-a",
      [
        {
          asset: sourceAsset,
          url: "https://source.example.com/cgi/image/hero.png?format=raw",
        },
      ],
      { request }
    );

    await vi.waitFor(() => {
      expect(releaseBatch).toBeTypeOf("function");
    });

    $project.set({ id: "project-b" } as Project);
    expect(capturedSignal?.aborted).toBe(true);

    releaseBatch(
      Response.json([
        {
          result: {
            data: {
              assets: [
                {
                  sourceId: sourceAsset.id,
                  asset: {
                    ...sourceAsset,
                    id: "dest-img",
                    projectId: "project-a",
                  },
                },
              ],
            },
          },
        },
      ])
    );

    await expect(pending).rejects.toThrow(
      "Project changed while importing assets"
    );
    expect($assets.get().size).toBe(0);
    expect(serverSyncStore.transactionManager.currentStack).toHaveLength(0);
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("creates an isolated tRPC client per import and reports project change even if $project switches A -> B -> A before catch runs", async () => {
    $project.set({ id: "project-a" } as Project);
    const sourceAsset1: Asset = {
      id: "src-img-1",
      projectId: "source-project",
      name: "hero1.png",
      type: "image",
      format: "png",
      size: 20,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 50 },
    };
    const sourceAsset2: Asset = {
      id: "src-img-2",
      projectId: "source-project",
      name: "hero2.png",
      type: "image",
      format: "png",
      size: 20,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 100, height: 50 },
    };

    const capturedSignals: Array<AbortSignal | null | undefined> = [];
    const capturedBodies: unknown[] = [];
    const resolvers: Array<(response: Response) => void> = [];
    const rejectors: Array<(reason?: unknown) => void> = [];
    request.mockImplementation(
      (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          capturedSignals.push(init?.signal);
          capturedBodies.push(JSON.parse(String(init?.body)));
          resolvers.push(resolve);
          rejectors.push(reject);
        })
    );

    // Two concurrent imports started in the same tick must use isolated HTTP requests and signals.
    const firstPending = importAssets(
      "project-a",
      [
        {
          asset: sourceAsset1,
          url: "https://source.example.com/cgi/image/hero1.png?format=raw",
        },
      ],
      { request }
    );
    const secondPending = importAssets(
      "project-a",
      [
        {
          asset: sourceAsset2,
          url: "https://source.example.com/cgi/image/hero2.png?format=raw",
        },
      ],
      { request }
    );

    await vi.waitFor(() => {
      expect(rejectors).toHaveLength(2);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(capturedSignals[0]).not.toBe(capturedSignals[1]);
    expect(Object.keys(capturedBodies[0] as Record<string, unknown>)).toEqual([
      "0",
    ]);
    expect(Object.keys(capturedBodies[1] as Record<string, unknown>)).toEqual([
      "0",
    ]);

    // Resolve the second import while still on project-a, then switch A -> B -> A and reject the first on abort.
    resolvers[1]!(
      Response.json([
        {
          result: {
            data: {
              assets: [
                {
                  sourceId: sourceAsset2.id,
                  asset: {
                    ...sourceAsset2,
                    id: "dest-img-2",
                    projectId: "project-a",
                  },
                },
              ],
            },
          },
        },
      ])
    );
    await expect(secondPending).resolves.toBeInstanceOf(Map);

    // Switch project-a -> project-b -> project-a before the aborted request settles.
    $project.set({ id: "project-b" } as Project);
    expect(capturedSignals[0]?.aborted).toBe(true);
    $project.set({ id: "project-a" } as Project);
    rejectors[0]!(new DOMException("Aborted", "AbortError"));

    await expect(firstPending).rejects.toThrow(
      "Project changed while importing assets"
    );
  });

  test("rejects 429 and malformed upload tickets without issuing /rest/assets/uploads/undefined", async () => {
    $project.set({ id: "target-project" } as Project);

    request.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "RATE_LIMITED", retryAfter: 5 }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(
      createUploadTicket({
        authToken: "token",
        projectId: "target-project",
        fileOrUrl: new URL("https://source.example.com/hero.png"),
        assetType: "image",
        request,
      })
    ).rejects.toThrow("Failed to create upload ticket (429)");

    request.mockResolvedValueOnce(
      new Response("{invalid-json", { status: 200 })
    );
    await expect(
      createUploadTicket({
        authToken: "token",
        projectId: "target-project",
        fileOrUrl: new URL("https://source.example.com/hero.png"),
        assetType: "image",
        request,
      })
    ).rejects.toThrow("Invalid upload ticket response");

    request.mockResolvedValueOnce(
      Response.json({ assetId: "asset-1", deduplicated: false })
    );
    await expect(
      createUploadTicket({
        authToken: "token",
        projectId: "target-project",
        fileOrUrl: new URL("https://source.example.com/hero.png"),
        assetType: "image",
        request,
      })
    ).rejects.toThrow("Invalid upload ticket response");

    request.mockReset();
    request.mockResolvedValue(
      new Response(JSON.stringify({ message: "Too many requests" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );

    const uploaded = await uploadAssets(
      "image",
      [new URL("https://source.example.com/hero.png")],
      {},
      { request }
    );
    expect(uploaded.size).toBe(0);
    expect(request).toHaveBeenCalledOnce();
    expect(
      request.mock.calls.some(([url]) =>
        String(url).includes("/uploads/undefined")
      )
    ).toBe(false);
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("rejects undefined upload names and non-2xx or malformed responses in submitAssetUpload", async () => {
    const onCompleted = vi.fn();
    const onError = vi.fn();

    await submitAssetUpload({
      authToken: undefined,
      uploadName: undefined as unknown as string,
      fileOrUrl: new URL("https://source.example.com/hero.png"),
      onCompleted,
      onError,
      request,
    });
    expect(request).not.toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("Upload name is required");

    onError.mockClear();
    request.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Rate limited" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );
    await submitAssetUpload({
      authToken: undefined,
      uploadName: "upload-name.png",
      fileOrUrl: new URL("https://source.example.com/hero.png"),
      onCompleted,
      onError,
      request,
    });
    expect(onCompleted).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("Rate limited");

    onError.mockClear();
    request.mockResolvedValueOnce(
      new Response("<html>502</html>", { status: 200 })
    );
    await submitAssetUpload({
      authToken: undefined,
      uploadName: "upload-name.png",
      fileOrUrl: new URL("https://source.example.com/hero.png"),
      onCompleted,
      onError,
      request,
    });
    expect(onCompleted).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("Invalid upload response");
  });

  test("rejects deduplicated upload tickets without a valid SDK asset and never publishes rejected asset IDs", async () => {
    $project.set({ id: "target-project" } as Project);

    for (const malformedTicket of [
      { assetId: "existing-1", name: "hero.png", deduplicated: true },
      {
        assetId: "existing-1",
        name: "hero.png",
        deduplicated: true,
        asset: { id: "existing-1" },
      },
      {
        assetId: "existing-1",
        name: "hero.png",
        deduplicated: true,
        asset: {
          id: "different-id",
          projectId: "target-project",
          name: "hero.png",
          type: "image",
          format: "png",
          size: 4,
          createdAt: "2026-01-01T00:00:00.000Z",
          description: null,
          meta: { width: 1, height: 1 },
        },
      },
    ]) {
      request.mockResolvedValueOnce(Response.json(malformedTicket));
      await expect(
        createUploadTicket({
          authToken: "token",
          projectId: "target-project",
          fileOrUrl: new URL("https://source.example.com/hero.png"),
          assetType: "image",
          request,
        })
      ).rejects.toThrow("Invalid upload ticket response");

      request.mockResolvedValueOnce(Response.json(malformedTicket));
      const result = await uploadAssets(
        "image",
        [new URL("https://source.example.com/hero.png")],
        {},
        { request }
      );
      expect(result.size).toBe(0);
      expect($assets.get().size).toBe(0);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
    }
  });

  test("publishes deduplicated asset IDs only after the asset is safely accepted into the target project", async () => {
    $project.set({ id: "target-project" } as Project);
    const validAsset: Asset = {
      id: "dedup-asset-1",
      projectId: "target-project",
      name: "hero.png",
      filename: "hero",
      type: "image",
      format: "png",
      size: 12,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 10, height: 10 },
    };

    const url = new URL("https://source.example.com/hero.png");
    request.mockResolvedValueOnce(
      Response.json({
        assetId: validAsset.id,
        name: validAsset.name,
        deduplicated: true,
        asset: validAsset,
      })
    );

    const observedAssetInStoreDuringUpdate: boolean[] = [];
    const unsubscribe = $assets.listen((assets) => {
      observedAssetInStoreDuringUpdate.push(assets.has(validAsset.id));
    });
    try {
      const uploaded = await uploadAssets("image", [url], {}, { request });
      expect(uploaded.get(url)).toBe(validAsset.id);
      expect($assets.get().get(validAsset.id)).toEqual(validAsset);
      expect(observedAssetInStoreDuringUpdate).toContain(true);
    } finally {
      unsubscribe();
    }

    // Switching projects before acceptance must not publish the deduplicated asset ID.
    $assets.set(new Map());
    const url2 = new URL("https://source.example.com/hero2.png");
    request.mockImplementationOnce(async () => {
      $project.set({ id: "other-project" } as Project);
      return Response.json({
        assetId: validAsset.id,
        name: validAsset.name,
        deduplicated: true,
        asset: validAsset,
      });
    });

    const skipped = await uploadAssets(
      "image",
      [url2],
      { projectId: "target-project" },
      { request }
    );
    expect(skipped.size).toBe(0);
    expect($assets.get().size).toBe(0);
  });

  test("chunks more than 500 cross-origin assets into bounded batch requests and applies one final store sync", async () => {
    $project.set({ id: "target-project" } as Project);
    const sources = Array.from({ length: 501 }, (_, index) => {
      const sourceAsset: Asset = {
        id: `src-${index}`,
        projectId: "source-project",
        name: `img-${index}.png`,
        type: "image",
        format: "png",
        size: 10,
        createdAt: "2026-01-01",
        description: null,
        meta: { width: 10, height: 10 },
      };
      return {
        asset: sourceAsset,
        url: `https://source.example.com/cgi/image/img-${index}.png?format=raw`,
      };
    });

    const chunkSizes: number[] = [];
    request.mockImplementation(async (_url, init) => {
      const payload = (
        JSON.parse(String(init?.body)) as {
          "0": {
            projectId: string;
            assets: Array<{ sourceId: string }>;
          };
        }
      )["0"];
      chunkSizes.push(payload.assets.length);
      return Response.json([
        {
          result: {
            data: {
              assets: payload.assets.map(({ sourceId }) => ({
                sourceId,
                asset: {
                  id: `dest-${sourceId}`,
                  projectId: "target-project",
                  name: `${sourceId}.png`,
                  type: "image",
                  format: "png",
                  size: 10,
                  createdAt: "2026-01-01",
                  description: null,
                  meta: { width: 10, height: 10 },
                } satisfies Asset,
              })),
            },
          },
        },
      ]);
    });

    const seenProgress: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenProgress.push(globalProgress.getSnapshot().value);
    });

    try {
      const result = await importAssets("target-project", sources, { request });

      expect(request).toHaveBeenCalledTimes(2);
      expect(chunkSizes).toEqual([500, 1]);
      expect(result.size).toBe(501);
      expect(result.get("src-0")?.id).toBe("dest-src-0");
      expect(result.get("src-500")?.id).toBe("dest-src-500");
      expect($assets.get().size).toBe(501);
      expect(serverSyncStore.transactionManager.currentStack).toHaveLength(1);
      expect(seenProgress).toEqual([10, 25, 60, 95, 100]);
    } finally {
      unsubscribe();
    }

    // Also verify a project switch after chunk 1 aborts before chunk 2 and skips store sync.
    request.mockReset();
    $assets.set(new Map());
    serverSyncStore.transactionManager.currentStack = [];
    request.mockImplementationOnce(async (_url, init) => {
      const payload = (
        JSON.parse(String(init?.body)) as {
          "0": {
            assets: Array<{ sourceId: string }>;
          };
        }
      )["0"];
      $project.set({ id: "other-project" } as Project);
      return Response.json([
        {
          result: {
            data: {
              assets: payload.assets.map(({ sourceId }) => ({
                sourceId,
                asset: {
                  id: `dest-${sourceId}`,
                  projectId: "target-project",
                  name: `${sourceId}.png`,
                  type: "image",
                  format: "png",
                  size: 10,
                  createdAt: "2026-01-01",
                  description: null,
                  meta: { width: 10, height: 10 },
                } satisfies Asset,
              })),
            },
          },
        },
      ]);
    });

    await expect(
      importAssets("target-project", sources, { request })
    ).rejects.toThrow("Project changed while importing assets");
    expect(request).toHaveBeenCalledOnce();
    expect($assets.get().size).toBe(0);
    expect(serverSyncStore.transactionManager.currentStack).toHaveLength(0);
  });

  test("deduplicates duplicate source.asset.id in batch import and syncs committed chunks on partial failure", async () => {
    $project.set({ id: "target-project" } as Project);
    $assets.set(new Map());
    serverSyncStore.transactionManager.currentStack = [];

    const dupAsset = {
      id: "src-dup",
      projectId: "source-project",
      name: "dup.png",
      type: "image",
      format: "png",
      size: 10,
      createdAt: "2026-01-01",
      description: null,
      meta: { width: 10, height: 10 },
    } satisfies Asset;
    const dupSources = [
      { asset: dupAsset, url: "https://cdn.example/dup.png" },
      { asset: dupAsset, url: "https://cdn.example/dup.png" },
    ];
    const dupRequest = vi.fn(async () =>
      Response.json([
        {
          result: {
            data: {
              assets: [
                {
                  sourceId: "src-dup",
                  asset: {
                    ...dupAsset,
                    id: "dest-dup",
                    projectId: "target-project",
                  },
                },
              ],
            },
          },
        },
      ])
    );
    const dupResult = await importAssets("target-project", dupSources, {
      request: dupRequest,
    });
    expect(dupResult.get("src-dup")?.id).toBe("dest-dup");

    $assets.set(new Map());
    serverSyncStore.transactionManager.currentStack = [];
    const partialSources = Array.from({ length: 501 }, (_, index) => ({
      asset: {
        id: `part-${index}`,
        projectId: "source-project",
        name: `part-${index}.png`,
        type: "image",
        format: "png",
        size: 10,
        createdAt: "2026-01-01",
        description: null,
        meta: { width: 10, height: 10 },
      } satisfies Asset,
      url: `https://cdn.example/part-${index}.png`,
    }));
    const partialRequest = vi
      .fn()
      .mockImplementationOnce(async (_url, init) => {
        const payload = (
          JSON.parse(String(init?.body)) as {
            "0": { assets: Array<{ sourceId: string }> };
          }
        )["0"];
        return Response.json([
          {
            result: {
              data: {
                assets: payload.assets.map(({ sourceId }) => ({
                  sourceId,
                  asset: {
                    id: `dest-${sourceId}`,
                    projectId: "target-project",
                    name: `${sourceId}.png`,
                    type: "image",
                    format: "png",
                    size: 10,
                    createdAt: "2026-01-01",
                    description: null,
                    meta: { width: 10, height: 10 },
                  } satisfies Asset,
                })),
              },
            },
          },
        ]);
      })
      .mockRejectedValueOnce(new Error("chunk 2 failed"));

    await expect(
      importAssets("target-project", partialSources, {
        request: partialRequest,
      })
    ).rejects.toThrow("chunk 2 failed");
    expect($assets.get().size).toBe(500);
    expect(serverSyncStore.transactionManager.currentStack).toHaveLength(1);
  });

  test("caps grouped import progress at 95 when individual group spans would round above 95", async () => {
    $project.set({ id: "target-project" } as Project);
    // 10 assets across 3 upload groups of sizes [3, 4, 3]:
    // previously groupBase (10 + Math.round(7/10 * 85) = 70) + groupSpan (Math.round(3/10 * 85) = 26)
    // summed to 96, exceeding the 10..95 upload phase cap.
    const makeSource = (
      id: string,
      type: Asset["type"],
      format: string
    ): { asset: Asset; url: string } => ({
      asset:
        type === "video"
          ? {
              id,
              projectId: "source-project",
              name: `${id}.${format}`,
              type: "video",
              format,
              size: 10,
              createdAt: "2026-01-01",
              description: null,
              meta: { width: 100, height: 100 },
            }
          : type === "image"
            ? {
                id,
                projectId: "source-project",
                name: `${id}.${format}`,
                type: "image",
                format,
                size: 10,
                createdAt: "2026-01-01",
                description: null,
                meta: { width: 100, height: 100 },
              }
            : {
                id,
                projectId: "source-project",
                name: `${id}.${format}`,
                type: "file",
                format,
                size: 10,
                createdAt: "2026-01-01",
                description: null,
                meta: {},
              },
      url: `https://source.example.com/${id}.${format}`,
    });
    const sources = [
      makeSource("img-1", "image", "png"),
      makeSource("img-2", "image", "png"),
      makeSource("img-3", "image", "png"),
      makeSource("vid-1", "video", "mp4"),
      makeSource("vid-2", "video", "mp4"),
      makeSource("vid-3", "video", "mp4"),
      makeSource("vid-4", "video", "mp4"),
      makeSource("doc-1", "file", "md"),
      makeSource("doc-2", "file", "md"),
      makeSource("doc-3", "file", "md"),
    ];
    const assetsById = new Map<string, Asset>();
    let ticketIndex = 0;
    request.mockImplementation(async (requestInfo, init) => {
      const url = String(requestInfo);
      if (init?.body instanceof FormData) {
        ticketIndex += 1;
        const source = sources[ticketIndex - 1]!.asset;
        const assetId = `dest-${source.id}`;
        const uploadName = `upload-${ticketIndex}-${source.name}`;
        assetsById.set(assetId, {
          ...source,
          id: assetId,
          projectId: "target-project",
        });
        return Response.json({
          assetId,
          name: uploadName,
          deduplicated: false,
        });
      }
      const uploadName = new URL(url, window.location.origin).pathname
        .split("/")
        .at(-1)!;
      const matched = [...assetsById.values()].find((asset) =>
        uploadName.endsWith(asset.name)
      );
      if (matched === undefined) {
        throw new Error(`Unexpected upload request: ${url}`);
      }
      return Response.json({ uploadedAssets: [matched], deduplicated: false });
    });

    const waitForUpload = vi.fn(
      async (assetId: string) => assetsById.get(assetId)!
    );
    const seenProgress: number[] = [];

    const imported = await importAssets("target-project", sources, {
      waitForUpload,
      onProgress: (value) => seenProgress.push(value),
      request,
    });

    expect(imported.size).toBe(10);
    expect(Math.max(...seenProgress)).toBe(95);
    expect(seenProgress.every((value) => value >= 10 && value <= 95)).toBe(
      true
    );
  });
});
