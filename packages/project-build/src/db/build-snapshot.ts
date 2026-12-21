import { createHash, randomUUID } from "node:crypto";
import type { Database } from "@webstudio-is/postgrest/index.server";
import type {
  AppContext,
  BuildSnapshotObjectStore,
  BuildStorageContext,
} from "@webstudio-is/trpc-interface/index.server";

export type BuildRow = Database["public"]["Tables"]["Build"]["Row"];

export const BUILD_SNAPSHOT_PAYLOAD_COLUMNS = [
  "pages",
  "breakpoints",
  "styles",
  "styleSources",
  "styleSourceSelections",
  "props",
  "dataSources",
  "resources",
  "instances",
  "marketplaceProduct",
  "projectSettings",
] as const;

export type BuildPayloadColumn =
  (typeof BUILD_SNAPSHOT_PAYLOAD_COLUMNS)[number];

export type BuildPayloadColumns = Pick<BuildRow, BuildPayloadColumn>;

const COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD: Omit<
  BuildPayloadColumns,
  "marketplaceProduct"
> = {
  pages: "{}",
  breakpoints: "[]",
  styles: "[]",
  styleSources: "[]",
  styleSourceSelections: "[]",
  props: "[]",
  dataSources: "[]",
  resources: "[]",
  instances: "[]",
  projectSettings: '{"meta":{},"compiler":{}}',
};

export const COMPACT_CLEANED_BUILD_SQL_PAYLOAD: BuildPayloadColumns = {
  ...COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD,
  marketplaceProduct: "{}",
};

export type BuildSyncConflict = {
  code: "version_mismatched" | "authorization_error" | "error";
  transactionId: string;
  message: string;
  version: number;
};

export type BuildSnapshotSyncState = {
  clientGroupUsers: Record<string, string>;
  lastMutationIDs: Record<string, number>;
  clientLastVersions: Record<string, number>;
  conflicts: Record<string, BuildSyncConflict>;
  /**
   * Build.version at which the Build payload last changed. Metadata-only
   * commits (such as recording a rejected client's conflict) advance
   * Build.version for CAS/pull cookies without advancing payloadVersion.
   */
  payloadVersion?: number;
};

export type BuildSnapshotDocument = {
  formatVersion: 1;
  buildId: string;
  projectId: string;
  version: number;
  lastTransactionId: string | null;
  contentSha256: string;
  syncSha256: string;
  payload: BuildPayloadColumns;
  sync: BuildSnapshotSyncState;
};

export class BuildSnapshotUnavailableError extends Error {
  readonly code = "build_snapshot_unavailable";
  readonly snapshotId?: string;
  readonly snapshotKey: string;
  readonly buildId: string;

  constructor(
    message: string,
    details: {
      buildId: string;
      snapshotKey: string;
      snapshotId?: string;
      cause?: unknown;
    }
  ) {
    super(
      message,
      details.cause === undefined ? undefined : { cause: details.cause }
    );
    this.name = "BuildSnapshotUnavailableError";
    this.buildId = details.buildId;
    this.snapshotKey = details.snapshotKey;
    if (details.snapshotId !== undefined) {
      this.snapshotId = details.snapshotId;
    }
  }
}

export const createEmptyBuildSnapshotSyncState =
  (): BuildSnapshotSyncState => ({
    clientGroupUsers: {},
    lastMutationIDs: {},
    clientLastVersions: {},
    conflicts: {},
  });

const computeBuildPayloadSha256 = (payload: BuildPayloadColumns): string => {
  const hash = createHash("sha256");
  for (const column of BUILD_SNAPSHOT_PAYLOAD_COLUMNS) {
    hash.update(column);
    hash.update("\0");
    hash.update(payload[column]);
    hash.update("\0");
  }
  return hash.digest("hex");
};

const sortRecordEntries = <T>(record: Record<string, T>) =>
  Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

const computeBuildSyncSha256 = (sync: BuildSnapshotSyncState): string => {
  const canonical = {
    clientGroupUsers: sortRecordEntries(sync.clientGroupUsers),
    lastMutationIDs: sortRecordEntries(sync.lastMutationIDs),
    clientLastVersions: sortRecordEntries(sync.clientLastVersions),
    conflicts: sortRecordEntries(sync.conflicts).map(([key, conflict]) => [
      key,
      {
        code: conflict.code,
        transactionId: conflict.transactionId,
        message: conflict.message,
        version: conflict.version,
      },
    ]),
    ...(sync.payloadVersion === undefined
      ? {}
      : { payloadVersion: sync.payloadVersion }),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
};

export const extractBuildPayloadColumns = (
  row: BuildPayloadColumns
): BuildPayloadColumns => ({
  pages: row.pages,
  breakpoints: row.breakpoints,
  styles: row.styles,
  styleSources: row.styleSources,
  styleSourceSelections: row.styleSourceSelections,
  props: row.props,
  dataSources: row.dataSources,
  resources: row.resources,
  instances: row.instances,
  marketplaceProduct: row.marketplaceProduct,
  projectSettings: row.projectSettings,
});

const CLEANABLE_BUILD_SQL_COLUMNS = Object.keys(
  COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD
) as Array<keyof typeof COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD>;

const isCompactCleanedBuildSqlPayload = (row: BuildPayloadColumns): boolean =>
  CLEANABLE_BUILD_SQL_COLUMNS.every(
    (column) =>
      row[column] === COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD[column]
  );

const SNAPSHOT_KEY_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_SNAPSHOT_KEY_BYTES = 1024;

const validateSnapshotKeySegment = (value: string, label: string): string => {
  if (!SNAPSHOT_KEY_SEGMENT_PATTERN.test(value)) {
    throw new Error(`Invalid snapshot key ${label} segment "${value}"`);
  }
  return value;
};

const normalizeSnapshotKeyPrefix = (prefix = "builds"): string => {
  const trimmed = prefix.trim().replace(/^\/+|\/+$/g, "");
  if (trimmed.length === 0) {
    return "builds";
  }
  return trimmed
    .split("/")
    .map((segment) => validateSnapshotKeySegment(segment, "prefix"))
    .join("/");
};

const generateBuildSnapshotId = (): string => randomUUID();

const createProjectSnapshotsPrefix = ({
  prefix = "builds",
  projectId,
}: {
  prefix?: string;
  projectId: string;
}): string => {
  const basePrefix = normalizeSnapshotKeyPrefix(prefix);
  const validProjectId = validateSnapshotKeySegment(projectId, "projectId");
  return `${basePrefix}/${validProjectId}/`;
};

/**
 * Derives the canonical project-scoped immutable object key
 * `{prefix}/{projectId}/{snapshotId}.json` from a Build row's `projectId` and
 * opaque `snapshotId` (UUID).
 *
 * Because `Build.snapshotId` stores only the minimal opaque identifier and not
 * the object path, `BUILD_S3_KEY_PREFIX` (`prefix`) must remain immutable for
 * an environment once any `Build.snapshotId` rows exist. Changing the prefix
 * later breaks dereferencing and GC live-key calculation for existing
 * `snapshotId` rows (failing visibly with `BuildSnapshotUnavailableError`).
 */
const createBuildSnapshotKeyFromId = ({
  prefix = "builds",
  projectId,
  snapshotId,
}: {
  prefix?: string;
  projectId: string;
  snapshotId: string;
}): string => {
  const projectPrefix = createProjectSnapshotsPrefix({ prefix, projectId });
  const validSnapshotId = validateSnapshotKeySegment(snapshotId, "snapshotId");
  const key = `${projectPrefix}${validSnapshotId}.json`;
  if (Buffer.byteLength(key, "utf8") > MAX_SNAPSHOT_KEY_BYTES) {
    throw new Error(
      `Snapshot key exceeds maximum length of ${MAX_SNAPSHOT_KEY_BYTES} UTF-8 bytes`
    );
  }
  return key;
};

const createBuildSnapshotDocument = ({
  buildId,
  projectId,
  version,
  lastTransactionId,
  payload,
  sync,
}: {
  buildId: string;
  projectId: string;
  version: number;
  lastTransactionId: string | null;
  payload: BuildPayloadColumns;
  sync?: BuildSnapshotSyncState;
}): BuildSnapshotDocument => {
  const normalizedPayload = extractBuildPayloadColumns(payload);
  const normalizedSync = sync ?? createEmptyBuildSnapshotSyncState();
  return {
    formatVersion: 1,
    buildId,
    projectId,
    version,
    lastTransactionId,
    contentSha256: computeBuildPayloadSha256(normalizedPayload),
    syncSha256: computeBuildSyncSha256(normalizedSync),
    payload: normalizedPayload,
    sync: normalizedSync,
  };
};

const FORBIDDEN_RECORD_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

const hasForbiddenKey = (record: Record<string, unknown>): boolean =>
  Object.keys(record).some((key) => FORBIDDEN_RECORD_KEYS.has(key));

const isStrictStringRecord = (
  value: unknown
): value is Record<string, string> =>
  isPlainObject(value) &&
  !hasForbiddenKey(value) &&
  Object.values(value).every((entry) => typeof entry === "string");

const isStrictNonNegativeIntRecord = (
  value: unknown
): value is Record<string, number> =>
  isPlainObject(value) &&
  !hasForbiddenKey(value) &&
  Object.values(value).every(
    (entry) =>
      typeof entry === "number" &&
      Number.isInteger(entry) &&
      Number.isSafeInteger(entry) &&
      entry >= 0
  );

const isStrictConflictRecord = (
  value: unknown
): value is Record<string, BuildSyncConflict> =>
  isPlainObject(value) &&
  !hasForbiddenKey(value) &&
  Object.values(value).every(
    (entry) =>
      isPlainObject(entry) &&
      (entry.code === "version_mismatched" ||
        entry.code === "authorization_error" ||
        entry.code === "error") &&
      typeof entry.transactionId === "string" &&
      typeof entry.message === "string" &&
      typeof entry.version === "number" &&
      Number.isInteger(entry.version) &&
      entry.version >= 0
  );

const parseStrictSyncState = (
  rawSync: unknown,
  details: { buildId: string; snapshotKey: string }
): BuildSnapshotSyncState => {
  if (!isPlainObject(rawSync) || hasForbiddenKey(rawSync)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync metadata`,
      details
    );
  }
  if (!isStrictStringRecord(rawSync.clientGroupUsers)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync.clientGroupUsers`,
      details
    );
  }
  if (!isStrictNonNegativeIntRecord(rawSync.lastMutationIDs)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync.lastMutationIDs`,
      details
    );
  }
  if (!isStrictNonNegativeIntRecord(rawSync.clientLastVersions)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync.clientLastVersions`,
      details
    );
  }
  if (!isStrictConflictRecord(rawSync.conflicts)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync.conflicts`,
      details
    );
  }
  if (
    rawSync.payloadVersion !== undefined &&
    (typeof rawSync.payloadVersion !== "number" ||
      !Number.isInteger(rawSync.payloadVersion) ||
      !Number.isSafeInteger(rawSync.payloadVersion) ||
      rawSync.payloadVersion < 0)
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${details.snapshotKey}" has malformed sync.payloadVersion`,
      details
    );
  }

  return {
    clientGroupUsers: { ...rawSync.clientGroupUsers },
    lastMutationIDs: { ...rawSync.lastMutationIDs },
    clientLastVersions: { ...rawSync.clientLastVersions },
    conflicts: { ...rawSync.conflicts },
    ...(rawSync.payloadVersion === undefined
      ? {}
      : { payloadVersion: rawSync.payloadVersion }),
  };
};

const parseAndVerifyBuildSnapshot = ({
  raw,
  expected,
  snapshotKey,
}: {
  raw: string;
  expected: {
    buildId: string;
    projectId?: string;
    version?: number;
    requireMatchingBuildId?: boolean;
    expectedSha256?: string;
    expectedSyncSha256?: string;
  };
  snapshotKey: string;
}): BuildSnapshotDocument => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" contains invalid JSON`,
      { buildId: expected.buildId, snapshotKey, cause: error }
    );
  }

  if (!isPlainObject(parsed)) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" is not an object`,
      { buildId: expected.buildId, snapshotKey }
    );
  }

  const candidate = parsed as Partial<BuildSnapshotDocument>;
  if (candidate.formatVersion !== 1) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" has unsupported formatVersion`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    typeof candidate.buildId !== "string" ||
    typeof candidate.projectId !== "string" ||
    typeof candidate.version !== "number" ||
    !Number.isInteger(candidate.version) ||
    candidate.version < 0 ||
    typeof candidate.contentSha256 !== "string" ||
    typeof candidate.syncSha256 !== "string" ||
    (candidate.lastTransactionId !== null &&
      typeof candidate.lastTransactionId !== "string")
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" has invalid metadata`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    expected.requireMatchingBuildId &&
    candidate.buildId !== expected.buildId
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" buildId mismatch (expected "${expected.buildId}", got "${candidate.buildId}")`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    expected.projectId !== undefined &&
    candidate.projectId !== expected.projectId
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" projectId mismatch`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    expected.version !== undefined &&
    candidate.version !== expected.version
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" version mismatch (expected ${expected.version}, got ${candidate.version})`,
      { buildId: expected.buildId, snapshotKey }
    );
  }

  const payload = candidate.payload as Partial<BuildPayloadColumns> | undefined;
  if (
    !isPlainObject(payload) ||
    BUILD_SNAPSHOT_PAYLOAD_COLUMNS.some(
      (column) => typeof payload[column] !== "string"
    )
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" is missing payload columns`,
      { buildId: expected.buildId, snapshotKey }
    );
  }

  const normalizedPayload = extractBuildPayloadColumns(
    payload as BuildPayloadColumns
  );
  const actualSha256 = computeBuildPayloadSha256(normalizedPayload);
  if (actualSha256 !== candidate.contentSha256) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" checksum verification failed`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    expected.expectedSha256 !== undefined &&
    actualSha256 !== expected.expectedSha256
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" content did not match written checksum`,
      { buildId: expected.buildId, snapshotKey }
    );
  }

  const sync = parseStrictSyncState(candidate.sync, {
    buildId: expected.buildId,
    snapshotKey,
  });
  if (
    sync.payloadVersion !== undefined &&
    sync.payloadVersion > candidate.version
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" has sync.payloadVersion (${sync.payloadVersion}) greater than version (${candidate.version})`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  const actualSyncSha256 = computeBuildSyncSha256(sync);
  if (actualSyncSha256 !== candidate.syncSha256) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" sync checksum verification failed`,
      { buildId: expected.buildId, snapshotKey }
    );
  }
  if (
    expected.expectedSyncSha256 !== undefined &&
    actualSyncSha256 !== expected.expectedSyncSha256
  ) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" sync content did not match written checksum`,
      { buildId: expected.buildId, snapshotKey }
    );
  }

  return {
    formatVersion: 1,
    buildId: candidate.buildId,
    projectId: candidate.projectId,
    version: candidate.version,
    lastTransactionId: candidate.lastTransactionId,
    contentSha256: actualSha256,
    syncSha256: actualSyncSha256,
    payload: normalizedPayload,
    sync,
  };
};

const writeAndVerifyBuildSnapshot = async ({
  store,
  key,
  document,
}: {
  store: BuildSnapshotObjectStore;
  key: string;
  document: BuildSnapshotDocument;
}): Promise<BuildSnapshotDocument> => {
  const serialized = JSON.stringify(document);
  await store.putIfAbsent(key, serialized);

  let stored: string | undefined;
  try {
    stored = await store.get(key);
  } catch (error) {
    throw new BuildSnapshotUnavailableError(
      `Failed to confirm stored Build snapshot "${key}"`,
      { buildId: document.buildId, snapshotKey: key, cause: error }
    );
  }

  if (stored === undefined) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${key}" was not readable after write`,
      { buildId: document.buildId, snapshotKey: key }
    );
  }

  return parseAndVerifyBuildSnapshot({
    raw: stored,
    snapshotKey: key,
    expected: {
      buildId: document.buildId,
      projectId: document.projectId,
      version: document.version,
      requireMatchingBuildId: true,
      expectedSha256: document.contentSha256,
      expectedSyncSha256: document.syncSha256,
    },
  });
};

const deleteBuildSnapshotBestEffort = async (
  store: BuildSnapshotObjectStore | undefined,
  key: string | undefined
): Promise<void> => {
  if (store === undefined || key === undefined) {
    return;
  }
  try {
    await store.delete(key);
  } catch (error) {
    console.warn(
      `[build-storage] Failed to delete orphan snapshot "${key}":`,
      error
    );
  }
};

// Standard PostgreSQL SQLSTATE classes where PostgreSQL definitively rolled back
// the statement before commit (data exception, integrity constraint, syntax/access,
// explicit PL/pgSQL RAISE). Excludes connection/crash/transport/PostgREST errors
// where commit outcome is uncertain.
const DEFINITIVE_POSTGRES_REJECTION_SQLSTATE = /^(22|23|42|P0)[0-9A-Z]{3}$/;

const isDefinitivePostgresRejectionError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const { code } = error as { code?: unknown };
  return (
    typeof code === "string" &&
    DEFINITIVE_POSTGRES_REJECTION_SQLSTATE.test(code)
  );
};

type AuthoritativeBuildPointer = {
  id: string;
  projectId: string;
  version: number;
  lastTransactionId: string | null;
  snapshotId: string | null;
  snapshotKey: string | null;
};

const probeAuthoritativeBuildPointer = async ({
  context,
  buildId,
}: {
  context: AppContext;
  buildId: string;
}): Promise<AuthoritativeBuildPointer | undefined> => {
  try {
    const result = await context.postgrest.client
      .from("Build")
      .select(
        "id, projectId, version, lastTransactionId, snapshotId, snapshotKey"
      )
      .eq("id", buildId);
    if (
      result.error ||
      !Array.isArray(result.data) ||
      result.data.length !== 1
    ) {
      return undefined;
    }
    const row = result.data[0];
    return {
      id: String(row.id),
      projectId: String(row.projectId),
      version: Number(row.version),
      lastTransactionId: row.lastTransactionId ?? null,
      snapshotId: row.snapshotId ?? null,
      snapshotKey: row.snapshotKey ?? null,
    };
  } catch {
    return undefined;
  }
};

export type BuildSnapshotCommitOutcome<TCommitData = undefined> = {
  error: unknown | null;
  /** Exact affected row count from a CAS UPDATE (`{ count: "exact" }`). */
  count?: number | null;
  /** Set true for non-counted commits (INSERT / RPC) when `error === null`. */
  committed?: boolean;
  data?: TCommitData;
};

export type BuildSnapshotWriteResult<TCommitData = undefined> =
  | {
      status: "committed";
      snapshotId: string;
      snapshotKey: string;
      version: number;
      recovered: boolean;
      data?: TCommitData;
    }
  | {
      status: "conflict";
    };

/**
 * Application-level commit protocol (saga) for cross-store R2 + Postgres Build
 * writes. Postgres remains the single authoritative commit point:
 *
 * 1. Stage and readback-verify the immutable R2 candidate object.
 * 2. Run any pre-commit side effects (`beforeCommit`); if those fail before the
 *    Postgres write is issued, immediately delete the uncommitted candidate.
 * 3. Execute the atomic Postgres commit (`commit`).
 * 4. Delete the candidate immediately ONLY on definitive CAS loss (`count === 0`)
 *    or definitive PostgreSQL SQLSTATE rollback. On uncertain transport/timeout/
 *    5xx/`count == null` errors, NEVER delete the candidate—probe the
 *    authoritative Build row to recover an actually-committed write, and
 *    otherwise leave the candidate untouched for grace-window GC (because a
 *    timed-out write may still be in-flight, or may have committed, been copied
 *    by a production Build row, and then been superseded on the dev row before
 *    the probe ran).
 */
const BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS = 60 * 60;
const BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS = 24 * 60 * 60;
const BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS = 24 * 60 * 60 * 1000;
const BUILD_SNAPSHOT_GC_PAGE_SIZE = 1000;

const LIVE_SNAPSHOT_KEYS_PAGE_SIZE = 1000;
const MAX_LIVE_SNAPSHOT_KEY_PAGES = 50;

export type BuildSnapshotGcResult = {
  status: "skipped" | "not_claimed" | "swept" | "failed";
  projectId: string;
  scanned: number;
  deleted: number;
  keptReferenced: number;
  keptGracePeriod: number;
  nextCursor: string | null;
  wrapped: boolean;
  error?: unknown;
};

const loadLiveProjectSnapshotKeys = async ({
  context,
  projectId,
  keyPrefix,
}: {
  context: AppContext;
  projectId: string;
  keyPrefix: string;
}): Promise<Set<string>> => {
  const liveKeys = new Set<string>();
  let afterId: string | undefined;

  for (
    let pageIndex = 0;
    pageIndex < MAX_LIVE_SNAPSHOT_KEY_PAGES;
    pageIndex += 1
  ) {
    let query = context.postgrest.client
      .from("Build")
      .select("id, snapshotId, snapshotKey", { count: "exact" })
      .eq("projectId", projectId)
      .or("snapshotId.not.is.null,snapshotKey.not.is.null")
      .order("id", { ascending: true })
      .limit(LIVE_SNAPSHOT_KEYS_PAGE_SIZE);
    if (afterId !== undefined) {
      query = query.gt("id", afterId);
    }

    const result = await query;
    if (result.error) {
      throw result.error;
    }

    const rows = Array.isArray(result.data) ? result.data : [];
    for (const row of rows) {
      if (typeof row.snapshotId === "string" && row.snapshotId.length > 0) {
        liveKeys.add(
          createBuildSnapshotKeyFromId({
            prefix: keyPrefix,
            projectId,
            snapshotId: row.snapshotId,
          })
        );
      }
      if (typeof row.snapshotKey === "string" && row.snapshotKey.length > 0) {
        liveKeys.add(row.snapshotKey);
      }
    }

    const remainingCount =
      typeof result.count === "number" && Number.isFinite(result.count)
        ? result.count
        : undefined;
    if (remainingCount !== undefined && rows.length >= remainingCount) {
      return liveKeys;
    }
    if (rows.length === 0) {
      if (remainingCount !== undefined && remainingCount > 0) {
        throw new Error(
          `Incomplete live Build snapshot pointer scan for project "${projectId}" (expected ${remainingCount} remaining rows, got 0)`
        );
      }
      return liveKeys;
    }
    if (
      remainingCount === undefined &&
      rows.length < LIVE_SNAPSHOT_KEYS_PAGE_SIZE
    ) {
      return liveKeys;
    }

    const lastId = rows.at(-1)?.id;
    if (typeof lastId !== "string" || lastId.length === 0) {
      throw new Error(
        `Missing Build.id while paginating live snapshot pointers for project "${projectId}"`
      );
    }
    afterId = lastId;
  }

  throw new Error(
    `Live Build snapshot pointer scan exceeded ${MAX_LIVE_SNAPSHOT_KEY_PAGES} pages for project "${projectId}"`
  );
};

/**
 * Runs at most one bounded page sweep for a project under its canonical
 * `builds/{projectId}/` prefix after claiming the atomic Postgres gate:
 * - While a multi-page scan is in progress (`buildSnapshotGcCursor IS NOT NULL`),
 *   subsequent writes may claim the next page at most once per hour (3600s).
 * - After a scan wraps to the end (`buildSnapshotGcCursor = NULL`), a 24-hour
 *   cooldown (86400s) prevents repeated full scans of objects still protected
 *   by the 24-hour `LastModified` grace period.
 * - Never throws: cleanup errors are logged and never fail or roll back an
 *   already committed Build write.
 */
const runOpportunisticBuildSnapshotGc = async ({
  context,
  buildStorage,
  projectId,
  protectedSnapshotKeys,
  now,
  maxKeys = BUILD_SNAPSHOT_GC_PAGE_SIZE,
  resumeIntervalSeconds = BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS,
  fullPassCooldownSeconds = BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS,
  gracePeriodMs = BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS,
}: {
  context: AppContext;
  buildStorage: BuildStorageContext;
  projectId: string;
  protectedSnapshotKeys?: readonly string[];
  now?: Date;
  maxKeys?: number;
  resumeIntervalSeconds?: number;
  fullPassCooldownSeconds?: number;
  gracePeriodMs?: number;
}): Promise<BuildSnapshotGcResult> => {
  if (
    buildStorage.writeEnabled === false ||
    buildStorage.store.list === undefined
  ) {
    return {
      status: "skipped",
      projectId,
      scanned: 0,
      deleted: 0,
      keptReferenced: 0,
      keptGracePeriod: 0,
      nextCursor: null,
      wrapped: false,
    };
  }

  try {
    const nowDate = now ?? new Date();
    const claimResult = await context.postgrest.client.rpc(
      "claim_build_snapshot_gc_sweep",
      {
        p_project_id: projectId,
        p_now: nowDate.toISOString(),
        p_resume_interval_seconds: resumeIntervalSeconds,
        p_full_pass_cooldown_seconds: fullPassCooldownSeconds,
      }
    );
    if (claimResult.error) {
      throw claimResult.error;
    }

    const claimRow = Array.isArray(claimResult.data)
      ? claimResult.data[0]
      : claimResult.data;
    if (
      claimRow === undefined ||
      claimRow === null ||
      claimRow.claimed !== true ||
      typeof claimRow.claimed_at !== "string"
    ) {
      return {
        status: "not_claimed",
        projectId,
        scanned: 0,
        deleted: 0,
        keptReferenced: 0,
        keptGracePeriod: 0,
        nextCursor: null,
        wrapped: false,
      };
    }

    const claimedAt = claimRow.claimed_at;
    const startAfter =
      typeof claimRow.cursor === "string" && claimRow.cursor.length > 0
        ? claimRow.cursor
        : undefined;
    const parsedClaimedAt = Date.parse(claimedAt);
    const referenceNowMs = Number.isFinite(parsedClaimedAt)
      ? Math.min(nowDate.getTime(), parsedClaimedAt)
      : nowDate.getTime();

    const projectPrefix = createProjectSnapshotsPrefix({
      prefix: buildStorage.keyPrefix,
      projectId,
    });
    const page = await buildStorage.store.list({
      prefix: projectPrefix,
      maxKeys,
      startAfter,
    });

    const liveKeys =
      page.entries.length > 0
        ? await loadLiveProjectSnapshotKeys({
            context,
            projectId,
            keyPrefix: buildStorage.keyPrefix,
          })
        : new Set<string>();
    const protectedSet = new Set(protectedSnapshotKeys ?? []);

    const keysToDelete: string[] = [];
    let keptReferenced = 0;
    let keptGracePeriod = 0;

    for (const entry of page.entries) {
      if (!entry.key.startsWith(projectPrefix)) {
        continue;
      }
      if (liveKeys.has(entry.key) || protectedSet.has(entry.key)) {
        keptReferenced += 1;
        continue;
      }
      if (
        !(entry.lastModified instanceof Date) ||
        Number.isNaN(entry.lastModified.getTime())
      ) {
        keptGracePeriod += 1;
        continue;
      }
      const ageMs = referenceNowMs - entry.lastModified.getTime();
      if (ageMs < gracePeriodMs) {
        keptGracePeriod += 1;
        continue;
      }
      keysToDelete.push(entry.key);
    }

    if (keysToDelete.length > 0) {
      if (buildStorage.store.deleteMany !== undefined) {
        await buildStorage.store.deleteMany(keysToDelete);
      } else {
        for (const key of keysToDelete) {
          await buildStorage.store.delete(key);
        }
      }
    }

    const wrapped = !page.isTruncated || page.lastKey === undefined;
    const nextCursor = wrapped ? null : (page.lastKey ?? null);
    const previousCursor = startAfter ?? null;
    if (nextCursor !== previousCursor) {
      const cursorUpdate = await context.postgrest.client
        .from("Project")
        .update({ buildSnapshotGcCursor: nextCursor })
        .eq("id", projectId)
        .eq("lastBuildSnapshotGcAt", claimedAt);
      if (cursorUpdate.error) {
        throw cursorUpdate.error;
      }
    }

    return {
      status: "swept",
      projectId,
      scanned: page.entries.length,
      deleted: keysToDelete.length,
      keptReferenced,
      keptGracePeriod,
      nextCursor,
      wrapped,
    };
  } catch (error) {
    console.warn(
      `[build-storage] Opportunistic GC sweep failed for project "${projectId}":`,
      error
    );
    return {
      status: "failed",
      projectId,
      scanned: 0,
      deleted: 0,
      keptReferenced: 0,
      keptGracePeriod: 0,
      nextCursor: null,
      wrapped: false,
      error,
    };
  }
};

export const commitBuildSnapshotWrite = async <TCommitData = undefined>({
  context,
  buildStorage,
  buildId,
  projectId,
  version,
  lastTransactionId,
  payload,
  sync,
  snapshotId,
  previousSnapshotKey,
  beforeCommit,
  commit,
  runPostCommitGc = true,
}: {
  context: AppContext;
  buildStorage: BuildStorageContext;
  buildId: string;
  projectId: string;
  version: number;
  lastTransactionId: string | null;
  payload: BuildPayloadColumns;
  sync?: BuildSnapshotSyncState;
  snapshotId?: string;
  previousSnapshotKey?: string;
  beforeCommit?: () => Promise<void>;
  commit: (
    snapshotId: string
  ) => Promise<BuildSnapshotCommitOutcome<TCommitData>>;
  runPostCommitGc?: boolean;
}): Promise<BuildSnapshotWriteResult<TCommitData>> => {
  const resolvedSnapshotId = snapshotId ?? generateBuildSnapshotId();
  const resolvedSnapshotKey = createBuildSnapshotKeyFromId({
    prefix: buildStorage.keyPrefix,
    projectId,
    snapshotId: resolvedSnapshotId,
  });
  const document = createBuildSnapshotDocument({
    buildId,
    projectId,
    version,
    lastTransactionId,
    payload,
    sync,
  });

  await writeAndVerifyBuildSnapshot({
    store: buildStorage.store,
    key: resolvedSnapshotKey,
    document,
  });

  if (beforeCommit !== undefined) {
    try {
      await beforeCommit();
    } catch (error) {
      // Postgres commit has not been issued yet; deleting the uncommitted
      // candidate is strictly safe.
      await deleteBuildSnapshotBestEffort(
        buildStorage.store,
        resolvedSnapshotKey
      );
      throw error;
    }
  }

  const finalizeCommit = async (
    result:
      | { committedVersion: number; recovered: false; data?: TCommitData }
      | { committedVersion: number; recovered: true }
  ): Promise<BuildSnapshotWriteResult<TCommitData>> => {
    if (runPostCommitGc && buildStorage.gcEnabled === true) {
      await runOpportunisticBuildSnapshotGc({
        context,
        buildStorage,
        projectId,
        protectedSnapshotKeys:
          previousSnapshotKey === undefined
            ? [resolvedSnapshotKey]
            : [resolvedSnapshotKey, previousSnapshotKey],
      });
    }
    return result.recovered
      ? {
          status: "committed",
          snapshotId: resolvedSnapshotId,
          snapshotKey: resolvedSnapshotKey,
          version: result.committedVersion,
          recovered: true,
        }
      : {
          status: "committed",
          snapshotId: resolvedSnapshotId,
          snapshotKey: resolvedSnapshotKey,
          version: result.committedVersion,
          recovered: false,
          data: result.data,
        };
  };

  let outcome: BuildSnapshotCommitOutcome<TCommitData> | undefined;
  let commitError: unknown;
  try {
    outcome = await commit(resolvedSnapshotId);
  } catch (error) {
    commitError = error;
  }

  if (commitError === undefined && outcome !== undefined) {
    if (outcome.error === null || outcome.error === undefined) {
      if (outcome.committed === true || outcome.count === 1) {
        return await finalizeCommit({
          committedVersion: version,
          recovered: false,
          data: outcome.data,
        });
      }
      if (outcome.count === 0) {
        await deleteBuildSnapshotBestEffort(
          buildStorage.store,
          resolvedSnapshotKey
        );
        return { status: "conflict" };
      }
      commitError = new Error("Build commit returned indeterminate row count");
    } else {
      commitError = outcome.error;
    }
  }

  if (isDefinitivePostgresRejectionError(commitError)) {
    await deleteBuildSnapshotBestEffort(
      buildStorage.store,
      resolvedSnapshotKey
    );
    throw commitError;
  }

  // Uncertain Postgres outcome (transport drop, timeout, 5xx, missing count):
  // probe the authoritative Build row only for positive commit recovery. Never
  // delete the candidate based on a single dev Build row's version/pointer,
  // because the timed-out write may have committed, been adopted by a
  // production Build row, and then been superseded on the dev row before probe.
  const probed = await probeAuthoritativeBuildPointer({ context, buildId });
  if (probed !== undefined && probed.snapshotId === resolvedSnapshotId) {
    return await finalizeCommit({
      committedVersion: probed.version,
      recovered: true,
    });
  }
  throw commitError;
};

export type BuildPointerIdentity = {
  id: string;
  projectId?: string;
  version?: number;
  deployment?: string | null;
  snapshotId?: string | null;
  snapshotKey?: string | null;
};

export const hasBuildSnapshotPointer = (
  row: Pick<BuildPointerIdentity, "snapshotId" | "snapshotKey">
): boolean =>
  (typeof row.snapshotId === "string" && row.snapshotId.length > 0) ||
  (typeof row.snapshotKey === "string" && row.snapshotKey.length > 0);

/**
 * Resolves the authoritative R2 object key for a Build row:
 * - Prefers `snapshotId` (deriving `{keyPrefix}/{projectId}/{snapshotId}.json`)
 * - Falls back to legacy full-path `snapshotKey` during the transition period
 * - Returns `undefined` when neither pointer is set (legacy SQL-backed Build)
 * - Fails visibly with `BuildSnapshotUnavailableError` when a pointer is set
 *   but object storage is unconfigured or `projectId` / `snapshotId` is invalid
 */
export const resolveBuildSnapshotKey = (
  row: BuildPointerIdentity,
  buildStorage: BuildStorageContext | undefined
): string | undefined => {
  const snapshotId = row.snapshotId;
  if (typeof snapshotId === "string" && snapshotId.length > 0) {
    if (buildStorage === undefined) {
      throw new BuildSnapshotUnavailableError(
        `Build "${row.id}" points to snapshotId "${snapshotId}", but Build object storage is not configured`,
        { buildId: row.id, snapshotId, snapshotKey: snapshotId }
      );
    }
    if (typeof row.projectId !== "string" || row.projectId.length === 0) {
      throw new BuildSnapshotUnavailableError(
        `Build "${row.id}" points to snapshotId "${snapshotId}", but projectId is required to derive its object key`,
        { buildId: row.id, snapshotId, snapshotKey: snapshotId }
      );
    }
    try {
      return createBuildSnapshotKeyFromId({
        prefix: buildStorage.keyPrefix,
        projectId: row.projectId,
        snapshotId,
      });
    } catch (error) {
      throw new BuildSnapshotUnavailableError(
        `Build "${row.id}" has invalid snapshotId "${snapshotId}"`,
        { buildId: row.id, snapshotId, snapshotKey: snapshotId, cause: error }
      );
    }
  }

  const legacySnapshotKey = row.snapshotKey;
  if (typeof legacySnapshotKey === "string" && legacySnapshotKey.length > 0) {
    if (buildStorage === undefined) {
      throw new BuildSnapshotUnavailableError(
        `Build "${row.id}" points to snapshot "${legacySnapshotKey}", but Build object storage is not configured`,
        { buildId: row.id, snapshotKey: legacySnapshotKey }
      );
    }
    return legacySnapshotKey;
  }

  return undefined;
};

export const loadVerifiedBuildSnapshotForRow = async (
  row: BuildPointerIdentity,
  buildStorage: BuildStorageContext | undefined
): Promise<BuildSnapshotDocument | undefined> => {
  const snapshotKey = resolveBuildSnapshotKey(row, buildStorage);
  if (snapshotKey === undefined) {
    return undefined;
  }

  if (buildStorage?.store === undefined) {
    throw new BuildSnapshotUnavailableError(
      `Build "${row.id}" points to snapshot "${snapshotKey}", but Build object storage is not configured`,
      {
        buildId: row.id,
        snapshotKey,
        ...(typeof row.snapshotId === "string" && row.snapshotId.length > 0
          ? { snapshotId: row.snapshotId }
          : {}),
      }
    );
  }

  let raw: string | undefined;
  try {
    raw = await buildStorage.store.get(snapshotKey);
  } catch (error) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" could not be loaded from object storage`,
      { buildId: row.id, snapshotKey, cause: error }
    );
  }

  if (raw === undefined) {
    throw new BuildSnapshotUnavailableError(
      `Build snapshot "${snapshotKey}" is missing from object storage`,
      { buildId: row.id, snapshotKey }
    );
  }

  return parseAndVerifyBuildSnapshot({
    raw,
    snapshotKey,
    expected: {
      buildId: row.id,
      projectId: row.projectId,
      version: row.version,
      // Production builds created by create_production_build_expected may share
      // the immutable dev Build snapshot pointer for the exact version published.
      requireMatchingBuildId: row.deployment === null,
    },
  });
};

export const resolveBuildRowPayload = async <
  Row extends BuildPointerIdentity & Partial<BuildPayloadColumns>,
>(
  row: Row,
  buildStorage: BuildStorageContext | undefined
): Promise<Row> => {
  const snapshot = await loadVerifiedBuildSnapshotForRow(row, buildStorage);
  if (snapshot === undefined) {
    return row;
  }

  const next = { ...row } as Row & Partial<BuildPayloadColumns>;
  for (const column of BUILD_SNAPSHOT_PAYLOAD_COLUMNS) {
    if (Object.hasOwn(row, column)) {
      next[column] = snapshot.payload[column];
    }
  }
  return next;
};

export const loadRawDatabaseBuildRow = async (
  context: AppContext,
  buildId: string
): Promise<BuildRow> => {
  const result = await context.postgrest.client
    .from("Build")
    .select("*")
    .eq("id", buildId);
  if (result.error) {
    throw result.error;
  }
  if (result.data.length !== 1) {
    throw new Error(
      `Results contain ${result.data.length} row(s) requires 1 row`
    );
  }
  return result.data[0];
};

export type MigrateBuildResult =
  | {
      status: "migrated" | "already_migrated" | "would_migrate";
      buildId: string;
      version: number;
      snapshotId: string;
      snapshotKey: string;
    }
  | {
      status: "conflict" | "skipped_cleaned";
      buildId: string;
      version: number;
    };

export const migrateLegacyBuildToSnapshot = async ({
  context,
  buildId,
  dryRun = false,
}: {
  context: AppContext;
  buildId: string;
  dryRun?: boolean;
}): Promise<MigrateBuildResult> => {
  const buildStorage = context.buildStorage;
  if (buildStorage === undefined || buildStorage.writeEnabled === false) {
    throw new Error(
      "Build object storage migration is disabled for this environment"
    );
  }

  const row = await loadRawDatabaseBuildRow(context, buildId);
  if (typeof row.snapshotId === "string" && row.snapshotId.length > 0) {
    await loadVerifiedBuildSnapshotForRow(row, buildStorage);
    return {
      status: "already_migrated",
      buildId: row.id,
      version: row.version,
      snapshotId: row.snapshotId,
      snapshotKey: resolveBuildSnapshotKey(row, buildStorage)!,
    };
  }

  const legacySnapshotKey =
    typeof row.snapshotKey === "string" && row.snapshotKey.length > 0
      ? row.snapshotKey
      : undefined;

  if (legacySnapshotKey === undefined && row.isCleaned === true) {
    return {
      status: "skipped_cleaned",
      buildId: row.id,
      version: row.version,
    };
  }

  let payload: BuildPayloadColumns;
  let sync: BuildSnapshotSyncState | undefined;
  if (legacySnapshotKey !== undefined) {
    // Convert legacy full-key row by reading and verifying the existing object
    // first (preserving payload and sync state), then writing and verifying the
    // new ID-derived object before atomically switching the DB pointer. Never
    // delete the legacy object here so shared production aliases and in-flight
    // readers remain safe until grace-window GC reclaims unreferenced objects.
    const legacySnapshot = await loadVerifiedBuildSnapshotForRow(
      row,
      buildStorage
    );
    if (legacySnapshot === undefined) {
      throw new BuildSnapshotUnavailableError(
        `Legacy Build snapshot "${legacySnapshotKey}" could not be loaded`,
        { buildId: row.id, snapshotKey: legacySnapshotKey }
      );
    }
    payload = legacySnapshot.payload;
    sync = legacySnapshot.sync;
  } else {
    payload = extractBuildPayloadColumns(row);
  }

  if (dryRun) {
    const previewSnapshotId = generateBuildSnapshotId();
    return {
      status: "would_migrate",
      buildId: row.id,
      version: row.version,
      snapshotId: previewSnapshotId,
      snapshotKey: createBuildSnapshotKeyFromId({
        prefix: buildStorage.keyPrefix,
        projectId: row.projectId,
        snapshotId: previewSnapshotId,
      }),
    };
  }

  const result = await commitBuildSnapshotWrite({
    context,
    buildStorage,
    buildId: row.id,
    projectId: row.projectId,
    version: row.version,
    lastTransactionId: row.lastTransactionId,
    payload,
    sync,
    previousSnapshotKey: legacySnapshotKey,
    commit: async (snapshotId) => {
      let query = context.postgrest.client
        .from("Build")
        .update({ snapshotId, snapshotKey: null }, { count: "exact" })
        .match({
          id: row.id,
          projectId: row.projectId,
          version: row.version,
        })
        .is("snapshotId", null);
      query =
        legacySnapshotKey !== undefined
          ? query.eq("snapshotKey", legacySnapshotKey)
          : query.is("snapshotKey", null);
      const update = await query;
      return { error: update.error, count: update.count };
    },
  });

  if (result.status === "conflict") {
    return {
      status: "conflict",
      buildId: row.id,
      version: row.version,
    };
  }

  return {
    status: "migrated",
    buildId: row.id,
    version: result.version,
    snapshotId: result.snapshotId,
    snapshotKey: result.snapshotKey,
  };
};

export type CleanupBuildSqlResult = {
  status:
    | "cleaned"
    | "would_clean"
    | "already_cleaned"
    | "skipped_unmigrated"
    | "conflict";
  buildId: string;
  version: number;
  snapshotId: string | null;
  snapshotKey: string | null;
};

export const cleanupMigratedBuildSqlPayload = async ({
  context,
  buildId,
  dryRun = false,
}: {
  context: AppContext;
  buildId: string;
  dryRun?: boolean;
}): Promise<CleanupBuildSqlResult> => {
  const buildStorage = context.buildStorage;
  if (buildStorage === undefined || buildStorage.writeEnabled === false) {
    throw new Error(
      "Build SQL payload cleanup is disabled for this environment"
    );
  }

  const row = await loadRawDatabaseBuildRow(context, buildId);
  if (!hasBuildSnapshotPointer(row)) {
    return {
      status: "skipped_unmigrated",
      buildId: row.id,
      version: row.version,
      snapshotId: null,
      snapshotKey: null,
    };
  }

  const resolvedSnapshotKey = resolveBuildSnapshotKey(row, buildStorage)!;
  const activeSnapshotId =
    typeof row.snapshotId === "string" && row.snapshotId.length > 0
      ? row.snapshotId
      : null;

  // Always verify the referenced snapshot in object storage before clearing SQL columns.
  await loadVerifiedBuildSnapshotForRow(row, buildStorage);

  if (row.isCleaned === true || isCompactCleanedBuildSqlPayload(row)) {
    return {
      status: "already_cleaned",
      buildId: row.id,
      version: row.version,
      snapshotId: activeSnapshotId,
      snapshotKey: resolvedSnapshotKey,
    };
  }

  if (dryRun) {
    return {
      status: "would_clean",
      buildId: row.id,
      version: row.version,
      snapshotId: activeSnapshotId,
      snapshotKey: resolvedSnapshotKey,
    };
  }

  // Preserve marketplaceProduct in Postgres so the ApprovedMarketplaceProduct
  // SQL view remains accurate without N+1 object-storage reads.
  let updateQuery = context.postgrest.client
    .from("Build")
    .update(COMPACT_CLEANED_NON_MARKETPLACE_SQL_PAYLOAD, { count: "exact" })
    .match({
      id: row.id,
      projectId: row.projectId,
      version: row.version,
    });
  updateQuery =
    activeSnapshotId !== null
      ? updateQuery.eq("snapshotId", activeSnapshotId)
      : updateQuery
          .is("snapshotId", null)
          .eq("snapshotKey", resolvedSnapshotKey);
  const update = await updateQuery;

  if (update.error) {
    throw update.error;
  }

  if (update.count !== 1) {
    return {
      status: "conflict",
      buildId: row.id,
      version: row.version,
      snapshotId: activeSnapshotId,
      snapshotKey: resolvedSnapshotKey,
    };
  }

  return {
    status: "cleaned",
    buildId: row.id,
    version: row.version,
    snapshotId: activeSnapshotId,
    snapshotKey: resolvedSnapshotKey,
  };
};

export type ResumableBackfillBatchResult = {
  mode: "migrate" | "cleanup";
  dryRun: boolean;
  processed: number;
  migrated: number;
  cleaned: number;
  alreadyDone: number;
  conflicts: number;
  errors: Array<{ buildId: string; message: string }>;
  nextCursor: string | null;
  hasMore: boolean;
};

export const runResumableBuildBackfillBatch = async ({
  context,
  mode,
  limit = 25,
  afterId,
  dryRun = false,
}: {
  context: AppContext;
  mode: "migrate" | "cleanup";
  limit?: number;
  afterId?: string;
  dryRun?: boolean;
}): Promise<ResumableBackfillBatchResult> => {
  const buildStorage = context.buildStorage;
  if (buildStorage === undefined || buildStorage.writeEnabled === false) {
    throw new Error("Build backfill is disabled for this environment");
  }

  let query = context.postgrest.client
    .from("Build")
    .select("id")
    .order("id", { ascending: true })
    .limit(limit);

  if (mode === "migrate") {
    // Convert both unmigrated SQL rows and legacy full-key snapshotKey rows
    // (including cleaned rows that still carry a legacy snapshotKey) to
    // opaque snapshotId pointers.
    query = query
      .is("snapshotId", null)
      .or("isCleaned.eq.false,snapshotKey.not.is.null");
  } else {
    query = query
      .eq("isCleaned", false)
      .or("snapshotId.not.is.null,snapshotKey.not.is.null");
  }
  if (afterId !== undefined) {
    query = query.gt("id", afterId);
  }

  const rows = await query;
  if (rows.error) {
    throw rows.error;
  }

  const result: ResumableBackfillBatchResult = {
    mode,
    dryRun,
    processed: 0,
    migrated: 0,
    cleaned: 0,
    alreadyDone: 0,
    conflicts: 0,
    errors: [],
    nextCursor: rows.data.at(-1)?.id ?? null,
    hasMore: rows.data.length === limit,
  };

  for (const { id } of rows.data) {
    result.processed += 1;
    try {
      if (mode === "migrate") {
        const outcome = await migrateLegacyBuildToSnapshot({
          context,
          buildId: id,
          dryRun,
        });
        if (
          outcome.status === "migrated" ||
          outcome.status === "would_migrate"
        ) {
          result.migrated += 1;
        } else if (
          outcome.status === "already_migrated" ||
          outcome.status === "skipped_cleaned"
        ) {
          result.alreadyDone += 1;
        } else {
          result.conflicts += 1;
        }
      } else {
        const outcome = await cleanupMigratedBuildSqlPayload({
          context,
          buildId: id,
          dryRun,
        });
        if (outcome.status === "cleaned" || outcome.status === "would_clean") {
          result.cleaned += 1;
        } else if (
          outcome.status === "already_cleaned" ||
          outcome.status === "skipped_unmigrated"
        ) {
          result.alreadyDone += 1;
        } else {
          result.conflicts += 1;
        }
      }
    } catch (error) {
      result.errors.push({
        buildId: id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return result;
};

export const __testing__ = {
  BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS,
  BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS,
  BUILD_SNAPSHOT_GC_PAGE_SIZE,
  BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS,
  MAX_SNAPSHOT_KEY_BYTES,
  computeBuildPayloadSha256,
  computeBuildSyncSha256,
  createBuildSnapshotDocument,
  createBuildSnapshotKeyFromId,
  createProjectSnapshotsPrefix,
  deleteBuildSnapshotBestEffort,
  generateBuildSnapshotId,
  isCompactCleanedBuildSqlPayload,
  isDefinitivePostgresRejectionError,
  parseAndVerifyBuildSnapshot,
  probeAuthoritativeBuildPointer,
  runOpportunisticBuildSnapshotGc,
  writeAndVerifyBuildSnapshot,
};
