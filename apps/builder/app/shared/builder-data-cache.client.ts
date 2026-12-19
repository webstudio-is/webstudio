import {
  clientDataCache,
  type ClientDataCache,
  type ClientDataCacheResourceConfig,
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

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getBuilderDataScope = (projectId: string) => ({ projectId });

const isValidCachedBuilderData = (
  value: unknown,
  validator: BuilderDataValidator,
  projectId: string
): value is CachedBuilderData =>
  isRecordObject(value) &&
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
  isRecordObject(value.projectSettings);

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
  fetch: ClientDataCacheResourceConfig<
    string,
    LoadedBuilderData,
    CachedBuilderData,
    BuilderDataValidator
  >["fetch"],
  cache: ClientDataCache = clientDataCache
) =>
  cache.defineResource({
    namespace: builderDataCacheNamespace,
    getScope: getBuilderDataScope,
    isValidValidator: isValidBuilderDataValidator,
    isValidValue: isValidCachedBuilderData,
    matchesValidator: matchesBuilderDataValidator,
    fetch,
  });

export const invalidateCachedBuilderData = (projectId: string) =>
  clientDataCache.invalidate(
    builderDataCacheNamespace,
    getBuilderDataScope(projectId)
  );
