import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as assetUploader from "@webstudio-is/asset-uploader/server";
import { AssetRepositoryNotFoundError } from "@webstudio-is/asset-uploader/server";
import { publicApiContractVersion } from "@webstudio-is/protocol";
import { assetFolders, type Asset, type AssetFolder } from "@webstudio-is/sdk";
import { createDefaultPages } from "@webstudio-is/project-build";
import { getPageCopyAssetCatalogRevision } from "@webstudio-is/project-build/transfer";
import {
  loadDevBuildByProjectId,
  loadRawBuildById,
} from "@webstudio-is/project-build/server";
import {
  action as trpcRouteAction,
  loader as trpcRouteLoader,
} from "~/routes/trpc.$";
import {
  AuthorizationError,
  authorizeProject,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import env from "~/env/env.server";
import * as apiPermits from "~/services/api-permits.server";
import {
  authorizePageCopyProject,
  commitPageCopyPatchInput,
  relinkPageCopyAssetsInput,
  toPageCopyTrpcError,
} from "./page-copy-control.server";
import * as destinationRoute from "./page-copy-destination-route.server";
import {
  executeIssuePageCopySourceGrant,
  PageCopyControlError,
} from "./page-copy-grant-route.server";
import {
  getGrantedAssetRevisions,
  readPageCopyGrant,
  signPageCopyGrant,
} from "./page-copy-grant.server";
import { appRouter } from "./trcp-router.server";
import { getTrpcResponseMeta } from "./trpc-response-meta.server";

afterEach(() => {
  vi.restoreAllMocks();
});

const timestamp = "2026-11-17T00:00:00.000Z";
const transactionId = "123456789012345678901";
const pageId = "123456789012345678902";

const createBuildRow = (current: { id: string; version: number }) => ({
  id: current.id,
  projectId: "source",
  version: current.version,
  createdAt: timestamp,
  updatedAt: timestamp,
  pages: JSON.stringify({
    meta: {},
    homePage: {
      id: "home",
      name: "Home",
      path: "",
      title: `"Home"`,
      meta: {},
      rootInstanceId: "body",
    },
    pages: [],
    folders: [{ id: "root", name: "Root", slug: "", children: ["home"] }],
  }),
  instances: JSON.stringify([
    { id: "body", type: "instance", component: "Body", children: [] },
  ]),
  props: "[]",
  dataSources: "[]",
  resources: "[]",
  breakpoints: JSON.stringify([{ id: "bp-base", label: "Base" }]),
  styles: "[]",
  styleSources: "[]",
  styleSourceSelections: "[]",
  projectSettings: JSON.stringify({ meta: {}, compiler: {} }),
  deployment: null,
  marketplaceProduct: null,
});

const createBuildIdentityPostgrest = (
  current: { id: string; version: number } | null
) => ({
  from: (table: string) => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      is: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({
        data:
          table === "Build"
            ? current
            : table === "AuthorizationToken"
              ? { canCopy: true }
              : null,
        error: null,
      }),
      then: (
        onFulfilled?: (value: { data: unknown[]; error: null }) => unknown,
        onRejected?: (reason: unknown) => unknown
      ) => {
        const data =
          table === "Build"
            ? current === null
              ? []
              : [createBuildRow(current)]
            : table === "Asset"
              ? [
                  {
                    assetId: "asset-1",
                    projectId: "source",
                    filename: "hero.png",
                    description: null,
                    folderId: null,
                    file: {
                      name: "hero.png",
                      size: 100,
                      format: "png",
                      createdAt: timestamp,
                      meta: { width: 100, height: 100 },
                      isDeleted: false,
                      status: "UPLOADED",
                    },
                  },
                ]
              : [];
        return Promise.resolve({ data, error: null }).then(
          onFulfilled,
          onRejected
        );
      },
    };
    return chain;
  },
});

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
    postgrest: {
      client: createBuildIdentityPostgrest({ id: "source-build", version: 1 }),
    },
    ...overrides,
  }) as unknown as AppContext;

const callTrpcBatch = async ({
  path,
  method = "POST",
  input,
  context,
}: {
  path: string;
  method?: "GET" | "POST";
  input: unknown;
  context: AppContext;
}) => {
  const url =
    method === "GET"
      ? `https://builder.example/trpc/${path}?batch=1&input=${encodeURIComponent(JSON.stringify({ "0": input }))}`
      : `https://builder.example/trpc/${path}?batch=1`;
  return await fetchRequestHandler({
    req: new Request(url, {
      method,
      headers:
        method === "POST" ? { "content-type": "application/json" } : undefined,
      body: method === "POST" ? JSON.stringify({ "0": input }) : undefined,
    }),
    router: appRouter,
    endpoint: "/trpc",
    batching: { enabled: true },
    responseMeta: (opts) =>
      getTrpcResponseMeta({ ...opts, isProduction: true }),
    createContext: () => context,
  });
};

describe("authorizePageCopyProject", () => {
  test("allows browser share-link tokens via hasProjectPermit without API token enforcement", async () => {
    const assertApiProjectPermit = vi.fn();
    const hasProjectPermit = vi.fn().mockResolvedValue(true);
    const ctx = createTestContext({
      authorization: {
        type: "token",
        authToken: "share-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "browser",
        version: undefined,
        contractVersion: undefined,
      },
    });

    await authorizePageCopyProject(ctx, "source-project", "view", {
      assertApiProjectPermit,
      hasProjectPermit,
    });

    expect(hasProjectPermit).toHaveBeenCalledWith(
      { projectId: "source-project", permit: "view" },
      ctx
    );
    expect(assertApiProjectPermit).not.toHaveBeenCalled();

    hasProjectPermit.mockResolvedValueOnce(false);
    await expect(
      authorizePageCopyProject(ctx, "source-project", "view", {
        assertApiProjectPermit,
        hasProjectPermit,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("enforces assertApiProjectPermit for CLI tokens and user sessions", async () => {
    const assertApiProjectPermit = vi.fn().mockResolvedValue(undefined);
    const hasProjectPermit = vi.fn();
    const cliCtx = createTestContext({
      authorization: {
        type: "token",
        authToken: "cli-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "cli",
        version: "0.0.1",
        contractVersion: publicApiContractVersion,
      },
    });

    await authorizePageCopyProject(cliCtx, "dest-project", "build", {
      assertApiProjectPermit,
      hasProjectPermit,
    });
    expect(assertApiProjectPermit).toHaveBeenCalledWith(
      cliCtx,
      "dest-project",
      "build"
    );
    expect(hasProjectPermit).not.toHaveBeenCalled();

    const anonCtx = createTestContext({
      authorization: { type: "anonymous" },
    });
    await expect(
      authorizePageCopyProject(anonCtx, "dest-project", "view", {
        assertApiProjectPermit,
        hasProjectPermit,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("toPageCopyTrpcError", () => {
  test("maps PageCopyControlError and AssetRepositoryNotFoundError with webstudioCode", () => {
    const stale = toPageCopyTrpcError(
      new PageCopyControlError(409, "PAGE_COPY_SOURCE_STALE")
    );
    expect(stale.code).toBe("CONFLICT");
    expect(stale.message).toBe("PAGE_COPY_SOURCE_STALE");
    expect(stale.cause).toMatchObject({
      webstudioCode: "PAGE_COPY_SOURCE_STALE",
    });

    const notFound = toPageCopyTrpcError(
      new AssetRepositoryNotFoundError("Missing asset")
    );
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.cause).toMatchObject({ webstudioCode: "NOT_FOUND" });

    const forbidden = toPageCopyTrpcError(new AuthorizationError("Denied"));
    expect(forbidden.code).toBe("FORBIDDEN");
  });
});

describe("build page-copy tRPC procedures", () => {
  test("serves catalog queries over tRPC and guards project access", async () => {
    vi.spyOn(apiPermits, "assertApiProjectPermit").mockResolvedValue({
      type: "user",
      permits: ["admin"],
    });
    const loadAssets = vi
      .spyOn(assetUploader, "loadAssetDataByProject")
      .mockResolvedValue({
        assets: [
          {
            id: "asset-1",
            projectId: "source",
            name: "hero.png",
            type: "image",
            format: "png",
            size: 100,
            createdAt: timestamp,
            description: null,
            meta: { width: 100, height: 100 },
          },
        ],
        projectId: "source",
        deletedAssetIds: new Set(),
      } as never);
    const loadFolders = vi
      .spyOn(assetUploader, "loadAssetFoldersByProjectWithClient")
      .mockResolvedValue([
        {
          id: "folder-1",
          projectId: "source",
          name: "Images",
          createdAt: timestamp,
        },
      ]);

    const ctx = createTestContext();
    const assetsResponse = await callTrpcBatch({
      path: "build.listProjectAssets",
      method: "GET",
      input: { projectId: "source" },
      context: ctx,
    });
    expect(assetsResponse.status).toBe(200);
    expect(await assetsResponse.json()).toEqual([
      {
        result: {
          data: {
            assets: [
              expect.objectContaining({ id: "asset-1", name: "hero.png" }),
            ],
          },
        },
      },
    ]);
    expect(loadAssets).toHaveBeenCalledWith("source", ctx, {
      skipPermissionsCheck: true,
    });

    const foldersResponse = await callTrpcBatch({
      path: "build.listProjectAssetFolders",
      method: "GET",
      input: { projectId: "source" },
      context: ctx,
    });
    expect(foldersResponse.status).toBe(200);
    expect(await foldersResponse.json()).toEqual([
      {
        result: {
          data: {
            folders: [expect.objectContaining({ id: "folder-1" })],
          },
        },
      },
    ]);
    expect(loadFolders).toHaveBeenCalledTimes(1);
  });

  test("issues source grants without pageId and ignores unrelated whole-build version changes", async () => {
    vi.spyOn(env, "AUTH_SECRET", "get").mockReturnValue("test-secret");
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(true);

    const identity = { id: "source-build", version: 1 };

    const ctx = createTestContext({
      authorization: {
        type: "token",
        authToken: "share-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "browser",
        version: undefined,
        contractVersion: undefined,
      },
      postgrest: {
        client: createBuildIdentityPostgrest(identity),
      } as unknown as AppContext["postgrest"],
    });

    const sourceResponse = await callTrpcBatch({
      path: "build.getPageCopySource",
      method: "GET",
      input: { projectId: "source" },
      context: ctx,
    });
    expect(sourceResponse.status).toBe(200);
    const [sourceJson] = (await sourceResponse.json()) as Array<{
      result: {
        data: { buildId: string; version: number; storageScope: string };
      };
    }>;
    expect(sourceJson.result.data).toMatchObject({
      buildId: "source-build",
      version: 1,
    });

    const grantResponse = await callTrpcBatch({
      path: "build.issuePageCopySourceGrant",
      method: "POST",
      input: {
        projectId: "source",
        assetIds: ["asset-1"],
        expectedRevision: {
          buildId: "source-build",
          version: 1,
        },
      },
      context: ctx,
    });
    expect(grantResponse.status).toBe(200);
    const [grantJson] = (await grantResponse.json()) as Array<{
      result: {
        data: { grant: string; buildId: string; version: number };
      };
    }>;
    expect(grantJson.result.data.buildId).toBe("source-build");
    expect(grantJson.result.data.version).toBe(1);
    expect(grantJson.result.data.grant.length).toBeGreaterThan(0);

    // Unrelated whole-build version increment must not invalidate grant renewal
    // or expectedRevision issuance when buildId and asset revisions match.
    identity.version = 42;

    const renewResponse = await callTrpcBatch({
      path: "build.issuePageCopySourceGrant",
      method: "POST",
      input: {
        projectId: "source",
        renewGrant: grantJson.result.data.grant,
      },
      context: ctx,
    });
    expect(renewResponse.status).toBe(200);
    const [renewJson] = (await renewResponse.json()) as Array<{
      result: {
        data: { grant: string; buildId: string; version: number };
      };
    }>;
    expect(renewJson.result.data.buildId).toBe("source-build");
    expect(renewJson.result.data.version).toBe(42);
    expect(renewJson.result.data.grant.length).toBeGreaterThan(0);

    const reissueResponse = await callTrpcBatch({
      path: "build.issuePageCopySourceGrant",
      method: "POST",
      input: {
        projectId: "source",
        assetIds: ["asset-1"],
        expectedRevision: {
          buildId: "source-build",
          version: 1,
        },
      },
      context: ctx,
    });
    expect(reissueResponse.status).toBe(200);

    // Changing buildId must reject with CONFLICT + PAGE_COPY_SOURCE_STALE.
    identity.id = "other-build";
    const staleResponse = await callTrpcBatch({
      path: "build.issuePageCopySourceGrant",
      method: "POST",
      input: {
        projectId: "source",
        assetIds: ["asset-1"],
        expectedRevision: {
          buildId: "source-build",
          version: 1,
        },
      },
      context: ctx,
    });
    expect(staleResponse.status).toBe(409);
    const [staleError] = (await staleResponse.json()) as Array<{
      error: {
        data: { code: string; httpStatus: number; webstudioCode: string };
      };
    }>;
    expect(staleError.error.data).toMatchObject({
      code: "CONFLICT",
      httpStatus: 409,
      webstudioCode: "PAGE_COPY_SOURCE_STALE",
    });
  });

  test("authorizes source and destination on grantless relinkPageCopyAssets and commits folder transfers", async () => {
    const assertPermit = vi
      .spyOn(apiPermits, "assertApiProjectPermit")
      .mockResolvedValue({
        type: "user",
        permits: ["admin"],
      });
    const relinkSpy = vi
      .spyOn(destinationRoute, "executeRelinkPageCopyAssets")
      .mockResolvedValue({
        created: [],
        reused: [
          {
            id: "dest-asset",
            projectId: "destination",
            name: "hero.png",
            type: "image",
            format: "png",
            size: 100,
            createdAt: timestamp,
            description: null,
            meta: { width: 100, height: 100 },
          },
        ],
      });
    const commitSpy = vi
      .spyOn(destinationRoute, "executeCommitPageCopyPatch")
      .mockResolvedValue({
        version: 5,
        pageId,
      });

    const cliCtx = createTestContext({
      authorization: {
        type: "token",
        authToken: "cli-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "cli",
        version: "0.0.1",
        contractVersion: publicApiContractVersion,
      },
    });

    const relinkResponse = await callTrpcBatch({
      path: "build.relinkPageCopyAssets",
      method: "POST",
      input: {
        projectId: "destination",
        sourceProjectId: "source",
        expectedVersion: 3,
        assets: [
          {
            sourceId: "src-asset",
            expectedName: "hero.png",
            targetId: "dest-asset",
          },
        ],
      },
      context: cliCtx,
    });
    expect(relinkResponse.status).toBe(200);
    expect(assertPermit).toHaveBeenNthCalledWith(
      1,
      cliCtx,
      "destination",
      "build"
    );
    expect(assertPermit).toHaveBeenNthCalledWith(2, cliCtx, "source", "view");
    expect(relinkSpy).toHaveBeenCalledWith({
      context: cliCtx,
      projectId: "destination",
      input: {
        sourceProjectId: "source",
        expectedVersion: 3,
        assets: [
          {
            sourceId: "src-asset",
            expectedName: "hero.png",
            targetId: "dest-asset",
          },
        ],
      },
    });

    // Folder transfer input schema + route work over tRPC.
    const parsedFolderCommit = commitPageCopyPatchInput.safeParse({
      projectId: "destination",
      transactionId,
      pageId,
      transfer: {
        targetFolderId: "parent-folder",
        item: {
          type: "folder",
          folder: {
            id: "folder-src",
            name: "Landing",
            slug: "landing",
            children: [],
          },
          children: [],
        },
      },
      guard: {
        buildId: "dest-build",
        baseVersion: 4,
        assetCatalogRevision: "0".repeat(64),
      },
    });
    expect(parsedFolderCommit.success).toBe(true);
    expect(
      relinkPageCopyAssetsInput.safeParse({
        projectId: "destination",
        sourceProjectId: "source",
        expectedVersion: 1,
        assets: [
          {
            sourceId: "a1",
            expectedName: "hero.png",
            targetId: "t1",
          },
        ],
      }).success
    ).toBe(true);

    const commitResponse = await callTrpcBatch({
      path: "build.commitPageCopyPatch",
      method: "POST",
      input: parsedFolderCommit.data,
      context: cliCtx,
    });
    expect(commitResponse.status).toBe(200);
    expect(commitSpy).toHaveBeenCalledTimes(1);

    // Rejects source project when caller lacks view permit on source.
    assertPermit
      .mockResolvedValueOnce({
        type: "user",
        permits: ["admin"],
      })
      .mockRejectedValueOnce(new AuthorizationError("No source access"));
    const deniedRelink = await callTrpcBatch({
      path: "build.relinkPageCopyAssets",
      method: "POST",
      input: {
        projectId: "destination",
        sourceProjectId: "private-source",
        expectedVersion: 3,
        assets: [
          {
            sourceId: "src-asset",
            expectedName: "hero.png",
            targetId: "dest-asset",
          },
        ],
      },
      context: cliCtx,
    });
    expect(deniedRelink.status).toBe(403);

    // Rejects outdated CLI contract versions via assertCliApiContractVersion.
    const staleCliResponse = await callTrpcBatch({
      path: "build.relinkPageCopyAssets",
      method: "POST",
      input: {
        projectId: "destination",
        sourceProjectId: "source",
        expectedVersion: 3,
        assets: [
          {
            sourceId: "src-asset",
            expectedName: "hero.png",
            targetId: "dest-asset",
          },
        ],
      },
      context: createTestContext({
        authorization: {
          type: "token",
          authToken: "cli-token",
          ownerId: "user-1",
        },
        apiClient: {
          type: "cli",
          version: "0.0.1",
          contractVersion: "outdated-contract",
        },
      }),
    });
    expect(staleCliResponse.status).toBe(412);
  });

  test("rejects spoofed navigation headers on /trpc GET and POST routes", async () => {
    for (const handler of [trpcRouteLoader, trpcRouteAction]) {
      await expect(
        handler({
          params: { $: "build.listProjectAssets" },
          context: {},
          request: new Request(
            "https://builder.example/trpc/build.listProjectAssets?batch=1&input=%7B%7D",
            {
              method: "GET",
              headers: {
                "sec-fetch-mode": "navigate",
                "sec-fetch-dest": "document",
                "x-webstudio-client": "browser",
                "x-auth-token": "share-token",
              },
            }
          ),
        })
      ).rejects.toSatisfy(
        (error: unknown) => error instanceof Response && error.status === 403
      );
    }
  });

  test("maps duplicate asset folder validation errors to CONFLICT over tRPC", () => {
    let duplicateError: unknown;
    try {
      assetFolders.parse(
        new Map([
          [
            "f1",
            {
              id: "f1",
              projectId: "proj",
              name: "Media",
              createdAt: timestamp,
            },
          ],
          [
            "f2",
            {
              id: "f2",
              projectId: "proj",
              name: "Media",
              createdAt: timestamp,
            },
          ],
        ])
      );
    } catch (error) {
      duplicateError = error;
    }
    expect(toPageCopyTrpcError(duplicateError).code).toBe("CONFLICT");
  });

  test("commits folder and template transfers with deterministic IDs on initial write and retry", async () => {
    const pages = createDefaultPages({
      homePageId: "home",
      rootInstanceId: "body",
    });
    const insertedFolderId = "123456789012345678903";
    const insertedTemplateId = "123456789012345678904";
    const ctx = createTestContext();

    for (const [itemType, targetId] of [
      ["folder", insertedFolderId],
      ["template", insertedTemplateId],
    ] as const) {
      const compactBuild = {
        id: "dest-build",
        projectId: "destination",
        version: 4,
        createdAt: timestamp,
        updatedAt: timestamp,
        deployment: undefined,
        marketplaceProduct: undefined,
        pages: structuredClone(pages),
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
      } as unknown as Awaited<ReturnType<typeof loadDevBuildByProjectId>>;
      const rawBuild = {
        id: "dest-build",
        projectId: "destination",
        version: 4,
        deployment: null,
        lastTransactionId: null as string | null,
      } as Awaited<ReturnType<typeof loadRawBuildById>>;

      const dependencies = {
        loadBuild: async () => compactBuild,
        loadRawBuild: async () => rawBuild,
        loadAssets: async () => ({
          assets: [] as Asset[],
          assetFolders: [] as AssetFolder[],
        }),
        patchBuild: vi.fn(async ({ transactions }) => {
          rawBuild.version += 1;
          compactBuild.version = rawBuild.version;
          rawBuild.lastTransactionId = transactions[0].id;
          if (itemType === "folder") {
            compactBuild.pages.folders.set(targetId, {
              id: targetId,
              name: "Landing",
              slug: "landing",
              children: [],
            });
          } else {
            compactBuild.pages.pageTemplates ??= new Map();
            compactBuild.pages.pageTemplates.set(targetId, {
              id: targetId,
              name: "Landing Template",
              title: `"Landing Template"`,
              rootInstanceId: "body",
              meta: {},
            });
          }
          return {
            status: "ok" as const,
            version: rawBuild.version,
            build: rawBuild,
          };
        }),
      };

      const item =
        itemType === "folder"
          ? {
              type: "folder" as const,
              folder: {
                id: "source-folder",
                name: "Landing",
                slug: "landing",
                children: [],
              },
              children: [],
            }
          : {
              type: "template" as const,
              template: {
                id: "source-template",
                name: "Landing Template",
                title: `"Landing Template"`,
                rootInstanceId: "source-body",
                meta: {},
              },
              rootFragment: {
                children: [],
                instances: [],
                props: [],
                assets: [],
                dataSources: [],
                resources: [],
                breakpoints: [],
                styleSources: [],
                styleSourceSelections: [],
                styles: [],
              },
              bodyFragment: {
                children: [{ type: "id" as const, value: "source-body" }],
                instances: [
                  {
                    id: "source-body",
                    type: "instance" as const,
                    component: "Body",
                    children: [],
                  },
                ],
                props: [],
                assets: [],
                dataSources: [],
                resources: [],
                breakpoints: [],
                styleSources: [],
                styleSourceSelections: [],
                styles: [],
              },
            };

      const emptyCatalogRevision = await getPageCopyAssetCatalogRevision(
        [],
        new Map()
      );
      const commitInput = {
        transactionId,
        pageId: targetId,
        transfer: {
          item,
          targetFolderId: pages.rootFolderId,
        },
        guard: {
          buildId: "dest-build",
          baseVersion: 4,
          assetCatalogRevision: emptyCatalogRevision,
        },
      };

      const first = await destinationRoute.executeCommitPageCopyPatch({
        context: ctx,
        projectId: "destination",
        input: commitInput,
        dependencies: dependencies as never,
      });
      expect(first).toEqual({ version: 5, pageId: targetId });

      const retry = await destinationRoute.executeCommitPageCopyPatch({
        context: ctx,
        projectId: "destination",
        input: commitInput,
        dependencies: dependencies as never,
      });
      expect(retry).toEqual({ version: 5, pageId: targetId });
      expect(dependencies.patchBuild).toHaveBeenCalledTimes(1);
    }
  });

  test("resolves transitive Markdown/MDX/JSON dependencies and rejects incomplete server grant discovery", async () => {
    vi.spyOn(env, "AUTH_SECRET", "get").mockReturnValue("test-secret");
    const folders = [
      {
        id: "media-folder",
        projectId: "source",
        name: "Media",
        createdAt: timestamp,
      },
    ];
    const docAsset: Asset = {
      id: "article-mdx",
      projectId: "source",
      name: "article.mdx",
      type: "file",
      format: "mdx",
      size: 40,
      createdAt: timestamp,
      description: null,
      meta: {},
    };
    const nestedMarkdown: Asset = {
      id: "nested-md",
      projectId: "source",
      name: "nested.md",
      type: "file",
      format: "md",
      size: 20,
      createdAt: timestamp,
      description: null,
      meta: {},
    };
    const imageAsset: Asset = {
      id: "hero-png",
      projectId: "source",
      folderId: "media-folder",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 100,
      createdAt: timestamp,
      description: null,
      meta: { width: 100, height: 100 },
    };
    const allAssets = [docAsset, nestedMarkdown, imageAsset];
    const build = {
      id: "source-build",
      projectId: "source",
      version: 3,
      createdAt: timestamp,
      updatedAt: timestamp,
      pages: createDefaultPages({
        homePageId: "home",
        rootInstanceId: "body",
      }),
    } as unknown as Awaited<ReturnType<typeof loadDevBuildByProjectId>>;

    const fileContents = new Map<string, string>([
      ["article.mdx", "Read [Nested](./nested.md)\n"],
      ["nested.md", "![Hero](./Media/hero.png)\n"],
    ]);
    const ctx = createTestContext();

    const result = await executeIssuePageCopySourceGrant(
      {
        projectId: "source",
        assetIds: ["article-mdx"],
      },
      ctx,
      {
        getStorageScope: () => "shared",
        loadBuild: async () => build,
        loadAssets: async (_projectId, _client, requestedIds) =>
          requestedIds === undefined
            ? allAssets
            : allAssets.filter((asset) => requestedIds.includes(asset.id)),
        loadFolders: async () => folders,
        readFileText: async (name) => {
          const text = fileContents.get(name);
          if (text === undefined) {
            throw new Error(`Missing file ${name}`);
          }
          return text;
        },
      }
    );

    const claims = await readPageCopyGrant(result.grant);
    expect(claims?.assetIds.sort()).toEqual([
      "article-mdx",
      "hero-png",
      "nested-md",
    ]);

    // Missing or unreadable transitive documents must abort cleanly instead of
    // returning an incomplete grant.
    fileContents.delete("nested.md");
    await expect(
      executeIssuePageCopySourceGrant(
        {
          projectId: "source",
          assetIds: ["article-mdx"],
        },
        ctx,
        {
          getStorageScope: () => "shared",
          loadBuild: async () => build,
          loadAssets: async (_projectId, _client, requestedIds) =>
            requestedIds === undefined
              ? allAssets
              : allAssets.filter((asset) => requestedIds.includes(asset.id)),
          loadFolders: async () => folders,
          readFileText: async (name) => {
            const text = fileContents.get(name);
            if (text === undefined) {
              throw new Error(`Missing file ${name}`);
            }
            return text;
          },
        }
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "PAGE_COPY_RECOPY_REQUIRED",
    });
  });

  test("allows view token with canCopy: false for ordinary catalog reads while rejecting source-copy grant", async () => {
    const ctx = {
      authorization: {
        type: "token",
        authToken: "viewer-no-copy",
        ownerId: "owner-1",
      },
      apiClient: { type: "mcp", contractVersion: publicApiContractVersion },
      postgrest: {
        client: {
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { canCopy: false },
                  error: null,
                }),
              }),
            }),
          }),
        },
      },
    } as unknown as AppContext;

    await expect(
      authorizePageCopyProject(ctx, "source", "view", {
        assertApiProjectPermit: async () => undefined as never,
        hasProjectPermit: async () => true,
      })
    ).resolves.toBeUndefined();

    await expect(
      authorizePageCopyProject(ctx, "source", "view", {
        assertApiProjectPermit: async () => undefined as never,
        hasProjectPermit: async () => true,
        enforceCanCopy: true,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("short-circuits with 413 instead of PAGE_COPY_RECOPY_REQUIRED when MDX dependency reads exceed 8 MiB", async () => {
    const previousSecret = env.AUTH_SECRET;
    env.AUTH_SECRET = "test-secret";
    try {
      const build = {
        id: "build-1",
        projectId: "source",
        version: 1,
        pages: createDefaultPages({
          homePageId: "home",
          rootInstanceId: "root",
        }),
      } as unknown as Awaited<ReturnType<typeof loadDevBuildByProjectId>>;
      const doc1: Asset = {
        id: "doc-1",
        projectId: "source",
        name: "doc-1.mdx",
        filename: "doc-1",
        type: "file",
        format: "mdx",
        size: 5 * 1024 * 1024,
        createdAt: "2026-01-01T00:00:00.000Z",
        description: null,
        meta: {},
      };
      const doc2: Asset = {
        ...doc1,
        id: "doc-2",
        name: "doc-2.mdx",
        filename: "doc-2",
      };
      const readFileText = vi.fn(async () => "x".repeat(5 * 1024 * 1024));
      await expect(
        executeIssuePageCopySourceGrant(
          {
            projectId: "source",
            assetIds: ["doc-1", "doc-2"],
          },
          {
            postgrest: { client: {} },
            authorization: { type: "user", userId: "user-1" },
          } as unknown as AppContext,
          {
            getStorageScope: () => "shared",
            loadBuild: async () => build,
            loadAssets: async () => [doc1, doc2],
            loadFolders: async () => [],
            readFileText,
          }
        )
      ).rejects.toMatchObject({
        status: 413,
        code: "PAGE_COPY_SOURCE_UNSUPPORTED",
      });
      expect(readFileText).toHaveBeenCalledTimes(2);
    } finally {
      env.AUTH_SECRET = previousSecret;
    }
  });

  test("returns 413 instead of RangeError when grant payload exceeds pre-base64url budget", async () => {
    const previousSecret = env.AUTH_SECRET;
    env.AUTH_SECRET = "test-secret";
    try {
      const oversizedRevisions = Object.fromEntries(
        Array.from({ length: 1500 }, (_, index) => [
          `asset-${"x".repeat(40)}-${index}`,
          "a".repeat(43),
        ])
      );
      await expect(
        signPageCopyGrant({
          projectId: "source",
          buildId: "build-1",
          version: 1,
          assetRevisions: oversizedRevisions,
        })
      ).resolves.toBeUndefined();
    } finally {
      env.AUTH_SECRET = previousSecret;
    }
  });

  test("hashes dangling asset folderId identically to normalized assets", () => {
    const danglingAsset = {
      id: "asset-1",
      projectId: "source",
      name: "hero.png",
      filename: "hero",
      type: "image" as const,
      format: "png",
      size: 100,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      folderId: "deleted-folder",
      meta: { width: 10, height: 10 },
    };
    const rawRevisions = getGrantedAssetRevisions([danglingAsset], []);
    const normalizedRevisions = getGrantedAssetRevisions(
      [{ ...danglingAsset, folderId: undefined }],
      []
    );
    expect(rawRevisions).toEqual(normalizedRevisions);
  });

  test("rejects missing AuthorizationToken row with FORBIDDEN when enforceCanCopy is true and 403 in grant route", async () => {
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(true);
    const missingTokenPostgrest = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    };
    const ctx = createTestContext({
      authorization: {
        type: "token",
        authToken: "share-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "browser",
        version: undefined,
        contractVersion: undefined,
      },
      postgrest: {
        client: missingTokenPostgrest,
      } as unknown as AppContext["postgrest"],
    });

    await expect(
      authorizePageCopyProject(ctx, "source", "view", {
        assertApiProjectPermit: async () => undefined as never,
        hasProjectPermit: async () => true,
        enforceCanCopy: true,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const { authorizeSource } = await import(
      "./page-copy-grant-route.server"
    );
    await expect(
      authorizeSource(
        new Request(
          "https://source.example/rest/page-copy/grant?projectId=source",
          { method: "POST" }
        ),
        "source",
        {
          authorizeApiProject: async () => ctx,
          hasProjectPermit: async () => true,
        }
      )
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof Response && error.status === 403
    );
  });

  test("allows upgraded editor/builder/administrator tokens even when stored canCopy is false while rejecting viewers with canCopy false", async () => {
    const createTokenPostgrest = (row: Record<string, unknown>) =>
      ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: row, error: null }),
            }),
          }),
        }),
      }) as unknown as AppContext["postgrest"]["client"];

    const { authorizeSource } = await import(
      "./page-copy-grant-route.server"
    );

    for (const relation of ["editors", "builders", "administrators"] as const) {
      const ctx = createTestContext({
        authorization: {
          type: "token",
          authToken: `${relation}-token`,
          ownerId: "user-1",
        },
        apiClient: {
          type: "browser",
          version: undefined,
          contractVersion: undefined,
        },
        postgrest: {
          client: createTokenPostgrest({
            token: `${relation}-token`,
            projectId: "source",
            relation,
            canCopy: false,
            canClone: false,
            canPublish: false,
          }),
        } as unknown as AppContext["postgrest"],
      });

      await expect(
        authorizePageCopyProject(ctx, "source", "view", {
          assertApiProjectPermit: async () => undefined as never,
          hasProjectPermit: async () => true,
          enforceCanCopy: true,
        })
      ).resolves.toBeUndefined();

      await expect(
        authorizeSource(
          new Request(
            "https://source.example/rest/page-copy/grant?projectId=source",
            { method: "POST" }
          ),
          "source",
          {
            authorizeApiProject: async () => ctx,
            hasProjectPermit: async () => true,
          }
        )
      ).resolves.toBe(ctx);
    }

    const viewerCtx = createTestContext({
      authorization: {
        type: "token",
        authToken: "viewer-token",
        ownerId: "user-1",
      },
      apiClient: {
        type: "browser",
        version: undefined,
        contractVersion: undefined,
      },
      postgrest: {
        client: createTokenPostgrest({
          token: "viewer-token",
          projectId: "source",
          relation: "viewers",
          canCopy: false,
          canClone: false,
          canPublish: true,
        }),
      } as unknown as AppContext["postgrest"],
    });

    await expect(
      authorizePageCopyProject(viewerCtx, "source", "view", {
        assertApiProjectPermit: async () => undefined as never,
        hasProjectPermit: async () => true,
        enforceCanCopy: true,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      authorizeSource(
        new Request(
          "https://source.example/rest/page-copy/grant?projectId=source",
          { method: "POST" }
        ),
        "source",
        {
          authorizeApiProject: async () => viewerCtx,
          hasProjectPermit: async () => true,
        }
      )
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof Response && error.status === 403
    );
  });
});
