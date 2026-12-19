import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createBrowserDatabase,
  type BrowserDatabaseStore,
} from "./browser-db.client";
import {
  createClientDataCache,
  type ClientDataCacheRecord,
} from "./client-data-cache.client";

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

const createTestStore = () => {
  const name = `ws-client-cache-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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

const createMemoryStore = () => {
  const records = new Map<string, ClientDataCacheRecord>();
  const getSpy = vi.fn(async (key: IDBValidKey) => records.get(String(key)));
  const putSpy = vi.fn(async (record: ClientDataCacheRecord) => {
    records.set(record.key, record);
  });
  const deleteSpy = vi.fn(async (key: IDBValidKey) => {
    records.delete(String(key));
  });
  const clearSpy = vi.fn(async () => {
    records.clear();
  });

  const store: BrowserDatabaseStore<ClientDataCacheRecord> = {
    get: getSpy,
    put: putSpy,
    delete: deleteSpy,
    clear: clearSpy,
  };

  return {
    records,
    store,
    spies: { getSpy, putSpy, deleteSpy, clearSpy },
  };
};

describe("createClientDataCache", () => {
  describe("revalidate policy", () => {
    test("caches structured values with validators and merges fresh metadata on unchanged", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({
        store,
        appVersion: "sha-1",
      });

      type CachedPayload = { items: Map<string, string> };
      type ResolvedPayload = CachedPayload & { freshTitle: string };
      type Validator = { id: string; version: number };

      const receivedValidators: Array<Validator | undefined> = [];

      const first = await cache.fetch<
        ResolvedPayload,
        CachedPayload,
        Validator
      >({
        namespace: "project-doc",
        scope: { projectId: "project-1" },
        policy: "revalidate",
        matchesValidator: (a, b) => a.id === b.id && a.version === b.version,
        fetch: async ({ validator }) => {
          receivedValidators.push(validator);
          const items = new Map([["a", "alpha"]]);
          return {
            status: "changed",
            data: { items, freshTitle: "Initial" },
            cacheValue: { items },
            validator: { id: "doc-1", version: 3 },
          };
        },
      });

      expect(first.freshTitle).toBe("Initial");
      expect(first.items).toBeInstanceOf(Map);
      expect(first.items.get("a")).toBe("alpha");

      const second = await cache.fetch<
        ResolvedPayload,
        CachedPayload,
        Validator
      >({
        namespace: "project-doc",
        scope: { projectId: "project-1" },
        policy: "revalidate",
        matchesValidator: (a, b) => a.id === b.id && a.version === b.version,
        fetch: async ({ validator }) => {
          receivedValidators.push(validator);
          return {
            status: "unchanged",
            validator: { id: "doc-1", version: 3 },
            resolve: (cached) => ({ ...cached, freshTitle: "Updated" }),
          };
        },
      });

      expect(receivedValidators).toEqual([
        undefined,
        { id: "doc-1", version: 3 },
      ]);
      expect(second.freshTitle).toBe("Updated");
      expect(second.items).toBeInstanceOf(Map);
      expect(second.items.get("a")).toBe("alpha");
    });

    test("reuses cached value directly on unchanged when Result matches CachedValue", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const first = await cache.fetch<string[], string[], string>({
        namespace: "catalog",
        scope: { visibility: "public" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: ["one", "two"],
          validator: "etag-1",
        }),
      });
      expect(first).toEqual(["one", "two"]);

      const second = await cache.fetch<string[], string[], string>({
        namespace: "catalog",
        scope: { visibility: "public" },
        policy: "revalidate",
        fetch: async ({ validator }) => {
          expect(validator).toBe("etag-1");
          return { status: "unchanged", validator: "etag-1" };
        },
      });
      expect(second).toEqual(["one", "two"]);
    });

    test("expires and deletes stale entries once ttlMs has elapsed", async () => {
      const { store, records } = createMemoryStore();
      let currentTime = 1_000;
      const cache = createClientDataCache({
        store,
        appVersion: "sha-1",
        defaultTtlMs: 5_000,
        now: () => currentTime,
      });

      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "v1",
          validator: "etag-1",
        }),
      });
      expect(records.size).toBe(1);

      currentTime = 6_000;
      const seenValidators: Array<string | undefined> = [];
      const result = await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async ({ validator }) => {
          seenValidators.push(validator);
          return { status: "changed", data: "v2", validator: "etag-2" };
        },
      });

      expect(seenValidators).toEqual([undefined]);
      expect(result).toBe("v2");
    });

    test("rejects and clears entry when server unchanged validator is missing or mismatches cache", async () => {
      const { store, records } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const seed = () =>
        cache.fetch<string, string, string>({
          namespace: "catalog",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async () => ({
            status: "changed",
            data: "v1",
            validator: "etag-1",
          }),
        });

      await seed();
      expect(records.size).toBe(1);

      await expect(
        cache.fetch<string, string, string>({
          namespace: "catalog",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async () => ({
            status: "unchanged",
            validator: "etag-99",
          }),
        })
      ).rejects.toThrow("Cached validator did not match server response");
      expect(records.size).toBe(0);

      await seed();
      expect(records.size).toBe(1);

      await expect(
        cache.fetch<string, string, string>({
          namespace: "catalog",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async () => ({
            status: "unchanged",
            validator: undefined as unknown as string,
          }),
        })
      ).rejects.toThrow("Cached validator did not match server response");
      expect(records.size).toBe(0);
    });

    test("rejects unchanged response when no cached entry was sent", async () => {
      const { store } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await expect(
        cache.fetch<string, string, string>({
          namespace: "catalog",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async () => ({
            status: "unchanged",
            validator: "etag-1",
          }),
        })
      ).rejects.toThrow("Server returned unchanged without a cached entry");
    });

    test("throttles TTL refresh writes on unchanged until refreshIntervalMs has elapsed", async () => {
      const { store, records, spies } = createMemoryStore();
      let currentTime = 10_000;
      const cache = createClientDataCache({
        store,
        appVersion: "sha-1",
        defaultTtlMs: 7_000,
        defaultRefreshIntervalMs: 1_000,
        now: () => currentTime,
      });

      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "body",
          validator: "v1",
        }),
      });
      expect(spies.putSpy).toHaveBeenCalledTimes(1);

      // Within refreshIntervalMs (500ms elapsed): skip redundant write.
      currentTime = 10_500;
      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({ status: "unchanged", validator: "v1" }),
      });
      expect(spies.putSpy).toHaveBeenCalledTimes(1);

      // Past refreshIntervalMs (1_500ms elapsed): extend expiresAt.
      currentTime = 11_500;
      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({ status: "unchanged", validator: "v1" }),
      });
      expect(spies.putSpy).toHaveBeenCalledTimes(2);
      const [stored] = [...records.values()];
      expect(stored?.expiresAt).toBe(18_500);
    });

    test("propagates auth/network errors without serving stale cached data", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await cache.fetch<string, string, string>({
        namespace: "private-doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "secret",
          validator: "v1",
        }),
      });

      const authError = new Error("Unauthorized");
      await expect(
        cache.fetch<string, string, string>({
          namespace: "private-doc",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async () => {
            throw authError;
          },
        })
      ).rejects.toBe(authError);
    });

    test("bypasses cache read when bypassCache is true and writes fresh value", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "v1",
          validator: "1",
        }),
      });

      const seenValidators: Array<string | undefined> = [];
      const fresh = await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        bypassCache: true,
        fetch: async ({ validator }) => {
          seenValidators.push(validator);
          return {
            status: "changed",
            data: "v2",
            validator: "2",
          };
        },
      });
      expect(fresh).toBe("v2");
      expect(seenValidators).toEqual([undefined]);

      // Subsequent normal load sends the updated validator.
      const next = await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async ({ validator }) => {
          seenValidators.push(validator);
          return { status: "unchanged", validator: "2" };
        },
      });
      expect(next).toBe("v2");
      expect(seenValidators).toEqual([undefined, "2"]);
    });
  });

  describe("scoping, isolation, and invalidation", () => {
    test("isolates app versions, namespaces, scopes, and keys without collision", async () => {
      const store = createTestStore();
      const cacheV1 = createClientDataCache({ store, appVersion: "sha-1" });
      const cacheV2 = createClientDataCache({ store, appVersion: "sha-2" });

      await cacheV1.fetch<string, string, string>({
        namespace: "items",
        scope: { projectId: "a:b", authScope: "user-1" },
        key: "list",
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "v1-user-1",
          validator: "e1",
        }),
      });
      await cacheV1.fetch<string, string, string>({
        namespace: "items",
        scope: { authScope: "user-2", projectId: "a:b" },
        key: "list",
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "v1-user-2",
          validator: "e2",
        }),
      });
      await cacheV2.fetch<string, string, string>({
        namespace: "items",
        scope: { projectId: "a:b", authScope: "user-1" },
        key: "list",
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "v2-user-1",
          validator: "e3",
        }),
      });

      // Key order and undefined scope fields canonicalize identically.
      expect(
        await cacheV1.fetch<string, string, string>({
          namespace: "items",
          scope: {
            authScope: "user-1",
            projectId: "a:b",
            ignored: undefined,
          },
          key: "list",
          policy: "revalidate",
          fetch: async ({ validator }) => {
            expect(validator).toBe("e1");
            return { status: "unchanged", validator: "e1" };
          },
        })
      ).toBe("v1-user-1");

      expect(
        await cacheV1.fetch<string, string, string>({
          namespace: "items",
          scope: { projectId: "a:b", authScope: "user-2" },
          key: "list",
          policy: "revalidate",
          fetch: async ({ validator }) => {
            expect(validator).toBe("e2");
            return { status: "unchanged", validator: "e2" };
          },
        })
      ).toBe("v1-user-2");

      expect(
        await cacheV2.fetch<string, string, string>({
          namespace: "items",
          scope: { projectId: "a:b", authScope: "user-1" },
          key: "list",
          policy: "revalidate",
          fetch: async ({ validator }) => {
            expect(validator).toBe("e3");
            return { status: "unchanged", validator: "e3" };
          },
        })
      ).toBe("v2-user-1");
    });

    test("rejects non-finite numeric scope values so they cannot collide with null", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await cache.fetch<string, string, string>({
        namespace: "items",
        scope: { projectId: "p1", page: null },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "null-page",
          validator: "e-null",
        }),
      });

      for (const badNumber of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        await expect(
          cache.fetch<string, string, string>({
            namespace: "items",
            scope: { projectId: "p1", page: badNumber },
            policy: "revalidate",
            fetch: async () => ({
              status: "changed",
              data: "should-not-run",
              validator: "bad",
            }),
          })
        ).rejects.toThrow(RangeError);

        await expect(
          cache.invalidate({
            namespace: "items",
            scope: { projectId: "p1", page: badNumber },
          })
        ).rejects.toThrow(RangeError);
      }

      // Existing null-scoped entry remains intact.
      expect(
        await cache.fetch<string, string, string>({
          namespace: "items",
          scope: { projectId: "p1", page: null },
          policy: "revalidate",
          fetch: async ({ validator }) => {
            expect(validator).toBe("e-null");
            return { status: "unchanged", validator: "e-null" };
          },
        })
      ).toBe("null-page");
    });

    test("supports exact entry invalidation and full cache clear", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await cache.fetch<string, string, string>({
        namespace: "builds",
        scope: { projectId: "p1" },
        key: "dev",
        policy: "revalidate",
        fetch: async () => ({ status: "changed", data: "b1", validator: "1" }),
      });
      await cache.fetch<string, string, string>({
        namespace: "builds",
        scope: { projectId: "p2" },
        key: "dev",
        policy: "revalidate",
        fetch: async () => ({ status: "changed", data: "b2", validator: "2" }),
      });

      await cache.invalidate({
        namespace: "builds",
        scope: { projectId: "p1" },
        key: "dev",
      });

      // p1 was invalidated; p2 stays cached.
      await cache.fetch<string, string, string>({
        namespace: "builds",
        scope: { projectId: "p1" },
        key: "dev",
        policy: "revalidate",
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return { status: "changed", data: "b1-new", validator: "3" };
        },
      });
      await cache.fetch<string, string, string>({
        namespace: "builds",
        scope: { projectId: "p2" },
        key: "dev",
        policy: "revalidate",
        fetch: async ({ validator }) => {
          expect(validator).toBe("2");
          return { status: "unchanged", validator: "2" };
        },
      });

      await cache.clear();

      await cache.fetch<string, string, string>({
        namespace: "builds",
        scope: { projectId: "p2" },
        key: "dev",
        policy: "revalidate",
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return { status: "changed", data: "b2-new", validator: "4" };
        },
      });
    });

    test("prevents an in-flight fetch from writing stale data after invalidation", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      // Case 1: Invalidation happens immediately while initial read is pending.
      let resolveImmediate!: (value: string) => void;
      const immediatePromise = cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: await new Promise<string>((resolve) => {
            resolveImmediate = resolve;
          }),
          validator: "stale-1",
        }),
      });

      await cache.invalidate({ namespace: "doc", scope: { projectId: "p1" } });
      resolveImmediate("stale-before-fetch");
      expect(await immediatePromise).toBe("stale-before-fetch");

      // Case 2: Invalidation happens while the network fetch itself is in flight.
      let markFetchStarted!: () => void;
      const fetchStarted = new Promise<void>((resolve) => {
        markFetchStarted = resolve;
      });
      let resolveInFlight!: (value: string) => void;
      const inFlightPromise = cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => {
          markFetchStarted();
          return {
            status: "changed",
            data: await new Promise<string>((resolve) => {
              resolveInFlight = resolve;
            }),
            validator: "stale-2",
          };
        },
      });

      await fetchStarted;
      await cache.invalidate({ namespace: "doc", scope: { projectId: "p1" } });
      resolveInFlight("stale-in-flight");
      expect(await inFlightPromise).toBe("stale-in-flight");

      // Cache must NOT have persisted either stale result.
      const next = await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return {
            status: "changed",
            data: "fresh-after-mutation",
            validator: "fresh-1",
          };
        },
      });
      expect(next).toBe("fresh-after-mutation");
    });
  });

  describe("validation, abort, and storage resilience", () => {
    test("does not issue an unnecessary delete on plain cache miss", async () => {
      const { store, spies } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: "fresh",
          validator: "v1",
        }),
      });

      expect(spies.deleteSpy).not.toHaveBeenCalled();
    });

    test("deletes corrupt or invalid cached values and refetches without validator", async () => {
      const { store, records, spies } = createMemoryStore();
      const cache = createClientDataCache({
        store,
        appVersion: "sha-1",
        now: () => 1_000,
      });

      await cache.fetch<{ count: number }, { count: number }, string>({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        fetch: async () => ({
          status: "changed",
          data: { count: 1 },
          validator: "v1",
        }),
      });
      const [key] = [...records.keys()];
      records.set(key, {
        ...(records.get(key) as ClientDataCacheRecord),
        value: { count: "not-a-number" },
      });

      const result = await cache.fetch<
        { count: number },
        { count: number },
        string
      >({
        namespace: "doc",
        scope: { projectId: "p1" },
        policy: "revalidate",
        isValidValue: (value): value is { count: number } =>
          typeof value === "object" &&
          value !== null &&
          typeof (value as { count?: unknown }).count === "number",
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return { status: "changed", data: { count: 2 }, validator: "v2" };
        },
      });

      expect(result).toEqual({ count: 2 });
      expect(spies.deleteSpy).toHaveBeenCalledWith(key);
    });

    test("respects AbortSignal without calling fetch or writing aborted fetches", async () => {
      const { store, spies } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const alreadyAborted = new AbortController();
      alreadyAborted.abort();
      const fetchSpy = vi.fn(async () => ({
        status: "changed" as const,
        data: "should-not-run",
        validator: "v1",
      }));

      await expect(
        cache.fetch<string, string, string>({
          namespace: "doc",
          scope: { projectId: "p1" },
          policy: "revalidate",
          signal: alreadyAborted.signal,
          fetch: fetchSpy,
        })
      ).rejects.toThrow();
      expect(fetchSpy).not.toHaveBeenCalled();

      // Abort mid-flight before fetch resolves: must not write to cache.
      spies.putSpy.mockClear();
      const midFlight = new AbortController();
      await cache.fetch<string, string, string>({
        namespace: "doc",
        scope: { projectId: "p2" },
        policy: "revalidate",
        signal: midFlight.signal,
        fetch: async () => {
          midFlight.abort();
          return {
            status: "changed",
            data: "aborted-payload",
            validator: "v1",
          };
        },
      });
      expect(spies.putSpy).not.toHaveBeenCalled();
    });

    test("swallows browser storage errors so callers remain usable", async () => {
      const failingStore: BrowserDatabaseStore<ClientDataCacheRecord> = {
        get: vi.fn(async () => {
          throw new Error("read failed");
        }),
        put: vi.fn(async () => {
          throw new Error("quota exceeded");
        }),
        delete: vi.fn(async () => {
          throw new Error("delete failed");
        }),
        clear: vi.fn(async () => {
          throw new Error("clear failed");
        }),
      };
      const cache = createClientDataCache({ store: failingStore });

      expect(
        await cache.fetch<string, string, string>({
          namespace: "doc",
          scope: { projectId: "p1" },
          policy: "revalidate",
          fetch: async ({ validator }) => {
            expect(validator).toBeUndefined();
            return { status: "changed", data: "from-network", validator: "v1" };
          },
        })
      ).toBe("from-network");

      await expect(
        cache.invalidate({ namespace: "doc", scope: { projectId: "p1" } })
      ).resolves.toBeUndefined();
      await expect(cache.clear()).resolves.toBeUndefined();
    });
  });
});
