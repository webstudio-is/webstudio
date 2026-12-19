import { afterEach, describe, expect, test } from "vitest";
import { createBrowserDatabase } from "./browser-db.client";
import {
  createClientDataCache,
  type ClientDataCacheRecord,
} from "./client-data-cache.client";
import {
  builderDataCacheNamespace,
  createBuilderDataCache,
  type CachedBuilderData,
} from "./builder-data-cache.client";
import type { LoadedBuilderData } from "./builder-data";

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

const toLoadedBuilderData = (
  cached: CachedBuilderData,
  title: string
): LoadedBuilderData =>
  ({
    ...cached,
    assets: new Map(),
    assetFolders: new Map(),
    project: { id: cached.projectId, title },
    publisherHost: "wstd.io",
  }) as unknown as LoadedBuilderData;

const createTestStore = () => {
  const name = `ws-builder-cache-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const db = createBrowserDatabase<"data-cache">({
    name,
    version: 1,
    migrations: [
      {
        version: 1,
        upgrade(database) {
          database.createObjectStore("data-cache", { keyPath: "key" });
        },
      },
    ],
  });
  createdDatabases.push({ name, close: db.close });
  return db.getStore<ClientDataCacheRecord>("data-cache");
};

const createValidator = (
  version: number,
  overrides: {
    id?: string;
    updatedAt?: string;
    lastTransactionId?: string | null;
  } = {}
) => ({
  id: overrides.id ?? "build-1",
  version,
  updatedAt: overrides.updatedAt ?? "2026-12-19T00:00:00.000Z",
  lastTransactionId:
    overrides.lastTransactionId === undefined
      ? `tx-${version}`
      : overrides.lastTransactionId,
});

describe("createBuilderDataCache", () => {
  test("stores and restores build data preserving Maps in IndexedDB via clientDataCache", async () => {
    const store = createTestStore();
    const cache = createBuilderDataCache(
      createClientDataCache({
        store,
        appVersion: "sha-1",
      })
    );

    const cachedValue = createCachedBuilderData("project-1", 5);
    const validator = createValidator(5);
    await cache.fetch({
      projectId: "project-1",
      fetch: async ({ cachedBuildIdentity }) => {
        expect(cachedBuildIdentity).toBeUndefined();
        return {
          status: "changed",
          data: toLoadedBuilderData(cachedValue, "Initial"),
          cacheValue: cachedValue,
          validator,
        };
      },
    });

    const restored = await cache.fetch({
      projectId: "project-1",
      fetch: async ({ cachedBuildIdentity }) => {
        expect(cachedBuildIdentity).toEqual(validator);
        return {
          status: "unchanged",
          validator,
          resolve: (cached) => toLoadedBuilderData(cached, "Fresh Metadata"),
        };
      },
    });

    expect(restored.id).toBe("build-1");
    expect(restored.version).toBe(5);
    expect(restored.project.title).toBe("Fresh Metadata");
    expect(restored.instances).toBeInstanceOf(Map);
    expect(restored.instances.get("body-1")).toMatchObject({
      id: "body-1",
      component: "Body",
    });
  });

  test("discards corrupt, wrong-project, legacy, or invalid-validator Build records", async () => {
    const store = createTestStore();
    const cache = createBuilderDataCache(
      createClientDataCache({
        store,
        appVersion: "sha-1",
        now: () => 1_000,
      })
    );
    const storageKey = JSON.stringify([
      "sha-1",
      builderDataCacheNamespace,
      [["projectId", "project-1"]],
      "default",
    ]);

    const cases: Array<ClientDataCacheRecord> = [
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: createCachedBuilderData("project-other", 1),
        validator: createValidator(1),
      },
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: { id: "build-1", version: 1, projectId: "project-1" },
        validator: createValidator(1),
      },
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: createCachedBuilderData("project-1", 1),
        validator: createValidator(1.5),
      },
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: createCachedBuilderData("project-1", 1),
        // Legacy validator missing updatedAt/lastTransactionId.
        validator: { id: "build-1", version: 1 },
      },
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: createCachedBuilderData("project-1", 4),
        validator: createValidator(5),
      },
      {
        key: storageKey,
        appVersion: "sha-1",
        namespace: builderDataCacheNamespace,
        scope: { projectId: "project-1" },
        entryKey: "default",
        expiresAt: 10_000,
        value: createCachedBuilderData("project-1", 5),
        validator: createValidator(5, { id: "build-other" }),
      },
    ];

    for (const badRecord of cases) {
      await store.put(badRecord);
      const fresh = createCachedBuilderData("project-1", 6);
      const freshValidator = createValidator(6, { lastTransactionId: null });
      const result = await cache.fetch({
        projectId: "project-1",
        fetch: async ({ cachedBuildIdentity }) => {
          expect(cachedBuildIdentity).toBeUndefined();
          return {
            status: "changed",
            data: toLoadedBuilderData(fresh, "Recovered"),
            cacheValue: fresh,
            validator: freshValidator,
          };
        },
      });
      expect(result.version).toBe(6);

      // Repaired record is reusable on the next load (including null lastTransactionId).
      const reused = await cache.fetch({
        projectId: "project-1",
        fetch: async ({ cachedBuildIdentity }) => {
          expect(cachedBuildIdentity).toEqual(freshValidator);
          return {
            status: "unchanged",
            validator: freshValidator,
            resolve: (cached) => toLoadedBuilderData(cached, "Reused"),
          };
        },
      });
      expect(reused.version).toBe(6);
      expect(reused.project.title).toBe("Reused");
    }
  });

  test("invalidates cached build data for a single project without affecting other projects", async () => {
    const store = createTestStore();
    const cache = createBuilderDataCache(
      createClientDataCache({
        store,
        appVersion: "sha-1",
      })
    );

    const seed = async (projectId: string, version: number) => {
      const value = createCachedBuilderData(projectId, version);
      await cache.fetch({
        projectId,
        fetch: async () => ({
          status: "changed",
          data: toLoadedBuilderData(value, projectId),
          cacheValue: value,
          validator: createValidator(version),
        }),
      });
    };

    await seed("project-1", 1);
    await seed("project-2", 2);

    await cache.invalidate("project-1");

    await cache.fetch({
      projectId: "project-1",
      fetch: async ({ cachedBuildIdentity }) => {
        expect(cachedBuildIdentity).toBeUndefined();
        const fresh = createCachedBuilderData("project-1", 3);
        return {
          status: "changed",
          data: toLoadedBuilderData(fresh, "project-1"),
          cacheValue: fresh,
          validator: createValidator(3),
        };
      },
    });

    await cache.fetch({
      projectId: "project-2",
      fetch: async ({ cachedBuildIdentity }) => {
        expect(cachedBuildIdentity).toEqual(createValidator(2));
        return {
          status: "unchanged",
          validator: createValidator(2),
          resolve: (cached) => toLoadedBuilderData(cached, "project-2"),
        };
      },
    });
  });
});
