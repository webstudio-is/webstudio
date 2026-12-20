import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Sha256 } from "@aws-crypto/sha256-js";
import { SignatureV4 } from "@smithy/signature-v4";
import type {
  BuildSnapshotListEntry,
  BuildSnapshotListResult,
  BuildSnapshotObjectStore,
} from "@webstudio-is/trpc-interface/index.server";
import { extendedEncodeURIComponent } from "../utils/sanitize-s3-key";
import { createS3FetchHeaders, signS3Request } from "./s3/request-headers";

export type JsonObjectStore = BuildSnapshotObjectStore;

const MAX_S3_LIST_KEYS = 1000;
const MAX_S3_DELETE_BATCH_SIZE = 1000;

export class ObjectStoreUnavailableError extends Error {
  readonly code = "object_store_unavailable";
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ObjectStoreUnavailableError";
  }
}

export class ImmutableObjectConflictError extends Error {
  readonly code = "immutable_object_conflict";
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ImmutableObjectConflictError";
  }
}

const normalizeObjectKeySegments = (key: string): string[] => {
  const segments = key.split("/");
  if (
    segments.length === 0 ||
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\0")
    )
  ) {
    throw new Error(`Invalid object storage key "${key}"`);
  }
  return segments;
};

const normalizeListPrefix = (prefix: string): string => {
  if (prefix.length === 0) {
    return "";
  }
  const hasTrailingSlash = prefix.endsWith("/");
  const withoutTrailingSlash = hasTrailingSlash ? prefix.slice(0, -1) : prefix;
  if (withoutTrailingSlash.length === 0) {
    throw new Error(`Invalid object storage prefix "${prefix}"`);
  }
  const segments = normalizeObjectKeySegments(withoutTrailingSlash);
  return hasTrailingSlash ? `${segments.join("/")}/` : segments.join("/");
};

const normalizeMaxKeys = (maxKeys: number | undefined): number => {
  const value = maxKeys ?? MAX_S3_LIST_KEYS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_S3_LIST_KEYS) {
    throw new RangeError(
      `Invalid maxKeys "${value}"; expected integer between 1 and ${MAX_S3_LIST_KEYS}`
    );
  }
  return value;
};

const compareUtf8Keys = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const unescapeXml = (value: string): string =>
  value.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|quot|apos|amp);/g,
    (match, entity: string) => {
      if (entity === "lt") {
        return "<";
      }
      if (entity === "gt") {
        return ">";
      }
      if (entity === "quot") {
        return '"';
      }
      if (entity === "apos") {
        return "'";
      }
      if (entity === "amp") {
        return "&";
      }
      if (entity.startsWith("#x")) {
        const codePoint = Number.parseInt(entity.slice(2), 16);
        return Number.isNaN(codePoint)
          ? match
          : String.fromCodePoint(codePoint);
      }
      if (entity.startsWith("#")) {
        const codePoint = Number.parseInt(entity.slice(1), 10);
        return Number.isNaN(codePoint)
          ? match
          : String.fromCodePoint(codePoint);
      }
      return match;
    }
  );

const formatCanonicalQueryString = (query: Record<string, string>): string =>
  Object.entries(query)
    .sort(([a], [b]) => compareUtf8Keys(a, b))
    .map(
      ([k, v]) =>
        `${extendedEncodeURIComponent(k)}=${extendedEncodeURIComponent(v)}`
    )
    .join("&");

const parseListObjectsV2Xml = (xml: string): BuildSnapshotListResult => {
  const truncatedMatch = xml.match(
    /<IsTruncated>\s*(true|false)\s*<\/IsTruncated>/i
  );
  if (!truncatedMatch) {
    throw new ObjectStoreUnavailableError(
      "Object storage LIST returned malformed XML: missing IsTruncated"
    );
  }
  const isTruncated = truncatedMatch[1].toLowerCase() === "true";

  const entries: BuildSnapshotListEntry[] = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  for (const match of xml.matchAll(contentsRegex)) {
    const block = match[1];
    const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
    const modifiedMatch = block.match(
      /<LastModified>([\s\S]*?)<\/LastModified>/
    );
    if (!keyMatch || !modifiedMatch) {
      throw new ObjectStoreUnavailableError(
        "Object storage LIST returned malformed XML: missing Key or LastModified"
      );
    }
    const key = unescapeXml(keyMatch[1]);
    const lastModified = new Date(modifiedMatch[1].trim());
    if (Number.isNaN(lastModified.getTime())) {
      throw new ObjectStoreUnavailableError(
        `Object storage LIST returned invalid LastModified for "${key}"`
      );
    }
    entries.push({ key, lastModified });
  }

  return {
    entries,
    isTruncated,
    lastKey: entries.at(-1)?.key,
  };
};

const parseDeleteObjectsErrors = (
  xml: string
): Array<{ key: string; code: string; message: string }> => {
  const errors: Array<{ key: string; code: string; message: string }> = [];
  const errorRegex = /<Error>([\s\S]*?)<\/Error>/g;
  for (const match of xml.matchAll(errorRegex)) {
    const block = match[1];
    const key = unescapeXml(block.match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? "");
    const code = unescapeXml(
      block.match(/<Code>([\s\S]*?)<\/Code>/)?.[1] ?? "UnknownError"
    );
    const message = unescapeXml(
      block.match(/<Message>([\s\S]*?)<\/Message>/)?.[1] ?? ""
    );
    if (code === "NoSuchKey") {
      continue;
    }
    errors.push({ key, code, message });
  }
  return errors;
};

const createBucketS3Url = ({
  endpoint,
  bucket,
  query,
}: {
  endpoint: string;
  bucket: string;
  query?: Record<string, string>;
}) => {
  const url = new URL(`/${extendedEncodeURIComponent(bucket)}`, endpoint);
  if (query !== undefined) {
    url.search = formatCanonicalQueryString(query);
  }
  return url;
};

const createHierarchicalS3Url = ({
  endpoint,
  bucket,
  key,
}: {
  endpoint: string;
  bucket: string;
  key: string;
}) => {
  const encodedPath = normalizeObjectKeySegments(key)
    .map(extendedEncodeURIComponent)
    .join("/");
  return new URL(
    `/${extendedEncodeURIComponent(bucket)}/${encodedPath}`,
    endpoint
  );
};

export type S3JsonObjectStoreOptions = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  acl?: string;
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  sleepImpl?: (ms: number) => Promise<void>;
  randomImpl?: () => number;
};

const DEFAULT_S3_MAX_ATTEMPTS = 4;
const DEFAULT_S3_BASE_RETRY_DELAY_MS = 100;
const DEFAULT_S3_MAX_RETRY_DELAY_MS = 2_000;
const RETRYABLE_S3_HTTP_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_S3_DELETE_ERROR_CODES = new Set([
  "InternalError",
  "ServiceUnavailable",
  "SlowDown",
]);

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const isAbortError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "name" in error &&
  error.name === "AbortError";

const parseRetryAfterMs = (
  headerValue: string | null,
  maxDelayMs: number
): number | undefined => {
  if (headerValue === null) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(maxDelayMs, seconds * 1_000);
    }
  }
  return undefined;
};

export const createS3JsonObjectStore = (
  options: S3JsonObjectStoreOptions
): JsonObjectStore => {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxAttempts = Math.max(
    1,
    Math.trunc(options.maxAttempts ?? DEFAULT_S3_MAX_ATTEMPTS)
  );
  const baseRetryDelayMs = Math.max(
    0,
    Math.trunc(options.baseRetryDelayMs ?? DEFAULT_S3_BASE_RETRY_DELAY_MS)
  );
  const maxRetryDelayMs = Math.max(
    baseRetryDelayMs,
    Math.trunc(options.maxRetryDelayMs ?? DEFAULT_S3_MAX_RETRY_DELAY_MS)
  );
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const randomImpl = options.randomImpl ?? Math.random;
  const signer = new SignatureV4({
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
    region: options.region,
    service: "s3",
    sha256: Sha256,
    uriEscapePath: false,
  });

  const computeRetryDelayMs = (
    attempt: number,
    retryAfterHeader: string | null = null
  ) => {
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader, maxRetryDelayMs);
    if (retryAfterMs !== undefined) {
      return retryAfterMs;
    }
    const exponential = Math.min(
      maxRetryDelayMs,
      baseRetryDelayMs * 2 ** (attempt - 1)
    );
    const jitterWindow = Math.min(
      baseRetryDelayMs,
      Math.floor(exponential / 4)
    );
    const jitter =
      jitterWindow > 0 ? Math.floor(randomImpl() * jitterWindow) : 0;
    return Math.min(maxRetryDelayMs, exponential + jitter);
  };

  // All five store operations (GET, conditional PUT with If-None-Match:* + 412
  // byte-equality check, DELETE, ListObjectsV2, DeleteObjects) are idempotent
  // under bounded retries on transient transport/5xx/429/408 errors.
  const sendSignedRequestWithRetry = async ({
    createRequest,
    networkErrorMessage,
  }: {
    createRequest: () => Promise<{ url: URL; init: RequestInit }>;
    networkErrorMessage: string;
  }): Promise<Response> => {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const { url, init } = await createRequest();
      let response: Response;
      try {
        response = await fetchImpl(url, init);
      } catch (error) {
        if (isAbortError(error) || attempt >= maxAttempts) {
          throw new ObjectStoreUnavailableError(networkErrorMessage, {
            cause: error,
          });
        }
        await sleepImpl(computeRetryDelayMs(attempt));
        continue;
      }

      if (
        RETRYABLE_S3_HTTP_STATUS_CODES.has(response.status) &&
        attempt < maxAttempts
      ) {
        const delayMs = computeRetryDelayMs(
          attempt,
          response.headers.get("retry-after")
        );
        await response.body?.cancel().catch(() => {});
        await sleepImpl(delayMs);
        continue;
      }

      return response;
    }

    throw new ObjectStoreUnavailableError(networkErrorMessage);
  };

  const get = async (key: string): Promise<string | undefined> => {
    const url = createHierarchicalS3Url({
      endpoint: options.endpoint,
      bucket: options.bucket,
      key,
    });
    const response = await sendSignedRequestWithRetry({
      networkErrorMessage: `Failed to read object "${key}" from object storage`,
      createRequest: async () => {
        const signed = await signS3Request({
          signer,
          url,
          method: "GET",
          headers: {
            "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
          },
        });
        return {
          url,
          init: {
            method: signed.method,
            headers: createS3FetchHeaders(signed.headers),
          },
        };
      },
    });
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new ObjectStoreUnavailableError(
        `Object storage GET "${key}" failed with status ${response.status}`
      );
    }
    return await response.text();
  };

  const putIfAbsent = async (key: string, body: string): Promise<void> => {
    const url = createHierarchicalS3Url({
      endpoint: options.endpoint,
      bucket: options.bucket,
      key,
    });
    const bytes = new TextEncoder().encode(body);
    const response = await sendSignedRequestWithRetry({
      networkErrorMessage: `Failed to write object "${key}" to object storage`,
      createRequest: async () => {
        const signed = await signS3Request({
          signer,
          url,
          method: "PUT",
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Length": String(bytes.byteLength),
            "Cache-Control": "private, max-age=31536000, immutable",
            "If-None-Match": "*",
            "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
            ...(options.acl ? { "x-amz-acl": options.acl } : {}),
          },
          body: bytes,
        });
        return {
          url,
          init: {
            method: signed.method,
            headers: createS3FetchHeaders(signed.headers),
            body: bytes,
          },
        };
      },
    });

    if (response.status === 200 || response.status === 201) {
      return;
    }

    if (response.status === 412) {
      const existing = await get(key);
      if (existing === body) {
        return;
      }
      throw new ImmutableObjectConflictError(
        `Immutable object "${key}" already exists with different content`
      );
    }

    throw new ObjectStoreUnavailableError(
      `Object storage PUT "${key}" failed with status ${response.status}`
    );
  };

  const del = async (key: string): Promise<void> => {
    const url = createHierarchicalS3Url({
      endpoint: options.endpoint,
      bucket: options.bucket,
      key,
    });
    const response = await sendSignedRequestWithRetry({
      networkErrorMessage: `Failed to delete object "${key}" from object storage`,
      createRequest: async () => {
        const signed = await signS3Request({
          signer,
          url,
          method: "DELETE",
          headers: {
            "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
          },
        });
        return {
          url,
          init: {
            method: signed.method,
            headers: createS3FetchHeaders(signed.headers),
          },
        };
      },
    });
    if (
      response.status === 200 ||
      response.status === 204 ||
      response.status === 404
    ) {
      return;
    }
    throw new ObjectStoreUnavailableError(
      `Object storage DELETE "${key}" failed with status ${response.status}`
    );
  };

  const list = async ({
    prefix,
    maxKeys,
    startAfter,
  }: {
    prefix: string;
    maxKeys?: number;
    startAfter?: string;
  }): Promise<BuildSnapshotListResult> => {
    const normalizedPrefix = normalizeListPrefix(prefix);
    const clampedMaxKeys = normalizeMaxKeys(maxKeys);
    if (startAfter !== undefined && startAfter.length > 0) {
      normalizeObjectKeySegments(startAfter);
    }
    const query: Record<string, string> = {
      "list-type": "2",
      "max-keys": String(clampedMaxKeys),
      prefix: normalizedPrefix,
      ...(startAfter !== undefined && startAfter.length > 0
        ? { "start-after": startAfter }
        : {}),
    };
    const url = createBucketS3Url({
      endpoint: options.endpoint,
      bucket: options.bucket,
      query,
    });
    const response = await sendSignedRequestWithRetry({
      networkErrorMessage: `Failed to list objects with prefix "${normalizedPrefix}" from object storage`,
      createRequest: async () => {
        const signed = await signS3Request({
          signer,
          url,
          method: "GET",
          query,
          headers: {
            "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
          },
        });
        return {
          url,
          init: {
            method: signed.method,
            headers: createS3FetchHeaders(signed.headers),
          },
        };
      },
    });
    if (!response.ok) {
      throw new ObjectStoreUnavailableError(
        `Object storage LIST "${normalizedPrefix}" failed with status ${response.status}`
      );
    }
    const xml = await response.text();
    return parseListObjectsV2Xml(xml);
  };

  const deleteMany = async (keys: readonly string[]): Promise<void> => {
    if (keys.length === 0) {
      return;
    }
    const uniqueKeys: string[] = [];
    const seen = new Set<string>();
    for (const key of keys) {
      normalizeObjectKeySegments(key);
      if (!seen.has(key)) {
        seen.add(key);
        uniqueKeys.push(key);
      }
    }

    for (let i = 0; i < uniqueKeys.length; i += MAX_S3_DELETE_BATCH_SIZE) {
      let pendingBatch = uniqueKeys.slice(i, i + MAX_S3_DELETE_BATCH_SIZE);
      for (let xmlAttempt = 1; xmlAttempt <= maxAttempts; xmlAttempt += 1) {
        const xmlBody =
          '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
          "<Quiet>true</Quiet>" +
          pendingBatch
            .map((key) => `<Object><Key>${escapeXml(key)}</Key></Object>`)
            .join("") +
          "</Delete>";
        const bytes = new TextEncoder().encode(xmlBody);
        const contentMd5 = createHash("md5").update(bytes).digest("base64");
        const contentSha256 = createHash("sha256").update(bytes).digest("hex");
        const query = { delete: "" };
        const url = createBucketS3Url({
          endpoint: options.endpoint,
          bucket: options.bucket,
          query,
        });
        const response = await sendSignedRequestWithRetry({
          networkErrorMessage: `Failed to delete ${pendingBatch.length} object(s) from object storage`,
          createRequest: async () => {
            const signed = await signS3Request({
              signer,
              url,
              method: "POST",
              query,
              headers: {
                "Content-Type": "application/xml; charset=utf-8",
                "Content-Length": String(bytes.byteLength),
                "Content-MD5": contentMd5,
                "x-amz-content-sha256": contentSha256,
              },
              body: bytes,
            });
            return {
              url,
              init: {
                method: signed.method,
                headers: createS3FetchHeaders(signed.headers),
                body: bytes,
              },
            };
          },
        });
        if (!response.ok) {
          throw new ObjectStoreUnavailableError(
            `Object storage DeleteObjects failed with status ${response.status}`
          );
        }
        const responseXml = await response.text();
        const errors = parseDeleteObjectsErrors(responseXml);
        if (errors.length === 0) {
          break;
        }
        const allRetryable = errors.every((entry) =>
          RETRYABLE_S3_DELETE_ERROR_CODES.has(entry.code)
        );
        if (!allRetryable || xmlAttempt >= maxAttempts) {
          const summary = errors
            .slice(0, 5)
            .map((err) => `${err.key} (${err.code})`)
            .join(", ");
          throw new ObjectStoreUnavailableError(
            `Object storage DeleteObjects reported ${errors.length} error(s): ${summary}`
          );
        }
        pendingBatch = errors
          .map((entry) => entry.key)
          .filter((key) => key.length > 0);
        if (pendingBatch.length === 0) {
          throw new ObjectStoreUnavailableError(
            `Object storage DeleteObjects reported ${errors.length} transient error(s) without object keys`
          );
        }
        await sleepImpl(computeRetryDelayMs(xmlAttempt));
      }
    }
  };

  return {
    get,
    putIfAbsent,
    delete: del,
    list,
    deleteMany,
  };
};

export const createFsJsonObjectStore = ({
  directory,
}: {
  directory: string;
}): JsonObjectStore => {
  const rootDir = path.resolve(directory);

  const resolveFilePath = (key: string) => {
    const segments = normalizeObjectKeySegments(key);
    const target = path.resolve(rootDir, ...segments);
    if (!target.startsWith(rootDir + path.sep)) {
      throw new Error(`Object storage key "${key}" escapes root directory`);
    }
    return target;
  };

  const get = async (key: string): Promise<string | undefined> => {
    const filePath = resolveFilePath(key);
    try {
      return await fs.readFile(filePath, "utf8");
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return undefined;
      }
      throw new ObjectStoreUnavailableError(
        `Failed to read local object "${key}"`,
        { cause: error }
      );
    }
  };

  const putIfAbsent = async (key: string, body: string): Promise<void> => {
    const filePath = resolveFilePath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    try {
      await fs.writeFile(filePath, body, { encoding: "utf8", flag: "wx" });
      return;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "EEXIST"
      ) {
        const existing = await get(key);
        if (existing === body) {
          return;
        }
        throw new ImmutableObjectConflictError(
          `Immutable local object "${key}" already exists with different content`
        );
      }
      throw new ObjectStoreUnavailableError(
        `Failed to write local object "${key}"`,
        { cause: error }
      );
    }
  };

  const del = async (key: string): Promise<void> => {
    const filePath = resolveFilePath(key);
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return;
      }
      throw new ObjectStoreUnavailableError(
        `Failed to delete local object "${key}"`,
        { cause: error }
      );
    }
  };

  const list = async ({
    prefix,
    maxKeys,
    startAfter,
  }: {
    prefix: string;
    maxKeys?: number;
    startAfter?: string;
  }): Promise<BuildSnapshotListResult> => {
    const normalizedPrefix = normalizeListPrefix(prefix);
    const clampedMaxKeys = normalizeMaxKeys(maxKeys);
    if (startAfter !== undefined && startAfter.length > 0) {
      normalizeObjectKeySegments(startAfter);
    }

    const lastSlash = normalizedPrefix.lastIndexOf("/");
    const baseSubdir =
      lastSlash > 0 ? normalizedPrefix.slice(0, lastSlash) : "";
    const startDir =
      baseSubdir.length > 0
        ? path.resolve(rootDir, ...baseSubdir.split("/"))
        : rootDir;
    if (startDir !== rootDir && !startDir.startsWith(rootDir + path.sep)) {
      throw new Error(
        `Object storage prefix "${prefix}" escapes root directory`
      );
    }

    const collected: BuildSnapshotListEntry[] = [];
    const walk = async (dir: string): Promise<void> => {
      let dirEntries;
      try {
        dirEntries = await fs.readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return;
        }
        throw new ObjectStoreUnavailableError(
          `Failed to list local objects under "${normalizedPrefix}"`,
          { cause: error }
        );
      }

      for (const entry of dirEntries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile()) {
          const relativeKey = path
            .relative(rootDir, fullPath)
            .split(path.sep)
            .join("/");
          if (!relativeKey.startsWith(normalizedPrefix)) {
            continue;
          }
          if (
            startAfter !== undefined &&
            startAfter.length > 0 &&
            compareUtf8Keys(relativeKey, startAfter) <= 0
          ) {
            continue;
          }
          const stats = await fs.stat(fullPath);
          collected.push({
            key: relativeKey,
            lastModified: stats.mtime,
          });
        }
      }
    };

    await walk(startDir);
    collected.sort((a, b) => compareUtf8Keys(a.key, b.key));
    const isTruncated = collected.length > clampedMaxKeys;
    const entries = collected.slice(0, clampedMaxKeys);
    return {
      entries,
      isTruncated,
      lastKey: entries.at(-1)?.key,
    };
  };

  const deleteMany = async (keys: readonly string[]): Promise<void> => {
    for (const key of keys) {
      await del(key);
    }
  };

  return {
    get,
    putIfAbsent,
    delete: del,
    list,
    deleteMany,
  };
};

export const createMemoryJsonObjectStore = (
  initial?: Iterable<readonly [string, string]>
): JsonObjectStore & {
  readonly objects: Map<string, string>;
  readonly lastModified: Map<string, Date>;
} => {
  const objects = new Map<string, string>(initial);
  const lastModified = new Map<string, Date>();
  const initialTime = new Date();
  for (const key of objects.keys()) {
    lastModified.set(key, initialTime);
  }
  return {
    objects,
    lastModified,
    get: async (key) => {
      normalizeObjectKeySegments(key);
      return objects.get(key);
    },
    putIfAbsent: async (key, body) => {
      normalizeObjectKeySegments(key);
      const existing = objects.get(key);
      if (existing !== undefined) {
        if (existing === body) {
          return;
        }
        throw new ImmutableObjectConflictError(
          `Immutable object "${key}" already exists with different content`
        );
      }
      objects.set(key, body);
      lastModified.set(key, new Date());
    },
    delete: async (key) => {
      normalizeObjectKeySegments(key);
      objects.delete(key);
      lastModified.delete(key);
    },
    list: async ({ prefix, maxKeys, startAfter }) => {
      const normalizedPrefix = normalizeListPrefix(prefix);
      const clampedMaxKeys = normalizeMaxKeys(maxKeys);
      if (startAfter !== undefined && startAfter.length > 0) {
        normalizeObjectKeySegments(startAfter);
      }
      const matched: BuildSnapshotListEntry[] = [];
      for (const key of objects.keys()) {
        if (!key.startsWith(normalizedPrefix)) {
          continue;
        }
        if (
          startAfter !== undefined &&
          startAfter.length > 0 &&
          compareUtf8Keys(key, startAfter) <= 0
        ) {
          continue;
        }
        matched.push({
          key,
          lastModified: lastModified.get(key) ?? new Date(),
        });
      }
      matched.sort((a, b) => compareUtf8Keys(a.key, b.key));
      const isTruncated = matched.length > clampedMaxKeys;
      const entries = matched.slice(0, clampedMaxKeys);
      return {
        entries,
        isTruncated,
        lastKey: entries.at(-1)?.key,
      };
    },
    deleteMany: async (keys) => {
      for (const key of keys) {
        normalizeObjectKeySegments(key);
        objects.delete(key);
        lastModified.delete(key);
      }
    },
  };
};
