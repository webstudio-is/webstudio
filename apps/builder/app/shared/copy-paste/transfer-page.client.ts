import deepEqual from "fast-deep-equal";
import * as httpClient from "@webstudio-is/http-client";
import { parseBuilderUrl } from "@webstudio-is/protocol";
import {
  assetContentDescriptorHeader,
  parseAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import type {
  ConflictResolution,
  RootStyleConflictResolution,
} from "@webstudio-is/project-build/runtime";
import {
  executeBuilderRuntimeOperation,
  type BuilderRuntimeMutation,
} from "@webstudio-is/project-build/runtime";
import {
  collectPageTransferItems,
  executePageTransfer,
  pageCopyError,
  pageCopyFailure,
  createPageCopyArtifacts,
  getStaticAssetResourceDependencies,
  planPageTransfer,
  previewPageTransfer,
  projectPageCopyAssets,
  trackPageCopyFolder,
  type PageTransferItem,
} from "@webstudio-is/project-build/transfer";
import {
  createAssetFolderHierarchy,
  createId,
  hasAssetsResourceUrl,
  type Asset,
} from "@webstudio-is/sdk";
import { fetch as builderFetch } from "../fetch.client";
import {
  canCommitWebstudioData,
  getWebstudioData,
} from "../instance-utils/data";
import {
  commitGuardedPageCopy,
  createSyncChangesFromBuilderPatchPayload,
} from "../sync/builder-patch";
import { $authPermit, $authToken } from "../nano-states";
import { $project } from "../sync/data-stores";
import { draftPersistence } from "../sync/draft-persistence";
import { externalContentSyncStore } from "../sync/sync-stores";
import { invalidateAssets } from "../resources";
import { startGlobalProgress } from "../global-progress";

const sourceFetch = globalThis.fetch;
const activeTransfers = new Map<string, Promise<unknown>>();
export const hasPageCopyAssetsQuery = (item: PageTransferItem) =>
  collectPageTransferItems(item).some((entry) =>
    [entry.rootFragment, entry.bodyFragment].some(({ resources }) =>
      resources.some(hasAssetsResourceUrl)
    )
  );

export const getPageClipboardGrant = async ({
  projectId,
  item,
  renewGrant,
  request = builderFetch,
  expectedRevision,
  sourceCatalog,
  origin = window.location.origin,
  requestOrigin = origin,
  authToken,
}: {
  projectId: string;
  item: PageTransferItem;
  renewGrant?: string;
  request?: typeof fetch;
  expectedRevision?: { buildId: string; version?: number };
  sourceCatalog?: Pick<
    ReturnType<typeof getWebstudioData>,
    "assets" | "assetFolders"
  >;
  origin?: string;
  requestOrigin?: string;
  authToken?: string;
}) => {
  const connection = { origin, requestOrigin, projectId, authToken, request };
  const pageId = item.type === "page" ? item.page.id : undefined;
  if (renewGrant !== undefined) {
    return httpClient.issuePageCopySourceGrant(connection, {
      pageId,
      renewGrant,
    });
  }
  const fragments = collectPageTransferItems(item).flatMap((entry) => [
    entry.rootFragment,
    entry.bodyFragment,
  ]);
  const assetIds = new Set(
    fragments.flatMap(({ assets }) => assets.map(({ id }) => id))
  );
  const queries = hasPageCopyAssetsQuery(item)
    ? sourceCatalog === undefined
      ? (() => {
          // The clipboard alone cannot determine the results of a source query.
          throw pageCopyError("PAGE_COPY_RECOPY_REQUIRED");
        })()
      : getStaticAssetResourceDependencies(fragments, [
          ...sourceCatalog.assets.values(),
        ])
    : undefined;
  if (queries !== undefined) {
    for (const { assets } of queries.values()) {
      for (const { id } of assets) {
        assetIds.add(id);
      }
    }
  }
  return httpClient.issuePageCopySourceGrant(connection, {
    pageId,
    assetIds: [...assetIds],
    expectedRevision,
  });
};

export const transferBuilderPage = async (
  params: Parameters<typeof transferBuilderPageImpl>[0]
) => {
  const previous = activeTransfers.get(params.projectId) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => transferBuilderPageImpl(params));
  activeTransfers.set(params.projectId, next);
  try {
    return await next;
  } finally {
    if (activeTransfers.get(params.projectId) === next) {
      activeTransfers.delete(params.projectId);
    }
  }
};

const transferBuilderPageImpl = async ({
  item,
  sourceOrigin,
  sourceGrant,
  sourceGrantError,
  sourceProjectId,
  sourceRevision,
  hasRenderedScope = false,
  targetFolderId,
  projectId,
  conflictResolution,
  rootStyleConflictResolution,
  request = builderFetch,
  readSourceRequest = sourceFetch,
  destinationOrigin = window.location.origin,
  onProgress,
}: {
  item: PageTransferItem;
  sourceOrigin: string | undefined;
  sourceGrant: string | undefined;
  sourceGrantError?: string;
  sourceProjectId: string | undefined;
  sourceRevision: { buildId: string; version?: number } | undefined;
  hasRenderedScope?: boolean;
  targetFolderId: string;
  projectId: string;
  conflictResolution: ConflictResolution | undefined;
  rootStyleConflictResolution: RootStyleConflictResolution | undefined;
  request?: typeof fetch;
  readSourceRequest?: typeof fetch;
  destinationOrigin?: string;
  onProgress?: (value: number) => void;
}) => {
  if ($authPermit.get() === "view" || canCommitWebstudioData() === false) {
    return pageCopyFailure(
      pageCopyError("PAGE_COPY_REQUEST_FAILED"),
      createPageCopyArtifacts()
    );
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(sourceOrigin ?? destinationOrigin);
  } catch {
    return pageCopyFailure(
      pageCopyError("PAGE_COPY_SOURCE_UNSUPPORTED"),
      createPageCopyArtifacts()
    );
  }
  if (
    parsedOrigin.protocol !== "https:" &&
    parsedOrigin.origin !== destinationOrigin
  ) {
    return pageCopyFailure(
      pageCopyError("PAGE_COPY_SOURCE_UNSUPPORTED"),
      createPageCopyArtifacts()
    );
  }
  const origin = parsedOrigin.origin;
  const destination = {
    origin: destinationOrigin,
    requestOrigin: destinationOrigin,
    projectId,
    request,
  };
  const sameDeployment =
    parseBuilderUrl(origin).sourceOrigin ===
    parseBuilderUrl(destinationOrigin).sourceOrigin;
  const ownedProgress =
    onProgress === undefined ? startGlobalProgress(10) : undefined;
  const progress = ownedProgress ?? {
    set: onProgress!,
    complete: () => {},
    fail: () => {},
  };
  let didCompleteProgress = false;
  const finishProgress = (succeeded: boolean) => {
    if (didCompleteProgress) {
      return;
    }
    didCompleteProgress = true;
    if (succeeded) {
      progress.complete();
    } else {
      progress.fail();
    }
  };
  try {
    const pageItems = collectPageTransferItems(item);
    const candidateProjects = new Set(
      pageItems.flatMap((entry) =>
        [entry.rootFragment, entry.bodyFragment].flatMap(({ assets }) =>
          assets.map(({ projectId }) => projectId)
        )
      )
    );
    const candidate =
      sourceProjectId ??
      (candidateProjects.size === 1 ? [...candidateProjects][0] : undefined);
    const destinationAuthToken = $authToken.get();
    if (sourceGrantError !== undefined) {
      throw pageCopyError(sourceGrantError);
    }
    const canAuthSourceDirectly =
      sameDeployment &&
      sourceGrant === undefined &&
      destinationAuthToken === undefined &&
      candidate !== undefined;
    if (sourceGrant === undefined && sameDeployment === false) {
      throw pageCopyError("PAGE_COPY_SOURCE_UNAUTHORIZED");
    }
    if (sourceGrant === undefined && canAuthSourceDirectly === false) {
      throw pageCopyError("PAGE_COPY_RECOPY_REQUIRED");
    }
    if (hasPageCopyAssetsQuery(item)) {
      getStaticAssetResourceDependencies(
        pageItems.flatMap((entry) => [entry.rootFragment, entry.bodyFragment]),
        []
      );
    }
    let sourceBuildId = sourceRevision?.buildId;
    let sourceStorageScope: string | undefined;
    let loadedSourceCatalog:
      | {
          assets: Map<string, Asset>;
          assetFolders: Map<string, (typeof target.folders)[number]>;
        }
      | undefined;
    const renewSource = async (current?: string) => {
      if (
        !sameDeployment ||
        destinationAuthToken !== undefined ||
        candidate === undefined
      ) {
        throw pageCopyError("PAGE_COPY_RECOPY_REQUIRED");
      }
      let grantInfo;
      try {
        grantInfo = await getPageClipboardGrant({
          projectId: candidate,
          item,
          renewGrant: current,
          sourceCatalog: loadedSourceCatalog,
          expectedRevision:
            current === undefined && sourceBuildId !== undefined
              ? { buildId: sourceBuildId }
              : undefined,
          request,
          origin,
          requestOrigin: destinationOrigin,
        });
      } catch (error) {
        const status = httpClient.getErrorStatus(error);
        if (status === 401 || status === 403) {
          throw pageCopyError("PAGE_COPY_SOURCE_UNAUTHORIZED");
        }
        throw error;
      }
      if (
        (sourceBuildId !== undefined && grantInfo.buildId !== sourceBuildId) ||
        (sourceStorageScope !== undefined &&
          grantInfo.storageScope !== sourceStorageScope) ||
        typeof grantInfo.grant !== "string" ||
        grantInfo.grant.length === 0
      ) {
        throw pageCopyError("PAGE_COPY_SOURCE_STALE");
      }
      return grantInfo;
    };
    let grant = sourceGrant;
    const isExpiredGrantError = (error: unknown) =>
      httpClient.getErrorStatus(error) === 403 &&
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "PAGE_COPY_GRANT_EXPIRED";
    const withSourceGrant = async <Result>(
      read: (grant: string) => Promise<Result>
    ): Promise<Result> => {
      if (grant === undefined) {
        grant = (await renewSource()).grant;
      }
      try {
        return await read(grant);
      } catch (error) {
        if (!isExpiredGrantError(error)) {
          throw error;
        }
        grant = (await renewSource(grant)).grant;
        return await read(grant);
      }
    };
    const sourceConnection =
      canAuthSourceDirectly && candidate !== undefined
        ? {
            origin,
            requestOrigin: destinationOrigin,
            projectId: candidate,
            request,
          }
        : undefined;
    const readManifest = () =>
      withSourceGrant((current) =>
        httpClient.readPageCopySourceManifest(
          origin,
          current,
          readSourceRequest
        )
      );
    const awaitDraft = () =>
      draftPersistence.wait(projectId, { signal: AbortSignal.timeout(30_000) });
    await Promise.all([
      awaitDraft(),
      sameDeployment &&
      candidate !== undefined &&
      draftPersistence.isActive(candidate)
        ? draftPersistence.wait(candidate, {
            signal: AbortSignal.timeout(30_000),
          })
        : Promise.resolve(),
    ]);
    const getCatalog = async () => {
      const [{ assets }, { folders }] = await Promise.all([
        httpClient.listProjectAssets(destination),
        httpClient.listProjectAssetFolders(destination),
      ]);
      return { assets, folders };
    };
    const loadSource = async () => {
      if (sourceConnection !== undefined) {
        try {
          const [info, { assets }, { folders }] = await Promise.all([
            httpClient.getPageCopySource(sourceConnection),
            httpClient.listProjectAssets(sourceConnection),
            httpClient.listProjectAssetFolders(sourceConnection),
          ]);
          return {
            source: {
              projectId: sourceConnection.projectId,
              pageId: item.type === "page" ? item.page.id : undefined,
              buildId: info.buildId,
              version: info.version,
            },
            storageScope: info.storageScope,
            assets,
            folders,
          };
        } catch (error) {
          const status = httpClient.getErrorStatus(error);
          if (status === 401 || status === 403) {
            throw pageCopyError("PAGE_COPY_SOURCE_UNAUTHORIZED");
          }
          throw error;
        }
      }
      return await readManifest();
    };
    const [source, target, initial] = await Promise.all([
      loadSource(),
      getCatalog(),
      httpClient.getPageCopyDestination(destination),
    ]);
    sourceBuildId = source.source.buildId;
    sourceStorageScope = source.storageScope;
    loadedSourceCatalog = {
      assets: new Map(source.assets.map((asset) => [asset.id, asset])),
      assetFolders: new Map(
        source.folders.map((folder) => [folder.id, folder])
      ),
    };
    if (
      (item.type === "page" &&
        source.source.pageId !== undefined &&
        source.source.pageId !== item.page.id) ||
      (sourceProjectId !== undefined &&
        source.source.projectId !== sourceProjectId) ||
      (sourceRevision !== undefined &&
        source.source.buildId !== sourceRevision.buildId)
    ) {
      throw pageCopyError("PAGE_COPY_SOURCE_UNAUTHORIZED");
    }
    const sameStorage = source.storageScope === initial.storageScope;
    const read = async (asset: Asset) => {
      if (sourceConnection !== undefined) {
        const response = await httpClient.readProjectAssetContent({
          ...sourceConnection,
          assetId: asset.id,
        });
        const descriptor = parseAssetContentDescriptor(
          response.headers.get(assetContentDescriptorHeader)
        );
        if (
          descriptor?.name !== asset.name ||
          descriptor?.id !== asset.id ||
          descriptor.projectId !== sourceConnection.projectId
        ) {
          throw pageCopyError("PAGE_COPY_SOURCE_STALE");
        }
        return response;
      }
      return await withSourceGrant((current) =>
        httpClient.readPageCopySourceAsset(
          origin,
          current,
          asset,
          readSourceRequest
        )
      );
    };
    const plan = await planPageTransfer({
      item,
      source,
      target,
      targetProjectId: projectId,
      sameStorage,
      sameProject: sameStorage && source.source.projectId === projectId,
      hasRenderedScope,
      supportsRelinkFilename: initial.supportsRelinkFilename,
      readDocument: async (asset) => await (await read(asset)).text(),
    });
    progress.set(25);

    const mutate = async (item: PageTransferItem, state = getWebstudioData()) =>
      await executeBuilderRuntimeOperation<
        BuilderRuntimeMutation<{ id: string; didReachBreakpointLimit: boolean }>
      >({
        id: "pageTransfer.insert",
        state,
        context: { createId: () => createId("nano") },
        input: {
          item,
          projectId,
          targetFolderId,
          conflictResolution,
          rootStyleConflictResolution,
        },
      });
    const state = getWebstudioData();
    await mutate(previewPageTransfer(plan), {
      ...state,
      assets: new Map([
        ...state.assets,
        ...plan.assets.map(({ target }) => [target.id, target] as const),
      ]),
    });
    const persisted = {
      assets: new Map<string, Asset>(),
      folders: new Map<string, (typeof target.folders)[number]>(),
    };
    const assertProject = () => {
      if ($project.get()?.id !== projectId) {
        throw pageCopyError("PAGE_COPY_STALE");
      }
    };
    let didReachBreakpointLimit = false;
    const artifacts = createPageCopyArtifacts();
    let pendingTargetId: string | undefined;
    const scopedSourceAssets = plan.assets.map(({ source }) => source);
    const sourceHierarchy = createAssetFolderHierarchy(
      new Map(source.folders.map((folder) => [folder.id, folder]))
    );
    const scopedSourceFolders = new Map(
      scopedSourceAssets.flatMap(({ folderId }) =>
        sourceHierarchy
          .getPath(folderId)
          .map((folder) => [folder.id, folder] as const)
      )
    );
    const validateSource = async () => {
      const current = await loadSource();
      const assetsById = new Map(
        current.assets.map((asset) => [asset.id, asset])
      );
      const foldersById = new Map(
        current.folders.map((folder) => [folder.id, folder])
      );
      if (
        current.source.buildId !== source.source.buildId ||
        current.storageScope !== source.storageScope ||
        scopedSourceAssets.some(
          (asset) => !deepEqual(asset, assetsById.get(asset.id))
        ) ||
        [...scopedSourceFolders].some(
          ([id, folder]) => !deepEqual(folder, foldersById.get(id))
        )
      ) {
        throw pageCopyError("PAGE_COPY_SOURCE_STALE");
      }
    };
    await validateSource();
    try {
      const result = await executePageTransfer({
        plan,
        createFolder: async ({ name, parentId }) => {
          assertProject();
          const folder = await trackPageCopyFolder(
            artifacts,
            { name, parentId },
            async () =>
              (
                await httpClient.createProjectAssetFolder({
                  ...destination,
                  name,
                  parentId,
                })
              ).folder
          );
          persisted.folders.set(folder.id, folder);
          return folder;
        },
        stageAssets: async (plans) => {
          assertProject();
          const remainingCount = plans.filter((plan) => !plan.reuse).length;
          let stagedCount = 0;
          const stagedAssets = await projectPageCopyAssets({
            plans,
            sameStorage,
            relink: async (plans) => {
              const targetIds = plans.map(({ target }) => target.id);
              const relinkAssets = plans.map(({ source, target }) => ({
                sourceId: source.id,
                targetId: target.id,
                expectedName: source.name,
                folderId: target.folderId,
                ...(target.filename !== undefined &&
                target.filename !== source.filename
                  ? { filename: target.filename }
                  : {}),
              }));
              const { created, reused } =
                sourceConnection !== undefined
                  ? await (() => {
                      artifacts.unconfirmedAssetIds.push(...targetIds);
                      return httpClient.relinkPageCopyAssets(destination, {
                        sourceProjectId: source.source.projectId,
                        expectedVersion: initial.version,
                        assets: relinkAssets,
                      });
                    })()
                  : await withSourceGrant(async (currentGrant) => {
                      artifacts.unconfirmedAssetIds.push(...targetIds);
                      try {
                        return await httpClient.relinkPageCopyAssets(
                          destination,
                          {
                            grant: currentGrant,
                            expectedVersion: initial.version,
                            assets: relinkAssets,
                          }
                        );
                      } catch (error) {
                        if (isExpiredGrantError(error)) {
                          artifacts.unconfirmedAssetIds = [];
                        }
                        throw error;
                      }
                    });
              artifacts.unconfirmedAssetIds = [];
              artifacts.assetIds.push(...created.map(({ id }) => id));
              for (const asset of [...created, ...reused]) {
                persisted.assets.set(asset.id, asset);
              }
              progress.set(80);
              return [...created, ...reused];
            },
            upload: async ({ source, target, document }) => {
              assertProject();
              const asset = await httpClient.uploadPageCopyAsset({
                connection: destination,
                source,
                target,
                read,
                document,
                onReserveStarted: () =>
                  artifacts.unconfirmedAssetIds.push(target.id),
                onReserved: (reservation) => {
                  artifacts.unconfirmedAssetIds = [];
                  artifacts.reservations.push(reservation);
                },
              });
              persisted.assets.set(asset.id, asset);
              artifacts.assetIds.push(asset.id);
              stagedCount += 1;
              if (remainingCount > 0) {
                progress.set(
                  30 + Math.round((stagedCount / remainingCount) * 55)
                );
              }
              return asset;
            },
          });
          progress.set(85);
          return stagedAssets;
        },
        readTarget: getCatalog,
        commit: async (item, revision) => {
          progress.set(90);
          assertProject();
          await awaitDraft();
          await validateSource();
          const current = await httpClient.getPageCopyDestination(destination);
          assertProject();
          if (
            current.version !== initial.version ||
            current.buildId !== initial.buildId
          ) {
            throw pageCopyError("PAGE_COPY_STALE");
          }
          const previousState = getWebstudioData();
          const assetPatches = [...persisted.assets.values()].map((asset) => ({
            op: previousState.assets.has(asset.id)
              ? ("replace" as const)
              : ("add" as const),
            path: [asset.id],
            value: asset,
          }));
          const folderPatches = [...persisted.folders.values()].map(
            (folder) => ({
              op: "add" as const,
              path: [folder.id],
              value: folder,
            })
          );
          // These were persisted by the asset API. Only share the records with
          // Builder and the canvas, without queuing another database write.
          externalContentSyncStore.createTransactionFromChanges(
            createSyncChangesFromBuilderPatchPayload({
              data: previousState,
              payload: [
                { namespace: "assets", patches: assetPatches },
                { namespace: "assetFolders", patches: folderPatches },
              ],
            })
          );
          invalidateAssets();
          const mutation = await mutate(item);
          didReachBreakpointLimit = mutation.result.didReachBreakpointLimit;
          assertProject();
          pendingTargetId = mutation.result.id;
          const stagedAssetIds = [...persisted.assets.keys()];
          const stagedFolderIds = [...persisted.folders.keys()];
          const stagedCatalog =
            stagedAssetIds.length === 0 && stagedFolderIds.length === 0
              ? undefined
              : {
                  assetIds: stagedAssetIds,
                  folderIds: stagedFolderIds,
                };
          const committed = await commitGuardedPageCopy({
            data: getWebstudioData(),
            payload: mutation.payload,
            guard: {
              buildId: initial.buildId,
              baseVersion: initial.version,
              assetCatalogRevision: revision,
              ...(stagedCatalog === undefined ? {} : { stagedCatalog }),
            },
          });
          if (committed !== true) {
            const observed = await httpClient
              .getPageCopyDestination(
                destination,
                item.type === "page" ? mutation.result.id : undefined,
                mutation.result.id
              )
              .catch(() => undefined);
            if (
              observed?.targetExists !== true &&
              observed?.pageExists !== true
            ) {
              if (
                committed === false &&
                (observed?.targetExists === false ||
                  observed?.pageExists === false)
              ) {
                pendingTargetId = undefined;
              }
              throw pageCopyError("PAGE_COPY_STALE");
            }
          }
          return { pageId: mutation.result.id };
        },
      });
      finishProgress(true);
      return {
        ...result,
        status: "committed" as const,
        didReachBreakpointLimit,
      };
    } catch (error) {
      finishProgress(false);
      return pageCopyFailure(error, artifacts, pendingTargetId);
    }
  } finally {
    finishProgress(false);
  }
};
