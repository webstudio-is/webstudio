import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { expect, test } from "vitest";
import {
  assetContentDescriptorHeader,
  serializeAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import { publicApiContractVersion } from "@webstudio-is/protocol";
import { copyMcpPage } from "./mcp-page-copy";

const parseTrpcBatchInputs = (url: URL, rawBody: string | undefined) => {
  const names = url.pathname.slice("/trpc/".length).split(",");
  if (rawBody !== undefined && rawBody.length > 0) {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    return names.map((name, index) => [name, parsed[String(index)]] as const);
  }
  const inputParam = url.searchParams.get("input");
  const parsed =
    inputParam === null
      ? {}
      : (JSON.parse(inputParam) as Record<string, unknown>);
  return names.map((name, index) => [name, parsed[String(index)]] as const);
};

test.each([
  { mode: "dry-run", dryRun: true, expected: { dryRun: true }, writes: 0 },
  {
    mode: "indeterminate",
    dryRun: false,
    expected: { status: "indeterminate", code: "PAGE_COPY_COMMIT_UNKNOWN" },
    writes: 1,
  },
  { mode: "committed", dryRun: false, expected: { version: 5 }, writes: 1 },
  { mode: "old-source", dryRun: true, expected: undefined, writes: 0 },
  { mode: "renamed-asset", dryRun: false, expected: undefined, writes: 0 },
  {
    mode: "changed-description",
    dryRun: false,
    expected: undefined,
    writes: 0,
  },
  { mode: "renamed-folder", dryRun: false, expected: undefined, writes: 0 },
  { mode: "upload-asset", dryRun: false, expected: { version: 5 }, writes: 1 },
  { mode: "renew-relink", dryRun: false, expected: { version: 5 }, writes: 1 },
  {
    mode: "revoked-renewal-relink",
    dryRun: false,
    expected: { status: "failed", code: "PAGE_COPY_RECOPY_REQUIRED" },
    writes: 0,
  },
  {
    mode: "generic-error-relink",
    dryRun: false,
    expected: { status: "failed", code: "PAGE_COPY_REQUEST_FAILED" },
    writes: 0,
  },
  {
    mode: "expired-again-relink",
    dryRun: false,
    expected: { status: "failed", code: "PAGE_COPY_GRANT_EXPIRED" },
    writes: 0,
  },
  {
    mode: "changed-relink-scope",
    dryRun: false,
    expected: { status: "failed", code: "PAGE_COPY_SOURCE_STALE" },
    writes: 0,
  },
  {
    mode: "unrelated-forbidden",
    dryRun: false,
    expected: { status: "failed", code: "FORBIDDEN" },
    writes: 0,
  },
] as const)(
  "uses tRPC copy capabilities and resolves $mode without a blind retry",
  async ({ mode, dryRun, expected, writes }) => {
    let attemptedCommits = 0;
    let observedPageId: string | null = null;
    const transfersAsset =
      mode === "upload-asset" || mode === "unrelated-forbidden";
    const relinksAsset =
      mode.endsWith("-relink") || mode === "changed-relink-scope";
    const hasSourceAsset =
      transfersAsset ||
      relinksAsset ||
      mode === "renamed-asset" ||
      mode === "changed-description" ||
      mode === "renamed-folder";
    const timestamp = "2026-11-17T00:00:00.000Z";
    const sourceAsset = {
      id: "source-asset",
      projectId: "source",
      name: "image_storage.png",
      type: "image" as const,
      format: "png",
      size: 10,
      meta: { width: 10, height: 10 },
      filename: "image",
      description: null,
      folderId: transfersAsset ? undefined : "asset-folder",
      createdAt: timestamp,
    };
    const sourceFolder = {
      id: "asset-folder",
      projectId: "source",
      name: "Images",
      createdAt: timestamp,
    };
    let stagedAsset: typeof sourceAsset | undefined;
    let reserved: string | undefined;
    let attemptedGrants = 0;
    let attemptedRenewals = 0;
    let sourceCatalogReads = 0;
    const relinkGrants: string[] = [];
    let createdFolder: typeof sourceFolder | undefined;
    const server = createServer(async (request, response) => {
      const url = new URL(request.url ?? "", "http://localhost");
      const token = request.headers["x-auth-token"];
      const isSource = token === "source-token";
      const projectId = isSource ? "source" : "destination";
      const pageId = isSource ? "source-home" : "target-home";
      const common = {
        buildId: `${projectId}-build`,
        version: 4,
        contractVersion: publicApiContractVersion,
        storageScope:
          hasSourceAsset && !isSource && !relinksAsset
            ? "destination-scope"
            : "shared-scope",
      };
      const json = (body: unknown, status = 200) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      const trpcError = (
        trpcCode: string,
        httpStatus: number,
        webstudioCode?: string
      ) => ({
        error: {
          message: webstudioCode ?? trpcCode,
          code: -32000,
          data: {
            code: trpcCode,
            httpStatus,
            ...(webstudioCode === undefined ? {} : { webstudioCode }),
          },
        },
      });
      if (url.pathname === `/rest/assets/${sourceAsset.id}/content`) {
        expect(token).toBe("source-token");
        if (mode === "unrelated-forbidden") {
          return json({ errors: "Forbidden" }, 403);
        }
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          [assetContentDescriptorHeader]:
            serializeAssetContentDescriptor(sourceAsset),
        });
        response.end(Buffer.alloc(sourceAsset.size));
        return;
      }
      if (url.pathname === "/rest/assets/uploads/uploaded.png") {
        expect(token).toBe("destination-token");
        expect(reserved).toBeDefined();
        expect(stagedAsset).toBeUndefined();
        for await (const _ of request) {
          continue;
        }
        stagedAsset = {
          ...sourceAsset,
          id: reserved!,
          projectId: "destination",
          name: "uploaded.png",
        };
        return json({ uploadedAssets: [stagedAsset] });
      }
      if (url.pathname.startsWith("/trpc/")) {
        const rawBody =
          request.method === "POST" ? await text(request) : undefined;
        const calls = parseTrpcBatchInputs(url, rawBody);
        const results: unknown[] = [];
        let shouldDestroy = false;
        for (const [name, input] of calls) {
          const payload = (input ?? {}) as Record<string, unknown>;
          switch (name) {
            case "api.projects.permissions":
              results.push({
                result: {
                  data: {
                    apiContract: {
                      version: publicApiContractVersion,
                      operationIds: [],
                    },
                  },
                },
              });
              break;
            case "api.build.get":
              results.push({
                result: {
                  data: {
                    version: 4,
                    projectId,
                    buildId: common.buildId,
                    homePageId: pageId,
                    rootFolderId: "root-folder",
                    pages: [
                      {
                        id: pageId,
                        name: "Home",
                        path: "",
                        rootInstanceId: "body",
                        title: '""',
                        meta:
                          hasSourceAsset && isSource
                            ? { socialImageAssetId: sourceAsset.id }
                            : {},
                      },
                    ],
                    folders: [
                      {
                        id: "root-folder",
                        name: "Pages",
                        slug: "",
                        children: [pageId],
                      },
                    ],
                    instances: [
                      {
                        id: "body",
                        component: "Body",
                        type: "instance",
                        children: [],
                      },
                    ],
                    props: [],
                    breakpoints: [],
                    styles: [],
                    styleSources: [],
                    styleSourceSelections: [],
                    dataSources: [],
                    resources: [],
                    assets: hasSourceAsset && isSource ? [sourceAsset] : [],
                    assetFolders:
                      hasSourceAsset && isSource && !transfersAsset
                        ? [sourceFolder]
                        : [],
                  },
                },
              });
              break;
            case "build.getPageCopySource":
              if (mode === "old-source") {
                results.push(trpcError("NOT_FOUND", 404));
              } else {
                results.push({ result: { data: common } });
              }
              break;
            case "build.issuePageCopySourceGrant":
              if (payload.renewGrant !== undefined) {
                attemptedRenewals++;
                expect(token).toBe("source-token");
                expect(payload).toEqual({
                  projectId: "source",
                  pageId: "source-home",
                  renewGrant: "source-grant",
                });
                if (mode === "revoked-renewal-relink") {
                  results.push(
                    trpcError("CONFLICT", 409, "PAGE_COPY_RECOPY_REQUIRED")
                  );
                } else {
                  results.push({
                    result: {
                      data: {
                        ...common,
                        grant: "fresh-grant",
                      },
                    },
                  });
                }
              } else {
                attemptedGrants++;
                results.push({
                  result: {
                    data: {
                      ...common,
                      grant: "source-grant",
                      storageScope:
                        mode === "changed-relink-scope"
                          ? "other-scope"
                          : common.storageScope,
                    },
                  },
                });
              }
              break;
            case "build.getPageCopyDestination":
              observedPageId =
                typeof payload.pageId === "string" ? payload.pageId : null;
              results.push({
                result: {
                  data:
                    observedPageId === null
                      ? common
                      : {
                          ...common,
                          version: 5,
                          pageExists: mode === "committed",
                        },
                },
              });
              break;
            case "build.listProjectAssets":
              if (isSource) {
                sourceCatalogReads++;
                results.push({
                  result: {
                    data: {
                      assets: hasSourceAsset
                        ? [
                            {
                              ...sourceAsset,
                              ...(mode === "renamed-asset"
                                ? { filename: "new-image" }
                                : {}),
                              ...(mode === "changed-description"
                                ? { description: "Updated" }
                                : {}),
                            },
                          ]
                        : [],
                    },
                  },
                });
              } else {
                results.push({
                  result: {
                    data: {
                      assets: stagedAsset === undefined ? [] : [stagedAsset],
                    },
                  },
                });
              }
              break;
            case "build.listProjectAssetFolders":
              if (isSource) {
                results.push({
                  result: {
                    data: {
                      folders:
                        hasSourceAsset && !transfersAsset
                          ? [
                              {
                                ...sourceFolder,
                                ...(mode === "renamed-folder"
                                  ? { name: "New images" }
                                  : {}),
                              },
                            ]
                          : [],
                    },
                  },
                });
              } else {
                results.push({
                  result: {
                    data: {
                      folders:
                        createdFolder === undefined ? [] : [createdFolder],
                    },
                  },
                });
              }
              break;
            case "build.createProjectAssetFolder":
              if (relinksAsset) {
                expect(createdFolder).toBeUndefined();
                expect(token).toBe("destination-token");
                expect(payload.name).toBe(sourceFolder.name);
                createdFolder = {
                  ...sourceFolder,
                  id: "destination-folder",
                  projectId: "destination",
                };
                results.push({ result: { data: { folder: createdFolder } } });
              } else {
                attemptedCommits++;
                results.push(
                  trpcError(
                    "INTERNAL_SERVER_ERROR",
                    500,
                    "UNEXPECTED_FOLDER_WRITE"
                  )
                );
              }
              break;
            case "build.reservePageCopyAsset":
              expect(reserved).toBeUndefined();
              reserved = String(payload.assetId);
              results.push({
                result: {
                  data: {
                    assetId: reserved,
                    name: "uploaded.png",
                    deduplicated: false,
                  },
                },
              });
              break;
            case "build.relinkPageCopyAssets": {
              expect(token).toBe("destination-token");
              expect(createdFolder).toBeDefined();
              expect(payload.assets).toEqual([
                {
                  sourceId: sourceAsset.id,
                  targetId: sourceAsset.id,
                  expectedName: sourceAsset.name,
                  folderId: createdFolder!.id,
                },
              ]);
              const grant = String(payload.grant);
              relinkGrants.push(grant);
              if (grant === "source-grant" || mode === "expired-again-relink") {
                results.push(
                  trpcError("FORBIDDEN", 403, "PAGE_COPY_GRANT_EXPIRED")
                );
                break;
              }
              expect(grant).toBe("fresh-grant");
              if (mode === "generic-error-relink") {
                results.push(trpcError("INTERNAL_SERVER_ERROR", 500));
                break;
              }
              expect(stagedAsset).toBeUndefined();
              stagedAsset = {
                ...sourceAsset,
                projectId: "destination",
                folderId: createdFolder!.id,
              };
              results.push({
                result: { data: { created: [stagedAsset], reused: [] } },
              });
              break;
            }
            case "build.commitPageCopyPatch":
              if (transfersAsset || relinksAsset) {
                const transfer = payload.transfer as {
                  item: { page: { meta: { socialImageAssetId?: string } } };
                };
                expect(transfer.item.page.meta.socialImageAssetId).toBe(
                  stagedAsset?.id
                );
                attemptedCommits++;
                results.push({ result: { data: { version: 5 } } });
              } else {
                attemptedCommits++;
                shouldDestroy = true;
              }
              break;
            default:
              results.push(trpcError("NOT_FOUND", 404));
              break;
          }
        }
        if (shouldDestroy) {
          response.destroy();
          return;
        }
        return json(results);
      }
      return json({ path: url.pathname }, 404);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const operation = copyMcpPage({
        args: { sourceProjectId: "source", sourcePage: "/" },
        dryRun,
        source: { origin, projectId: "source", authToken: "source-token" },
        destination: {
          origin,
          projectId: "destination",
          authToken: "destination-token",
        },
      });
      if (expected === undefined) {
        await expect(operation).rejects.toMatchObject({
          code: hasSourceAsset
            ? "PAGE_COPY_SOURCE_STALE"
            : "PAGE_COPY_SOURCE_UNSUPPORTED",
        });
      } else {
        const result = await operation;
        expect(result).toMatchObject(expected);
        if (transfersAsset || dryRun) {
          // Cross-cloud and dry-run authorize directly via source credentials without minting a grant.
          expect(attemptedGrants).toBe(0);
          expect(attemptedRenewals).toBe(0);
          expect(sourceCatalogReads).toBeGreaterThanOrEqual(1);
        } else if (relinksAsset) {
          if (mode === "changed-relink-scope") {
            expect(attemptedGrants).toBe(1);
            expect(attemptedRenewals).toBe(0);
          } else {
            expect(attemptedGrants).toBe(1);
            expect(attemptedRenewals).toBe(1);
            expect(relinkGrants).toEqual(
              mode === "revoked-renewal-relink"
                ? ["source-grant"]
                : ["source-grant", "fresh-grant"]
            );
          }
          if (mode !== "renew-relink") {
            expect(result).toMatchObject({
              artifacts: {
                folderIds: [createdFolder?.id],
                assetIds: [],
                unconfirmedAssetIds:
                  mode === "generic-error-relink" ? [sourceAsset.id] : [],
              },
            });
          }
        } else if (!dryRun) {
          expect(result).toHaveProperty("pageId", observedPageId);
          expect(observedPageId).not.toBeNull();
        }
      }
      expect(attemptedCommits).toBe(writes);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
);

const startCollidingFontCopyServer = async ({
  supportsRelinkFilename,
  relinkResponseMode = "preserve",
}: {
  supportsRelinkFilename: boolean;
  relinkResponseMode?: "preserve" | "strip" | "wrong";
}) => {
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const timestamp = "2026-11-17T00:00:00.000Z";
  const sourceFont = {
    id: "pRaz3YYsLphShSe9wkWky",
    projectId: "800a57a7-de7a-49a1-976d-37522ca21d74",
    name: `${displayBasename}_sourceStorage123456.woff2`,
    filename: displayBasename,
    type: "font" as const,
    format: "woff2" as const,
    size: 42_128,
    meta: { family: "Manrope", style: "normal" as const, weight: 400 },
    description: null,
    createdAt: timestamp,
  };
  const destinationFont = {
    ...sourceFont,
    id: "kE6tkV-xtVqEs97HKCD3j",
    projectId: "3274ebde-fa97-421c-83a3-8dfafff69c53",
    name: `${displayBasename}_destStorage7890123.woff2`,
    filename: undefined,
  };
  let relinkedFont:
    | (Omit<typeof sourceFont, "filename"> & { filename?: string })
    | undefined;
  let commitCount = 0;
  const relinkCalls: unknown[] = [];

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", "http://localhost");
    const token = request.headers["x-auth-token"];
    const isSource = token === "source-token";
    const projectId = isSource
      ? sourceFont.projectId
      : destinationFont.projectId;
    const pageId = isSource ? "1h20UjWZB-95RdimqhTsN" : "target-home";
    const common = {
      buildId: `${projectId}-build`,
      version: 4,
      contractVersion: publicApiContractVersion,
      storageScope: "staging-shared-scope",
    };
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith("/trpc/")) {
      const rawBody =
        request.method === "POST" ? await text(request) : undefined;
      const calls = parseTrpcBatchInputs(url, rawBody);
      const results: unknown[] = [];
      for (const [name, input] of calls) {
        const payload = (input ?? {}) as Record<string, unknown>;
        switch (name) {
          case "api.projects.permissions":
            results.push({
              result: {
                data: {
                  apiContract: {
                    version: publicApiContractVersion,
                    operationIds: [],
                  },
                },
              },
            });
            break;
          case "api.build.get":
            results.push({
              result: {
                data: {
                  version: 4,
                  projectId,
                  buildId: common.buildId,
                  homePageId: pageId,
                  rootFolderId: "root-folder",
                  pages: [
                    {
                      id: pageId,
                      name: "Home",
                      path: "",
                      rootInstanceId: "body",
                      title: '""',
                      meta: {},
                    },
                  ],
                  folders: [
                    {
                      id: "root-folder",
                      name: "Pages",
                      slug: "",
                      children: [pageId],
                    },
                  ],
                  instances: [
                    {
                      id: "body",
                      component: "Body",
                      type: "instance",
                      children: [],
                    },
                  ],
                  props: [],
                  breakpoints: [],
                  styles: isSource
                    ? [
                        {
                          styleSourceId: "body-style",
                          breakpointId: "base",
                          property: "fontFamily",
                          value: { type: "fontFamily", value: ["Manrope"] },
                        },
                      ]
                    : [],
                  styleSources: isSource
                    ? [{ type: "local", id: "body-style" }]
                    : [],
                  styleSourceSelections: isSource
                    ? [{ instanceId: "body", values: ["body-style"] }]
                    : [],
                  dataSources: [],
                  resources: [],
                  assets: isSource
                    ? [sourceFont]
                    : relinkedFont === undefined
                      ? [destinationFont]
                      : [destinationFont, relinkedFont],
                  assetFolders: [],
                },
              },
            });
            break;
          case "build.getPageCopySource":
            results.push({ result: { data: common } });
            break;
          case "build.issuePageCopySourceGrant":
            results.push({
              result: { data: { ...common, grant: "source-grant" } },
            });
            break;
          case "build.getPageCopyDestination": {
            const observed =
              typeof payload.pageId === "string" ? payload.pageId : null;
            const capability = supportsRelinkFilename
              ? { supportsRelinkFilename: true }
              : {};
            results.push({
              result: {
                data:
                  observed === null
                    ? { ...common, ...capability }
                    : {
                        ...common,
                        ...capability,
                        version: 5,
                        pageExists: true,
                      },
              },
            });
            break;
          }
          case "build.listProjectAssets":
            results.push({
              result: {
                data: {
                  assets: isSource
                    ? [sourceFont]
                    : relinkedFont === undefined
                      ? [destinationFont]
                      : [destinationFont, relinkedFont],
                },
              },
            });
            break;
          case "build.listProjectAssetFolders":
            results.push({ result: { data: { folders: [] } } });
            break;
          case "build.relinkPageCopyAssets": {
            const assets = payload.assets as Array<{
              targetId: string;
              filename?: string;
            }>;
            relinkCalls.push(assets);
            relinkedFont = {
              ...sourceFont,
              id: assets[0].targetId,
              projectId: destinationFont.projectId,
              filename:
                relinkResponseMode === "preserve"
                  ? assets[0].filename
                  : relinkResponseMode === "strip"
                    ? undefined
                    : `${displayBasename} wrong`,
            };
            results.push({
              result: { data: { created: [relinkedFont], reused: [] } },
            });
            break;
          }
          case "build.commitPageCopyPatch":
            commitCount += 1;
            results.push({ result: { data: { version: 5 } } });
            break;
          default:
            results.push({ error: { message: "NOT_FOUND", code: -32004 } });
            break;
        }
      }
      return json(results);
    }
    return json({ path: url.pathname }, 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const runCopy = (dryRun: boolean) =>
    copyMcpPage({
      args: {
        sourceProjectId: sourceFont.projectId,
        sourcePage: "1h20UjWZB-95RdimqhTsN",
      },
      dryRun,
      source: {
        origin,
        projectId: sourceFont.projectId,
        authToken: "source-token",
      },
      destination: {
        origin,
        projectId: destinationFont.projectId,
        authToken: "destination-token",
      },
    });
  return {
    displayBasename,
    sourceFont,
    getRelinkCalls: () => relinkCalls,
    getCommitCount: () => commitCount,
    runCopy,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};

test("same-storage copyMcpPage dry-run, copy, and repeat copy handle font display-filename collisions via relink capability", async () => {
  const fixture = await startCollidingFontCopyServer({
    supportsRelinkFilename: true,
  });
  try {
    const dryRunResult = await fixture.runCopy(true);
    expect(dryRunResult).toMatchObject({
      dryRun: true,
      sameStorage: true,
      reusedAssets: 0,
      linkedAssets: 1,
      uploadedAssets: 0,
    });
    expect(fixture.getRelinkCalls()).toEqual([]);
    expect(fixture.getCommitCount()).toBe(0);

    const copyResult = await fixture.runCopy(false);
    expect(copyResult).toMatchObject({ version: 5 });
    expect(fixture.getRelinkCalls()).toEqual([
      [
        {
          sourceId: fixture.sourceFont.id,
          expectedName: fixture.sourceFont.name,
          targetId: fixture.sourceFont.id,
          folderId: undefined,
          filename: `${fixture.displayBasename} copy`,
        },
      ],
    ]);
    expect(fixture.getCommitCount()).toBe(1);

    // Repeated copy reuses the already relinked alias without another relink or copy 2.
    const repeatDryRun = await fixture.runCopy(true);
    expect(repeatDryRun).toMatchObject({
      dryRun: true,
      sameStorage: true,
      reusedAssets: 1,
      linkedAssets: 0,
      uploadedAssets: 0,
    });
    const repeatCopy = await fixture.runCopy(false);
    expect(repeatCopy).toMatchObject({ version: 5 });
    expect(fixture.getRelinkCalls()).toHaveLength(1);
    expect(fixture.getCommitCount()).toBe(2);
  } finally {
    await fixture.close();
  }
});

test("copyMcpPage fails safely with PAGE_COPY_ASSET_CONFLICT when older destination omits supportsRelinkFilename capability", async () => {
  const fixture = await startCollidingFontCopyServer({
    supportsRelinkFilename: false,
  });
  try {
    await expect(fixture.runCopy(true)).rejects.toMatchObject({
      code: "PAGE_COPY_ASSET_CONFLICT",
    });
    await expect(fixture.runCopy(false)).rejects.toMatchObject({
      code: "PAGE_COPY_ASSET_CONFLICT",
    });
    expect(fixture.getRelinkCalls()).toEqual([]);
    expect(fixture.getCommitCount()).toBe(0);
  } finally {
    await fixture.close();
  }
});

test.each(["strip", "wrong"] as const)(
  "copyMcpPage rejects %s relink filename responses before committing",
  async (relinkResponseMode) => {
    const fixture = await startCollidingFontCopyServer({
      supportsRelinkFilename: true,
      relinkResponseMode,
    });
    try {
      const result = await fixture.runCopy(false);
      expect(result).toMatchObject({
        status: "failed",
        code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH",
        artifacts: {
          assetIds: [],
          unconfirmedAssetIds: [fixture.sourceFont.id],
        },
      });
      expect(fixture.getCommitCount()).toBe(0);
    } finally {
      await fixture.close();
    }
  }
);

test("shouldRefreshFailedPageCopyArtifacts includes unconfirmed folders/assets and reservations", async () => {
  const { shouldRefreshFailedPageCopyArtifacts } = await import("./mcp");
  const emptyArtifacts = {
    assetIds: [],
    folderIds: [],
    unconfirmedAssetIds: [],
    unconfirmedFolders: [],
    reservations: [],
  };
  expect(shouldRefreshFailedPageCopyArtifacts(emptyArtifacts)).toBe(false);
  expect(
    shouldRefreshFailedPageCopyArtifacts({
      ...emptyArtifacts,
      unconfirmedAssetIds: ["asset-1"],
    })
  ).toBe(true);
  expect(
    shouldRefreshFailedPageCopyArtifacts({
      ...emptyArtifacts,
      unconfirmedFolders: [{ id: "folder-1" }],
    })
  ).toBe(true);
  expect(
    shouldRefreshFailedPageCopyArtifacts({
      ...emptyArtifacts,
      reservations: [{ assetId: "asset-1", name: "hero.png" }],
    })
  ).toBe(true);
});

test.each([408, 499] as const)(
  "copyMcpPage preserves indeterminate status and pageId when commit fails with HTTP %i",
  async (status) => {
    const server = createServer(async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname.startsWith("/trpc/")) {
        const rawBody =
          request.method === "POST" ? await text(request) : undefined;
        const calls = parseTrpcBatchInputs(url, rawBody);
        const results = calls.map(([name, input]) => {
          const payload = (input ?? {}) as Record<string, unknown>;
          const projectId =
            typeof payload.projectId === "string"
              ? payload.projectId
              : "destination";
          const isSource = projectId === "source";
          const buildId = isSource ? "src-build" : "dst-build";
          switch (name) {
            case "api.projects.permissions":
              return {
                result: {
                  data: {
                    apiContract: {
                      version: publicApiContractVersion,
                      operationIds: [],
                    },
                  },
                },
              };
            case "api.build.get":
              return {
                result: {
                  data: {
                    version: 1,
                    projectId,
                    buildId,
                    homePageId: "home",
                    rootFolderId: "root-folder",
                    pages: [
                      {
                        id: "home",
                        name: "Home",
                        path: "",
                        rootInstanceId: "root-inst",
                        title: '""',
                        meta: {},
                      },
                    ],
                    folders: [
                      {
                        id: "root-folder",
                        name: "Pages",
                        slug: "",
                        children: ["home"],
                      },
                    ],
                    instances: [
                      {
                        id: "root-inst",
                        component: "Body",
                        type: "instance",
                        children: [],
                      },
                    ],
                    props: [],
                    breakpoints: [],
                    styles: [],
                    styleSources: [],
                    styleSourceSelections: [],
                    dataSources: [],
                    resources: [],
                    assets: [],
                    assetFolders: [],
                  },
                },
              };
            case "build.getPageCopySource":
              return {
                result: {
                  data: {
                    buildId: "src-build",
                    version: 1,
                    storageScope: "shared",
                    contractVersion: publicApiContractVersion,
                  },
                },
              };
            case "build.getPageCopyDestination":
              return {
                result: {
                  data: {
                    buildId: "dst-build",
                    version: 1,
                    storageScope: "shared",
                    contractVersion: publicApiContractVersion,
                    pageExists: false,
                  },
                },
              };
            case "build.listProjectAssets":
              return { result: { data: { assets: [] } } };
            case "build.listProjectAssetFolders":
              return { result: { data: { folders: [] } } };
            case "build.commitPageCopyPatch":
              return {
                error: {
                  message: "Request interrupted",
                  code: -32000,
                  data: {
                    httpStatus: status,
                    code: status === 408 ? "TIMEOUT" : "CLIENT_CLOSED_REQUEST",
                  },
                },
              };
            default:
              return {
                error: {
                  message: "Not found",
                  code: -32000,
                  data: { httpStatus: 404 },
                },
              };
          }
        });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(results));
        return;
      }
      response.writeHead(404);
      response.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const result = await copyMcpPage({
        args: { sourceProjectId: "source", sourcePage: "/" },
        dryRun: false,
        source: { origin, projectId: "source", authToken: "src-tok" },
        destination: { origin, projectId: "destination", authToken: "dst-tok" },
      });
      expect(result).toMatchObject({
        status: "indeterminate",
        code: "PAGE_COPY_COMMIT_UNKNOWN",
        pageId: expect.any(String),
      });
    } finally {
      server.close();
      await once(server, "close");
    }
  }
);
