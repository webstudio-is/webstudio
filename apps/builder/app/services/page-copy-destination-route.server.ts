import {
  json,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { arrayBuffer } from "node:stream/consumers";
import isValidFilename from "valid-filename";
import {
  assertAssetCapacity,
  AssetUploadSizeLimitError,
  createAssetRows,
  createSizeLimiter,
  loadAssetDataByProject,
  loadAssetFoldersByProjectWithClient,
  validateCollectionAssetPatch,
  PostgresAssetRepository,
} from "@webstudio-is/asset-uploader/server";
import { sanitizeS3Key } from "@webstudio-is/asset-uploader";
import { readBoundedRequestBytes } from "@webstudio-is/content-engine";
import {
  isAssetFileName,
  publicApiContractVersion,
} from "@webstudio-is/protocol";
import { assetResourceLimits } from "@webstudio-is/sdk/asset-resource-limits";
import {
  formatAssetName,
  getAssetContentHash,
  getFileNameParts,
  validateFileName,
  type Asset,
} from "@webstudio-is/sdk";
import {
  getBrowserAssetFormat,
  pageTransferInsertInput,
} from "@webstudio-is/project-build/runtime";
import { executeApiRuntimeMutation } from "~/services/api-runtime.server";
import {
  createClipboardAssetPaths,
  pageTransferPageInput,
} from "@webstudio-is/project-build/transfer";
import {
  loadDevBuildByProjectId,
  loadRawBuildById,
} from "@webstudio-is/project-build/server";
import {
  authorizeProject,
  type AppContext,
  type ProjectPermit,
} from "@webstudio-is/trpc-interface/index.server";
import { z } from "zod";
import {
  createAssetClient,
  getMaxAssetUploadSize,
} from "~/shared/asset-client";
import { patchLoadedBuild } from "@webstudio-is/project/index.server";
import { assertCliApiContractVersion } from "~/services/api-compatibility.server";
import { validatePageCopyGuard } from "~/shared/sync/page-copy-guard.server";
import { authorizeApiProject, ensureApiCsrf } from "~/services/api-auth.server";
import {
  AssetRestRequestError,
  assetRestErrorResponse,
  parseAssetRestIdentifier,
} from "~/services/asset-rest.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import {
  getPageCopyStorageScope,
  isCurrentPageCopyGrant,
  isPageCopyGrantExpired,
  matchesGrantedAssetRevisions,
  readPageCopyGrant,
} from "~/services/page-copy-grant.server";
import { safeResourceFetch } from "~/services/safe-resource-fetch.server";
import { deduplicateAssetName } from "~/builder/shared/assets/asset-utils";

const relinkInput = z.object({
  kind: z.literal("relink"),
  grant: z.string().min(1),
  expectedVersion: z.number().int().nonnegative(),
  assets: z
    .array(
      z.object({
        sourceId: z.string().min(1),
        expectedName: z.string().min(1),
        targetId: z.string().min(1).max(256),
        folderId: z.string().min(1).max(256).optional(),
      })
    )
    .max(500),
});

const importAssetItemInput = z.strictObject({
  sourceId: z.string().min(1).max(256),
  url: z.string().min(1).max(4096),
  type: z.enum(["image", "font", "file", "video"]),
  filename: z
    .string()
    .min(1)
    .max(assetResourceLimits.assetFilenameCharacters)
    .refine(isAssetFileName),
  deduplicate: z.boolean().optional().default(true),
  preserveFilename: z.boolean().optional().default(false),
  dimensions: z
    .strictObject({
      width: z.number().finite(),
      height: z.number().finite(),
    })
    .optional(),
});

const importInput = z.strictObject({
  kind: z.literal("import"),
  assets: z
    .array(importAssetItemInput)
    .min(1)
    .max(500)
    .refine(
      (assets) =>
        new Set(assets.map(({ sourceId }) => sourceId)).size === assets.length
    ),
});

const requestInput = z.discriminatedUnion("kind", [
  relinkInput,
  importInput,
  z.object({
    kind: z.literal("reserve"),
    assetId: z.string().min(1).max(256),
    filename: z.string().refine(isAssetFileName),
    type: z.enum(["image", "font", "file", "video"]),
    folderId: z.string().min(1).max(256).optional(),
    description: z.string().max(4096).optional(),
  }),
  z.object({
    kind: z.literal("commit"),
    transactionId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
    pageId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
    transfer: pageTransferInsertInput
      .omit({ projectId: true, item: true })
      .extend({
        item: pageTransferPageInput,
      }),
    guard: z.object({
      buildId: z.string(),
      baseVersion: z.number().int().nonnegative(),
      assetCatalogRevision: z.string(),
    }),
  }),
]);

const authorizeDestination = async (
  request: Request,
  permit: ProjectPermit = "build",
  {
    authorizeApiProject: authorizeProjectApi = authorizeApiProject,
    hasProjectPermit = authorizeProject.hasProjectPermit,
  }: {
    authorizeApiProject?: typeof authorizeApiProject;
    hasProjectPermit?: typeof authorizeProject.hasProjectPermit;
  } = {}
) => {
  const projectId = parseAssetRestIdentifier(
    new URL(request.url).searchParams.get("projectId")
  );
  const context = await authorizeProjectApi(request, projectId, permit);
  if ((await hasProjectPermit({ projectId, permit }, context)) === false) {
    throw new Response(null, { status: 403, statusText: "Forbidden" });
  }
  return { projectId, context };
};

export const loadPageCopyRoute = async ({ request }: LoaderFunctionArgs) => {
  preventCrossOriginCookie(request);
  try {
    const { projectId, context } = await authorizeDestination(request);
    const storageScope = getPageCopyStorageScope();
    if (storageScope === undefined) {
      return json({ code: "PAGE_COPY_UNSUPPORTED" }, { status: 501 });
    }
    const build = await loadDevBuildByProjectId(context, projectId);
    const pageId = new URL(request.url).searchParams.get("pageId");
    return json(
      {
        storageScope,
        contractVersion: publicApiContractVersion,
        buildId: build.id,
        version: build.version,
        ...(pageId === null
          ? {}
          : { pageExists: build.pages.pages.has(pageId) }),
      },
      { headers: privateNoStoreResponseHeaders }
    );
  } catch (error) {
    return assetRestErrorResponse(error);
  }
};

const sourceFetchTimeoutMs = 30_000;
const batchImportTimeoutMs = 120_000;
const maxImportUrlConcurrency = 4;
const maxSourceRedirects = 3;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

const createTimeoutScope = (
  timeoutMs: number,
  message: string,
  parentSignal?: AbortSignal
) => {
  const timeoutController = new AbortController();
  const timer = setTimeout(() => {
    timeoutController.abort(new DOMException(message, "TimeoutError"));
  }, timeoutMs);
  const signal =
    parentSignal === undefined
      ? timeoutController.signal
      : AbortSignal.any([parentSignal, timeoutController.signal]);
  return {
    signal,
    cleanup: () => {
      clearTimeout(timer);
    },
  };
};

const iterateAbortableStream = async function* (
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let onAbort: (() => void) | undefined;
  let completed = false;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    if (signal.aborted === false) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  // Prevent unhandled rejection when abort fires between yield and next read().
  abortPromise.catch(() => {});
  try {
    while (true) {
      signal.throwIfAborted();
      const result = await Promise.race([reader.read(), abortPromise]);
      if (result.done) {
        completed = true;
        break;
      }
      yield result.value;
    }
  } finally {
    if (onAbort !== undefined) {
      signal.removeEventListener("abort", onAbort);
    }
    if (completed === false) {
      await reader.cancel().catch(() => {});
    }
    reader.releaseLock();
  }
};

const validateImportSourceUrl = (rawUrl: string): URL => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AssetRestRequestError("Asset source URL is invalid");
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new AssetRestRequestError(
      "Asset source URL must be an HTTP(S) URL without credentials"
    );
  }
  return url;
};

const createBytesStream = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

const createCancelledImportResponse = () =>
  json(
    { errors: "Asset import was cancelled" },
    { status: 499, headers: privateNoStoreResponseHeaders }
  );

const fetchSourceAssetBytes = async ({
  url,
  filename,
  maxUploadSize,
  fetchResource,
  signal,
  timeoutMs,
  isRequestAborted,
}: {
  url: string;
  filename: string;
  maxUploadSize: number;
  fetchResource: typeof safeResourceFetch;
  signal: AbortSignal;
  timeoutMs: number;
  isRequestAborted: () => boolean;
}): Promise<Uint8Array<ArrayBuffer>> => {
  let currentUrl = validateImportSourceUrl(url);
  const itemScope = createTimeoutScope(
    timeoutMs,
    "Timed out fetching source asset",
    signal
  );
  try {
    for (let redirectCount = 0; ; redirectCount += 1) {
      if (isRequestAborted()) {
        throw createCancelledImportResponse();
      }
      if (itemScope.signal.aborted) {
        throw json(
          { errors: "Timed out fetching source asset" },
          { status: 504, headers: privateNoStoreResponseHeaders }
        );
      }

      let response: Response;
      try {
        response = await fetchResource(currentUrl.href, {
          method: "GET",
          credentials: "omit",
          redirect: "manual",
          signal: itemScope.signal,
        });
      } catch (error) {
        if (isRequestAborted()) {
          throw createCancelledImportResponse();
        }
        const nonPublicError =
          error instanceof Error &&
          (error.message === "Host is not publicly routable" ||
            (error.cause instanceof Error &&
              error.cause.message === "Host is not publicly routable"));
        if (nonPublicError) {
          throw new AssetRestRequestError("Host is not publicly routable");
        }
        if (
          itemScope.signal.aborted ||
          (error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError"))
        ) {
          throw json(
            { errors: "Timed out fetching source asset" },
            { status: 504, headers: privateNoStoreResponseHeaders }
          );
        }
        throw json(
          { errors: "Failed to fetch source asset" },
          { status: 502, headers: privateNoStoreResponseHeaders }
        );
      }

      if (redirectStatuses.has(response.status)) {
        response.body?.cancel().catch(() => {});
        const location = response.headers.get("location");
        if (
          location === null ||
          location.trim() === "" ||
          redirectCount >= maxSourceRedirects
        ) {
          throw json(
            {
              errors:
                "Too many or invalid redirects while fetching source asset",
            },
            { status: 502, headers: privateNoStoreResponseHeaders }
          );
        }
        let resolvedUrl: URL;
        try {
          resolvedUrl = new URL(location, currentUrl);
        } catch {
          throw json(
            {
              errors:
                "Too many or invalid redirects while fetching source asset",
            },
            { status: 502, headers: privateNoStoreResponseHeaders }
          );
        }
        currentUrl = validateImportSourceUrl(resolvedUrl.href);
        continue;
      }

      if (response.ok === false) {
        response.body?.cancel().catch(() => {});
        throw json(
          { errors: `Failed to fetch source asset (${response.status})` },
          { status: 502, headers: privateNoStoreResponseHeaders }
        );
      }

      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader !== null) {
        const contentLength = Number(contentLengthHeader);
        if (Number.isFinite(contentLength) && contentLength > maxUploadSize) {
          response.body?.cancel().catch(() => {});
          throw new AssetUploadSizeLimitError(filename, maxUploadSize);
        }
      }

      if (response.body === null) {
        return new Uint8Array(0);
      }

      try {
        return new Uint8Array(
          await arrayBuffer(
            createSizeLimiter(
              maxUploadSize,
              filename
            )(iterateAbortableStream(response.body, itemScope.signal))
          )
        );
      } catch (error) {
        if (isRequestAborted()) {
          throw createCancelledImportResponse();
        }
        if (error instanceof AssetUploadSizeLimitError) {
          throw error;
        }
        if (
          itemScope.signal.aborted ||
          (error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError"))
        ) {
          throw json(
            { errors: "Timed out reading source asset" },
            { status: 504, headers: privateNoStoreResponseHeaders }
          );
        }
        throw json(
          { errors: "Failed to read source asset" },
          { status: 502, headers: privateNoStoreResponseHeaders }
        );
      }
    }
  } finally {
    itemScope.cleanup();
  }
};

const destinationDependencies = {
  authorizeApiProject,
  hasProjectPermit: authorizeProject.hasProjectPermit,
  authorize: authorizeDestination,
  checkCsrf: ensureApiCsrf,
  loadBuild: loadDevBuildByProjectId,
  loadRawBuild: loadRawBuildById,
  patchBuild: patchLoadedBuild,
  loadAssets: loadAssetDataByProject,
  loadFolders: loadAssetFoldersByProjectWithClient,
  readGrant: readPageCopyGrant,
  isGrantExpired: isPageCopyGrantExpired,
  isCurrentGrant: isCurrentPageCopyGrant,
  assertCapacity: assertAssetCapacity,
  createAssetStore: createAssetClient,
  fetchResource: safeResourceFetch,
  getMaxUploadSize: getMaxAssetUploadSize,
  sourceFetchTimeoutMs,
  batchImportTimeoutMs,
  createAssetRepository: ({
    projectId,
    context,
    assetStore,
  }: {
    projectId: string;
    context: AppContext;
    assetStore: ReturnType<typeof createAssetClient>;
  }) =>
    new PostgresAssetRepository({
      projectId,
      context,
      assetStore,
    }),
};

export const createPageCopyDestinationAction =
  (overrides: Partial<typeof destinationDependencies> = {}) =>
  async ({ request }: ActionFunctionArgs) => {
    const dependencies = { ...destinationDependencies, ...overrides };
    if (request.method !== "POST") {
      return new Response(null, { status: 405 });
    }
    preventCrossOriginCookie(request);
    await dependencies.checkCsrf(request);
    try {
      const { projectId, context } = await dependencies.authorize(
        request,
        "edit",
        {
          authorizeApiProject: dependencies.authorizeApiProject,
          hasProjectPermit: dependencies.hasProjectPermit,
        }
      );
      assertCliApiContractVersion(context);
      const parseInput = async () => {
        try {
          const body = await readBoundedRequestBytes(request, 8 * 1024 * 1024);
          return requestInput.safeParse(
            JSON.parse(new TextDecoder().decode(body))
          );
        } catch {
          // JSON parser errors may contain fragments of the request body.
          return;
        }
      };
      const parsed = await parseInput();
      if (parsed?.success !== true) {
        return json({ code: "PAGE_COPY_INVALID_INPUT" }, { status: 400 });
      }
      const input = parsed.data;
      if (input.kind !== "import") {
        await dependencies.authorize(request, "build", {
          authorizeApiProject: dependencies.authorizeApiProject,
          hasProjectPermit: dependencies.hasProjectPermit,
        });
      }
      if (input.kind === "reserve") {
        if (input.folderId !== undefined) {
          const folders = await dependencies.loadFolders(
            projectId,
            context.postgrest.client
          );
          if (!folders.some(({ id }) => id === input.folderId)) {
            return json(
              { code: "PAGE_COPY_DESTINATION_FOLDER_MISMATCH" },
              { status: 409 }
            );
          }
        }
        const repository = dependencies.createAssetRepository({
          projectId,
          context,
          assetStore: dependencies.createAssetStore(),
        });
        const ticket = await repository.createUploadTicket(
          {
            type: input.type,
            filename: input.filename,
            folderId: input.folderId,
            description: input.description,
          },
          () => input.assetId
        );
        return json(ticket, { headers: privateNoStoreResponseHeaders });
      }
      if (input.kind === "import") {
        if (request.signal.aborted) {
          throw createCancelledImportResponse();
        }
        const validatedItems = input.assets.map((item) => ({
          ...item,
          normalizedUrl: validateImportSourceUrl(item.url).href,
        }));
        const { assets: existingAssets } = await dependencies.loadAssets(
          projectId,
          context,
          { skipPermissionsCheck: true }
        );
        const existingRootNames = new Set(
          existingAssets
            .filter((asset) => asset.folderId === undefined)
            .map((asset) => formatAssetName(asset))
        );
        const preparedItems = validatedItems.map((item) => {
          const resolvedFilename = item.preserveFilename
            ? item.filename
            : deduplicateAssetName(item.filename, existingRootNames);
          if (item.preserveFilename === false) {
            existingRootNames.add(resolvedFilename);
          }
          const sanitizedFilename = sanitizeS3Key(resolvedFilename);
          const displayFilename = getFileNameParts(resolvedFilename).basename;
          if (
            isValidFilename(displayFilename) === false ||
            isAssetFileName(sanitizedFilename) === false
          ) {
            throw new AssetRestRequestError(
              "Project id, type or filename are invalid"
            );
          }
          validateFileName(sanitizedFilename);
          const videoFormat =
            item.type === "video"
              ? getBrowserAssetFormat({
                  contentType: null,
                  name: sanitizedFilename,
                })
              : undefined;
          if (item.type === "video" && videoFormat === undefined) {
            throw new AssetRestRequestError(
              "Imported asset type does not match its source"
            );
          }
          return {
            ...item,
            resolvedFilename,
            sanitizedFilename,
            displayFilename,
            videoFormat,
          };
        });
        const itemsByUrl = new Map<string, typeof preparedItems>();
        for (const item of preparedItems) {
          const group = itemsByUrl.get(item.normalizedUrl);
          if (group === undefined) {
            itemsByUrl.set(item.normalizedUrl, [item]);
          } else {
            group.push(item);
          }
        }
        const repository = dependencies.createAssetRepository({
          projectId,
          context,
          assetStore: dependencies.createAssetStore(),
        });
        const maxUploadSize = dependencies.getMaxUploadSize();
        // Only non-deduplicated uploads (contentHash === undefined) are safe to
        // delete during partial-batch rollback because deduplicable uploads are
        // immediately visible to concurrent requests via content-hash lookup.
        const rollbackAssetIds = new Set<string>();
        const importedBySourceId = new Map<string, Asset>();
        const batchScope = createTimeoutScope(
          dependencies.batchImportTimeoutMs,
          "Timed out importing source assets",
          request.signal
        );
        const failureController = new AbortController();
        const workerSignal = AbortSignal.any([
          batchScope.signal,
          failureController.signal,
        ]);
        const throwIfImportAborted = () => {
          if (batchScope.signal.aborted === false) {
            return;
          }
          if (request.signal.aborted) {
            throw createCancelledImportResponse();
          }
          throw json(
            { errors: "Timed out importing source assets" },
            { status: 504, headers: privateNoStoreResponseHeaders }
          );
        };
        const urlGroups = [...itemsByUrl.entries()];
        let nextGroupIndex = 0;
        let hasFailure = false;
        let firstFailure: unknown;
        const workerCount = Math.min(maxImportUrlConcurrency, urlGroups.length);
        try {
          await Promise.all(
            Array.from({ length: workerCount }, async () => {
              while (nextGroupIndex < urlGroups.length) {
                if (workerSignal.aborted) {
                  break;
                }
                const [url, group] = urlGroups[nextGroupIndex++]!;
                try {
                  throwIfImportAborted();
                  const bytes = await fetchSourceAssetBytes({
                    url,
                    filename: group[0].resolvedFilename,
                    maxUploadSize,
                    fetchResource: dependencies.fetchResource,
                    signal: workerSignal,
                    timeoutMs: dependencies.sourceFetchTimeoutMs,
                    isRequestAborted: () => request.signal.aborted,
                  });
                  if (failureController.signal.aborted) {
                    break;
                  }
                  throwIfImportAborted();
                  const groupContentHash = group.some(
                    (item) => item.deduplicate
                  )
                    ? await getAssetContentHash(bytes)
                    : undefined;
                  for (const item of group) {
                    if (failureController.signal.aborted) {
                      break;
                    }
                    throwIfImportAborted();
                    const contentHash = item.deduplicate
                      ? groupContentHash
                      : undefined;
                    const ticket = await repository.createUploadTicket({
                      type: item.type,
                      filename: item.sanitizedFilename,
                      displayFilename: item.displayFilename,
                      contentHash,
                    });
                    if (ticket.deduplicated) {
                      if (ticket.asset.type !== item.type) {
                        throw new AssetRestRequestError(
                          "Imported asset type does not match its source"
                        );
                      }
                      importedBySourceId.set(item.sourceId, ticket.asset);
                      continue;
                    }
                    const assetInfoFallback =
                      item.type === "video" &&
                      item.dimensions !== undefined &&
                      item.videoFormat !== undefined
                        ? {
                            width: item.dimensions.width,
                            height: item.dimensions.height,
                            format: item.videoFormat,
                          }
                        : undefined;
                    const asset = await repository.completeUpload({
                      name: ticket.name,
                      data: createBytesStream(bytes),
                      assetInfoFallback,
                      assetId: ticket.assetId,
                    });
                    if (item.deduplicate === false) {
                      rollbackAssetIds.add(asset.id);
                    }
                    if (asset.type !== item.type) {
                      throw new AssetRestRequestError(
                        "Imported asset type does not match its source"
                      );
                    }
                    importedBySourceId.set(item.sourceId, asset);
                  }
                } catch (error) {
                  if (hasFailure === false) {
                    hasFailure = true;
                    firstFailure = error;
                    failureController.abort();
                  }
                  break;
                }
              }
            })
          );
          if (hasFailure) {
            throw firstFailure;
          }
          throwIfImportAborted();
          return json(
            {
              assets: preparedItems.map((item) => ({
                sourceId: item.sourceId,
                asset: importedBySourceId.get(item.sourceId)!,
              })),
            },
            { headers: privateNoStoreResponseHeaders }
          );
        } catch (error) {
          if (rollbackAssetIds.size > 0) {
            try {
              await repository.delete([...rollbackAssetIds]);
            } catch {
              console.error(
                "Failed to clean up partially imported page-copy assets"
              );
            }
          }
          throw error;
        } finally {
          batchScope.cleanup();
        }
      }
      if (input.kind === "commit") {
        const current = await dependencies.loadBuild(context, projectId);
        if (current.id !== input.guard.buildId) {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        const build = await dependencies.loadRawBuild(
          context,
          input.guard.buildId
        );
        if (build.projectId !== projectId || build.deployment !== null) {
          return new Response(null, { status: 404 });
        }
        if (
          build.lastTransactionId === input.transactionId &&
          current.pages.pages.has(input.pageId)
        ) {
          return json(
            { version: build.version, pageId: input.pageId },
            { headers: privateNoStoreResponseHeaders }
          );
        }
        if (
          current.pages.pages.has(input.pageId) ||
          current.pages.folders.has(input.pageId) ||
          current.pages.pageTemplates?.has(input.pageId) === true ||
          current.version !== build.version ||
          !(await validatePageCopyGuard({
            guard: input.guard,
            context,
            projectId,
            buildId: input.guard.buildId,
            version: build.version,
            loadAssets: dependencies.loadAssets,
          }))
        ) {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        const { assets, assetFolders } = await dependencies.loadAssets(
          projectId,
          context,
          {
            skipPermissionsCheck: true,
          }
        );
        const mutation = await executeApiRuntimeMutation<{ id: string }>({
          id: "pageTransfer.insert",
          build: current,
          assets,
          assetFolders,
          input: { ...input.transfer, projectId },
          context: { createPageId: () => input.pageId },
        });
        if (
          mutation.result.id !== input.pageId ||
          mutation.payload.some(
            ({ namespace }) =>
              namespace === "assets" || namespace === "assetFolders"
          )
        ) {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        const result = await dependencies.patchBuild(
          {
            build,
            buildId: input.guard.buildId,
            projectId,
            clientVersion: input.guard.baseVersion,
            transactions: [
              { id: input.transactionId, payload: mutation.payload },
            ],
          },
          context
        );
        if (result.status !== "ok") {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        return json(
          { version: result.version, pageId: mutation.result.id },
          { headers: privateNoStoreResponseHeaders }
        );
      }
      const grant = await dependencies.readGrant(input.grant);
      if (grant === undefined) {
        const assetIds = input.assets.map(({ sourceId }) => sourceId);
        if (await dependencies.isGrantExpired(input.grant, assetIds)) {
          return json(
            { code: "PAGE_COPY_GRANT_EXPIRED" },
            { status: 403, headers: privateNoStoreResponseHeaders }
          );
        }
        return new Response(null, { status: 403 });
      }
      if (
        input.assets.some(({ sourceId }) => !grant.assetIds.includes(sourceId))
      ) {
        return new Response(null, { status: 403 });
      }
      const [build, source, target, sourceIsCurrent] = await Promise.all([
        dependencies.loadBuild(context, projectId),
        dependencies.loadAssets(grant.projectId, context, {
          skipPermissionsCheck: true,
        }),
        dependencies.loadAssets(projectId, context, {
          skipPermissionsCheck: true,
        }),
        dependencies.isCurrentGrant(grant, context.postgrest.client),
      ]);
      if (!sourceIsCurrent || build.version !== input.expectedVersion) {
        return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
      }
      const sourceAssets = new Map(
        source.assets.map((asset) => [asset.id, asset])
      );
      const targetAssets = new Map(
        target.assets.map((asset) => [asset.id, asset])
      );
      const targetFolders = new Map(
        target.assetFolders.map((folder) => [folder.id, folder])
      );
      const sourcePaths = createClipboardAssetPaths(
        source.assets,
        new Map(source.assetFolders.map((folder) => [folder.id, folder]))
      );
      const targetPaths = new Map(
        Object.entries(
          createClipboardAssetPaths(target.assets, targetFolders)
        ).map(([id, path]) => [path, id])
      );
      const created = [];
      const reused = [];
      for (const item of input.assets) {
        const sourceAsset = sourceAssets.get(item.sourceId);
        if (
          sourceAsset === undefined ||
          sourceAsset.name !== item.expectedName ||
          !matchesGrantedAssetRevisions(
            grant,
            [sourceAsset],
            source.assetFolders
          )
        ) {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        if (item.folderId !== undefined && !targetFolders.has(item.folderId)) {
          return json({ code: "PAGE_COPY_STALE" }, { status: 409 });
        }
        const existing = targetAssets.get(item.targetId);
        const alias = {
          ...sourceAsset,
          id: item.targetId,
          projectId,
          folderId: item.folderId,
        };
        const path = createClipboardAssetPaths([alias], targetFolders)[
          alias.id
        ];
        if (path !== sourcePaths[item.sourceId]) {
          return json({ code: "PAGE_COPY_ASSET_CONFLICT" }, { status: 409 });
        }
        if (existing !== undefined) {
          if (
            existing.name !== alias.name ||
            existing.filename !== alias.filename ||
            existing.description !== alias.description ||
            existing.folderId !== alias.folderId
          ) {
            return json({ code: "PAGE_COPY_ASSET_CONFLICT" }, { status: 409 });
          }
          reused.push(existing);
        } else {
          if (targetPaths.has(path)) {
            return json({ code: "PAGE_COPY_ASSET_CONFLICT" }, { status: 409 });
          }
          created.push(alias);
          targetAssets.set(alias.id, alias);
          targetPaths.set(path, alias.id);
        }
      }
      if (created.length > 0) {
        await dependencies.assertCapacity(projectId, context, created.length);
        await validateCollectionAssetPatch({
          current: new Map(target.assets.map((asset) => [asset.id, asset])),
          next: targetAssets,
          assetStore: dependencies.createAssetStore(),
          canBuild: true,
        });
        const result = await context.postgrest.client
          .from("Asset")
          .insert(createAssetRows(created, projectId));
        if (result.error) {
          throw result.error;
        }
        // The source may have been deleted after the grant was checked. Its
        // deletion can mark the shared File row as deleted, so restore files
        // after the destination Asset references have been inserted.
        const restoredFiles = await context.postgrest.client
          .from("File")
          .update({ isDeleted: false })
          .in(
            "name",
            created.map(({ name }) => name)
          )
          .eq("status", "UPLOADED")
          .select("name");
        if (restoredFiles.error) {
          throw restoredFiles.error;
        }
        const restoredNames = new Set(
          (restoredFiles.data ?? []).map(({ name }) => name)
        );
        if (created.some(({ name }) => !restoredNames.has(name))) {
          return json(
            { code: "PAGE_COPY_SOURCE_ASSET_MISSING" },
            { status: 409 }
          );
        }
      }
      return json(
        { created, reused },
        { headers: privateNoStoreResponseHeaders }
      );
    } catch (error) {
      return assetRestErrorResponse(error);
    }
  };

export const handlePageCopyRoute = createPageCopyDestinationAction();
