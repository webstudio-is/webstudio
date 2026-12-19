export type BrowserDatabaseMigration = Readonly<{
  version: number;
  upgrade: (database: IDBDatabase, transaction: IDBTransaction) => void;
}>;

export type BrowserDatabaseStore<RecordType> = Readonly<{
  get: (key: IDBValidKey) => Promise<RecordType | undefined>;
  put: (value: RecordType) => Promise<void>;
  delete: (key: IDBValidKey) => Promise<void>;
  clear: () => Promise<void>;
}>;

export type BrowserDatabase<StoreName extends string> = Readonly<{
  open: () => Promise<IDBDatabase | undefined>;
  close: () => void;
  transaction: <Result>(
    storeNames: StoreName | readonly StoreName[],
    mode: IDBTransactionMode,
    run: (transaction: IDBTransaction) => Promise<Result> | Result
  ) => Promise<Result | undefined>;
  getStore: <RecordType>(
    storeName: StoreName
  ) => BrowserDatabaseStore<RecordType>;
}>;

export const requestToPromise = <Result>(request: IDBRequest<Result>) =>
  new Promise<Result>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });

const waitForTransaction = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });

const isInvalidStateError = (error: unknown) =>
  (error instanceof DOMException || error instanceof Error) &&
  error.name === "InvalidStateError";

export const createBrowserDatabase = <StoreName extends string>({
  name,
  version,
  migrations,
  getIndexedDB = () =>
    typeof indexedDB === "undefined" ? undefined : indexedDB,
}: {
  name: string;
  version: number;
  migrations: readonly BrowserDatabaseMigration[];
  getIndexedDB?: () => IDBFactory | undefined;
}): BrowserDatabase<StoreName> => {
  const orderedMigrations = [...migrations].sort(
    (left, right) => left.version - right.version
  );

  let openPromise: Promise<IDBDatabase> | undefined;
  let activeDatabase: IDBDatabase | undefined;

  const resetConnection = (database?: IDBDatabase) => {
    if (database !== undefined && activeDatabase !== database) {
      return;
    }
    activeDatabase = undefined;
    openPromise = undefined;
  };

  const open = async (): Promise<IDBDatabase | undefined> => {
    const factory = getIndexedDB();
    if (factory === undefined) {
      return undefined;
    }

    if (openPromise !== undefined) {
      return await openPromise;
    }

    const nextPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(name, version);
      } catch (error) {
        reject(error);
        return;
      }

      request.onupgradeneeded = (event) => {
        const database = request.result;
        const transaction = request.transaction;
        if (transaction === null) {
          return;
        }
        const targetVersion = event.newVersion ?? version;
        for (const migration of orderedMigrations) {
          if (
            migration.version > event.oldVersion &&
            migration.version <= targetVersion
          ) {
            migration.upgrade(database, transaction);
          }
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        if (openPromise !== nextPromise) {
          database.close();
          resolve(database);
          return;
        }
        activeDatabase = database;
        database.onversionchange = () => {
          database.close();
          resetConnection(database);
        };
        database.onclose = () => {
          resetConnection(database);
        };
        resolve(database);
      };

      request.onerror = () => {
        if (openPromise === nextPromise) {
          openPromise = undefined;
        }
        reject(request.error ?? new Error(`Unable to open database "${name}"`));
      };

      request.onblocked = () => {
        if (openPromise === nextPromise) {
          openPromise = undefined;
        }
        reject(new Error(`Database "${name}" upgrade is blocked`));
      };
    });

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

  const startTransaction = async (
    storeNames: StoreName | readonly StoreName[],
    mode: IDBTransactionMode
  ): Promise<IDBTransaction | undefined> => {
    const names = typeof storeNames === "string" ? storeNames : [...storeNames];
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
    const idbTransaction = await startTransaction(storeNames, mode);
    if (idbTransaction === undefined) {
      return undefined;
    }

    const completion = waitForTransaction(idbTransaction);
    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run(idbTransaction);
    } catch (error) {
      try {
        idbTransaction.abort();
      } catch {
        // The transaction may already have finished or aborted.
      }
      await completion.catch(() => {});
      throw error;
    }

    await completion;
    return result;
  };

  const getStore = <RecordType>(
    storeName: StoreName
  ): BrowserDatabaseStore<RecordType> => ({
    get: async (key) =>
      await transaction(storeName, "readonly", (tx) =>
        requestToPromise(
          tx.objectStore(storeName).get(key) as IDBRequest<
            RecordType | undefined
          >
        )
      ),
    put: async (value) => {
      await transaction(storeName, "readwrite", (tx) =>
        requestToPromise(tx.objectStore(storeName).put(value))
      );
    },
    delete: async (key) => {
      await transaction(storeName, "readwrite", (tx) =>
        requestToPromise(tx.objectStore(storeName).delete(key))
      );
    },
    clear: async () => {
      await transaction(storeName, "readwrite", (tx) =>
        requestToPromise(tx.objectStore(storeName).clear())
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
      version: 1,
      upgrade(database) {
        if (
          database.objectStoreNames.contains(legacyBuilderDataStore) === false
        ) {
          database.createObjectStore(legacyBuilderDataStore, {
            keyPath: "key",
          });
        }
      },
    },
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
