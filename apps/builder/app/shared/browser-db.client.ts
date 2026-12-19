import { openDB, type IDBPDatabase, type IDBPTransaction } from "idb";

export type BrowserDatabaseMigration = Readonly<{
  version: number;
  upgrade: (
    database: IDBPDatabase,
    transaction: IDBPTransaction<unknown, string[], "versionchange">
  ) => void;
}>;

export type BrowserDatabaseStore<RecordType> = Readonly<{
  get: (key: IDBValidKey) => Promise<RecordType | undefined>;
  put: (value: RecordType) => Promise<void>;
  delete: (key: IDBValidKey) => Promise<void>;
}>;

export type BrowserDatabase<StoreName extends string> = Readonly<{
  open: () => Promise<IDBPDatabase | undefined>;
  close: () => void;
  transaction: <Result, Mode extends IDBTransactionMode = IDBTransactionMode>(
    storeNames: StoreName | readonly StoreName[],
    mode: Mode,
    run: (
      transaction: IDBPTransaction<unknown, string[], Mode>
    ) => Promise<Result> | Result
  ) => Promise<Result | undefined>;
  getStore: <RecordType>(
    storeName: StoreName
  ) => BrowserDatabaseStore<RecordType>;
}>;

const isInvalidStateError = (error: unknown) =>
  (error instanceof DOMException || error instanceof Error) &&
  error.name === "InvalidStateError";

export const createBrowserDatabase = <StoreName extends string>({
  name,
  version,
  migrations,
}: {
  name: string;
  version: number;
  migrations: readonly BrowserDatabaseMigration[];
}): BrowserDatabase<StoreName> => {
  const orderedMigrations = [...migrations].sort(
    (left, right) => left.version - right.version
  );

  let openPromise: Promise<IDBPDatabase> | undefined;
  let activeDatabase: IDBPDatabase | undefined;

  const resetConnection = (database: IDBPDatabase) => {
    if (activeDatabase !== database) {
      return;
    }
    activeDatabase = undefined;
    openPromise = undefined;
  };

  const open = async (): Promise<IDBPDatabase | undefined> => {
    if (typeof indexedDB === "undefined") {
      return undefined;
    }
    if (openPromise !== undefined) {
      return await openPromise;
    }

    let openedDatabase: IDBPDatabase | undefined;
    let rejectBlocked!: (error: Error) => void;
    const blockedPromise = new Promise<never>((_, reject) => {
      rejectBlocked = reject;
    });

    const openRequest = openDB(name, version, {
      upgrade(database, oldVersion, newVersion, transaction) {
        const targetVersion = newVersion ?? version;
        for (const migration of orderedMigrations) {
          if (
            migration.version > oldVersion &&
            migration.version <= targetVersion
          ) {
            migration.upgrade(database, transaction);
          }
        }
      },
      blocked() {
        rejectBlocked(new Error(`Database "${name}" upgrade is blocked`));
      },
      blocking() {
        if (openedDatabase !== undefined) {
          openedDatabase.close();
          resetConnection(openedDatabase);
        }
      },
      terminated() {
        if (openedDatabase !== undefined) {
          resetConnection(openedDatabase);
        }
      },
    });

    const nextPromise = Promise.race([
      openRequest.then((database) => {
        openedDatabase = database;
        if (openPromise !== nextPromise) {
          database.close();
          return database;
        }
        activeDatabase = database;
        return database;
      }),
      blockedPromise,
    ]);
    openRequest.catch(() => {});

    openPromise = nextPromise;
    try {
      return await nextPromise;
    } catch (error) {
      if (openPromise === nextPromise) {
        openPromise = undefined;
      }
      throw error;
    }
  };

  const close = () => {
    const database = activeDatabase;
    activeDatabase = undefined;
    openPromise = undefined;
    database?.close();
  };

  const startTransaction = async <Mode extends IDBTransactionMode>(
    storeNames: StoreName | readonly StoreName[],
    mode: Mode
  ): Promise<IDBPTransaction<unknown, string[], Mode> | undefined> => {
    const names: string[] =
      typeof storeNames === "string" ? [storeNames] : [...storeNames];
    const database = await open();
    if (database === undefined) {
      return undefined;
    }

    try {
      return database.transaction(names, mode);
    } catch (error) {
      if (isInvalidStateError(error) === false) {
        throw error;
      }
      resetConnection(database);
      const reopened = await open();
      if (reopened === undefined) {
        return undefined;
      }
      return reopened.transaction(names, mode);
    }
  };

  const transaction: BrowserDatabase<StoreName>["transaction"] = async (
    storeNames,
    mode,
    run
  ) => {
    const tx = await startTransaction(storeNames, mode);
    if (tx === undefined) {
      return undefined;
    }

    tx.done.catch(() => {});
    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run(tx);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction may already have finished or aborted.
      }
      await tx.done.catch(() => {});
      throw error;
    }

    await tx.done;
    return result;
  };

  const getStore = <RecordType>(
    storeName: StoreName
  ): BrowserDatabaseStore<RecordType> => ({
    get: (key) =>
      transaction(
        storeName,
        "readonly",
        (tx) =>
          tx.objectStore(storeName).get(key) as Promise<RecordType | undefined>
      ),
    put: async (value) => {
      await transaction(storeName, "readwrite", (tx) =>
        tx.objectStore(storeName).put(value)
      );
    },
    delete: async (key) => {
      await transaction(storeName, "readwrite", (tx) =>
        tx.objectStore(storeName).delete(key)
      );
    },
  });

  return {
    open,
    close,
    transaction,
    getStore,
  };
};

export const webstudioBrowserDbStores = {
  dataCache: "data-cache",
} as const;

export type WebstudioBrowserDbStoreName =
  (typeof webstudioBrowserDbStores)[keyof typeof webstudioBrowserDbStores];

const legacyBuilderDataStore = "builder-data";
const webstudioBrowserDbName = "webstudio";
export const webstudioBrowserDbVersion = 2;

export const webstudioBrowserDbMigrations: readonly BrowserDatabaseMigration[] =
  [
    {
      version: 2,
      upgrade(database) {
        if (database.objectStoreNames.contains(legacyBuilderDataStore)) {
          database.deleteObjectStore(legacyBuilderDataStore);
        }
        if (
          database.objectStoreNames.contains(
            webstudioBrowserDbStores.dataCache
          ) === false
        ) {
          database.createObjectStore(webstudioBrowserDbStores.dataCache, {
            keyPath: "key",
          });
        }
      },
    },
  ];

export const webstudioBrowserDb =
  createBrowserDatabase<WebstudioBrowserDbStoreName>({
    name: webstudioBrowserDbName,
    version: webstudioBrowserDbVersion,
    migrations: webstudioBrowserDbMigrations,
  });
