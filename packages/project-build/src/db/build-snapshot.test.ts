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
  BUILD_SNAPSHOT_GC_FULL_PASS_COOLDOWN_SECONDS,
  BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS,
  BUILD_SNAPSHOT_GC_RESUME_INTERVAL_SECONDS,
  BuildSnapshotUnavailableError,
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  cleanupMigratedBuildSqlPayload,
  commitBuildSnapshotWrite,
  createBuildSnapshotDocument,
  createBuildSnapshotKey,
  createBuildSnapshotsPrefix,
  createProjectSnapshotsPrefix,
  createUniqueBuildSnapshotKey,
  formatSnapshotVersion,
  isDefinitivePostgresRejectionError,
  migrateLegacyBuildToSnapshot,
  parseAndVerifyBuildSnapshot,
  resolveBuildRowPayload,
  runOpportunisticBuildSnapshotGc,
  runResumableBuildBackfillBatch,
  writeAndVerifyBuildSnapshot,
  type BuildRow,
} from "./build-snapshot";

const server = createTestServer();

const createLegacyRow = (overrides: Partial<BuildRow> = {}): BuildRow => ({
  id: "build-1",
  projectId: "project-1",
  version: 3,
  lastTransactionId: "tx-3",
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
  gcEnabled?: boolean
): AppContext =>
  ({
    ...testContext,
    buildStorage: {
      store,
      writeEnabled,
      keyPrefix: "builds",
      ...(gcEnabled === undefined ? {} : { gcEnabled }),
    },
  }) as unknown as AppContext;

describe("build-snapshot", () => {
  test("missing snapshotKey uses legacy Postgres payload columns", async () => {
    const legacy = createLegacyRow({ snapshotKey: null });
    const resolved = await resolveBuildRowPayload(legacy, undefined);
    expect(resolved).toEqual(legacy);
  });

  test("present snapshotKey resolves verified object payload instead of stale SQL columns", async () => {
    const store = createMemoryJsonObjectStore();
    const key = createBuildSnapshotKey({
      prefix: "builds",
      projectId: "project-1",
      buildId: "build-1",
      version: 3,
      attemptId: "a1b2c3d4",
    });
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

    const staleSqlRow = createLegacyRow({
      snapshotKey: key,
      pages: '{"homePage":{"id":"stale-sql"}}',
    });
    const resolved = await resolveBuildRowPayload(staleSqlRow, {
      store,
      writeEnabled: false,
      keyPrefix: "builds",
    });
    expect(resolved.pages).toBe('{"homePage":{"id":"from-r2"}}');
  });

  test("present snapshotKey fails visibly when object is missing, corrupted, or store unconfigured", async () => {
    const store = createMemoryJsonObjectStore();
    const rowWithMissingObject = createLegacyRow({
      snapshotKey: "builds/build-1/v3/missing.json",
    });

    await expect(
      resolveBuildRowPayload(rowWithMissingObject, {
        store,
        writeEnabled: false,
        keyPrefix: "builds",
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    await expect(
      resolveBuildRowPayload(rowWithMissingObject, undefined)
    ).rejects.toThrow(BuildSnapshotUnavailableError);

    // Corrupted checksum
    store.objects.set(
      "builds/build-1/v3/corrupt.json",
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
      resolveBuildRowPayload(
        createLegacyRow({ snapshotKey: "builds/build-1/v3/corrupt.json" }),
        { store, writeEnabled: false, keyPrefix: "builds" }
      )
    ).rejects.toThrow(BuildSnapshotUnavailableError);
  });

  test("migrates legacy Build to verified snapshot, cleans up orphan on CAS race, and supports safe SQL cleanup", async () => {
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
    expect(row.snapshotKey).toBeNull();

    // 2. Retry succeeds -> snapshot confirmed & pointer stored, legacy SQL untouched
    const migrated = await migrateLegacyBuildToSnapshot({
      context,
      buildId: row.id,
    });
    expect(migrated.status).toBe("migrated");
    expect(row.snapshotKey).toBeTruthy();
    expect(store.objects.size).toBe(1);
    expect(row.instances).toBe('[{"id":"i1"}]');

    // 3. Safe SQL cleanup verifies R2 snapshot then compacts SQL payload columns
    const cleaned = await cleanupMigratedBuildSqlPayload({
      context,
      buildId: row.id,
    });
    expect(cleaned.status).toBe("cleaned");
    expect(row.instances).toBe("[]");
    expect(row.isCleaned).toBe(false);

    // 4. Reader still resolves full payload from verified R2 snapshot
    const resolved = await resolveBuildRowPayload(row, context.buildStorage);
    expect(resolved.instances).toBe('[{"id":"i1"}]');
  });

  test("resumable backfill batch migrates and reports cursor", async () => {
    const rows = new Map<string, BuildRow>([
      ["build-a", createLegacyRow({ id: "build-a", version: 1 })],
      ["build-b", createLegacyRow({ id: "build-b", version: 2 })],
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
        return json([...rows.values()].map((item) => ({ id: item.id })));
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

    const store = createMemoryJsonObjectStore();
    const context = createContext(store, true);

    const migratedBatch = await runResumableBuildBackfillBatch({
      context,
      mode: "migrate",
      limit: 10,
    });
    expect(migratedBatch).toEqual({
      mode: "migrate",
      dryRun: false,
      processed: 2,
      migrated: 2,
      cleaned: 0,
      alreadyDone: 0,
      conflicts: 0,
      errors: [],
      nextCursor: "build-b",
      hasMore: false,
    });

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
    expect(row.snapshotKey).toBeTruthy();
    expect(store.objects.size).toBe(1);
    expect(store.objects.has(row.snapshotKey!)).toBe(true);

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
    const key = "builds/build-1/v4/tx-4-abc12345.json";
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });
    let row = createLegacyRow({ version: 3, snapshotKey: null });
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
      snapshotKey: key,
      document: doc,
      commit: async (candidateKey) => {
        // Simulate Postgres actually committing before HTTP response drops with 502/network error
        row = {
          ...row,
          version: 4,
          lastTransactionId: "tx-4",
          snapshotKey: candidateKey,
        };
        throw new Error("502 Bad Gateway after Postgres commit");
      },
    });

    expect(committed).toEqual({
      status: "committed",
      snapshotKey: key,
      version: 4,
      recovered: true,
    });
    expect(deleteCount).toBe(0);
    expect(store.objects.has(key)).toBe(true);
  });

  test("leaves candidate in R2 when uncertain error occurs and probe still sees expectedVersion (slow UPDATE may still be in-flight)", async () => {
    const store = createMemoryJsonObjectStore();
    const key = "builds/build-1/v4/tx-4-inflight.json";
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });
    const row = createLegacyRow({ version: 3, snapshotKey: null });
    const context = createContext(store, true);

    server.use(db.get("Build", () => json([row])));

    await expect(
      commitBuildSnapshotWrite({
        context,
        buildStorage: context.buildStorage!,
        buildId: "build-1",
        snapshotKey: key,
        document: doc,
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
    const candidateKey = "builds/build-1/v4/committed-then-published.json";
    const laterDevKey = "builds/build-1/v5/later-dev.json";
    store.objects.set(laterDevKey, '{"later":true}');
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: {
        ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        pages: '{"homePage":{"id":"published-v4"}}',
      },
    });
    let devRow = createLegacyRow({ version: 3, snapshotKey: null });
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
        snapshotKey: candidateKey,
        document: doc,
        commit: async (key) => {
          // 1. Timed-out write commits v4 with candidateKey on dev row.
          // 2. Publish copies candidateKey onto a production Build row.
          prodRow = createLegacyRow({
            id: "build-prod-1",
            version: 4,
            lastTransactionId: "tx-4",
            snapshotKey: key,
            deployment: '{"destination":"saas","domains":["example.com"]}',
            ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
          });
          // 3. A later dev edit advances dev row to v5 before the uncertain writer probes.
          devRow = createLegacyRow({
            version: 5,
            lastTransactionId: "tx-5",
            snapshotKey: laterDevKey,
          });
          throw new Error("socket hang up after Postgres commit");
        },
      })
    ).rejects.toThrow("socket hang up after Postgres commit");

    expect(deleteCount).toBe(0);
    expect(store.objects.has(candidateKey)).toBe(true);
    expect(store.objects.has(laterDevKey)).toBe(true);
    // Production Build row referencing candidateKey remains fully readable and verified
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
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });

    const casKey = "builds/build-1/v4/cas-loser.json";
    const casResult = await commitBuildSnapshotWrite({
      context,
      buildStorage: context.buildStorage!,
      buildId: "build-1",
      snapshotKey: casKey,
      document: doc,
      commit: async () => ({ error: null, count: 0 }),
    });
    expect(casResult).toEqual({ status: "conflict" });
    expect(store.objects.has(casKey)).toBe(false);

    const rejectKey = "builds/build-1/v4/sqlstate-reject.json";
    await expect(
      commitBuildSnapshotWrite({
        context,
        buildStorage: context.buildStorage!,
        buildId: "build-1",
        snapshotKey: rejectKey,
        document: doc,
        commit: async () => ({
          error: { code: "23505", message: "duplicate key value" },
          count: null,
        }),
      })
    ).rejects.toMatchObject({ code: "23505" });
    expect(store.objects.has(rejectKey)).toBe(false);
  });
});

describe("canonical project-scoped snapshot keys", () => {
  test("formats builds/{projectId}/{buildId}/{version12}/{attemptId}.json with 12-digit numeric sorting and 8-hex attempt suffix", () => {
    const key = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 42,
      attemptId: "0f1e2d3c",
    });
    expect(key).toBe("builds/project-1/build-1/000000000042/0f1e2d3c.json");

    expect(createProjectSnapshotsPrefix({ projectId: "project-1" })).toBe(
      "builds/project-1/"
    );
    expect(
      createBuildSnapshotsPrefix({
        prefix: "staging-builds",
        projectId: "project-1",
        buildId: "build-1",
      })
    ).toBe("staging-builds/project-1/build-1/");

    // 12-digit zero-padded version preserves numeric ordering under lexicographic ListObjectsV2
    expect(formatSnapshotVersion(2) < formatSnapshotVersion(10)).toBe(true);
    expect(formatSnapshotVersion(99) < formatSnapshotVersion(100)).toBe(true);

    const unique1 = createUniqueBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 7,
    });
    const unique2 = createUniqueBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 7,
    });
    expect(unique1).toMatch(
      /^builds\/project-1\/build-1\/000000000007\/[0-9a-f]{8}\.json$/
    );
    expect(unique2).toMatch(
      /^builds\/project-1\/build-1\/000000000007\/[0-9a-f]{8}\.json$/
    );
    expect(unique1).not.toBe(unique2);
  });

  test("strictly validates key segments, version bounds, attemptId format, and 1024-byte max length", () => {
    expect(() =>
      createBuildSnapshotKey({
        projectId: "../escape",
        buildId: "build-1",
        version: 1,
        attemptId: "12345678",
      })
    ).toThrow(/projectId/);

    expect(() =>
      createBuildSnapshotKey({
        projectId: "project-1",
        buildId: "build/nested",
        version: 1,
        attemptId: "12345678",
      })
    ).toThrow(/buildId/);

    expect(() =>
      createBuildSnapshotKey({
        prefix: "builds/../other",
        projectId: "project-1",
        buildId: "build-1",
        version: 1,
        attemptId: "12345678",
      })
    ).toThrow(/prefix/);

    expect(() =>
      createBuildSnapshotKey({
        projectId: "project-1",
        buildId: "build-1",
        version: -1,
        attemptId: "12345678",
      })
    ).toThrow(/version/);

    expect(() =>
      createBuildSnapshotKey({
        projectId: "project-1",
        buildId: "build-1",
        version: 1_000_000_000_000,
        attemptId: "12345678",
      })
    ).toThrow(/version/);

    expect(() =>
      createBuildSnapshotKey({
        projectId: "project-1",
        buildId: "build-1",
        version: 1,
        attemptId: "NOTHEX!!",
      })
    ).toThrow(/attemptId/);

    const hugePrefix = Array.from(
      { length: 10 },
      (_, idx) => `seg${idx}_${"a".repeat(100)}`
    ).join("/");
    expect(() =>
      createBuildSnapshotKey({
        prefix: hugePrefix,
        projectId: "project-1",
        buildId: "build-1",
        version: 1,
        attemptId: "12345678",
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
    getLiveBuilds: (
      projectId: string
    ) => Array<{ id: string; snapshotKey: string | null }>;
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
        .filter((row) => row.snapshotKey !== null)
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
    const orphanKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 1,
      attemptId: "11111111",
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

    const keys = [1, 2, 3, 4, 5].map((version) =>
      createBuildSnapshotKey({
        projectId: "project-1",
        buildId: "build-1",
        version,
        attemptId: `${version}`.repeat(8),
      })
    );
    const otherProjectKey = createBuildSnapshotKey({
      projectId: "project-2",
      buildId: "build-9",
      version: 1,
      attemptId: "99999999",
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
    const laterOrphan = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 6,
      attemptId: "66666666",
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

  test("preserves live dev and shared production Build references and enforces 24-hour LastModified grace period", async () => {
    const store = createMemoryJsonObjectStore();
    const now = new Date("2026-12-20T12:00:00.000Z");
    const hoursAgo = (hours: number) =>
      new Date(now.getTime() - hours * 60 * 60 * 1000);

    const liveDevKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "dev-build",
      version: 10,
      attemptId: "aaaaaaaa",
    });
    // Production build row may share a snapshotKey originally written under dev-build
    const liveProdSharedKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "dev-build",
      version: 4,
      attemptId: "bbbbbbbb",
    });
    const youngOrphanKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "dev-build",
      version: 9,
      attemptId: "cccccccc",
    });
    const exact24hOrphanKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "dev-build",
      version: 3,
      attemptId: "dddddddd",
    });
    const oldOrphanKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "dev-build",
      version: 1,
      attemptId: "eeeeeeee",
    });

    for (const [key, mtime] of [
      [liveDevKey, hoursAgo(72)],
      [liveProdSharedKey, hoursAgo(96)],
      [
        youngOrphanKey,
        new Date(now.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS + 60_000),
      ],
      [exact24hOrphanKey, hoursAgo(24)],
      [oldOrphanKey, hoursAgo(72)],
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
          { id: "dev-build", snapshotKey: liveDevKey },
          { id: "prod-build-1", snapshotKey: liveProdSharedKey },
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
      scanned: 5,
      deleted: 2,
      keptReferenced: 2,
      keptGracePeriod: 1,
      nextCursor: null,
      wrapped: true,
    });
    expect(store.objects.has(liveDevKey)).toBe(true);
    expect(store.objects.has(liveProdSharedKey)).toBe(true);
    expect(store.objects.has(youngOrphanKey)).toBe(true);
    expect(store.objects.has(exact24hOrphanKey)).toBe(false);
    expect(store.objects.has(oldOrphanKey)).toBe(false);
  });

  test("never fails or rolls back a committed save when GC fails, and never advances cursor on list/live-query/delete errors", async () => {
    const store = createMemoryJsonObjectStore();
    const now = new Date("2026-12-20T12:00:00.000Z");
    const oldTime = new Date(
      now.getTime() - BUILD_SNAPSHOT_GC_GRACE_PERIOD_MS - 3_600_000
    );
    const cursorKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 1,
      attemptId: "11111111",
    });
    const nextOrphanKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 2,
      attemptId: "22222222",
    });
    await store.putIfAbsent(nextOrphanKey, "{}");
    store.lastModified.set(nextOrphanKey, oldTime);

    // 1. Committed save succeeds even when claim RPC returns HTTP 503
    server.use(
      db.post("rpc/claim_build_snapshot_gc_sweep", () =>
        json({ message: "GC gate temporarily unavailable" }, { status: 503 })
      )
    );
    const committedKey = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 4,
      attemptId: "44444444",
    });
    const doc = createBuildSnapshotDocument({
      buildId: "build-1",
      projectId: "project-1",
      version: 4,
      lastTransactionId: "tx-4",
      payload: COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
    });
    const gcContext = createContext(store, true, true);
    const committed = await commitBuildSnapshotWrite({
      context: gcContext,
      buildStorage: gcContext.buildStorage!,
      buildId: "build-1",
      snapshotKey: committedKey,
      document: doc,
      commit: async () => ({ error: null, count: 1 }),
    });
    expect(committed).toEqual({
      status: "committed",
      snapshotKey: committedKey,
      version: 4,
      recovered: false,
      data: undefined,
    });
    expect(store.objects.has(committedKey)).toBe(true);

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
        getLiveBuilds: () => [{ id: "build-1", snapshotKey: committedKey }],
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
    const key = createBuildSnapshotKey({
      projectId: "project-1",
      buildId: "build-1",
      version: 5,
      attemptId: "abcd1234",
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
