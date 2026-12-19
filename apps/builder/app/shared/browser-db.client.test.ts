import { afterEach, describe, expect, test } from "vitest";
import {
  createBrowserDatabase,
  requestToPromise,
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

afterEach(async () => {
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

    await store.put({ key: "b", value: new Map([["count", 1]]) });
    await store.clear();
    expect(await store.get("b")).toBeUndefined();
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

    // Leave dbV1 open; opening v2 must trigger dbV1's onversionchange handler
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
        await requestToPromise(
          tx.objectStore("items").put({ key: "k1", label: "rolled-back" })
        );
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    expect(await store.get("k1")).toEqual({ key: "k1", label: "initial" });
  });

  test("degrades cleanly when indexedDB is unavailable", async () => {
    const db = createBrowserDatabase<"items">({
      name: "unavailable-db",
      version: 1,
      migrations: [],
      getIndexedDB: () => undefined,
    });

    const store = db.getStore<{ key: string }>("items");
    expect(await db.open()).toBeUndefined();
    expect(await store.get("k1")).toBeUndefined();
    await expect(store.put({ key: "k1" })).resolves.toBeUndefined();
    await expect(store.delete("k1")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBeUndefined();
  });

  test("clears openPromise after a synchronous factory.open throw so later retries succeed", async () => {
    const name = createUniqueDbName("ws-db-sync-throw");
    let attempts = 0;
    const flakyFactory = {
      open: (dbName: string, dbVersion?: number) => {
        attempts += 1;
        if (attempts === 1) {
          throw new DOMException("Storage access denied", "SecurityError");
        }
        return indexedDB.open(dbName, dbVersion);
      },
    } as unknown as IDBFactory;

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
      getIndexedDB: () => flakyFactory,
    });
    createdDatabases.push({ name, close: db.close });

    await expect(db.open()).rejects.toThrow("Storage access denied");

    const store = db.getStore<{ key: string; value: string }>("items");
    await store.put({ key: "k1", value: "recovered" });
    expect(await store.get("k1")).toEqual({ key: "k1", value: "recovered" });
    expect(attempts).toBe(2);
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
