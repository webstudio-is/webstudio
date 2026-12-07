import { TRPCError } from "@trpc/server";
import { arrayBuffer } from "node:stream/consumers";
import isValidFilename from "valid-filename";
import { z } from "zod";
import {
  AssetUploadSizeLimitError,
  chunkPostgrestFileNames,
  createSizeLimiter,
  loadAssetDataByProject,
  PostgresAssetRepository,
} from "@webstudio-is/asset-uploader/server";
import { sanitizeS3Key } from "@webstudio-is/asset-uploader";
import { getBrowserAssetFormat } from "@webstudio-is/project-build/runtime";
import { isAssetFileName } from "@webstudio-is/protocol";
import { assetResourceLimits } from "@webstudio-is/sdk/asset-resource-limits";
import {
  detectAssetType,
  formatAssetName,
  getAssetContentHash,
  getFileNameParts,
  validateFileName,
  type Asset,
} from "@webstudio-is/sdk";
import {
  authorizeProject,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { deduplicateAssetName } from "~/builder/shared/assets/asset-utils";
import { assertCliApiContractVersion } from "~/services/api-compatibility.server";
import { assertApiProjectPermit } from "~/services/api-permits.server";
import { AssetRestRequestError } from "~/services/asset-rest.server";
import { safeResourceFetch } from "~/services/safe-resource-fetch.server";
import {
  createAssetClient,
  getMaxAssetUploadSize,
} from "~/shared/asset-client";
import {
  authorizePageCopyProject,
  toPageCopyTrpcError,
} from "~/services/page-copy-control.server";

const sourceFetchTimeoutMs = 30_000;
const batchImportTimeoutMs = 120_000;
const maxImportUrlConcurrency = 4;
const maxSourceRedirects = 3;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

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

export const importBatchAssetsInput = z.strictObject({
  projectId: z
    .string()
    .min(1)
    .max(assetResourceLimits.assetIdentifierCharacters),
  assets: z
    .array(importAssetItemInput)
    .min(1)
    .max(500)
    .refine(
      (assets) =>
        new Set(assets.map(({ sourceId }) => sourceId)).size === assets.length
    ),
});

export type ImportBatchAssetsInput = z.infer<typeof importBatchAssetsInput>;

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

const createCancelledImportError = () =>
  new TRPCError({
    code: "CLIENT_CLOSED_REQUEST",
    message: "Asset import was cancelled",
  });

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
        throw createCancelledImportError();
      }
      if (itemScope.signal.aborted) {
        throw new TRPCError({
          code: "TIMEOUT",
          message: "Timed out fetching source asset",
        });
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
          throw createCancelledImportError();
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
          throw new TRPCError({
            code: "TIMEOUT",
            message: "Timed out fetching source asset",
          });
        }
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch source asset",
        });
      }

      if (redirectStatuses.has(response.status)) {
        response.body?.cancel().catch(() => {});
        const location = response.headers.get("location");
        if (
          location === null ||
          location.trim() === "" ||
          redirectCount >= maxSourceRedirects
        ) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Too many or invalid redirects while fetching source asset",
          });
        }
        let resolvedUrl: URL;
        try {
          resolvedUrl = new URL(location, currentUrl);
        } catch {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Too many or invalid redirects while fetching source asset",
          });
        }
        currentUrl = validateImportSourceUrl(resolvedUrl.href);
        continue;
      }

      if (response.ok === false) {
        response.body?.cancel().catch(() => {});
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Failed to fetch source asset (${response.status})`,
        });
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
          throw createCancelledImportError();
        }
        if (error instanceof AssetUploadSizeLimitError) {
          throw error;
        }
        if (
          itemScope.signal.aborted ||
          (error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError"))
        ) {
          throw new TRPCError({
            code: "TIMEOUT",
            message: "Timed out reading source asset",
          });
        }
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to read source asset",
        });
      }
    }
  } finally {
    itemScope.cleanup();
  }
};

const importBatchDependencies = {
  assertApiProjectPermit,
  hasProjectPermit: authorizeProject.hasProjectPermit,
  loadAssets: loadAssetDataByProject,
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

export const createImportBatchAssetsHandler =
  (overrides: Partial<typeof importBatchDependencies> = {}) =>
  async ({
    ctx,
    input,
  }: {
    ctx: AppContext;
    input: ImportBatchAssetsInput;
  }): Promise<{ assets: Array<{ sourceId: string; asset: Asset }> }> => {
    const dependencies = { ...importBatchDependencies, ...overrides };
    try {
      await authorizePageCopyProject(
        ctx,
        input.projectId,
        "edit",
        dependencies
      );
      assertCliApiContractVersion(ctx);
      if (ctx.signal?.aborted) {
        throw createCancelledImportError();
      }

      const validatedItems = input.assets.map((item) => ({
        ...item,
        normalizedUrl: validateImportSourceUrl(item.url).href,
      }));
      const { assets: existingAssets } = await dependencies.loadAssets(
        input.projectId,
        ctx,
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
        existingRootNames.add(resolvedFilename);
        const sanitizedFilename = sanitizeS3Key(resolvedFilename);
        const displayFilename = getFileNameParts(resolvedFilename).basename;
        const originalSanitizedFilename = sanitizeS3Key(item.filename);
        const originalDisplayFilename = getFileNameParts(
          item.filename
        ).basename;
        if (
          isValidFilename(displayFilename) === false ||
          isAssetFileName(sanitizedFilename) === false ||
          isValidFilename(originalDisplayFilename) === false ||
          isAssetFileName(originalSanitizedFilename) === false
        ) {
          throw new AssetRestRequestError(
            "Project id, type or filename are invalid"
          );
        }
        validateFileName(sanitizedFilename);
        validateFileName(originalSanitizedFilename);
        if (detectAssetType(sanitizedFilename) !== item.type) {
          throw new AssetRestRequestError(
            "Imported asset type does not match its source"
          );
        }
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
          originalSanitizedFilename,
          originalDisplayFilename,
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
        projectId: input.projectId,
        context: ctx,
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
        ctx.signal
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
        if (ctx.signal?.aborted) {
          throw createCancelledImportError();
        }
        throw new TRPCError({
          code: "TIMEOUT",
          message: "Timed out importing source assets",
        });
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
                  isRequestAborted: () => ctx.signal?.aborted === true,
                });
                if (failureController.signal.aborted) {
                  break;
                }
                throwIfImportAborted();
                const groupContentHash = group.some((item) => item.deduplicate)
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
                  let canReuseOriginalName = false;
                  if (
                    item.deduplicate &&
                    item.preserveFilename === false &&
                    groupContentHash !== undefined
                  ) {
                    const rootCandidates = existingAssets.filter(
                      (existing) =>
                        existing.folderId === undefined &&
                        (existing.description ?? null) === null &&
                        existing.type === item.type &&
                        existing.filename === item.originalDisplayFilename &&
                        formatAssetName(existing) === item.filename
                    );
                    if (rootCandidates.length > 0) {
                      if (typeof ctx.postgrest?.client?.from === "function") {
                        const fileRows = await ctx.postgrest.client
                          .from("File")
                          .select("name")
                          .in(
                            "name",
                            rootCandidates.map((candidate) => candidate.name)
                          )
                          .eq("uploaderProjectId", input.projectId)
                          .eq("contentHash", groupContentHash)
                          .eq("status", "UPLOADED");
                        if (fileRows.error) {
                          throw fileRows.error;
                        }
                        canReuseOriginalName = (fileRows.data?.length ?? 0) > 0;
                      } else {
                        canReuseOriginalName = rootCandidates.some(
                          (candidate) => candidate.size === bytes.byteLength
                        );
                      }
                    }
                  }
                  const ticket = await repository.createUploadTicket({
                    type: item.type,
                    filename: canReuseOriginalName
                      ? item.originalSanitizedFilename
                      : item.sanitizedFilename,
                    displayFilename: canReuseOriginalName
                      ? item.originalDisplayFilename
                      : item.displayFilename,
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
                  if (item.deduplicate === false || asset.type !== item.type) {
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
        return {
          assets: preparedItems.map((item) => ({
            sourceId: item.sourceId,
            asset: importedBySourceId.get(item.sourceId)!,
          })),
        };
      } catch (error) {
        if (rollbackAssetIds.size > 0) {
          for (const chunk of chunkPostgrestFileNames(rollbackAssetIds)) {
            try {
              await repository.delete(chunk);
            } catch {
              console.error(
                "Failed to clean up partially imported page-copy assets"
              );
            }
          }
        }
        throw error;
      } finally {
        batchScope.cleanup();
      }
    } catch (error) {
      throw toPageCopyTrpcError(error);
    }
  };

export const importBatchAssets = createImportBatchAssetsHandler();
