import {
  clientDataCache,
  type ClientDataCache,
  type ClientDataCacheRevalidateResult,
} from "./client-data-cache.client";
import type { LoadedBuilderData } from "./builder-data";

export const builderDataCacheNamespace = "builder-build";

export type CachedBuilderData = Omit<
  LoadedBuilderData,
  "assets" | "assetFolders" | "project" | "publisherHost"
>;

export type BuilderDataValidator = Readonly<{
  id: string;
  version: number;
  updatedAt: string;
  lastTransactionId: string | null;
}>;

const defaultCacheDurationMs = 7 * 24 * 60 * 60 * 1000;
const defaultRefreshIntervalMs = 24 * 60 * 60 * 1000;

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isValidCachedBuilderData = (
  value: unknown,
  projectId: string,
  validator: BuilderDataValidator
): value is CachedBuilderData => {
  if (isRecordObject(value) === false) {
    return false;
  }

  return (
    value.id === validator.id &&
    value.version === validator.version &&
    value.projectId === projectId &&
    value.instances instanceof Map &&
    value.dataSources instanceof Map &&
    value.resources instanceof Map &&
    value.props instanceof Map &&
    value.breakpoints instanceof Map &&
    value.styleSources instanceof Map &&
    value.styleSourceSelections instanceof Map &&
    value.styles instanceof Map &&
    isRecordObject(value.pages) &&
    isRecordObject(value.projectSettings)
  );
};

const isValidBuilderDataValidator = (
  value: unknown
): value is BuilderDataValidator =>
  isRecordObject(value) &&
  typeof value.id === "string" &&
  typeof value.version === "number" &&
  Number.isInteger(value.version) &&
  typeof value.updatedAt === "string" &&
  (value.lastTransactionId === null ||
    typeof value.lastTransactionId === "string");

const matchesBuilderDataValidator = (
  cached: BuilderDataValidator,
  response: BuilderDataValidator
) =>
  cached.id === response.id &&
  cached.version === response.version &&
  cached.updatedAt === response.updatedAt &&
  cached.lastTransactionId === response.lastTransactionId;

export const createBuilderDataCache = (
  cache: ClientDataCache = clientDataCache
) => ({
  fetch: ({
    projectId,
    signal,
    skipCache = false,
    fetch,
  }: {
    projectId: string;
    signal?: AbortSignal;
    skipCache?: boolean;
    fetch: (context: {
      cachedBuildIdentity: BuilderDataValidator | undefined;
      signal?: AbortSignal;
    }) => Promise<
      ClientDataCacheRevalidateResult<
        LoadedBuilderData,
        CachedBuilderData,
        BuilderDataValidator
      >
    >;
  }) =>
    cache.fetch<LoadedBuilderData, CachedBuilderData, BuilderDataValidator>({
      namespace: builderDataCacheNamespace,
      scope: { projectId },
      policy: "revalidate",
      ttlMs: defaultCacheDurationMs,
      refreshIntervalMs: defaultRefreshIntervalMs,
      bypassCache: skipCache,
      signal,
      isValidValue: (value, validator): value is CachedBuilderData =>
        isValidCachedBuilderData(value, projectId, validator),
      isValidValidator: isValidBuilderDataValidator,
      matchesValidator: matchesBuilderDataValidator,
      fetch: ({ validator, signal: fetchSignal }) =>
        fetch({ cachedBuildIdentity: validator, signal: fetchSignal }),
    }),
  invalidate: (projectId: string) =>
    cache.invalidate({
      namespace: builderDataCacheNamespace,
      scope: { projectId },
    }),
});

const builderDataCache = createBuilderDataCache();

export const fetchCachedBuilderData = builderDataCache.fetch;
export const invalidateCachedBuilderData = builderDataCache.invalidate;
