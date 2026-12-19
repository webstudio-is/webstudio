import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createBrowserDatabase,
  type BrowserDatabaseStore,
} from "./browser-db.client";
import {
  createBuilderDataCache,
  type BuilderDataCacheRecord,
  type CachedBuilderData,
} from "./builder-data-cache.client";

const createdDatabases: Array<{ name: string; close: () => void }> = [];

const deleteIndexedDb = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });

afterEach(async () => {
  while (createdDatabases.length > 0) {
    const entry = createdDatabases.pop();
    if (entry !== undefined) {
      entry.close();
      await deleteIndexedDb(entry.name);
    }
  }
});

const createCachedBuilderData = (
  projectId: string,
  version = 1
): CachedBuilderData =>
  ({
    id: "build-1",
    version,
    projectId,
    pages: {
      meta: {},
      homePage: {
        id: "page-1",
        name: "Home",
        path: "/",
        title: '"Home"',
        meta: {},
        rootInstanceId: "body-1",
      },
      pages: [],
    },
    instances: new Map([
      [
        "body-1",
        { id: "body-1", type: "instance", component: "Body", children: [] },
      ],
    ]),
    dataSources: new Map(),
    resources: new Map(),
    props: new Map(),
    breakpoints: new Map(),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
    marketplaceProduct: undefined,
    projectSettings: { meta: {}, compiler: {} },
  }) as unknown as CachedBuilderData;

const createTestStore = () => {
  const name = `ws-builder-cache-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = createBrowserDatabase<"builder-data">({
    name,
    version: 1,
    migrations: [
      {
        version: 1,
        upgrade(database) {
          database.createObjectStore("builder-data", { keyPath: "key" });
        },
      },
    ],
  });
  createdDatabases.push({ name, close: db.close });
  return db.getStore<BuilderDataCacheRecord>("builder-data");
};

describe("createBuilderDataCache", () => {
  test("stores and restores build data preserving Maps in IndexedDB", async () => {
    const store = createTestStore();
    let currentTime = 1_000;
    const cache = createBuilderDataCache({
      store,
      appVersion: "sha-1",
      ttlMs: 10_000,
      now: () => currentTime,
    });

    const data = createCachedBuilderData("project-1", 5);
    await cache.write("project-1", data);

    const cached = await cache.read("project-1");
    expect(cached).toBeDefined();
    expect(cached?.id).toBe("build-1");
    expect(cached?.version).toBe(5);
    expect(cached?.instances).toBeInstanceOf(Map);
    expect(cached?.instances.get("body-1")).toMatchObject({
      id: "body-1",
      component: "Body",
    });
  });

  test("returns undefined on miss without issuing an unnecessary delete", async () => {
    const deleteSpy = vi.fn(async () => {});
    const store: BrowserDatabaseStore<BuilderDataCacheRecord> = {
      get: vi.fn(async () => undefined),
      put: vi.fn(async () => {}),
      delete: deleteSpy,
      clear: vi.fn(async () => {}),
    };
    const cache = createBuilderDataCache({ store, appVersion: "sha-1" });

    expect(await cache.read("project-missing")).toBeUndefined();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  test("invalidates and deletes expired records", async () => {
    const store = createTestStore();
    let currentTime = 1_000;
    const cache = createBuilderDataCache({
      store,
      appVersion: "sha-1",
      ttlMs: 5_000,
      now: () => currentTime,
    });

    await cache.write("project-1", createCachedBuilderData("project-1", 2));
    currentTime = 6_000;

    expect(await cache.read("project-1")).toBeUndefined();
    expect(await store.get("sha-1:project-1")).toBeUndefined();
  });

  test("keeps concurrent app versions isolated without overwriting or deleting each other", async () => {
    const store = createTestStore();
    const cacheV1 = createBuilderDataCache({
      store,
      appVersion: "sha-1",
    });
    const cacheV2 = createBuilderDataCache({
      store,
      appVersion: "sha-2",
    });

    await cacheV1.write("project-1", createCachedBuilderData("project-1", 1));
    expect(await cacheV2.read("project-1")).toBeUndefined();
    expect((await cacheV1.read("project-1"))?.version).toBe(1);

    await cacheV2.write("project-1", createCachedBuilderData("project-1", 2));
    expect((await cacheV1.read("project-1"))?.version).toBe(1);
    expect((await cacheV2.read("project-1"))?.version).toBe(2);

    const storedV1 = await store.get("sha-1:project-1");
    const storedV2 = await store.get("sha-2:project-1");
    expect(storedV1?.appVersion).toBe("sha-1");
    expect(storedV1?.data.version).toBe(1);
    expect(storedV2?.appVersion).toBe("sha-2");
    expect(storedV2?.data.version).toBe(2);
  });

  test("invalidates and deletes corrupt, mismatched-version, or mismatched-project records", async () => {
    const store = createTestStore();
    const cache = createBuilderDataCache({
      store,
      appVersion: "sha-1",
      now: () => 1_000,
    });

    await store.put({
      key: "sha-1:project-1",
      appVersion: "sha-stale",
      expiresAt: 10_000,
      data: createCachedBuilderData("project-1", 1),
    });

    expect(await cache.read("project-1")).toBeUndefined();
    expect(await store.get("sha-1:project-1")).toBeUndefined();

    await store.put({
      key: "sha-1:project-1",
      appVersion: "sha-1",
      expiresAt: 10_000,
      data: createCachedBuilderData("project-other", 1),
    });

    expect(await cache.read("project-1")).toBeUndefined();
    expect(await store.get("sha-1:project-1")).toBeUndefined();

    await store.put({
      key: "sha-1:project-1",
      appVersion: "sha-1",
      expiresAt: 10_000,
      data: { id: "build-1", version: 1, projectId: "project-1" } as never,
    });

    expect(await cache.read("project-1")).toBeUndefined();
    expect(await store.get("sha-1:project-1")).toBeUndefined();
  });

  test("refreshes TTL only after the refresh interval has elapsed", async () => {
    const records = new Map<string, BuilderDataCacheRecord>();
    const putSpy = vi.fn(async (record: BuilderDataCacheRecord) => {
      records.set(record.key, record);
    });
    const store: BrowserDatabaseStore<BuilderDataCacheRecord> = {
      get: async (key) => records.get(String(key)),
      put: putSpy,
      delete: async (key) => {
        records.delete(String(key));
      },
      clear: async () => {
        records.clear();
      },
    };

    let currentTime = 10_000;
    const cache = createBuilderDataCache({
      store,
      appVersion: "sha-1",
      ttlMs: 7_000,
      refreshIntervalMs: 1_000,
      now: () => currentTime,
    });

    const data = createCachedBuilderData("project-1", 3);
    await cache.write("project-1", data);
    expect(putSpy).toHaveBeenCalledTimes(1);

    // Within refreshIntervalMs (500ms elapsed): refresh skips redundant write.
    currentTime = 10_500;
    await cache.refresh("project-1", data);
    expect(putSpy).toHaveBeenCalledTimes(1);

    // Past refreshIntervalMs (1_500ms elapsed): refresh extends expiresAt.
    currentTime = 11_500;
    await cache.refresh("project-1", data);
    expect(putSpy).toHaveBeenCalledTimes(2);
    expect(records.get("sha-1:project-1")?.expiresAt).toBe(18_500);
  });

  test("swallows storage failures so Builder loading remains usable", async () => {
    const failingStore: BrowserDatabaseStore<BuilderDataCacheRecord> = {
      get: vi.fn(async () => {
        throw new Error("read failed");
      }),
      put: vi.fn(async () => {
        throw new Error("quota exceeded");
      }),
      delete: vi.fn(async () => {
        throw new Error("delete failed");
      }),
      clear: vi.fn(async () => {}),
    };
    const cache = createBuilderDataCache({ store: failingStore });

    expect(await cache.read("project-1")).toBeUndefined();
    await expect(
      cache.write("project-1", createCachedBuilderData("project-1"))
    ).resolves.toBeUndefined();
    await expect(cache.delete("project-1")).resolves.toBeUndefined();
  });
});
