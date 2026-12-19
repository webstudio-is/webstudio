import { publicStaticEnv } from "~/env/env.static";
import {
  webstudioBrowserDb,
  webstudioBrowserDbStores,
  type BrowserDatabaseStore,
} from "./browser-db.client";

export type ClientDataCacheScope = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;

export type ClientDataCacheRecord<
  CachedValue = unknown,
  Validator = unknown,
> = {
  key: string;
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

export type ClientDataCacheResource<Params, Result> = Readonly<{
  fetch: (
    params: Params,
    options?: Readonly<{
      signal?: AbortSignal;
      /** Skip reading from cache for this call while still writing fresh data on success. */
      bypassCache?: boolean;
    }>
  ) => Promise<Result>;
  invalidate: (params: Params) => Promise<void>;
}>;

export type ClientDataCacheResourceConfig<
  Params,
  Result,
  CachedValue = Result,
  Validator = unknown,
> = Readonly<{
  namespace: string;
  /**
   * Explicit tenant/project/auth scope dimensions for this cached entry
   * (for example `{ projectId }` or `{ projectId, authScope }`).
   */
  getScope: (params: Params) => ClientDataCacheScope;
  ttlMs?: number;
  refreshIntervalMs?: number;
  isValidValidator?: (validator: unknown) => validator is Validator;
  isValidValue?: (
    value: unknown,
    validator: Validator,
    params: Params
  ) => value is CachedValue;
  matchesValidator?: (
    cachedValidator: Validator,
    responseValidator: Validator
  ) => boolean;
  fetch: (context: {
    params: Params;
    validator: Validator | undefined;
    signal?: AbortSignal;
  }) => Promise<
    ClientDataCacheRevalidateResult<Result, CachedValue, Validator>
  >;
}>;

const defaultCacheDurationMs = 7 * 24 * 60 * 60 * 1000;
const defaultRefreshIntervalMs = 24 * 60 * 60 * 1000;

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const toStorageKey = (
  appVersion: string,
  namespace: string,
  scope: ClientDataCacheScope
) => {
  const entries: Array<readonly [string, string | number | boolean | null]> =
    [];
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
  entries.sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify([appVersion, namespace, entries]);
};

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
}) => {
  const inFlightWrites = new Set<InFlightWrite>();

  const deleteStorageKey = async (storageKey: string) => {
    try {
      await store.delete(storageKey);
    } catch {
      // Cache cleanup is best effort.
    }
  };

  const writeRecord = async (
    storageKey: string,
    ttlMs: number,
    value: unknown,
    validator: unknown
  ) => {
    if (ttlMs <= 0 || validator === undefined) {
      return;
    }
    try {
      await store.put({
        key: storageKey,
        expiresAt: now() + ttlMs,
        value,
        validator,
      });
    } catch {
      // Callers remain usable when browser storage cannot persist this entry.
    }
  };

  const readRecord = async <CachedValue, Validator>(
    storageKey: string,
    isValidValidator?: (validator: unknown) => validator is Validator,
    isValidValue?: (
      value: unknown,
      validator: Validator
    ) => value is CachedValue
  ): Promise<ClientDataCacheRecord<CachedValue, Validator> | undefined> => {
    try {
      const record = await store.get(storageKey);
      if (record === undefined) {
        return undefined;
      }

      if (
        isRecordObject(record) === false ||
        record.key !== storageKey ||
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

  const invalidate = async (namespace: string, scope: ClientDataCacheScope) => {
    const storageKey = toStorageKey(appVersion, namespace, scope);
    for (const active of inFlightWrites) {
      if (active.storageKey === storageKey) {
        active.invalidated = true;
      }
    }
    await deleteStorageKey(storageKey);
  };

  const cache = {
    invalidate,
    defineResource: <Params, Result, CachedValue = Result, Validator = unknown>(
      config: ClientDataCacheResourceConfig<
        Params,
        Result,
        CachedValue,
        Validator
      >
    ): ClientDataCacheResource<Params, Result> => {
      const ttlMs = config.ttlMs ?? defaultTtlMs;
      const refreshIntervalMs =
        config.refreshIntervalMs ?? configuredRefreshIntervalMs;
      const matchesValidator = config.matchesValidator ?? Object.is;
      const validateValue = config.isValidValue;

      return {
        fetch: async (params, options) => {
          options?.signal?.throwIfAborted();

          const storageKey = toStorageKey(
            appVersion,
            config.namespace,
            config.getScope(params)
          );
          const writeToken: InFlightWrite = {
            storageKey,
            invalidated: false,
          };
          inFlightWrites.add(writeToken);

          try {
            const readCachedRecord =
              options?.bypassCache === true
                ? undefined
                : await readRecord<CachedValue, Validator>(
                    storageKey,
                    config.isValidValidator,
                    validateValue === undefined
                      ? undefined
                      : (value, validator): value is CachedValue =>
                          validateValue(value, validator, params)
                  );
            options?.signal?.throwIfAborted();
            const cachedRecord = writeToken.invalidated
              ? undefined
              : readCachedRecord;

            const response = await config.fetch({
              params,
              validator: cachedRecord?.validator,
              signal: options?.signal,
            });

            if (response.status === "unchanged") {
              if (cachedRecord === undefined) {
                throw new Error(
                  "Server returned unchanged without a cached entry"
                );
              }
              if (
                response.validator === undefined ||
                matchesValidator(cachedRecord.validator, response.validator) ===
                  false
              ) {
                await deleteStorageKey(storageKey);
                throw new Error(
                  "Cached validator did not match server response"
                );
              }

              const resolved =
                "resolve" in response && response.resolve !== undefined
                  ? response.resolve(cachedRecord.value)
                  : (cachedRecord.value as unknown as Result);

              if (
                writeToken.invalidated === false &&
                options?.signal?.aborted !== true &&
                cachedRecord.expiresAt - now() <= ttlMs - refreshIntervalMs
              ) {
                await writeRecord(
                  storageKey,
                  ttlMs,
                  cachedRecord.value,
                  cachedRecord.validator
                );
              }

              return resolved;
            }

            const valueToCache =
              "cacheValue" in response && response.cacheValue !== undefined
                ? response.cacheValue
                : response.data;

            if (
              writeToken.invalidated === false &&
              options?.signal?.aborted !== true
            ) {
              await writeRecord(
                storageKey,
                ttlMs,
                valueToCache,
                response.validator
              );
            }

            return response.data;
          } finally {
            inFlightWrites.delete(writeToken);
          }
        },
        invalidate: (params) =>
          cache.invalidate(config.namespace, config.getScope(params)),
      };
    },
  };

  return cache;
};

export type ClientDataCache = ReturnType<typeof createClientDataCache>;

export const clientDataCache = createClientDataCache({
  store: webstudioBrowserDb.getStore<ClientDataCacheRecord>(
    webstudioBrowserDbStores.dataCache
  ),
});
