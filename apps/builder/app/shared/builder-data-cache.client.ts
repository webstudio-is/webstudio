import { publicStaticEnv } from "~/env/env.static";
import type { LoadedBuilderData } from "./builder-data";

export type CachedBuilderData = Omit<
  LoadedBuilderData,
  "assets" | "assetFolders" | "project" | "publisherHost"
>;

type CacheRecord = {
  key: string;
  expiresAt: number;
  data: CachedBuilderData;
};

const databaseName = "webstudio-builder-data";
const storeName = "builds";
const cacheDuration = 7 * 24 * 60 * 60 * 1000;

const getCacheKey = (projectId: string) =>
  `${publicStaticEnv.VERSION}:${projectId}`;

const openDatabase = () => {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(undefined);
  }

  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (request.result.objectStoreNames.contains(storeName) === false) {
        request.result.createObjectStore(storeName, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Build cache is blocked"));
  });
};

const readRecord = async (key: string) => {
  const database = await openDatabase();
  if (database === undefined) {
    return undefined;
  }

  return await new Promise<CacheRecord | undefined>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(key);
    request.onsuccess = () =>
      resolve(request.result as CacheRecord | undefined);
    request.onerror = () => {
      database.close();
      reject(request.error);
    };
    transaction.oncomplete = () => database.close();
    transaction.onabort = () => {
      database.close();
      reject(transaction.error);
    };
  });
};

export const readCachedBuilderData = async (projectId: string) => {
  try {
    const key = getCacheKey(projectId);
    const record = await readRecord(key);
    if (record === undefined || record.expiresAt <= Date.now()) {
      await deleteCachedBuilderData(projectId);
      return undefined;
    }
    if (record.data.projectId !== projectId) {
      await deleteCachedBuilderData(projectId);
      return undefined;
    }
    return record.data;
  } catch {
    return undefined;
  }
};

export const writeCachedBuilderData = async (
  projectId: string,
  data: CachedBuilderData
) => {
  try {
    const database = await openDatabase();
    if (database === undefined) {
      return;
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, "readwrite");
        transaction.objectStore(storeName).put({
          key: getCacheKey(projectId),
          expiresAt: Date.now() + cacheDuration,
          data,
        } satisfies CacheRecord);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  } catch {
    // The Builder remains usable when the browser cannot persist this cache.
  }
};

export const deleteCachedBuilderData = async (projectId: string) => {
  try {
    const database = await openDatabase();
    if (database === undefined) {
      return;
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, "readwrite");
        transaction.objectStore(storeName).delete(getCacheKey(projectId));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  } catch {
    // Cache cleanup is best effort.
  }
};
