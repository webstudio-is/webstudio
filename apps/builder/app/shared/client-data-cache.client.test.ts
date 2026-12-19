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

  const store: BrowserDatabaseStore<ClientDataCacheRecord> = {
    get: getSpy,
    put: putSpy,
    delete: deleteSpy,
  };

  return {
    records,
    store,
    spies: { getSpy, putSpy, deleteSpy },
  };
};

describe("createClientDataCache", () => {
  describe("revalidation", () => {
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
      let callCount = 0;

      const projectDoc = cache.defineResource<
        string,
        ResolvedPayload,
        CachedPayload,
        Validator
      >({
        namespace: "project-doc",
        getScope: (projectId) => ({ projectId }),
        matchesValidator: (a, b) => a.id === b.id && a.version === b.version,
        fetch: async ({ validator }) => {
          receivedValidators.push(validator);
          callCount += 1;
          if (callCount === 1) {
            const items = new Map([["a", "alpha"]]);
            return {
              status: "changed",
              data: { items, freshTitle: "Initial" },
              cacheValue: { items },
              validator: { id: "doc-1", version: 3 },
            };
          }
          return {
            status: "unchanged",
            validator: { id: "doc-1", version: 3 },
            resolve: (cached) => ({ ...cached, freshTitle: "Updated" }),
          };
        },
      });

      const first = await projectDoc.fetch("project-1");
      expect(first.freshTitle).toBe("Initial");
      expect(first.items).toBeInstanceOf(Map);
      expect(first.items.get("a")).toBe("alpha");

      const second = await projectDoc.fetch("project-1");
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

      let callCount = 0;
      const catalog = cache.defineResource<string, string[], string[], string>({
        namespace: "catalog",
        getScope: (visibility) => ({ visibility }),
        fetch: async ({ validator }) => {
          callCount += 1;
          if (callCount === 1) {
            return {
              status: "changed",
              data: ["one", "two"],
              validator: "etag-1",
            };
          }
          expect(validator).toBe("etag-1");
          return { status: "unchanged", validator: "etag-1" };
        },
      });

      expect(await catalog.fetch("public")).toEqual(["one", "two"]);
      expect(await catalog.fetch("public")).toEqual(["one", "two"]);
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

      const seenValidators: Array<string | undefined> = [];
      let callCount = 0;
      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async ({ validator }) => {
          seenValidators.push(validator);
          callCount += 1;
          return {
            status: "changed",
            data: `v${callCount}`,
            validator: `etag-${callCount}`,
          };
        },
      });

      await doc.fetch("p1");
      expect(records.size).toBe(1);

      currentTime = 6_000;
      const result = await doc.fetch("p1");

      expect(seenValidators).toEqual([undefined, undefined]);
      expect(result).toBe("v2");
    });

    test("rejects and clears entry when server unchanged validator is missing or mismatches cache", async () => {
      const { store, records } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      let nextResponse:
        | { status: "changed"; data: string; validator: string }
        | { status: "unchanged"; validator: string } = {
        status: "changed",
        data: "v1",
        validator: "etag-1",
      };

      const catalog = cache.defineResource<string, string, string, string>({
        namespace: "catalog",
        getScope: (projectId) => ({ projectId }),
        fetch: async () => nextResponse,
      });

      const seed = () => {
        nextResponse = {
          status: "changed",
          data: "v1",
          validator: "etag-1",
        };
        return catalog.fetch("p1");
      };

      await seed();
      expect(records.size).toBe(1);

      nextResponse = {
        status: "unchanged",
        validator: "etag-99",
      };
      await expect(catalog.fetch("p1")).rejects.toThrow(
        "Cached validator did not match server response"
      );
      expect(records.size).toBe(0);

      await seed();
      expect(records.size).toBe(1);

      nextResponse = {
        status: "unchanged",
        validator: undefined as unknown as string,
      };
      await expect(catalog.fetch("p1")).rejects.toThrow(
        "Cached validator did not match server response"
      );
      expect(records.size).toBe(0);
    });

    test("rejects unchanged response when no cached entry was sent", async () => {
      const { store } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const catalog = cache.defineResource<string, string, string, string>({
        namespace: "catalog",
        getScope: (projectId) => ({ projectId }),
        fetch: async () => ({
          status: "unchanged",
          validator: "etag-1",
        }),
      });

      await expect(catalog.fetch("p1")).rejects.toThrow(
        "Server returned unchanged without a cached entry"
      );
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

      let callCount = 0;
      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async () => {
          callCount += 1;
          if (callCount === 1) {
            return { status: "changed", data: "body", validator: "v1" };
          }
          return { status: "unchanged", validator: "v1" };
        },
      });

      await doc.fetch("p1");
      expect(spies.putSpy).toHaveBeenCalledTimes(1);

      // Within refreshIntervalMs (500ms elapsed): skip redundant write.
      currentTime = 10_500;
      await doc.fetch("p1");
      expect(spies.putSpy).toHaveBeenCalledTimes(1);

      // Past refreshIntervalMs (1_500ms elapsed): extend expiresAt.
      currentTime = 11_500;
      await doc.fetch("p1");
      expect(spies.putSpy).toHaveBeenCalledTimes(2);
      const [stored] = [...records.values()];
      expect(stored?.expiresAt).toBe(18_500);
    });

    test("propagates auth/network errors without serving stale cached data", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const authError = new Error("Unauthorized");
      let shouldFail = false;
      const privateDoc = cache.defineResource<string, string, string, string>({
        namespace: "private-doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async () => {
          if (shouldFail) {
            throw authError;
          }
          return {
            status: "changed",
            data: "secret",
            validator: "v1",
          };
        },
      });

      await privateDoc.fetch("p1");

      shouldFail = true;
      await expect(privateDoc.fetch("p1")).rejects.toBe(authError);
    });

    test("bypasses cache read when bypassCache is true and writes fresh value", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const seenValidators: Array<string | undefined> = [];
      let callCount = 0;
      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async ({ validator }) => {
          seenValidators.push(validator);
          callCount += 1;
          if (callCount === 1) {
            return { status: "changed", data: "v1", validator: "1" };
          }
          if (callCount === 2) {
            return { status: "changed", data: "v2", validator: "2" };
          }
          return { status: "unchanged", validator: "2" };
        },
      });

      await doc.fetch("p1");

      const fresh = await doc.fetch("p1", { bypassCache: true });
      expect(fresh).toBe("v2");

      // Subsequent normal load sends the updated validator.
      const next = await doc.fetch("p1");
      expect(next).toBe("v2");
      expect(seenValidators).toEqual([undefined, undefined, "2"]);
    });
  });

  describe("scoping, isolation, and invalidation", () => {
    test("isolates app versions, namespaces, and scopes without collision", async () => {
      const store = createTestStore();
      const cacheV1 = createClientDataCache({ store, appVersion: "sha-1" });
      const cacheV2 = createClientDataCache({ store, appVersion: "sha-2" });

      type ScopeParams = {
        projectId: string;
        authScope: string;
        ignored?: string;
      };

      const defineItems = (
        cache: ReturnType<typeof createClientDataCache>,
        seedByUser: Record<string, { data: string; validator: string }>
      ) =>
        cache.defineResource<ScopeParams, string, string, string>({
          namespace: "items",
          getScope: (params) => params,
          fetch: async ({ params, validator }) => {
            const expected = seedByUser[params.authScope];
            if (validator === expected.validator) {
              return { status: "unchanged", validator };
            }
            return {
              status: "changed",
              data: expected.data,
              validator: expected.validator,
            };
          },
        });

      const itemsV1 = defineItems(cacheV1, {
        "user-1": { data: "v1-user-1", validator: "e1" },
        "user-2": { data: "v1-user-2", validator: "e2" },
      });
      const itemsV2 = defineItems(cacheV2, {
        "user-1": { data: "v2-user-1", validator: "e3" },
      });

      await itemsV1.fetch({ projectId: "a:b", authScope: "user-1" });
      await itemsV1.fetch({ authScope: "user-2", projectId: "a:b" });
      await itemsV2.fetch({ projectId: "a:b", authScope: "user-1" });

      // Key order and undefined scope fields canonicalize identically.
      const verifyUnchanged = (
        cache: ReturnType<typeof createClientDataCache>,
        expectedValidator: string
      ) =>
        cache.defineResource<ScopeParams, string, string, string>({
          namespace: "items",
          getScope: (params) => params,
          fetch: async ({ validator }) => {
            expect(validator).toBe(expectedValidator);
            return { status: "unchanged", validator: expectedValidator };
          },
        });

      expect(
        await verifyUnchanged(cacheV1, "e1").fetch({
          authScope: "user-1",
          projectId: "a:b",
          ignored: undefined,
        })
      ).toBe("v1-user-1");

      expect(
        await verifyUnchanged(cacheV1, "e2").fetch({
          projectId: "a:b",
          authScope: "user-2",
        })
      ).toBe("v1-user-2");

      expect(
        await verifyUnchanged(cacheV2, "e3").fetch({
          projectId: "a:b",
          authScope: "user-1",
        })
      ).toBe("v2-user-1");
    });

    test("rejects non-finite numeric scope values so they cannot collide with null", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      let callCount = 0;
      const items = cache.defineResource<
        { projectId: string; page: number | null },
        string,
        string,
        string
      >({
        namespace: "items",
        getScope: (params) => params,
        fetch: async ({ validator }) => {
          callCount += 1;
          if (callCount === 1) {
            return {
              status: "changed",
              data: "null-page",
              validator: "e-null",
            };
          }
          expect(validator).toBe("e-null");
          return { status: "unchanged", validator: "e-null" };
        },
      });

      await items.fetch({ projectId: "p1", page: null });

      for (const badNumber of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        await expect(
          items.fetch({ projectId: "p1", page: badNumber })
        ).rejects.toThrow(RangeError);

        await expect(
          items.invalidate({ projectId: "p1", page: badNumber })
        ).rejects.toThrow(RangeError);
      }

      // Existing null-scoped entry remains intact.
      expect(await items.fetch({ projectId: "p1", page: null })).toBe(
        "null-page"
      );
    });

    test("supports exact entry invalidation without affecting other scopes", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const seenByProject = new Map<string, Array<string | undefined>>();
      const builds = cache.defineResource<string, string, string, string>({
        namespace: "builds",
        getScope: (projectId) => ({ projectId }),
        fetch: async ({ params: projectId, validator }) => {
          const seen = seenByProject.get(projectId) ?? [];
          seen.push(validator);
          seenByProject.set(projectId, seen);
          if (validator !== undefined) {
            return { status: "unchanged", validator };
          }
          return {
            status: "changed",
            data: `${projectId}-data`,
            validator: `${projectId}-v1`,
          };
        },
      });

      await builds.fetch("p1");
      await builds.fetch("p2");

      await builds.invalidate("p1");

      // p1 was invalidated; p2 stays cached.
      await builds.fetch("p1");
      await builds.fetch("p2");

      expect(seenByProject.get("p1")).toEqual([undefined, undefined]);
      expect(seenByProject.get("p2")).toEqual([undefined, "p2-v1"]);
    });

    test("prevents an in-flight fetch from writing stale data after invalidation", async () => {
      const store = createTestStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      // Case 1: Invalidation happens immediately while initial read is pending.
      let resolveImmediate!: (value: string) => void;
      const immediateDoc = cache.defineResource<string, string, string, string>(
        {
          namespace: "doc",
          getScope: (projectId) => ({ projectId }),
          fetch: async () => ({
            status: "changed",
            data: await new Promise<string>((resolve) => {
              resolveImmediate = resolve;
            }),
            validator: "stale-1",
          }),
        }
      );

      const immediatePromise = immediateDoc.fetch("p1");
      await immediateDoc.invalidate("p1");
      resolveImmediate("stale-before-fetch");
      expect(await immediatePromise).toBe("stale-before-fetch");

      // Case 2: Invalidation happens while the network fetch itself is in flight.
      let markFetchStarted!: () => void;
      const fetchStarted = new Promise<void>((resolve) => {
        markFetchStarted = resolve;
      });
      let resolveInFlight!: (value: string) => void;
      const inFlightDoc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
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

      const inFlightPromise = inFlightDoc.fetch("p1");
      await fetchStarted;
      await inFlightDoc.invalidate("p1");
      resolveInFlight("stale-in-flight");
      expect(await inFlightPromise).toBe("stale-in-flight");

      // Cache must NOT have persisted either stale result.
      const nextDoc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return {
            status: "changed",
            data: "fresh-after-mutation",
            validator: "fresh-1",
          };
        },
      });
      expect(await nextDoc.fetch("p1")).toBe("fresh-after-mutation");
    });
  });

  describe("validation, abort, and storage resilience", () => {
    test("does not issue an unnecessary delete on plain cache miss", async () => {
      const { store, spies } = createMemoryStore();
      const cache = createClientDataCache({ store, appVersion: "sha-1" });

      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async () => ({
          status: "changed",
          data: "fresh",
          validator: "v1",
        }),
      });

      await doc.fetch("p1");

      expect(spies.deleteSpy).not.toHaveBeenCalled();
    });

    test("deletes corrupt or invalid cached values and refetches without validator", async () => {
      const { store, records, spies } = createMemoryStore();
      const cache = createClientDataCache({
        store,
        appVersion: "sha-1",
        now: () => 1_000,
      });

      let count = 0;
      const doc = cache.defineResource<
        string,
        { count: number },
        { count: number },
        string
      >({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        isValidValue: (value): value is { count: number } =>
          typeof value === "object" &&
          value !== null &&
          typeof (value as { count?: unknown }).count === "number",
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          count += 1;
          return { status: "changed", data: { count }, validator: `v${count}` };
        },
      });

      await doc.fetch("p1");
      const [key] = [...records.keys()];
      records.set(key, {
        ...(records.get(key) as ClientDataCacheRecord),
        value: { count: "not-a-number" },
      });

      const result = await doc.fetch("p1");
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
      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: fetchSpy,
      });

      await expect(
        doc.fetch("p1", { signal: alreadyAborted.signal })
      ).rejects.toThrow();
      expect(fetchSpy).not.toHaveBeenCalled();

      // Abort mid-flight before fetch resolves: must not write to cache.
      spies.putSpy.mockClear();
      const midFlight = new AbortController();
      const midFlightDoc = cache.defineResource<string, string, string, string>(
        {
          namespace: "doc",
          getScope: (projectId) => ({ projectId }),
          fetch: async () => {
            midFlight.abort();
            return {
              status: "changed",
              data: "aborted-payload",
              validator: "v1",
            };
          },
        }
      );

      await midFlightDoc.fetch("p2", { signal: midFlight.signal });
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
      };
      const cache = createClientDataCache({ store: failingStore });

      const doc = cache.defineResource<string, string, string, string>({
        namespace: "doc",
        getScope: (projectId) => ({ projectId }),
        fetch: async ({ validator }) => {
          expect(validator).toBeUndefined();
          return { status: "changed", data: "from-network", validator: "v1" };
        },
      });

      expect(await doc.fetch("p1")).toBe("from-network");
      await expect(doc.invalidate("p1")).resolves.toBeUndefined();
    });
  });
});
