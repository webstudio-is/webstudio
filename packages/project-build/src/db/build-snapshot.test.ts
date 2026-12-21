import { describe, expect, test } from "vitest";
import { createMemoryJsonObjectStore } from "@webstudio-is/asset-uploader/server";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import {
  BuildSnapshotUnavailableError,
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  __testing__,
  cleanupMigratedBuildSqlPayload,
  commitBuildSnapshotWrite,
  migrateLegacyBuildToSnapshot,
  resolveBuildRowPayload,
  resolveBuildSnapshotKey,
  runResumableBuildBackfillBatch,
  type BuildRow,
} from "./build-snapshot";

const {
  BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS,
  BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS,
  BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS,
  createBuildSnapshotDocument,
  createBuildSnapshotKeyFromId,
  createProjectSnapshotsPrefix,
  generateBuildSnapshotId,
  isDefinitivePostgresRejectionError,
  parseAndVerifyBuildSnapshot,
  runOpportunisticBuildSnapshotGc,
  writeAndVerifyBuildSnapshot,
} = __testing__;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const server = createTestServer();

const createLegacyRow = (overrides: Partial<BuildRow> = {}): BuildRow => ({
  id: "build-1",
  projectId: "project-1",
  version: 3,
  lastTransactionId: "tx-3",
  snapshotId: null,
  snapshotKey: null,
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
  deployment: null,
  publishStatus: "PENDING",
  isCleaned: false,
  pages: '{"homePage":{"id":"home"}}',
  breakpoints: '[{"id":"bp1"}]',
  styles: "[]",
  styleSources: "[]",
  styleSourceSelections: "[]",
  props: '[{"id":"p1"}]',
  dataSources: "[]",
  resources: "[]",
  instances: '[{"id":"i1"}]',
  marketplaceProduct: "{}",
  projectSettings: '{"meta":{},"compiler":{}}',
  ...overrides,
});

const createContext = (
  store = createMemoryJsonObjectStore(),
  writeEnabled = true,
  gcEnabled?: boolean,
  keyPrefix = "builds"
): AppContext =>
  ({
    ...testContext,
    buildStorage: {
      store,
      writeEnabled,
      keyPrefix,
      ...(gcEnabled === undefined ? {} : { gcEnabled }),
    },
  }) as unknown as AppContext;

describe("build-snapshot", () => {
  test("missing snapshotId and snapshotKey uses legacy Postgres payload columns", async () => {
    const legacy = createLegacyRow({ snapshotId: null, snapshotKey: null });
    const resolved = await resolveBuildRowPayload(legacy, undefined);
    expect(resolved).toEqual(legacy);
  });

  test("present snapshotId derives builds/{projectId}/{snapshotId}.json and resolves verified payload for both dev and shared production aliases", async () => {
    const store = createMemoryJsonObjectStore();
    const snapshotId = generateBuildSnapshotId();
    const key = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId,
    });
    expect(key).toBe(`builds/project-1/${snapshotId}.json`);
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 3,
      lastTransactionId: "tx-3",
      payload: {
        ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        pages: '{"homePage":{"id":"from-r2"}}',
      },
    });
    await writeAndVerifyBuildSnapshot({ store, key, document: doc });

    const storage = { store, writeEnabled: false, keyPrefix: "builds" };

    // Dev row with stale SQL resolves verified R2 payload
    const staleDevRow = createLegacyRow({
      snapshotId,
      snapshotKey: null,
      pages: '{"homePage":{"id":"stale-sql"}}',
    });
    const resolvedDev = await resolveBuildRowPayload(staleDevRow, storage);
    expect(resolvedDev.pages).toBe('{"homePage":{"id":"from-r2"}}');

    // Production Build row with a DIFFERENT build id shares the exact same snapshotId
    const prodAliasRow = createLegacyRow({
      id: "prod-build-99",
      projectId: "project-1",
      version: 3,
      deployment: '{"destination":"saas","domains":["example.com"]}',
      snapshotId,
      snapshotKey: null,
      pages: "{}",
    });
    const resolvedProd = await resolveBuildRowPayload(prodAliasRow, storage);
    expect(resolvedProd.pages).toBe('{"homePage":{"id":"from-r2"}}');
  });

  test("preserves legacy full-key snapshotKey read compatibility and prioritizes snapshotId when both are present", async () => {
    const store = createMemoryJsonObjectStore();
    const legacyKey = "builds/project-1/build-1/000000000003/a1b2c3d4.json";
    const legacyDoc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 3,
      lastTransactionId: "tx-3",
      payload: {
        ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        pages: '{"homePage":{"id":"from-legacy-key"}}',
      },
    });
    await writeAndVerifyBuildSnapshot({
      store,
      key: legacyKey,
      document: legacyDoc,
    });

    const storage = { store, writeEnabled: false, keyPrefix: "builds" };
    const legacyRow = createLegacyRow({
      snapshotId: null,
      snapshotKey: legacyKey,
      pages: '{"homePage":{"id":"stale-sql"}}',
    });
    const resolvedLegacy = await resolveBuildRowPayload(legacyRow, storage);
    expect(resolvedLegacy.pages).toBe('{"homePage":{"id":"from-legacy-key"}}');

    // When both snapshotId and legacy snapshotKey exist, snapshotId is authoritative
    const modernId = generateBuildSnapshotId();
    const modernKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: modernId,
    });
    await writeAndVerifyBuildSnapshot({
      store,
      key: modernKey,
      document: createBuildSnapshotDocument({
        buildId: "build-1",
        projectId: "project-1",
        version: 3,
        lastTransactionId: "tx-3",
        payload: {
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          pages: '{"homePage":{"id":"from-snapshot-id"}}',
        },
      }),
    });
    const dualRow = createLegacyRow({
      snapshotId: modernId,
      snapshotKey: legacyKey,
    });
    expect(resolveBuildSnapshotKey(dualRow, storage)).toBe(modernKey);
    const resolvedDual = await resolveBuildRowPayload(dualRow, storage);
    expect(resolvedDual.pages).toBe('{"homePage":{"id":"from-snapshot-id"}}');
  });

  test("fails visibly when snapshotId or legacy snapshotKey is missing, invalid, unconfigured, or prefix drifts", async () => {
    const store = createMemoryJsonObjectStore();
    const missingId = generateBuildSnapshotId();
    const rowWithMissingId = createLegacyRow({
      snapshotId: missingId,
      snapshotKey: null,
    });
    const rowWithMissingLegacyKey = createLegacyRow({
      snapshotId: null,
      snapshotKey: "builds/project-1/build-1/000000000003/deadbeef.json",
    });

    await expect(
      resolveBuildRowPayload(rowWithMissingId, {
        store,
        writeEnabled: false,
        keyPrefix: "builds",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    await expect(
      resolveBuildRowPayload(rowWithMissingId, undefined)
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    // Missing projectId cannot derive snapshotId key -> must fail visibly, not fall back to SQL
    await expect(
      resolveBuildRowPayload(
        { id: "build-1", snapshotId: missingId, pages: '{"stale":true}' },
        { store, writeEnabled: false, keyPrefix: "builds" }
      )
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    // Malformed / traversal snapshotId fails visibly
    await expect(
      resolveBuildRowPayload(
        createLegacyRow({ snapshotId: "../escape", snapshotKey: null }),
        { store, writeEnabled: false, keyPrefix: "builds" }
      )
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    await expect(
      resolveBuildRowPayload(rowWithMissingLegacyKey, {
        store,
        writeEnabled: false,
        keyPrefix: "builds",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    await expect(
      resolveBuildRowPayload(rowWithMissingLegacyKey, undefined)
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    // Changing BUILD_S3_KEY_PREFIX after snapshotId writes fails visibly (prefix must remain immutable)
    const customId = generateBuildSnapshotId();
    const customKey = createBuildSnapshotKeyFromId({
      prefix: "staging-builds",
      projectId: "project-1",
      snapshotId: customId,
    });
    await writeAndVerifyBuildSnapshot({
      store,
      key: customKey,
      document: createBuildSnapshotDocument({
        buildId: "build-1",
        projectId: "project-1",
        version: 3,
        lastTransactionId: "tx-3",
        payload: {
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          pages: '{"homePage":{"id":"custom-prefix"}}',
        },
      }),
    });
    const customRow = createLegacyRow({ snapshotId: customId });
    const resolvedCustom = await resolveBuildRowPayload(customRow, {
      store,
      writeEnabled: false,
      keyPrefix: "staging-builds",
    });
    expect(resolvedCustom.pages).toBe('{"homePage":{"id":"custom-prefix"}}');
    await expect(
      resolveBuildRowPayload(customRow, {
        store,
        writeEnabled: false,
        keyPrefix: "different-prefix",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    // Corrupted checksum fails visibly
    const corruptId = generateBuildSnapshotId();
    const corruptKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: corruptId,
    });
    store.objects.set(
      corruptKey,
      JSON.stringify({
        ...createBuildSnapshotDocument({
          buildId: "build-1",
          projectId: "project-1",
          version: 3,
          lastTransactionId: "tx-3",
          payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        }),
        contentSha256: "bad-checksum",
      })
    );
    await expect(
      resolveBuildRowPayload(createLegacyRow({ snapshotId: corruptId }), {
        store,
        writeEnabled: false,
        keyPrefix: "builds",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);
  });

  test("migrates legacy Build to verified snapshotId, cleans up orphan on CAS race, and supports safe SQL cleanup", async () => {
    let row = createLegacyRow();
    let forceCasConflict = true;

    server.use(
      db.get("Build", () => json([row])),
      db.patch("Build", async ({ request }) => {
        if (forceCasConflict) {
          forceCasConflict = false;
          return new Response(null, {
            status: 204,
            headers: { "content-range": "*/0" },
          });
        }
        const patch = (await request.json()) as Partial<BuildRow>;
        row = { ...row, ...patch };
        return new Response(null, {
          status: 204,
          headers: { "content-range": "0-0/1" },
        });
      })
    );

    const store = createMemoryJsonObjectStore();
    const context = createContext(store, true);

    // 1. First migration attempt hits CAS conflict -> orphan R2 object cleaned up
    const conflictResult = await migrateLegacyBuildToSnapshot({
      context,
      buildId: row.id,
    });
    expect(conflictResult.status).toBe("conflict");
    expect(store.objects.size).toBe(0);
    expect(row.snapshotId).toBeNull();
    expect(row.snapshotKey).toBeNull();

    // 2. Retry succeeds -> snapshot confirmed & minimal snapshotId stored, legacy SQL untouched
    const migrated = await migrateLegacyBuildToSnapshot({
      context,
      buildId: row.id,
    });
    expect(migrated.status).toBe("migrated");
    expect(row.snapshotId).toMatch(UUID_PATTERN);
    expect(row.snapshotKey).toBeNull();
    expect(store.objects.size).toBe(1);
    expect(store.objects.has(`builds/project-1/${row.snapshotId}.json`)).toBe(
      true
    );
    expect(row.instances).toBe('[{"id":"i1"}]');

    // 3. Safe SQL cleanup verifies R2 snapshot then compacts SQL payload columns
    const cleaned = await cleanupMigratedBuildSqlPayload({
      context,
      buildId: row.id,
    });
    expect(cleaned).toMatchObject({
      status: "cleaned",
      snapshotId: row.snapshotId,
      snapshotKey: `builds/project-1/${row.snapshotId}.json`,
    });
    expect(row.instances).toBe("[]");
    expect(row.isCleaned).toBe(false);

    // 4. Reader still resolves full payload from verified R2 snapshot
    const resolved = await resolveBuildRowPayload(row, context.buildStorage);
    expect(resolved.instances).toBe('[{"id":"i1"}]');
  });

  test("converts legacy full-key snapshotKey row to opaque snapshotId preserving payload+sync without breaking shared production alias", async () => {
    const store = createMemoryJsonObjectStore();
    const legacyKey = "builds/project-1/build-1/000000000003/a1b2c3d4.json";
    const legacySync = {
      clientGroupUsers: { "cg-1": "user:1" },
      lastMutationIDs: { "client-1": 4 },
      clientLastVersions: { "client-1": 3 },
      conflicts: {
        "client-2:1": {
          code: "version_mismatched" as const,
          transactionId: "tx-stale",
          message: "stale",
          version: 3,
        },
      },
      payloadVersion: 3,
    };
    const legacyPayload = {
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      pages: '{"homePage":{"id":"legacy-r2-page"}}',
      instances: '[{"id":"legacy-r2-inst"}]',
    };
    await writeAndVerifyBuildSnapshot({
      store,
      key: legacyKey,
      document: createBuildSnapshotDocument({
        buildId: "build-1",
        projectId: "project-1",
        version: 3,
        lastTransactionId: "tx-3",
        payload: legacyPayload,
        sync: legacySync,
      }),
    });

    let devRow = createLegacyRow({
      snapshotId: null,
      snapshotKey: legacyKey,
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });
    const prodAliasRow = createLegacyRow({
      id: "prod-build-shared",
      deployment: '{"destination":"saas","domains":["example.com"]}',
      snapshotId: null,
      snapshotKey: legacyKey,
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });

    let forceConflict = true;
    server.use(
      db.get("Build", ({ request }) => {
        const id = new URL(request.url).searchParams
          .get("id")
          ?.replace(/^eq\./, "");
        return json([id === prodAliasRow.id ? prodAliasRow : devRow]);
      }),
      db.patch("Build", async ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("snapshotId")).toBe("is.null");
        expect(url.searchParams.get("snapshotKey")).toBe(`eq.${legacyKey}`);
        if (forceConflict) {
          forceConflict = false;
          return new Response(null, {
            status: 204,
            headers: { "content-range": "*/0" },
          });
        }
        const patch = (await request.json()) as Partial<BuildRow>;
        devRow = { ...devRow, ...patch };
        return new Response(null, {
          status: 204,
          headers: { "content-range": "0-0/1" },
        });
      })
    );

    const context = createContext(store, true);

    // 1. Dry-run verifies legacy object without mutating DB or R2
    const dryRun = await migrateLegacyBuildToSnapshot({
      context,
      buildId: devRow.id,
      dryRun: true,
    });
    expect(dryRun.status).toBe("would_migrate");
    expect(devRow.snapshotId).toBeNull();
    expect(devRow.snapshotKey).toBe(legacyKey);
    expect(store.objects.size).toBe(1);

    // 2. CAS conflict deletes ONLY the new candidate; legacy object and pointer stay intact
    const conflict = await migrateLegacyBuildToSnapshot({
      context,
      buildId: devRow.id,
    });
    expect(conflict.status).toBe("conflict");
    expect(devRow.snapshotId).toBeNull();
    expect(devRow.snapshotKey).toBe(legacyKey);
    expect(store.objects.size).toBe(1);
    expect(store.objects.has(legacyKey)).toBe(true);

    // 3. Successful conversion writes new ID-derived object, switches pointer atomically,
    //    preserves payload + sync, and keeps legacy object alive for shared production alias
    const converted = await migrateLegacyBuildToSnapshot({
      context,
      buildId: devRow.id,
    });
    expect(converted.status).toBe("migrated");
    if (converted.status !== "migrated") {
      throw new Error("Expected migrated status");
    }
    expect(converted.snapshotId).toMatch(UUID_PATTERN);
    expect(converted.snapshotKey).toBe(
      `builds/project-1/${converted.snapshotId}.json`
    );
    expect(devRow.snapshotId).toBe(converted.snapshotId);
    expect(devRow.snapshotKey).toBeNull();
    expect(store.objects.has(converted.snapshotKey)).toBe(true);
    expect(store.objects.has(legacyKey)).toBe(true);

    // New object preserves full payload AND sync metadata
    const parsedNew = parseAndVerifyBuildSnapshot({
      raw: store.objects.get(converted.snapshotKey)!,
      snapshotKey: converted.snapshotKey,
      expected: { buildId: "build-1", projectId: "project-1", version: 3 },
    });
    expect(parsedNew.payload).toEqual(legacyPayload);
    expect(parsedNew.sync).toEqual(legacySync);

    // Shared production Build still pointing at legacyKey remains fully readable
    const resolvedProd = await resolveBuildRowPayload(
      prodAliasRow,
      context.buildStorage
    );
    expect(resolvedProd.pages).toBe(legacyPayload.pages);
    expect(resolvedProd.instances).toBe(legacyPayload.instances);

    // 4. Subsequent migration call sees snapshotId and returns already_migrated
    const again = await migrateLegacyBuildToSnapshot({
      context,
      buildId: devRow.id,
    });
    expect(again).toEqual({
      status: "already_migrated",
      buildId: devRow.id,
      version: 3,
      snapshotId: converted.snapshotId,
      snapshotKey: converted.snapshotKey,
    });
  });

  test("resumable backfill batch converts both SQL-only and legacy full-key rows to snapshotId and reports cursor", async () => {
    const store = createMemoryJsonObjectStore();
    const legacyKey = "builds/project-1/build-b/000000000002/bbbbbbbb.json";
    const legacyCleanedKey =
      "builds/project-1/build-c/000000000001/cccccccc.json";
    await writeAndVerifyBuildSnapshot({
      store,
      key: legacyKey,
      document: createBuildSnapshotDocument({
        buildId: "build-b",
        projectId: "project-1",
        version: 2,
        lastTransactionId: "tx-2",
        payload: {
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          instances: '[{"id":"legacy-b"}]',
        },
      }),
    });
    await writeAndVerifyBuildSnapshot({
      store,
      key: legacyCleanedKey,
      document: createBuildSnapshotDocument({
        buildId: "build-c",
        projectId: "project-1",
        version: 1,
        lastTransactionId: "tx-1",
        payload: {
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          instances: '[{"id":"legacy-c"}]',
        },
      }),
    });

    const rows = new Map<string, BuildRow>([
      ["build-a", createLegacyRow({ id: "build-a", version: 1 })],
      [
        "build-b",
        createLegacyRow({
          id: "build-b",
          version: 2,
          lastTransactionId: "tx-2",
          snapshotId: null,
          snapshotKey: legacyKey,
        }),
      ],
      [
        "build-c",
        createLegacyRow({
          id: "build-c",
          version: 1,
          lastTransactionId: "tx-1",
          isCleaned: true,
          snapshotId: null,
          snapshotKey: legacyCleanedKey,
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        }),
      ],
    ]);

    server.use(
      db.get("Build", ({ request }) => {
        const url = new URL(request.url);
        const idEq = url.searchParams.get("id");
        if (idEq?.startsWith("eq.")) {
          const id = idEq.slice(3);
          const found = rows.get(id);
          return json(found ? [found] : []);
        }
        const isCleanedFilter = url.searchParams.get("isCleaned");
        const snapshotIdFilter = url.searchParams.get("snapshotId");
        const matched = [...rows.values()].filter((item) => {
          if (snapshotIdFilter === "is.null" && item.snapshotId !== null) {
            return false;
          }
          if (isCleanedFilter === "eq.false" && item.isCleaned !== false) {
            return false;
          }
          return true;
        });
        return json(matched.map((item) => ({ id: item.id })));
      }),
      db.patch("Build", async ({ request }) => {
        const url = new URL(request.url);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "") ?? "";
        const existing = rows.get(id);
        if (!existing) {
          return new Response(null, {
            status: 204,
            headers: { "content-range": "*/0" },
          });
        }
        const patch = (await request.json()) as Partial<BuildRow>;
        rows.set(id, { ...existing, ...patch });
        return new Response(null, {
          status: 204,
          headers: { "content-range": "0-0/1" },
        });
      })
    );

    const context = createContext(store, true);

    const migratedBatch = await runResumableBuildBackfillBatch({
      context,
      mode: "migrate",
      limit: 10,
    });
    expect(migratedBatch).toEqual({
      mode: "migrate",
      dryRun: false,
      processed: 3,
      migrated: 3,
      cleaned: 0,
      alreadyDone: 0,
      conflicts: 0,
      errors: [],
      nextCursor: "build-c",
      hasMore: false,
    });
    for (const row of rows.values()) {
      expect(row.snapshotId).toMatch(UUID_PATTERN);
      expect(row.snapshotKey).toBeNull();
    }

    const dryRunCleanup = await runResumableBuildBackfillBatch({
      context,
      mode: "cleanup",
      limit: 10,
      dryRun: true,
    });
    expect(dryRunCleanup.dryRun).toBe(true);
    expect(dryRunCleanup.cleaned).toBe(2);
    expect(rows.get("build-a")?.instances).toBe('[{"id":"i1"}]');

    const cleanedBatch = await runResumableBuildBackfillBatch({
      context,
      mode: "cleanup",
      limit: 10,
    });
    expect(cleanedBatch.cleaned).toBe(2);
    expect(rows.get("build-a")?.instances).toBe("[]");
    expect(rows.get("build-b")?.instances).toBe("[]");
  });

  test("rejects malformed or tampered snapshot sync maps visibly instead of normalizing to empty maps", async () => {
    const store = createMemoryJsonObjectStore();
    const validDoc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 3,
      lastTransactionId: "tx-3",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      sync: {
        clientGroupUsers: { "cg-1": "user:1" },
        lastMutationIDs: { "client-1": 2 },
        clientLastVersions: { "client-1": 3 },
        conflicts: {},
      },
    });

    const invalidCases: Array<[string, Record<string, unknown>]> = [
      ["missing-sync", { ...validDoc, sync: undefined }],
      [
        "bad-lastMutationIDs",
        {
          ...validDoc,
          sync: { ...validDoc.sync, lastMutationIDs: { "client-1": -1 } },
        },
      ],
      [
        "bad-clientGroupUsers",
        {
          ...validDoc,
          sync: { ...validDoc.sync, clientGroupUsers: { "cg-1": 123 } },
        },
      ],
      [
        "bad-conflicts",
        {
          ...validDoc,
          sync: {
            ...validDoc.sync,
            conflicts: { "client-1:1": { code: "unknown" } },
          },
        },
      ],
      [
        "tampered-sync-checksum",
        {
          ...validDoc,
          sync: { ...validDoc.sync, lastMutationIDs: { "client-1": 99 } },
        },
      ],
    ];

    for (const [label, brokenDoc] of invalidCases) {
      const key = `builds/build-1/v3/${label}.json`;
      store.objects.set(key, JSON.stringify(brokenDoc));
      await expect(
        resolveBuildRowPayload(createLegacyRow({ snapshotKey: key }), {
          store,
          writeEnabled: false,
          keyPrefix: "builds",
        })
      ).rejects.toThrow(BuildSnapshotUnavailableError);
    }

    // Prototype pollution key via raw JSON
    const protoKey = "builds/build-1/v3/proto-key.json";
    store.objects.set(
      protoKey,
      JSON.stringify(validDoc).replace(
        '"cg-1":"user:1"',
        '"__proto__":"user:1"'
      )
    );
    await expect(
      resolveBuildRowPayload(createLegacyRow({ snapshotKey: protoKey }), {
        store,
        writeEnabled: false,
        keyPrefix: "builds",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);
  });

  test("concurrent migration CAS loser deletes only its own nonce key and leaves winner snapshot intact", async () => {
    let row = createLegacyRow();
    let patchCalls = 0;

    server.use(
      db.get("Build", () => json([row])),
      db.patch("Build", async ({ request }) => {
        const callNumber = ++patchCalls;
        const patch = (await request.json()) as Partial<BuildRow>;
        if (callNumber === 1) {
          row = { ...row, ...patch };
          return new Response(null, {
            status: 204,
            headers: { "content-range": "0-0/1" },
          });
        }
        return new Response(null, {
          status: 204,
          headers: { "content-range": "*/0" },
        });
      })
    );

    const store = createMemoryJsonObjectStore();
    const context = createContext(store, true);

    const [first, second] = await Promise.all([
      migrateLegacyBuildToSnapshot({ context, buildId: row.id }),
      migrateLegacyBuildToSnapshot({ context, buildId: row.id }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual(["conflict", "migrated"]);
    expect(row.snapshotId).toMatch(UUID_PATTERN);
    expect(row.snapshotKey).toBeNull();
    expect(store.objects.size).toBe(1);
    expect(store.objects.has(`builds/project-1/${row.snapshotId}.json`)).toBe(
      true
    );

    const resolved = await resolveBuildRowPayload(row, context.buildStorage);
    expect(resolved.instances).toBe('[{"id":"i1"}]');
  });

  test("cleanupMigratedBuildSqlPayload preserves marketplaceProduct for ApprovedMarketplaceProduct SQL view", async () => {
    const store = createMemoryJsonObjectStore();
    const marketplaceJson = JSON.stringify({
      name: "Starter Template",
      category: "Portfolio",
      thumbnailAssetId: "asset-thumb",
    });
    let row = createLegacyRow({
      marketplaceProduct: marketplaceJson,
    });
    const context = createContext(store, true);

    server.use(
      db.get("Build", () => json([row])),
      db.patch("Build", async ({ request }) => {
        const patch = (await request.json()) as Partial<BuildRow>;
        row = { ...row, ...patch };
        return new Response(null, {
          status: 204,
          headers: { "content-range": "0-0/1" },
        });
      })
    );

    const migrated = await migrateLegacyBuildToSnapshot({
      context,
      buildId: row.id,
    });
    expect(migrated.status).toBe("migrated");

    const cleaned = await cleanupMigratedBuildSqlPayload({
      context,
      buildId: row.id,
    });
    expect(cleaned.status).toBe("cleaned");
    expect(row.pages).toBe("{}");
    expect(row.instances).toBe("[]");
    expect(row.marketplaceProduct).toBe(marketplaceJson);
    expect(row.isCleaned).toBe(false);

    // Second cleanup call detects already_cleaned even though marketplaceProduct is preserved
    const cleanedAgain = await cleanupMigratedBuildSqlPayload({
      context,
      buildId: row.id,
    });
    expect(cleanedAgain.status).toBe("already_cleaned");
  });
});

describe("commitBuildSnapshotWrite — commit-uncertainty and outcome classification", () => {
  test("classifies definitive PostgreSQL SQLSTATE rollbacks separately from uncertain transport errors", () => {
    expect(isDefinitivePostgresRejectionError({ code: "23505" })).toBe(true);
    expect(isDefinitivePostgresRejectionError({ code: "22P02" })).toBe(true);
    expect(isDefinitivePostgresRejectionError({ code: "42501" })).toBe(true);
    expect(isDefinitivePostgresRejectionError({ code: "P0001" })).toBe(true);
    // Connection loss, server shutdown, PostgREST errors, and plain network errors are uncertain
    expect(isDefinitivePostgresRejectionError({ code: "08006" })).toBe(false);
    expect(isDefinitivePostgresRejectionError({ code: "57P01" })).toBe(false);
    expect(isDefinitivePostgresRejectionError({ code: "PGRST116" })).toBe(
      false
    );
    expect(isDefinitivePostgresRejectionError(new Error("fetch failed"))).toBe(
      false
    );
  });

  test("never deletes committed R2 object on uncertain PostgREST error after Postgres actually committed, and recovers via probe", async () => {
    const store = createMemoryJsonObjectStore();
    const snapshotId = "00000000-0000-4000-8000-000000000001";
    const key = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId,
    });
    let row = createLegacyRow({
      version: 3,
      snapshotId: null,
      snapshotKey: null,
    });
    let deleteCount = 0;
    const trackedStore = {
      ...store,
      delete: async (k: string) => {
        deleteCount += 1;
        await store.delete(k);
      },
    };
    const context = createContext(
      trackedStore as ReturnType<typeof createMemoryJsonObjectStore>,
      true
    );

    server.use(db.get("Build", () => json([row])));

    const committed = await commitBuildSnapshotWrite({
      context,
      buildStorage: context.buildStorage!,
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      snapshotId,
      commit: async (candidateSnapshotId) => {
        // Simulate Postgres actually committing before HTTP response drops with 502/network error
        row = {
          ...row,
          version: 4,
          lastTransactionId: "tx-4",
          snapshotId: candidateSnapshotId,
          snapshotKey: null,
        };
        throw new Error("502 Bad Gateway after Postgres commit");
      },
    });

    expect(committed).toEqual({
      status: "committed",
      snapshotId,
      snapshotKey: key,
      version: 4,
      recovered: true,
    });
    expect(deleteCount).toBe(0);
    expect(store.objects.has(key)).toBe(true);
  });

  test("leaves candidate in R2 when uncertain error occurs and probe still sees expectedVersion (slow UPDATE may still be in-flight)", async () => {
    const store = createMemoryJsonObjectStore();
    const snapshotId = "00000000-0000-4000-8000-000000000002";
    const key = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId,
    });
    const row = createLegacyRow({
      version: 3,
      snapshotId: null,
      snapshotKey: null,
    });
    const context = createContext(store, true);

    server.use(db.get("Build", () => json([row])));

    await expect(
      commitBuildSnapshotWrite({
        context,
        buildStorage: context.buildStorage!,
        buildId: "build-1",
        projectId: "project-1",
        version: 4,
        lastTransactionId: "tx-4",
        payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        snapshotId,
        commit: async () => ({
          error: { message: "upstream timeout" },
          count: null,
        }),
      })
    ).rejects.toEqual({ message: "upstream timeout" });

    // Candidate must NOT be deleted because slow Postgres UPDATE could still commit it
    expect(store.objects.has(key)).toBe(true);
  });

  test("never deletes candidate on uncertain error even when dev Build advanced to a later version (a production Build may still reference it)", async () => {
    const store = createMemoryJsonObjectStore();
    const candidateId = "00000000-0000-4000-8000-000000000003";
    const candidateKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: candidateId,
    });
    const laterDevId = "00000000-0000-4000-8000-000000000004";
    const laterDevKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: laterDevId,
    });
    store.objects.set(laterDevKey, '{"later":true}');
    const payload = {
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      pages: '{"homePage":{"id":"published-v4"}}',
    };
    let devRow = createLegacyRow({
      version: 3,
      snapshotId: null,
      snapshotKey: null,
    });
    let prodRow: BuildRow | undefined;
    let deleteCount = 0;
    const trackedStore = {
      ...store,
      delete: async (k: string) => {
        deleteCount += 1;
        await store.delete(k);
      },
    };
    const context = createContext(
      trackedStore as ReturnType<typeof createMemoryJsonObjectStore>,
      true
    );

    server.use(db.get("Build", () => json([devRow])));

    await expect(
      commitBuildSnapshotWrite({
        context,
        buildStorage: context.buildStorage!,
        buildId: "build-1",
        projectId: "project-1",
        version: 4,
        lastTransactionId: "tx-4",
        payload,
        snapshotId: candidateId,
        commit: async (committedSnapshotId) => {
          // 1. Timed-out write commits v4 with candidateId on dev row.
          // 2. Publish copies candidateId onto a production Build row.
          prodRow = createLegacyRow({
            id: "build-prod-1",
            version: 4,
            lastTransactionId: "tx-4",
            snapshotId: committedSnapshotId,
            snapshotKey: null,
            deployment: '{"destination":"saas","domains":["example.com"]}',
            ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          });
          // 3. A later dev edit advances dev row to v5 before the uncertain writer probes.
          devRow = createLegacyRow({
            version: 5,
            lastTransactionId: "tx-5",
            snapshotId: laterDevId,
            snapshotKey: null,
          });
          throw new Error("socket hang up after Postgres commit");
        },
      })
    ).rejects.toThrow("socket hang up after Postgres commit");

    expect(deleteCount).toBe(0);
    expect(store.objects.has(candidateKey)).toBe(true);
    expect(store.objects.has(laterDevKey)).toBe(true);
    // Production Build row referencing candidateId remains fully readable and verified
    expect(prodRow).toBeDefined();
    const resolvedProd = await resolveBuildRowPayload(
      prodRow!,
      context.buildStorage
    );
    expect(resolvedProd.pages).toBe('{"homePage":{"id":"published-v4"}}');
  });

  test("deletes candidate immediately on definitive CAS loss (count === 0) and definitive PostgreSQL SQLSTATE rejection", async () => {
    const store = createMemoryJsonObjectStore();
    const context = createContext(store, true);

    const casId = "00000000-0000-4000-8000-000000000005";
    const casKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: casId,
    });
    const casResult = await commitBuildSnapshotWrite({
      context,
      buildStorage: context.buildStorage!,
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      snapshotId: casId,
      commit: async () => ({ error: null, count: 0 }),
    });
    expect(casResult).toEqual({ status: "conflict" });
    expect(store.objects.has(casKey)).toBe(false);

    const rejectId = "00000000-0000-4000-8000-000000000006";
    const rejectKey = createBuildSnapshotKeyFromId({
      prefix: "builds",
      projectId: "project-1",
      snapshotId: rejectId,
    });
    await expect(
      commitBuildSnapshotWrite({
        context,
        buildStorage: context.buildStorage!,
        buildId: "build-1",
        projectId: "project-1",
        version: 4,
        lastTransactionId: "tx-4",
        payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        snapshotId: rejectId,
        commit: async () => ({
          error: { code: "23505", message: "duplicate key value" },
          count: null,
        }),
      })
    ).rejects.toMatchObject({ code: "23505" });
    expect(store.objects.has(rejectKey)).toBe(false);
  });
});

describe("canonical project-scoped snapshotId keys", () => {
  test("derives builds/{projectId}/{snapshotId}.json using collision-resistant UUIDs", () => {
    const id1 = generateBuildSnapshotId();
    const id2 = generateBuildSnapshotId();
    expect(id1).toMatch(UUID_PATTERN);
    expect(id2).toMatch(UUID_PATTERN);
    expect(id1).not.toBe(id2);

    expect(
      createBuildSnapshotKeyFromId({
        projectId: "project-1",
        snapshotId: id1,
      })
    ).toBe(`builds/project-1/${id1}.json`);

    expect(
      createBuildSnapshotKeyFromId({
        prefix: "staging-builds",
        projectId: "project-1",
        snapshotId: id1,
      })
    ).toBe(`staging-builds/project-1/${id1}.json`);

    expect(createProjectSnapshotsPrefix({ projectId: "project-1" })).toBe(
      "builds/project-1/"
    );
  });

  test("strictly validates key segments and 1024-byte max length", () => {
    const validId = generateBuildSnapshotId();
    expect(() =>
      createBuildSnapshotKeyFromId({
        projectId: "../escape",
        snapshotId: validId,
      })
    ).toThrow(/projectId/);

    expect(() =>
      createBuildSnapshotKeyFromId({
        projectId: "project-1",
        snapshotId: "nested/id",
      })
    ).toThrow(/snapshotId/);

    expect(() =>
      createBuildSnapshotKeyFromId({
        prefix: "builds/../other",
        projectId: "project-1",
        snapshotId: validId,
      })
    ).toThrow(/prefix/);

    const hugePrefix = Array.from(
      { length: 10 },
      (_, idx) => `seg${idx}_${"a".repeat(100)}`
    ).join("/");
    expect(() =>
      createBuildSnapshotKeyFromId({
        prefix: hugePrefix,
        projectId: "project-1",
        snapshotId: validId,
      })
    ).toThrow(/1024 UTF-8 bytes/);
  });
});

describe("runOpportunisticBuildSnapshotGc — bounded project-scoped no-scheduler GC", () => {
  type SimulatedProjectGcRow = {
    id: string;
    lastBuildSnapshotGcAt: string | null;
    buildSnapshotGcCursor: string | null;
  };

  const createGcGateHandlers = ({
    projects,
    getLiveBuilds,
  }: {
    projects: Map<string, SimulatedProjectGcRow>;
    getLiveBuilds: (projectId: string) => Array<{
      id: string;
      snapshotId?: string | null;
      snapshotKey?: string | null;
    }>;
  }) => {
    const claimRpcHandler = db.post(
      "rpc/claim_build_snapshot_gc_sweep",
      async ({ request }) => {
        const body = (await request.json()) as {
          p_project_id: string;
          p_now?: string;
          p_resume_interval_seconds?: number;
          p_full_pass_cooldown_seconds?: number;
        };
        const row = projects.get(body.p_project_id);
        if (!row) {
          return json([{ claimed: false, cursor: null, claimed_at: null }]);
        }
        const nowMs = Date.parse(body.p_now ?? new Date().toISOString());
        const resumeMs =
          (body.p_resume_interval_seconds ??
            BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS) * 1000;
        const cooldownMs =
          (body.p_full_pass_cooldown_seconds ??
            BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS) * 1000;
        const lastMs =
          row.lastBuildSnapshotGcAt !== null
            ? Date.parse(row.lastBuildSnapshotGcAt)
            : null;
        const eligible =
          lastMs === null ||
          (row.buildSnapshotGcCursor !== null && lastMs <= nowMs - resumeMs) ||
          (row.buildSnapshotGcCursor === null && lastMs <= nowMs - cooldownMs);
        if (!eligible) {
          return json([{ claimed: false, cursor: null, claimed_at: null }]);
        }
        const claimedAt = new Date(nowMs).toISOString();
        row.lastBuildSnapshotGcAt = claimedAt;
        return json([
          {
            claimed: true,
            cursor: row.buildSnapshotGcCursor,
            claimed_at: claimedAt,
          },
        ]);
      }
    );

    const projectPatchHandler = db.patch("Project", async ({ request }) => {
      const url = new URL(request.url);
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const expectedClaimedAt = url.searchParams
        .get("lastBuildSnapshotGcAt")
        ?.replace(/^eq\./, "");
      const patch = (await request.json()) as {
        buildSnapshotGcCursor?: string | null;
      };
      const row = id ? projects.get(id) : undefined;
      if (row && row.lastBuildSnapshotGcAt === expectedClaimedAt) {
        row.buildSnapshotGcCursor = patch.buildSnapshotGcCursor ?? null;
      }
      return new Response(null, { status: 204 });
    });

    const buildGetHandler = db.get("Build", ({ request }) => {
      const url = new URL(request.url);
      const projectId =
        url.searchParams.get("projectId")?.replace(/^eq\./, "") ?? "";
      const afterId = url.searchParams.get("id")?.replace(/^gt\./, "");
      const rows = getLiveBuilds(projectId)
        .filter((row) => row.snapshotId != null || row.snapshotKey != null)
        .filter((row) => afterId === undefined || row.id > afterId)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return json(rows);
    });

    return [claimRpcHandler, projectPatchHandler, buildGetHandler];
  };

  test("enforces atomic single-winner hourly claim across concurrent writers", async () => {
    const store = createMemoryJsonObjectStore();
    const baseTime = new Date("2026-12-20T12:00:00.000Z");
    const oldTime = new Date(
      baseTime.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS - 60_000
    );
    const orphanKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-000000000011",
    });
    await store.putIfAbsent(orphanKey, "{}");
    store.lastModified.set(orphanKey, oldTime);

    let listCalls = 0;
    const trackedStore = {
      ...store,
      list: async (options: Parameters<NonNullable<typeof store.list>>[0]) => {
        listCalls += 1;
        return await store.list!(options);
      },
    };
    const context = createContext(
      trackedStore as ReturnType<typeof createMemoryJsonObjectStore>,
      true,
      true
    );
    const projects = new Map<string, SimulatedProjectGcRow>([
      [
        "project-1",
        {
          id: "project-1",
          lastBuildSnapshotGcAt: null,
          buildSnapshotGcCursor: null,
        },
      ],
    ]);

    server.use(
      ...createGcGateHandlers({
        projects,
        getLiveBuilds: () => [],
      })
    );

    const [first, second] = await Promise.all([
      runOpportunisticBuildSnapshotGc({
        context,
        buildStorage: context.buildStorage!,
        projectId: "project-1",
        now: baseTime,
      }),
      runOpportunisticBuildSnapshotGc({
        context,
        buildStorage: context.buildStorage!,
        projectId: "project-1",
        now: baseTime,
      }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual(["not_claimed", "swept"]);
    expect(listCalls).toBe(1);
    expect(store.objects.has(orphanKey)).toBe(false);
  });

  test("paginates across hourly claims using start-after cursor, clears cursor on wrap, and enforces 24h full-pass cooldown", async () => {
    const store = createMemoryJsonObjectStore();
    const t0 = new Date("2026-12-20T00:00:00.000Z");
    const oldTime = new Date(
      t0.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS - 3_600_000
    );

    const keys = [1, 2, 3, 4, 5].map((index) =>
      createBuildSnapshotKeyFromId({
        projectId: "project-1",
        snapshotId: `00000000-0000-4000-8000-00000000000${index}`,
      })
    );
    const otherProjectKey = createBuildSnapshotKeyFromId({
      projectId: "project-2",
      snapshotId: "00000000-0000-4000-8000-000000000099",
    });

    for (const key of [...keys, otherProjectKey]) {
      await store.putIfAbsent(key, "{}");
      store.lastModified.set(key, oldTime);
    }

    const projects = new Map<string, SimulatedProjectGcRow>([
      [
        "project-1",
        {
          id: "project-1",
          lastBuildSnapshotGcAt: null,
          buildSnapshotGcCursor: null,
        },
      ],
    ]);
    const context = createContext(store, true, true);
    server.use(
      ...createGcGateHandlers({
        projects,
        getLiveBuilds: () => [],
      })
    );

    // Page 1 at t0: deletes keys[0..1], persists cursor = keys[1]
    const page1 = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: t0,
      maxKeys: 2,
    });
    expect(page1).toMatchObject({
      status: "swept",
      scanned: 2,
      deleted: 2,
      nextCursor: keys[1],
      wrapped: false,
    });
    expect(projects.get("project-1")?.buildSnapshotGcCursor).toBe(keys[1]);

    // 30 minutes later: blocked by 1-hour resume gate
    const tooSoon = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: new Date(t0.getTime() + 30 * 60 * 1000),
      maxKeys: 2,
    });
    expect(tooSoon.status).toBe("not_claimed");

    // Page 2 at t0 + 1h: resumes after keys[1], deletes keys[2..3], persists cursor = keys[3]
    const t1h = new Date(t0.getTime() + 60 * 60 * 1000);
    const page2 = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: t1h,
      maxKeys: 2,
    });
    expect(page2).toMatchObject({
      status: "swept",
      scanned: 2,
      deleted: 2,
      nextCursor: keys[3],
      wrapped: false,
    });
    expect(projects.get("project-1")?.buildSnapshotGcCursor).toBe(keys[3]);

    // Page 3 at t0 + 2h: resumes after keys[3], deletes keys[4], wraps and clears cursor to NULL
    const t2h = new Date(t0.getTime() + 2 * 60 * 60 * 1000);
    const page3 = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: t2h,
      maxKeys: 2,
    });
    expect(page3).toMatchObject({
      status: "swept",
      scanned: 1,
      deleted: 1,
      nextCursor: null,
      wrapped: true,
    });
    expect(projects.get("project-1")?.buildSnapshotGcCursor).toBeNull();

    // Add a newly aged orphan after wrap to verify 24h full-pass cooldown vs 1h resume
    const laterOrphan = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-000000000006",
    });
    await store.putIfAbsent(laterOrphan, "{}");
    store.lastModified.set(laterOrphan, oldTime);

    // 1 hour after wrap: MUST NOT claim (24h post-wrap cooldown applies!)
    const duringCooldown = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: new Date(t2h.getTime() + 60 * 60 * 1000),
      maxKeys: 2,
    });
    expect(duringCooldown.status).toBe("not_claimed");
    expect(store.objects.has(laterOrphan)).toBe(true);

    // 24 hours after wrap: cooldown elapsed, starts a fresh full pass and deletes laterOrphan
    const afterCooldown = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now: new Date(t2h.getTime() + 24 * 60 * 60 * 1000),
      maxKeys: 2,
    });
    expect(afterCooldown).toMatchObject({
      status: "swept",
      scanned: 1,
      deleted: 1,
      nextCursor: null,
      wrapped: true,
    });
    expect(store.objects.has(laterOrphan)).toBe(false);
    // Sibling project's objects are strictly isolated
    expect(store.objects.has(otherProjectKey)).toBe(true);
  });

  test("preserves live snapshotId dev+prod references AND legacy snapshotKey references while enforcing 24-hour LastModified grace period", async () => {
    const store = createMemoryJsonObjectStore();
    const now = new Date("2026-12-20T12:00:00.000Z");
    const hoursAgo = (hours: number) =>
      new Date(now.getTime() - hours * 60 * 60 * 1000);

    const liveDevId = "00000000-0000-4000-8000-aaaaaaaaaaaa";
    const liveDevKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: liveDevId,
    });
    // Production build row shares an opaque snapshotId copied from an earlier dev edit
    const liveProdSharedId = "00000000-0000-4000-8000-bbbbbbbbbbbb";
    const liveProdSharedKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: liveProdSharedId,
    });
    // Historical production build row still using legacy full-key snapshotKey
    const liveLegacyProdKey =
      "builds/project-1/dev-build/000000000002/12345678.json";
    const youngOrphanKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-cccccccccccc",
    });
    const exact24hOrphanKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-dddddddddddd",
    });
    const oldLegacyOrphanKey =
      "builds/project-1/dev-build/000000000001/eeeeeeee.json";

    for (const [key, mtime] of [
      [liveDevKey, hoursAgo(72)],
      [liveProdSharedKey, hoursAgo(96)],
      [liveLegacyProdKey, hoursAgo(120)],
      [
        youngOrphanKey,
        new Date(now.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS + 60_000),
      ],
      [exact24hOrphanKey, hoursAgo(24)],
      [oldLegacyOrphanKey, hoursAgo(72)],
    ] as const) {
      await store.putIfAbsent(key, "{}");
      store.lastModified.set(key, mtime);
    }

    const projects = new Map<string, SimulatedProjectGcRow>([
      [
        "project-1",
        {
          id: "project-1",
          lastBuildSnapshotGcAt: null,
          buildSnapshotGcCursor: null,
        },
      ],
    ]);
    const context = createContext(store, true, true);
    server.use(
      ...createGcGateHandlers({
        projects,
        getLiveBuilds: () => [
          { id: "dev-build", snapshotId: liveDevId, snapshotKey: null },
          {
            id: "prod-build-1",
            snapshotId: liveProdSharedId,
            snapshotKey: null,
          },
          {
            id: "prod-build-legacy",
            snapshotId: null,
            snapshotKey: liveLegacyProdKey,
          },
        ],
      })
    );

    const result = await runOpportunisticBuildSnapshotGc({
      context,
      buildStorage: context.buildStorage!,
      projectId: "project-1",
      now,
    });

    expect(result).toMatchObject({
      status: "swept",
      scanned: 6,
      deleted: 2,
      keptReferenced: 3,
      keptGracePeriod: 1,
      nextCursor: null,
      wrapped: true,
    });
    expect(store.objects.has(liveDevKey)).toBe(true);
    expect(store.objects.has(liveProdSharedKey)).toBe(true);
    expect(store.objects.has(liveLegacyProdKey)).toBe(true);
    expect(store.objects.has(youngOrphanKey)).toBe(true);
    expect(store.objects.has(exact24hOrphanKey)).toBe(false);
    expect(store.objects.has(oldLegacyOrphanKey)).toBe(false);
  });

  test("never fails or rolls back a committed save when GC fails, protects just-superseded previousSnapshotKey during immediate GC, and never advances cursor on errors", async () => {
    const store = createMemoryJsonObjectStore();
    const now = new Date("2026-12-20T12:00:00.000Z");
    const oldTime = new Date(
      now.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS - 3_600_000
    );
    const cursorKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-000000000001",
    });
    const nextOrphanKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-000000000002",
    });
    const justSupersededOldKey =
      "builds/project-1/build-1/000000000003/33333333.json";
    await store.putIfAbsent(nextOrphanKey, "{}");
    store.lastModified.set(nextOrphanKey, oldTime);
    await store.putIfAbsent(justSupersededOldKey, "{}");
    store.lastModified.set(justSupersededOldKey, oldTime);

    // 1. Committed save succeeds even when claim RPC returns HTTP 503
    server.use(
      db.post("rpc/claim_build_snapshot_gc_sweep", () =>
        json({ message: "GC gate temporarily unavailable" }, { status: 503 })
      )
    );
    const committedId = "00000000-0000-4000-8000-000000000004";
    const committedKey = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: committedId,
    });
    const gcContext = createContext(store, true, true);
    const committed = await commitBuildSnapshotWrite({
      context: gcContext,
      buildStorage: gcContext.buildStorage!,
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      snapshotId: committedId,
      previousSnapshotKey: justSupersededOldKey,
      commit: async () => ({ error: null, count: 1 }),
    });
    expect(committed).toEqual({
      status: "committed",
      snapshotId: committedId,
      snapshotKey: committedKey,
      version: 4,
      recovered: false,
      data: undefined,
    });
    expect(store.objects.has(committedKey)).toBe(true);

    // 1b. When post-commit GC DOES claim on commit, previousSnapshotKey is protected
    //     from same-request deletion even if older than 24h (so in-flight readers stay safe)
    const gcProjects = new Map<string, SimulatedProjectGcRow>([
      [
        "project-1",
        {
          id: "project-1",
          lastBuildSnapshotGcAt: null,
          buildSnapshotGcCursor: null,
        },
      ],
    ]);
    const committedId2 = "00000000-0000-4000-8000-000000000005";
    server.use(
      ...createGcGateHandlers({
        projects: gcProjects,
        getLiveBuilds: () => [
          { id: "build-1", snapshotId: committedId2, snapshotKey: null },
        ],
      })
    );
    await commitBuildSnapshotWrite({
      context: gcContext,
      buildStorage: gcContext.buildStorage!,
      buildId: "build-1",
      projectId: "project-1",
      version: 5,
      lastTransactionId: "tx-5",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      snapshotId: committedId2,
      previousSnapshotKey: justSupersededOldKey,
      commit: async () => ({ error: null, count: 1 }),
    });
    expect(store.objects.has(justSupersededOldKey)).toBe(true);
    expect(store.objects.has(nextOrphanKey)).toBe(false);

    // Re-seed nextOrphanKey for error-resilience assertions
    await store.putIfAbsent(nextOrphanKey, "{}");
    store.lastModified.set(nextOrphanKey, oldTime);

    // 2. When R2 deleteMany fails mid-scan, cursor stays at cursorKey (not cleared/advanced)
    const projects = new Map<string, SimulatedProjectGcRow>([
      [
        "project-1",
        {
          id: "project-1",
          lastBuildSnapshotGcAt: new Date(
            now.getTime() - 2 * 60 * 60 * 1000
          ).toISOString(),
          buildSnapshotGcCursor: cursorKey,
        },
      ],
    ]);
    server.use(
      ...createGcGateHandlers({
        projects,
        getLiveBuilds: () => [
          { id: "build-1", snapshotId: committedId, snapshotKey: null },
        ],
      })
    );
    const failingDeleteStore = {
      ...store,
      deleteMany: async () => {
        throw new Error("R2 DeleteObjects 503");
      },
    };
    const failingDeleteCtx = createContext(
      failingDeleteStore as ReturnType<typeof createMemoryJsonObjectStore>,
      true,
      true
    );
    const deleteFailResult = await runOpportunisticBuildSnapshotGc({
      context: failingDeleteCtx,
      buildStorage: failingDeleteCtx.buildStorage!,
      projectId: "project-1",
      now,
    });
    expect(deleteFailResult.status).toBe("failed");
    expect(projects.get("project-1")?.buildSnapshotGcCursor).toBe(cursorKey);
    expect(store.objects.has(nextOrphanKey)).toBe(true);

    // 3. When live Build SELECT fails, NO objects are deleted and cursor is NOT advanced
    server.use(
      db.get("Build", () =>
        json({ message: "Build query timeout" }, { status: 504 })
      )
    );
    const liveQueryFailResult = await runOpportunisticBuildSnapshotGc({
      context: gcContext,
      buildStorage: gcContext.buildStorage!,
      projectId: "project-1",
      now: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    });
    expect(liveQueryFailResult.status).toBe("failed");
    expect(projects.get("project-1")?.buildSnapshotGcCursor).toBe(cursorKey);
    expect(store.objects.has(nextOrphanKey)).toBe(true);
  });
});

describe("build-snapshot sync.payloadVersion validation", () => {
  test("validates sync.payloadVersion strictly while keeping legacy snapshots without payloadVersion hash-compatible", () => {
    const key = createBuildSnapshotKeyFromId({
      projectId: "project-1",
      snapshotId: "00000000-0000-4000-8000-000000000009",
    });

    // Legacy snapshot without payloadVersion still parses and matches syncSha256
    const legacyDoc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 5,
      lastTransactionId: "tx-5",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });
    expect(legacyDoc.sync).not.toHaveProperty("payloadVersion");
    const parsedLegacy = parseAndVerifyBuildSnapshot({
      raw: JSON.stringify(legacyDoc),
      snapshotKey: key,
      expected: { buildId: "build-1", projectId: "project-1", version: 5 },
    });
    expect(parsedLegacy.sync.payloadVersion).toBeUndefined();

    // Snapshot with valid payloadVersion <= version verifies and protects payloadVersion under syncSha256
    const withPayloadVersion = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 5,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      sync: {
        clientGroupUsers: {},
        lastMutationIDs: {},
        clientLastVersions: {},
        conflicts: {},
        payloadVersion: 4,
      },
    });
    expect(withPayloadVersion.syncSha256).not.toBe(legacyDoc.syncSha256);
    const parsedModern = parseAndVerifyBuildSnapshot({
      raw: JSON.stringify(withPayloadVersion),
      snapshotKey: key,
      expected: { buildId: "build-1", projectId: "project-1", version: 5 },
    });
    expect(parsedModern.sync.payloadVersion).toBe(4);

    // Tampering with payloadVersion without recomputing syncSha256 fails
    const tampered = {
      ...withPayloadVersion,
      sync: { ...withPayloadVersion.sync, payloadVersion: 3 },
    };
    expect(() =>
      parseAndVerifyBuildSnapshot({
        raw: JSON.stringify(tampered),
        snapshotKey: key,
        expected: { buildId: "build-1", projectId: "project-1", version: 5 },
      })
    ).toThrow(BuildSnapshotUnavailableError);

    // payloadVersion > version is rejected
    const outOfRange = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 5,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      sync: {
        clientGroupUsers: {},
        lastMutationIDs: {},
        clientLastVersions: {},
        conflicts: {},
        payloadVersion: 6,
      },
    });
    expect(() =>
      parseAndVerifyBuildSnapshot({
        raw: JSON.stringify(outOfRange),
        snapshotKey: key,
        expected: { buildId: "build-1", projectId: "project-1", version: 5 },
      })
    ).toThrow(BuildSnapshotUnavailableError);
  });
});
