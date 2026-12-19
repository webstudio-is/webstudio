import { publicStaticEnv } from "~/env/env.static";
import {
  webstudioBrowserDb,
  webstudioBrowserDbStores,
  type BrowserDatabaseStore,
} from "./browser-db.client";
import type { LoadedBuilderData } from "./builder-data";

export type CachedBuilderData = Omit<
  LoadedBuilderData,
  "assets" | "assetFolders" | "project" | "publisherHost"
>;

export type BuilderDataCacheRecord = {
  key: string;
  appVersion: string;
  expiresAt: number;
  data: CachedBuilderData;
};

const defaultCacheDurationMs = 7 * 24 * 60 * 60 * 1000;
const defaultRefreshIntervalMs = 24 * 60 * 60 * 1000;

const getCacheKey = (appVersion: string, projectId: string) =>
  `${appVersion}:${projectId}`;

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isValidCachedBuilderData = (
  value: unknown,
  projectId: string
): value is CachedBuilderData => {
  if (isRecordObject(value) === false) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    typeof value.version === "number" &&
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

export const createBuilderDataCache = ({
  store,
  appVersion = publicStaticEnv.VERSION,
  ttlMs = defaultCacheDurationMs,
  refreshIntervalMs = defaultRefreshIntervalMs,
  now = () => Date.now(),
}: {
  store: BrowserDatabaseStore<BuilderDataCacheRecord>;
  appVersion?: string;
  ttlMs?: number;
  refreshIntervalMs?: number;
  now?: () => number;
}) => {
  const expiresAtByKey = new Map<string, number>();

  const remove = async (projectId: string) => {
    const key = getCacheKey(appVersion, projectId);
    expiresAtByKey.delete(key);
    try {
      await store.delete(key);
    } catch {
      // Cache cleanup is best effort.
    }
  };

  const write = async (projectId: string, data: CachedBuilderData) => {
    const key = getCacheKey(appVersion, projectId);
    const expiresAt = now() + ttlMs;
    try {
      await store.put({
        key,
        appVersion,
        expiresAt,
        data,
      });
      expiresAtByKey.set(key, expiresAt);
    } catch {
      // The Builder remains usable when the browser cannot persist this cache.
    }
  };

  const read = async (
    projectId: string
  ): Promise<CachedBuilderData | undefined> => {
    const key = getCacheKey(appVersion, projectId);
    try {
      const record = await store.get(key);
      if (record === undefined) {
        expiresAtByKey.delete(key);
        return undefined;
      }

      if (
        isRecordObject(record) === false ||
        record.key !== key ||
        record.appVersion !== appVersion ||
        typeof record.expiresAt !== "number" ||
        record.expiresAt <= now() ||
        isValidCachedBuilderData(record.data, projectId) === false
      ) {
        await remove(projectId);
        return undefined;
      }

      expiresAtByKey.set(key, record.expiresAt);
      return record.data;
    } catch {
      return undefined;
    }
  };

  const refresh = async (projectId: string, data: CachedBuilderData) => {
    const key = getCacheKey(appVersion, projectId);
    const knownExpiresAt = expiresAtByKey.get(key);
    if (
      knownExpiresAt !== undefined &&
      knownExpiresAt - now() > ttlMs - refreshIntervalMs
    ) {
      return;
    }

    await write(projectId, data);
  };

  return {
    read,
    write,
    refresh,
    delete: remove,
  };
};

const builderDataCache = createBuilderDataCache({
  store: webstudioBrowserDb.getStore<BuilderDataCacheRecord>(
    webstudioBrowserDbStores.builderData
  ),
});

export const readCachedBuilderData = builderDataCache.read;
export const writeCachedBuilderData = builderDataCache.write;
export const refreshCachedBuilderData = builderDataCache.refresh;
export const deleteCachedBuilderData = builderDataCache.delete;
