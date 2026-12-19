import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createBrowserDatabase,
  webstudioBrowserDbMigrations,
  webstudioBrowserDbStores,
  webstudioBrowserDbVersion,
  type BrowserDatabaseMigration,
} from "./browser-db.client";

const createdDatabases: Array<{ name: string; close: () => void }> = [];

const createUniqueDbName = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const deleteIndexedDb = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });

const openRawIndexedDb = (name: string, version: number) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      if (request.result.objectStoreNames.contains("items") === false) {
        request.result.createObjectStore("items", { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  while (createdDatabases.length > 0) {
    const entry = createdDatabases.pop();
    if (entry !== undefined) {
      entry.close();
      await deleteIndexedDb(entry.name);
    }
  }
});

describe("createBrowserDatabase", () => {
  test("opens database, runs migrations, and performs store CRUD", async () => {
    const name = createUniqueDbName("ws-db-crud");
    const db = createBrowserDatabase<"items">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("items", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: db.close });

    const store = db.getStore<{ key: string; value: Map<string, number> }>(
      "items"
    );

    expect(await store.get("missing")).toBeUndefined();

    await store.put({ key: "a", value: new Map([["count", 42]]) });
    const loaded = await store.get("a");
    expect(loaded?.key).toBe("a");
    expect(loaded?.value).toBeInstanceOf(Map);
    expect(loaded?.value.get("count")).toBe(42);

    await store.delete("a");
    expect(await store.get("a")).toBeUndefined();
  });

  test("deduplicates concurrent open() calls", async () => {
    const name = createUniqueDbName("ws-db-dedupe");
    const openSpy = vi.spyOn(indexedDB, "open");
    const db = createBrowserDatabase<"items">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("items", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: db.close });

    const [first, second] = await Promise.all([db.open(), db.open()]);
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  test("applies incremental schema upgrades and closes open connections on versionchange", async () => {
    const name = createUniqueDbName("ws-db-upgrade");
    const v1Migration: BrowserDatabaseMigration = {
      version: 1,
      upgrade(database) {
        database.createObjectStore("builds", { keyPath: "key" });
      },
    };
    const v2Migration: BrowserDatabaseMigration = {
      version: 2,
      upgrade(database) {
        database.createObjectStore("drafts", { keyPath: "key" });
      },
    };

    const dbV1 = createBrowserDatabase<"builds">({
      name,
      version: 1,
      migrations: [v1Migration],
    });
    createdDatabases.push({ name, close: dbV1.close });

    const buildsV1 = dbV1.getStore<{ key: string; version: number }>("builds");
    await buildsV1.put({ key: "project-1", version: 3 });

    // Leave dbV1 open; opening v2 must trigger dbV1's versionchange handler
    // instead of blocking the upgrade.
    const dbV2 = createBrowserDatabase<"builds" | "drafts">({
      name,
      version: 2,
      migrations: [v2Migration, v1Migration],
    });
    createdDatabases.push({ name, close: dbV2.close });

    const buildsV2 = dbV2.getStore<{ key: string; version: number }>("builds");
    const draftsV2 = dbV2.getStore<{ key: string; text: string }>("drafts");

    expect(await buildsV2.get("project-1")).toEqual({
      key: "project-1",
      version: 3,
    });
    await draftsV2.put({ key: "draft-1", text: "hello" });
    expect(await draftsV2.get("draft-1")).toEqual({
      key: "draft-1",
      text: "hello",
    });
  });

  test("aborts transaction and propagates error when callback throws", async () => {
    const name = createUniqueDbName("ws-db-abort");
    const db = createBrowserDatabase<"items">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("items", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: db.close });

    const store = db.getStore<{ key: string; label: string }>("items");
    await store.put({ key: "k1", label: "initial" });

    await expect(
      db.transaction("items", "readwrite", async (tx) => {
        await tx.objectStore("items").put({ key: "k1", label: "rolled-back" });
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    expect(await store.get("k1")).toEqual({ key: "k1", label: "initial" });
  });

  test("retries transaction creation once on InvalidStateError after connection closes", async () => {
    const name = createUniqueDbName("ws-db-reopen");
    const db = createBrowserDatabase<"items">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("items", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: db.close });

    const connection = await db.open();
    expect(connection).toBeDefined();
    // Simulate a closed underlying connection without resetting via db.close().
    connection?.close();

    const store = db.getStore<{ key: string; value: string }>("items");
    await store.put({ key: "k1", value: "reopened" });
    expect(await store.get("k1")).toEqual({ key: "k1", value: "reopened" });
  });

  test("degrades cleanly when indexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const db = createBrowserDatabase<"items">({
      name: "unavailable-db",
      version: 1,
      migrations: [],
    });

    const store = db.getStore<{ key: string }>("items");
    expect(await db.open()).toBeUndefined();
    expect(await store.get("k1")).toBeUndefined();
    await expect(store.put({ key: "k1" })).resolves.toBeUndefined();
    await expect(store.delete("k1")).resolves.toBeUndefined();
  });

  test("clears openPromise after a synchronous indexedDB.open throw so later retries succeed", async () => {
    const name = createUniqueDbName("ws-db-sync-throw");
    const openSpy = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      throw new DOMException("Storage access denied", "SecurityError");
    });

    const db = createBrowserDatabase<"items">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("items", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: db.close });

    await expect(db.open()).rejects.toThrow("Storage access denied");

    const store = db.getStore<{ key: string; value: string }>("items");
    await store.put({ key: "k1", value: "recovered" });
    expect(await store.get("k1")).toEqual({ key: "k1", value: "recovered" });
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  test("rejects promptly when upgrade is blocked and closes late-resolving DB without unhandled rejections", async () => {
    const name = createUniqueDbName("ws-db-blocked");
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      unhandledRejections.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    // Keep an uncooperative v1 connection open so v2 upgrade fires `blocked`.
    const blockingV1 = await openRawIndexedDb(name, 1);
    createdDatabases.push({ name, close: () => blockingV1.close() });

    let v2UpgradeCount = 0;
    const dbV2 = createBrowserDatabase<"items" | "v2-store">({
      name,
      version: 2,
      migrations: [
        {
          version: 2,
          upgrade(database) {
            v2UpgradeCount += 1;
            if (database.objectStoreNames.contains("v2-store") === false) {
              database.createObjectStore("v2-store", { keyPath: "key" });
            }
          },
        },
      ],
    });
    createdDatabases.push({ name, close: dbV2.close });

    try {
      await expect(dbV2.open()).rejects.toThrow(
        `Database "${name}" upgrade is blocked`
      );

      // Closing the blocker lets the original openDB request finish late;
      // the adapter must close that late connection so subsequent opens/deletes are not blocked.
      blockingV1.close();
      await vi.waitFor(() => {
        expect(v2UpgradeCount).toBe(1);
      });

      // Subsequent open succeeds cleanly on the upgraded database.
      const store = dbV2.getStore<{ key: string; ok: boolean }>("v2-store");
      await store.put({ key: "k1", ok: true });
      expect(await store.get("k1")).toEqual({ key: "k1", ok: true });

      // Closing dbV2 must leave no orphaned late-resolved connection blocking deleteDatabase.
      dbV2.close();
      let deleteBlocked = false;
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onblocked = () => {
          deleteBlocked = true;
          resolve();
        };
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      expect(deleteBlocked).toBe(false);
      expect(unhandledRejections).toEqual([]);
    } finally {
      blockingV1.close();
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    }
  });

  test("upgrades existing v1 webstudio schema from builder-data to data-cache without touching other stores", async () => {
    const name = createUniqueDbName("ws-db-v1-to-v2");
    const legacyDb = createBrowserDatabase<"builder-data" | "user-data">({
      name,
      version: 1,
      migrations: [
        {
          version: 1,
          upgrade(database) {
            database.createObjectStore("builder-data", { keyPath: "key" });
            database.createObjectStore("user-data", { keyPath: "key" });
          },
        },
      ],
    });
    createdDatabases.push({ name, close: legacyDb.close });

    await legacyDb
      .getStore<{ key: string; stale: boolean }>("builder-data")
      .put({ key: "sha-1:project-1", stale: true });
    await legacyDb
      .getStore<{ key: string; note: string }>("user-data")
      .put({ key: "note-1", note: "keep me" });

    const upgradedDb = createBrowserDatabase<
      (typeof webstudioBrowserDbStores)["dataCache"] | "user-data"
    >({
      name,
      version: webstudioBrowserDbVersion,
      migrations: webstudioBrowserDbMigrations,
    });
    createdDatabases.push({ name, close: upgradedDb.close });

    const idb = await upgradedDb.open();
    expect(idb?.version).toBe(2);
    expect(idb?.objectStoreNames.contains("builder-data")).toBe(false);
    expect(
      idb?.objectStoreNames.contains(webstudioBrowserDbStores.dataCache)
    ).toBe(true);
    expect(idb?.objectStoreNames.contains("user-data")).toBe(true);

    const dataCacheStore = upgradedDb.getStore<{ key: string; value: string }>(
      webstudioBrowserDbStores.dataCache
    );
    await dataCacheStore.put({ key: "k1", value: "cached" });
    expect(await dataCacheStore.get("k1")).toEqual({
      key: "k1",
      value: "cached",
    });

    const userDataStore = upgradedDb.getStore<{ key: string; note: string }>(
      "user-data"
    );
    expect(await userDataStore.get("note-1")).toEqual({
      key: "note-1",
      note: "keep me",
    });
  });
});
