import { publicStaticEnv } from "~/env/env.static";
import {
  webstudioBrowserDb,
  webstudioBrowserDbStores,
  type BrowserDatabaseStore,
} from "./browser-db.client";

export type ClientDataCacheScopeValue =
  | string
  | number
  | boolean
  | null
  | undefined;

export type ClientDataCacheScope = Readonly<
  Record<string, ClientDataCacheScopeValue>
>;

export type ClientDataCacheKey = Readonly<{
  namespace: string;
  /**
   * Explicit tenant/project/auth scope dimensions for this cached entry
   * (for example `{ projectId }` or `{ projectId, authScope }`).
   */
  scope: ClientDataCacheScope;
  /** Optional resource key within the namespace and scope. Defaults to `"default"`. */
  key?: string;
}>;

/**
 * Explicit opt-in client data-fetching cache policy.
 * `"revalidate"` always calls the server with any cached validator and reuses
 * the cached payload only when the server confirms `"unchanged"` and the
 * validator matches.
 */
export type ClientDataCachePolicy = "revalidate";

type NormalizedScopePrimitive = string | number | boolean | null;
type NormalizedScopeEntry = readonly [string, NormalizedScopePrimitive];

export type ClientDataCacheRecord<
  CachedValue = unknown,
  Validator = unknown,
> = {
  key: string;
  appVersion: string;
  namespace: string;
  scope: Readonly<Record<string, NormalizedScopePrimitive>>;
  entryKey: string;
  expiresAt: number;
  value: CachedValue;
  validator: Validator;
};

type UnchangedRevalidateResult<Result, CachedValue, Validator> = {
  status: "unchanged";
  validator: Validator;
} & (CachedValue extends Result
  ? { resolve?: (cached: CachedValue) => Result }
  : { resolve: (cached: CachedValue) => Result });

type ChangedRevalidateResult<Result, CachedValue, Validator> = {
  status: "changed";
  data: Result;
  validator: Validator;
} & (Result extends CachedValue
  ? { cacheValue?: CachedValue }
  : { cacheValue: CachedValue });

export type ClientDataCacheRevalidateResult<
  Result,
  CachedValue = Result,
  Validator = unknown,
> =
  | UnchangedRevalidateResult<Result, CachedValue, Validator>
  | ChangedRevalidateResult<Result, CachedValue, Validator>;

export type ClientDataCacheFetchOptions<
  Result,
  CachedValue = Result,
  Validator = unknown,
> = ClientDataCacheKey &
  Readonly<{
    policy: ClientDataCachePolicy;
    ttlMs?: number;
    refreshIntervalMs?: number;
    /** Skip reading from cache for this call while still writing fresh data on success. */
    bypassCache?: boolean;
    signal?: AbortSignal;
    isValidValue?: (
      value: unknown,
      validator: Validator
    ) => value is CachedValue;
    isValidValidator?: (validator: unknown) => validator is Validator;
    matchesValidator?: (
      cachedValidator: Validator,
      responseValidator: Validator
    ) => boolean;
    fetch: (context: {
      validator: Validator | undefined;
      cached: CachedValue | undefined;
      signal?: AbortSignal;
    }) => Promise<
      ClientDataCacheRevalidateResult<Result, CachedValue, Validator>
    >;
  }>;

export type ClientDataCache = Readonly<{
  fetch: <Result, CachedValue = Result, Validator = unknown>(
    options: ClientDataCacheFetchOptions<Result, CachedValue, Validator>
  ) => Promise<Result>;
  invalidate: (descriptor: ClientDataCacheKey) => Promise<void>;
  clear: () => Promise<void>;
}>;

const defaultCacheDurationMs = 7 * 24 * 60 * 60 * 1000;
const defaultRefreshIntervalMs = 24 * 60 * 60 * 1000;
const defaultEntryKey = "default";

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const normalizeScope = (
  scope: ClientDataCacheScope
): readonly NormalizedScopeEntry[] => {
  const entries: NormalizedScopeEntry[] = [];
  for (const [key, value] of Object.entries(scope)) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === "number") {
      if (Number.isFinite(value) === false) {
        throw new RangeError(
          `Invalid non-finite scope value for "${key}": ${String(value)}`
        );
      }
      entries.push([key, value === 0 ? 0 : value]);
      continue;
    }
    entries.push([key, value]);
  }
  return entries.sort(([left], [right]) => left.localeCompare(right));
};

const buildStorageKey = (
  appVersion: string,
  namespace: string,
  scopeEntries: readonly NormalizedScopeEntry[],
  entryKey: string
) => JSON.stringify([appVersion, namespace, scopeEntries, entryKey]);

type InFlightWrite = {
  storageKey: string;
  invalidated: boolean;
};

export const createClientDataCache = ({
  store,
  appVersion = publicStaticEnv.VERSION,
  defaultTtlMs = defaultCacheDurationMs,
  defaultRefreshIntervalMs:
    configuredRefreshIntervalMs = defaultRefreshIntervalMs,
  now = () => Date.now(),
}: {
  store: BrowserDatabaseStore<ClientDataCacheRecord>;
  appVersion?: string;
  defaultTtlMs?: number;
  defaultRefreshIntervalMs?: number;
  now?: () => number;
}): ClientDataCache => {
  const inFlightWrites = new Set<InFlightWrite>();

  const deleteStorageKey = async (storageKey: string) => {
    try {
      await store.delete(storageKey);
    } catch {
      // Cache cleanup is best effort.
    }
  };

  const writeRecord = async ({
    storageKey,
    namespace,
    scopeEntries,
    entryKey,
    ttlMs,
    value,
    validator,
  }: {
    storageKey: string;
    namespace: string;
    scopeEntries: readonly NormalizedScopeEntry[];
    entryKey: string;
    ttlMs: number;
    value: unknown;
    validator: unknown;
  }) => {
    if (ttlMs <= 0 || validator === undefined) {
      return;
    }
    try {
      await store.put({
        key: storageKey,
        appVersion,
        namespace,
        scope: Object.fromEntries(scopeEntries),
        entryKey,
        expiresAt: now() + ttlMs,
        value,
        validator,
      });
    } catch {
      // Callers remain usable when browser storage cannot persist this entry.
    }
  };

  const readRecord = async <CachedValue, Validator>({
    storageKey,
    namespace,
    entryKey,
    isValidValue,
    isValidValidator,
  }: {
    storageKey: string;
    namespace: string;
    entryKey: string;
    isValidValue?: (
      value: unknown,
      validator: Validator
    ) => value is CachedValue;
    isValidValidator?: (validator: unknown) => validator is Validator;
  }): Promise<ClientDataCacheRecord<CachedValue, Validator> | undefined> => {
    try {
      const record = await store.get(storageKey);
      if (record === undefined) {
        return undefined;
      }

      if (
        isRecordObject(record) === false ||
        record.key !== storageKey ||
        record.appVersion !== appVersion ||
        record.namespace !== namespace ||
        record.entryKey !== entryKey ||
        typeof record.expiresAt !== "number" ||
        Number.isFinite(record.expiresAt) === false ||
        record.expiresAt <= now() ||
        record.validator === undefined ||
        (isValidValidator !== undefined &&
          isValidValidator(record.validator) === false) ||
        (isValidValue !== undefined &&
          isValidValue(record.value, record.validator as Validator) === false)
      ) {
        await deleteStorageKey(storageKey);
        return undefined;
      }

      return record as ClientDataCacheRecord<CachedValue, Validator>;
    } catch {
      return undefined;
    }
  };

  const invalidate = async (descriptor: ClientDataCacheKey) => {
    const scopeEntries = normalizeScope(descriptor.scope);
    const storageKey = buildStorageKey(
      appVersion,
      descriptor.namespace,
      scopeEntries,
      descriptor.key ?? defaultEntryKey
    );

    for (const active of inFlightWrites) {
      if (active.storageKey === storageKey) {
        active.invalidated = true;
      }
    }

    await deleteStorageKey(storageKey);
  };

  const clear = async () => {
    for (const active of inFlightWrites) {
      active.invalidated = true;
    }

    try {
      await store.clear();
    } catch {
      // Cache cleanup is best effort.
    }
  };

  const fetch: ClientDataCache["fetch"] = async <
    Result,
    CachedValue = Result,
    Validator = unknown,
  >(
    options: ClientDataCacheFetchOptions<Result, CachedValue, Validator>
  ): Promise<Result> => {
    options.signal?.throwIfAborted();

    const scopeEntries = normalizeScope(options.scope);
    const entryKey = options.key ?? defaultEntryKey;
    const storageKey = buildStorageKey(
      appVersion,
      options.namespace,
      scopeEntries,
      entryKey
    );
    const ttlMs = options.ttlMs ?? defaultTtlMs;
    const refreshIntervalMs =
      options.refreshIntervalMs ?? configuredRefreshIntervalMs;
    const matchesValidator = options.matchesValidator ?? Object.is;

    const writeToken: InFlightWrite = {
      storageKey,
      invalidated: false,
    };
    inFlightWrites.add(writeToken);

    try {
      const readCachedRecord =
        options.bypassCache === true
          ? undefined
          : await readRecord<CachedValue, Validator>({
              storageKey,
              namespace: options.namespace,
              entryKey,
              isValidValue: options.isValidValue,
              isValidValidator: options.isValidValidator,
            });
      options.signal?.throwIfAborted();
      const cachedRecord = writeToken.invalidated
        ? undefined
        : readCachedRecord;

      const response = await options.fetch({
        validator: cachedRecord?.validator,
        cached: cachedRecord?.value,
        signal: options.signal,
      });

      if (response.status === "unchanged") {
        if (cachedRecord === undefined) {
          throw new Error("Server returned unchanged without a cached entry");
        }
        if (
          response.validator === undefined ||
          matchesValidator(cachedRecord.validator, response.validator) === false
        ) {
          await deleteStorageKey(storageKey);
          throw new Error("Cached validator did not match server response");
        }

        const resolved =
          "resolve" in response && response.resolve !== undefined
            ? response.resolve(cachedRecord.value)
            : (cachedRecord.value as unknown as Result);

        if (
          writeToken.invalidated === false &&
          options.signal?.aborted !== true &&
          cachedRecord.expiresAt - now() <= ttlMs - refreshIntervalMs
        ) {
          await writeRecord({
            storageKey,
            namespace: options.namespace,
            scopeEntries,
            entryKey,
            ttlMs,
            value: cachedRecord.value,
            validator: cachedRecord.validator,
          });
        }

        return resolved;
      }

      const valueToCache =
        "cacheValue" in response && response.cacheValue !== undefined
          ? response.cacheValue
          : response.data;

      if (
        writeToken.invalidated === false &&
        options.signal?.aborted !== true
      ) {
        await writeRecord({
          storageKey,
          namespace: options.namespace,
          scopeEntries,
          entryKey,
          ttlMs,
          value: valueToCache,
          validator: response.validator,
        });
      }

      return response.data;
    } finally {
      inFlightWrites.delete(writeToken);
    }
  };

  return {
    fetch,
    invalidate,
    clear,
  };
};

export const clientDataCache = createClientDataCache({
  store: webstudioBrowserDb.getStore<ClientDataCacheRecord>(
    webstudioBrowserDbStores.dataCache
  ),
});
