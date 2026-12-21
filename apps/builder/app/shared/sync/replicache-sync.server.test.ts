import { describe, expect, test } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  Replicache,
  TEST_LICENSE_KEY,
  type ReadonlyJSONValue,
  type WriteTransaction,
} from "replicache";
import {
  createFsJsonObjectStore,
  createMemoryJsonObjectStore,
  type JsonObjectStore,
} from "@webstudio-is/asset-uploader/server";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  BuildSnapshotUnavailableError,
  cleanupMigratedBuildSqlPayload,
  loadDevBuildByProjectId,
  resolveBuildRowPayload,
  type BuildRow,
} from "@webstudio-is/project-build/server";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import type { ServerEnv } from "~/env/env.server";
import {
  BuildStorageConfigurationError,
  createBuildStorageContext,
  getBuildStorageStatus,
  isBuildStorageSyncEnabled,
} from "~/shared/build-storage-client.server";
import { patchLoadedBuild } from "@webstudio-is/project/index.server";
import {
  REPLICACHE_BUILD_MUTATOR_NAME,
  handleReplicachePull,
  handleReplicachePush,
} from "./replicache-sync.server";

const server = createTestServer();

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const createBaseBuildRow = (overrides: Partial<BuildRow> = {}): BuildRow => {
  return {
    id: "build-1",
    projectId: "project-1",
    version: 0,
    lastTransactionId: null,
    snapshotId: null,
    snapshotKey: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    deployment: null,
    publishStatus: "PENDING",
    isCleaned: false,
    pages: JSON.stringify({
      meta: { siteName: "Test" },
      homePage: {
        id: "home",
        name: "Home",
        path: "",
        title: "Home",
        meta: {},
        rootInstanceId: "root",
      },
      pages: [],
      folders: [
        {
          id: "root-folder",
          name: "Root",
          slug: "",
          children: ["home"],
        },
      ],
    }),
    breakpoints: JSON.stringify([{ id: "bp-base", label: "Base" }]),
    styles: "[]",
    styleSources: "[]",
    styleSourceSelections: "[]",
    props: "[]",
    dataSources: "[]",
    resources: "[]",
    instances: JSON.stringify([
      {
        type: "instance",
        id: "root",
        component: "Body",
        children: [
          { type: "id", value: "child-a" },
          { type: "id", value: "child-b" },
        ],
      },
      {
        type: "instance",
        id: "child-a",
        component: "Box",
        children: [],
      },
      {
        type: "instance",
        id: "child-b",
        component: "Box",
        children: [],
      },
    ]),
    marketplaceProduct: "{}",
    projectSettings: '{"meta":{},"compiler":{}}',
    ...overrides,
  };
};

const setupMockDb = (initialRow: BuildRow, ownerUserId = "user-1") => {
  let row = structuredClone(initialRow);

  server.use(
    db.get("Project", () =>
      json({
        id: row.projectId,
        userId: ownerUserId,
        workspaceId: null,
        isDeleted: false,
      })
    ),
    db.get("Build", ({ request }) => {
      const url = new URL(request.url);
      const idParam = url.searchParams.get("id");
      if (idParam && idParam !== `eq.${row.id}`) {
        return json([]);
      }
      return json([row]);
    }),
    db.patch("Build", async ({ request }) => {
      const url = new URL(request.url);
      const expectedVersion = url.searchParams.get("version");
      const expectedSnapshotId = url.searchParams.get("snapshotId");
      const expectedSnapshotKey = url.searchParams.get("snapshotKey");
      if (expectedVersion !== null && expectedVersion !== `eq.${row.version}`) {
        return new Response(null, {
          status: 204,
          headers: { "content-range": "*/0" },
        });
      }
      if (
        expectedSnapshotId === "is.null" &&
        row.snapshotId !== null &&
        row.snapshotId !== undefined
      ) {
        return new Response(null, {
          status: 204,
          headers: { "content-range": "*/0" },
        });
      }
      if (
        expectedSnapshotId !== null &&
        expectedSnapshotId.startsWith("eq.") &&
        expectedSnapshotId.slice(3) !== row.snapshotId
      ) {
        return new Response(null, {
          status: 204,
          headers: { "content-range": "*/0" },
        });
      }
      if (
        expectedSnapshotKey === "is.null" &&
        row.snapshotKey !== null &&
        row.snapshotKey !== undefined
      ) {
        return new Response(null, {
          status: 204,
          headers: { "content-range": "*/0" },
        });
      }
      if (
        expectedSnapshotKey !== null &&
        expectedSnapshotKey.startsWith("eq.") &&
        expectedSnapshotKey.slice(3) !== row.snapshotKey
      ) {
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

  return {
    getRow: () => row,
    setRow: (next: BuildRow) => {
      row = next;
    },
  };
};

const createAppContext = ({
  store,
  writeEnabled = true,
  userId = "user-1",
}: {
  store: JsonObjectStore;
  writeEnabled?: boolean;
  userId?: string;
}): AppContext =>
  ({
    ...testContext,
    authorization: {
      type: "user",
      userId,
      sessionCreatedAt: Date.now(),
      isLoggedInToBuilder: async () => true,
    },
    buildStorage: {
      store,
      writeEnabled,
      keyPrefix: "builds",
    },
  }) as unknown as AppContext;

describe("build-storage staging opt-in configuration", () => {
  const baseEnv = {
    FEATURE_FLAGS: "",
    BUILD_S3_KEY_PREFIX: "builds",
    DEPLOYMENT_ENVIRONMENT: "preview",
  } as unknown as ServerEnv;

  test("stays unconditionally disabled in production", () => {
    const prodEnv = {
      ...baseEnv,
      DEPLOYMENT_ENVIRONMENT: "production",
      FEATURE_FLAGS: "buildStorage",
      BUILD_STORAGE_ENABLED: "true",
      S3_ENDPOINT: "https://r2.example.com",
      S3_REGION: "auto",
      S3_ACCESS_KEY_ID: "id",
      S3_SECRET_ACCESS_KEY: "secret",
      S3_BUCKET: "prod-bucket",
    } as unknown as ServerEnv;

    expect(getBuildStorageStatus(prodEnv)).toEqual({
      active: false,
      writeEnabled: false,
      backend: "disabled",
      keyPrefix: "builds",
      missingEnvVars: [],
    });
    expect(isBuildStorageSyncEnabled(prodEnv)).toBe(false);
    expect(createBuildStorageContext(prodEnv)).toBeUndefined();
  });

  test("refuses generic asset S3_* and ephemeral local filesystem fallback on Vercel preview without dedicated BUILD_S3_*", async () => {
    const previewWithoutBuildS3 = {
      ...baseEnv,
      DEPLOYMENT_ENVIRONMENT: "preview",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      FEATURE_FLAGS: "buildStorage",
      S3_ENDPOINT: "https://r2.example.com",
      S3_REGION: "auto",
      S3_ACCESS_KEY_ID: "asset-id",
      S3_SECRET_ACCESS_KEY: "asset-secret",
      S3_BUCKET: "possibly-prod-assets",
    } as unknown as ServerEnv;

    const status = getBuildStorageStatus(previewWithoutBuildS3);
    expect(status.active).toBe(true);
    expect(status.writeEnabled).toBe(true);
    expect(status.backend).toBe("misconfigured");
    expect(status.missingEnvVars).toEqual([
      "BUILD_S3_ENDPOINT",
      "BUILD_S3_REGION",
      "BUILD_S3_ACCESS_KEY_ID",
      "BUILD_S3_SECRET_ACCESS_KEY",
      "BUILD_S3_BUCKET",
    ]);

    const storageContext = createBuildStorageContext(previewWithoutBuildS3);
    expect(storageContext).toBeDefined();
    expect(storageContext!.gcEnabled).toBe(false);
    await expect(
      storageContext!.store.putIfAbsent("builds/b1/v1/tx.json", "{}")
    ).rejects.toThrow(BuildStorageConfigurationError);
    await expect(
      storageContext!.store.get("builds/b1/v1/tx.json")
    ).rejects.toThrow(BuildStorageConfigurationError);
    await expect(
      storageContext!.store.list!({ prefix: "builds/project-1/" })
    ).rejects.toThrow(BuildStorageConfigurationError);
    await expect(
      storageContext!.store.deleteMany!(["builds/b1/v1/tx.json"])
    ).rejects.toThrow(BuildStorageConfigurationError);
  });

  test("selects dedicated BUILD_S3_* or local-only FS when opted in on non-production", () => {
    expect(getBuildStorageStatus(baseEnv).active).toBe(false);

    // Local development (no VERCEL / not preview) allows fs-local fallback even if generic S3_* exists
    expect(
      getBuildStorageStatus({
        FEATURE_FLAGS: "buildStorage",
        BUILD_S3_KEY_PREFIX: "builds",
        DEPLOYMENT_ENVIRONMENT: "development",
        S3_ENDPOINT: "https://r2.example.com",
        S3_REGION: "auto",
        S3_ACCESS_KEY_ID: "id",
        S3_SECRET_ACCESS_KEY: "secret",
        S3_BUCKET: "assets-only",
      } as unknown as ServerEnv)
    ).toMatchObject({
      active: true,
      writeEnabled: true,
      backend: "fs-local",
      missingEnvVars: [],
    });

    // Explicit read-only mode on preview stays disabled without dedicated BUILD_S3_*
    expect(
      getBuildStorageStatus({
        ...baseEnv,
        BUILD_STORAGE_ENABLED: "false",
        S3_ENDPOINT: "https://r2.example.com",
        S3_REGION: "auto",
        S3_ACCESS_KEY_ID: "id",
        S3_SECRET_ACCESS_KEY: "secret",
        S3_BUCKET: "assets-only",
      } as unknown as ServerEnv)
    ).toMatchObject({
      active: false,
      writeEnabled: false,
      backend: "disabled",
    });

    expect(
      getBuildStorageStatus({
        ...baseEnv,
        BUILD_STORAGE_ENABLED: "true",
        BUILD_S3_ENDPOINT: "https://r2.example.com",
        BUILD_S3_REGION: "auto",
        BUILD_S3_ACCESS_KEY_ID: "id",
        BUILD_S3_SECRET_ACCESS_KEY: "secret",
        BUILD_S3_BUCKET: "staging-builds",
        BUILD_S3_KEY_PREFIX: "staging-builds",
      } as unknown as ServerEnv)
    ).toMatchObject({
      active: true,
      writeEnabled: true,
      backend: "s3-dedicated",
      keyPrefix: "staging-builds",
    });

    // Wildcard FEATURE_FLAGS=* (used by apps/builder/.env in local dev and E2E)
    // does not activate server Build storage unless explicitly opted in.
    const wildcardDevEnv = {
      FEATURE_FLAGS: "*",
      BUILD_S3_KEY_PREFIX: "builds",
    } as unknown as ServerEnv;
    expect(getBuildStorageStatus(wildcardDevEnv)).toMatchObject({
      active: false,
      writeEnabled: false,
      backend: "disabled",
    });
    expect(isBuildStorageSyncEnabled(wildcardDevEnv)).toBe(false);
    expect(
      isBuildStorageSyncEnabled({
        ...wildcardDevEnv,
        BUILD_STORAGE_ENABLED: "true",
      } as unknown as ServerEnv)
    ).toBe(true);

    // Explicit read-only mode disables Replicache sync writes even when dedicated S3 exists
    expect(
      isBuildStorageSyncEnabled({
        ...baseEnv,
        BUILD_STORAGE_ENABLED: "false",
        BUILD_S3_ENDPOINT: "https://r2.example.com",
        BUILD_S3_REGION: "auto",
        BUILD_S3_ACCESS_KEY_ID: "id",
        BUILD_S3_SECRET_ACCESS_KEY: "secret",
        BUILD_S3_BUCKET: "staging-builds",
      } as unknown as ServerEnv)
    ).toBe(false);
  });
});

describe("Replicache + R2 Build staging flow", () => {
  test("runs the pull migration path through the local filesystem object store", async () => {
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "webstudio-build-snapshots-")
    );
    try {
      const mockDb = setupMockDb(createBaseBuildRow());
      const store = createFsJsonObjectStore({ directory });
      const context = createAppContext({ store, writeEnabled: true });

      const pull = await handleReplicachePull({
        context,
        projectId: "project-1",
        buildId: "build-1",
        request: {
          pullVersion: 1,
          schemaVersion: "1",
          profileID: "p-1",
          clientGroupID: "cg-1",
          cookie: null,
        },
      });

      const snapshotId = mockDb.getRow().snapshotId;
      expect(snapshotId).toMatch(UUID_PATTERN);
      expect(mockDb.getRow().snapshotKey).toBeNull();
      const key = `builds/project-1/${snapshotId}.json`;
      const snapshot = await store.get(key);
      expect(snapshot).toContain('"buildId":"build-1"');
      expect(pull.patch).toHaveLength(3);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  test("migrates legacy Build on pull, writes verified immutable snapshots on push, supports cleanup, and fails visibly when R2 object is missing", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const context = createAppContext({ store, writeEnabled: true });

    // 1. First pull migrates legacy Postgres row into confirmed R2 snapshot
    const firstPull = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-1",
        clientGroupID: "cg-1",
        cookie: null,
      },
    });
    expect(firstPull.cookie).toEqual({ order: 0, version: 0 });
    expect(mockDb.getRow().snapshotId).toMatch(UUID_PATTERN);
    expect(mockDb.getRow().snapshotKey).toBeNull();
    expect(
      store.objects.has(`builds/project-1/${mockDb.getRow().snapshotId}.json`)
    ).toBe(true);
    expect(store.objects.size).toBe(1);

    // 2. Push two consecutive mutations from same client
    const pushResult = await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-1",
        clientGroupID: "cg-1",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-1",
            timestamp: 1,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "add",
                        path: ["prop-1"],
                        value: {
                          id: "prop-1",
                          instanceId: "child-a",
                          name: "title",
                          type: "string",
                          value: "First",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-1",
            timestamp: 2,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-2",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Second",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

    expect(pushResult).toEqual({ status: "ok", version: 2 });
    expect(mockDb.getRow().version).toBe(2);
    expect(mockDb.getRow().lastTransactionId).toBe("tx-2");

    // 3. Duplicate retry of already committed push is strictly idempotent
    const duplicateResult = await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-1",
        clientGroupID: "cg-1",
        mutations: [
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-1",
            timestamp: 2,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-2",
                payload: [],
              },
            },
          },
        ],
      },
    });
    expect(duplicateResult).toEqual({ status: "ok", version: 2 });
    expect(mockDb.getRow().version).toBe(2);

    // 4. Safe gradual SQL cleanup clears SQL payload columns after verifying R2 snapshot
    const cleaned = await cleanupMigratedBuildSqlPayload({
      context,
      buildId: "build-1",
    });
    expect(cleaned.status).toBe("cleaned");
    expect(mockDb.getRow().props).toBe("[]");

    // 5. Standard Build loader still reads verified R2 payload
    const loaded = await loadDevBuildByProjectId(context, "project-1");
    expect(loaded.props.find((p) => p.id === "prop-1")).toMatchObject({
      value: "Second",
    });

    // 6. Missing R2 object with present snapshotId fails visibly instead of returning stale SQL
    store.objects.delete(`builds/project-1/${mockDb.getRow().snapshotId}.json`);
    await expect(loadDevBuildByProjectId(context, "project-1")).rejects.toThrow(
      BuildSnapshotUnavailableError
    );
    await expect(
      handleReplicachePull({
        context,
        projectId: "project-1",
        buildId: "build-1",
        request: {
          pullVersion: 1,
          schemaVersion: "1",
          profileID: "p-1",
          clientGroupID: "cg-1",
          cookie: null,
        },
      })
    ).rejects.toThrow(BuildSnapshotUnavailableError);
  });

  test("rejects stale concurrent array replacement loudly instead of silently clobbering Instance.children[0]", async () => {
    setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const context = createAppContext({ store, writeEnabled: true });

    // Writer A inserts a new child at index 0 (v0 -> v1)
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 1,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-a1",
                payload: [
                  {
                    namespace: "instances",
                    patches: [
                      {
                        op: "add",
                        path: ["child-new"],
                        value: {
                          type: "instance",
                          id: "child-new",
                          component: "Box",
                          children: [],
                        },
                      },
                      {
                        op: "add",
                        path: ["root", "children", 0],
                        value: { type: "id", value: "child-new" },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

    // Stale Writer B (still on baseVersion 0) sends a positional replace at children[0]
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-b",
            timestamp: 2,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-b1",
                payload: [
                  {
                    namespace: "instances",
                    patches: [
                      {
                        op: "replace",
                        path: ["root", "children", 0],
                        value: { type: "text", value: "stale-clobber" },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

    // Verify Writer A's insertion was NOT lost and Writer B's conflict was recorded + lastMutationID advanced
    const loaded = await loadDevBuildByProjectId(context, "project-1");
    const root = loaded.instances.find((item) => item.id === "root");
    expect(root?.children).toEqual([
      { type: "id", value: "child-new" },
      { type: "id", value: "child-a" },
      { type: "id", value: "child-b" },
    ]);

    const pullB = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        cookie: null,
      },
    });
    expect(pullB.lastMutationIDChanges["client-b"]).toBe(1);
    const conflictsPatch = pullB.patch.find(
      (op) => op.op === "put" && op.key === "build/conflicts"
    );
    expect(conflictsPatch).toMatchObject({
      op: "put",
      key: "build/conflicts",
      value: {
        "client-b:1": {
          code: "version_mismatched",
          transactionId: "tx-b1",
        },
      },
    });
  });

  test("does not advance Postgres head when R2 write fails", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const baseStore = createMemoryJsonObjectStore();
    const failingStore = {
      ...baseStore,
      putIfAbsent: async () => {
        throw new Error("R2 outage");
      },
    };
    const context = createAppContext({
      store: failingStore as ReturnType<typeof createMemoryJsonObjectStore>,
      writeEnabled: true,
    });

    await expect(
      handleReplicachePush({
        context,
        projectId: "project-1",
        buildId: "build-1",
        request: {
          pushVersion: 1,
          schemaVersion: "1",
          profileID: "p-1",
          clientGroupID: "cg-1",
          mutations: [
            {
              id: 1,
              name: REPLICACHE_BUILD_MUTATOR_NAME,
              clientID: "client-1",
              timestamp: 1,
              args: {
                baseVersion: 0,
                transaction: { id: "tx-1", payload: [] },
              },
            },
          ],
        },
      })
    ).rejects.toThrow("R2 outage");

    expect(mockDb.getRow().version).toBe(0);
    expect(mockDb.getRow().snapshotId).toBeNull();
    expect(mockDb.getRow().snapshotKey).toBeNull();
  });

  test("end-to-end real Replicache instance syncs through handleReplicachePush/Pull and surfaces stale conflict without clobbering", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const context = createAppContext({ store, writeEnabled: true });

    const mutators = {
      applyBuildTransaction: async (
        tx: WriteTransaction,
        args: { transaction: ReadonlyJSONValue; baseVersion: number }
      ) => {
        await tx.set("local/last-transaction", args.transaction);
      },
    };

    const rep = new Replicache({
      name: "server-e2e-build-1",
      licenseKey: TEST_LICENSE_KEY,
      schemaVersion: "1",
      kvStore: "mem",
      pullInterval: null,
      pushDelay: 60_000,
      mutators,
      pusher: async (requestBody) => {
        if (requestBody.pushVersion !== 1) {
          throw new Error("Unsupported pushVersion");
        }
        await handleReplicachePush({
          context,
          projectId: "project-1",
          buildId: "build-1",
          request: requestBody,
        });
        return { httpRequestInfo: { httpStatusCode: 200, errorMessage: "" } };
      },
      puller: async (requestBody) => {
        if (requestBody.pullVersion !== 1) {
          throw new Error("Unsupported pullVersion");
        }
        const response = (await handleReplicachePull({
          context,
          projectId: "project-1",
          buildId: "build-1",
          request: requestBody,
        })) as unknown as import("replicache").PullResponseV1;
        return {
          response,
          httpRequestInfo: { httpStatusCode: 200, errorMessage: "" },
        };
      },
    });

    try {
      await rep.pull({ now: true });

      await rep.mutate.applyBuildTransaction({
        baseVersion: 0,
        transaction: {
          id: "tx-client-1",
          payload: [
            {
              namespace: "props",
              patches: [
                {
                  op: "add",
                  path: ["prop-e2e"],
                  value: {
                    id: "prop-e2e",
                    instanceId: "child-a",
                    name: "label",
                    type: "string",
                    value: "Saved via Replicache",
                  },
                },
              ],
            },
          ],
        },
      });
      await rep.push({ now: true });
      await rep.pull({ now: true });

      expect(mockDb.getRow().version).toBe(1);
      expect(mockDb.getRow().lastTransactionId).toBe("tx-client-1");
      expect(await rep.experimentalPendingMutations()).toHaveLength(0);

      // Another writer advances version behind this client's back (v1 -> v2)
      await handleReplicachePush({
        context,
        projectId: "project-1",
        buildId: "build-1",
        request: {
          pushVersion: 1,
          schemaVersion: "1",
          profileID: "other-profile",
          clientGroupID: "other-group",
          mutations: [
            {
              id: 1,
              name: REPLICACHE_BUILD_MUTATOR_NAME,
              clientID: "other-client",
              timestamp: 2,
              args: {
                baseVersion: 1,
                transaction: {
                  id: "tx-other-1",
                  payload: [
                    {
                      namespace: "props",
                      patches: [
                        {
                          op: "replace",
                          path: ["prop-e2e", "value"],
                          value: "Other writer won",
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        },
      });

      // Stale client sends an edit while still thinking version is 1 -> rejected conflict recorded
      await rep.mutate.applyBuildTransaction({
        baseVersion: 1,
        transaction: {
          id: "tx-client-stale",
          payload: [
            {
              namespace: "props",
              patches: [
                {
                  op: "replace",
                  path: ["prop-e2e", "value"],
                  value: "Should not clobber",
                },
              ],
            },
          ],
        },
      });
      await rep.push({ now: true });
      await rep.pull({ now: true });

      expect(await rep.experimentalPendingMutations()).toHaveLength(0);
      const conflicts = (await rep.query((tx) =>
        tx.get("build/conflicts")
      )) as Record<string, { code: string; transactionId: string }>;
      expect(conflicts[`${rep.clientID}:2`]).toMatchObject({
        code: "version_mismatched",
        transactionId: "tx-client-stale",
      });

      const loaded = await loadDevBuildByProjectId(context, "project-1");
      expect(loaded.props.find((p) => p.id === "prop-e2e")?.value).toBe(
        "Other writer won"
      );
    } finally {
      await rep.close();
    }
  });

  test("safely rolls an already-migrated Build back to Postgres SQL when writeEnabled is turned off", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const writeCtx = createAppContext({ store, writeEnabled: true });

    // Migrate and clean SQL payload while writeEnabled is true
    await handleReplicachePull({
      context: writeCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-1",
        clientGroupID: "cg-1",
        cookie: null,
      },
    });
    await cleanupMigratedBuildSqlPayload({
      context: writeCtx,
      buildId: "build-1",
    });
    expect(mockDb.getRow().snapshotId).toMatch(UUID_PATTERN);
    expect(mockDb.getRow().snapshotKey).toBeNull();
    expect(mockDb.getRow().instances).toBe("[]");

    // Disable Build object-storage writes (read-only rollback mode) and apply a patch
    const readOnlyCtx = createAppContext({ store, writeEnabled: false });
    const loadedRaw = await loadDevBuildByProjectId(readOnlyCtx, "project-1");
    expect(loadedRaw.instances.map((i) => i.id)).toContain("child-a");

    const patchResult = await patchLoadedBuild(
      {
        build: {
          ...mockDb.getRow(),
          // Simulate partial/resolved build passed by patch-service
          instances: JSON.stringify(loadedRaw.instances),
          pages: JSON.stringify(loadedRaw.pages),
          props: JSON.stringify(loadedRaw.props),
        },
        buildId: "build-1",
        projectId: "project-1",
        clientVersion: 0,
        transactions: [
          {
            id: "tx-rollback-1",
            payload: [
              {
                namespace: "props",
                patches: [
                  {
                    op: "add",
                    path: ["prop-after-rollback"],
                    value: {
                      id: "prop-after-rollback",
                      instanceId: "child-a",
                      name: "title",
                      type: "string",
                      value: "Persisted in SQL",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      readOnlyCtx
    );

    expect(patchResult.status).toBe("ok");
    expect(mockDb.getRow().version).toBe(1);
    expect(mockDb.getRow().snapshotId).toBeNull();
    expect(mockDb.getRow().snapshotKey).toBeNull();

    // Subsequent read succeeds cleanly from Postgres with full payload intact
    const reloaded = await loadDevBuildByProjectId(readOnlyCtx, "project-1");
    expect(
      reloaded.props.find((p) => p.id === "prop-after-rollback")?.value
    ).toBe("Persisted in SQL");
    expect(reloaded.instances.map((i) => i.id)).toContain("child-a");
  });

  test("omits raw snapshotId and snapshotKey from build/meta in handleReplicachePull for both editor and view-only permits", async () => {
    const mockDb = setupMockDb(createBaseBuildRow(), "editor-1");
    server.use(
      db.get("Project", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("userId") === "eq.viewer-1") {
          return json(
            {
              code: "PGRST116",
              details: "The result contains 0 rows",
              hint: null,
              message: "JSON object requested, multiple (or no) rows returned",
            },
            { status: 406 }
          );
        }
        return json({
          id: "project-1",
          userId: "editor-1",
          workspaceId: null,
          isDeleted: false,
        });
      }),
      db.get("WorkspaceProjectAuthorization", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("userId") === "eq.viewer-1") {
          return json([{ relation: "viewers" }]);
        }
        return json([]);
      })
    );

    const store = createMemoryJsonObjectStore();
    const editorCtx = createAppContext({
      store,
      writeEnabled: true,
      userId: "editor-1",
    });
    const viewerCtx = {
      ...createAppContext({
        store,
        writeEnabled: true,
        userId: "viewer-1",
      }),
      getOwnerPlanFeatures: async () => ({
        maxWorkspaces: 5,
      }),
    } as unknown as AppContext;

    // Editor pull migrates the legacy Build to an opaque snapshotId, then returns pull metadata
    const editorPull = await handleReplicachePull({
      context: editorCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-editor",
        clientGroupID: "cg-editor",
        cookie: null,
      },
    });
    const persistedSnapshotId = mockDb.getRow().snapshotId;
    expect(persistedSnapshotId).toMatch(UUID_PATTERN);
    expect(mockDb.getRow().snapshotKey).toBeNull();

    const editorMetaOp = editorPull.patch.find(
      (op) => op.op === "put" && op.key === "build/meta"
    );
    expect(editorMetaOp).toBeDefined();
    expect(
      editorMetaOp?.op === "put" && "snapshotId" in editorMetaOp.value
    ).toBe(false);
    expect(
      editorMetaOp?.op === "put" && "snapshotKey" in editorMetaOp.value
    ).toBe(false);
    expect(JSON.stringify(editorPull)).not.toContain(persistedSnapshotId!);

    // Viewer (view-only permit) pull on the same migrated Build also never receives snapshotId or snapshotKey
    const viewerPull = await handleReplicachePull({
      context: viewerCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-viewer",
        clientGroupID: "cg-viewer",
        cookie: null,
      },
    });
    const viewerMetaOp = viewerPull.patch.find(
      (op) => op.op === "put" && op.key === "build/meta"
    );
    expect(viewerMetaOp).toBeDefined();
    expect(
      viewerMetaOp?.op === "put" && "snapshotId" in viewerMetaOp.value
    ).toBe(false);
    expect(
      viewerMetaOp?.op === "put" && "snapshotKey" in viewerMetaOp.value
    ).toBe(false);
    expect(JSON.stringify(viewerPull)).not.toContain(persistedSnapshotId!);
  });

  test("reads legacy full-key snapshotKey row on view-only pull and upgrades it transparently to snapshotId on editor pull preserving sync state", async () => {
    const legacyKey = "builds/project-1/build-1/000000000001/abcdef12.json";
    const baseRow = createBaseBuildRow();
    const store = createMemoryJsonObjectStore();
    const writeCtx = createAppContext({
      store,
      writeEnabled: true,
      userId: "editor-1",
    });

    // Seed a valid legacy snapshot JSON document at the old full key by first
    // migrating once and copying its verified document to the legacy key.
    const seedDb = setupMockDb(baseRow, "editor-1");
    await handleReplicachePush({
      context: writeCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-seed",
        clientGroupID: "cg-editor",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-legacy",
            timestamp: 1,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-legacy-1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "add",
                        path: ["prop-legacy"],
                        value: {
                          id: "prop-legacy",
                          instanceId: "child-a",
                          name: "title",
                          type: "string",
                          value: "From Legacy Key",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    const seededId = seedDb.getRow().snapshotId!;
    const seededRaw = store.objects.get(`builds/project-1/${seededId}.json`)!;
    store.objects.clear();
    store.objects.set(legacyKey, seededRaw);

    // Now configure DB row as a legacy full-key row (snapshotId=null, snapshotKey=legacyKey)
    const legacyDb = setupMockDb(
      createBaseBuildRow({
        version: 1,
        lastTransactionId: "tx-legacy-1",
        snapshotId: null,
        snapshotKey: legacyKey,
        props: "[]",
      }),
      "editor-1"
    );
    server.use(
      db.get("Project", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("userId") === "eq.viewer-1") {
          return json(
            {
              code: "PGRST116",
              details: "The result contains 0 rows",
              hint: null,
              message: "JSON object requested, multiple (or no) rows returned",
            },
            { status: 406 }
          );
        }
        return json({
          id: "project-1",
          userId: "editor-1",
          workspaceId: null,
          isDeleted: false,
        });
      }),
      db.get("WorkspaceProjectAuthorization", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("userId") === "eq.viewer-1") {
          return json([{ relation: "viewers" }]);
        }
        return json([]);
      })
    );

    const viewerCtx = {
      ...createAppContext({
        store,
        writeEnabled: true,
        userId: "viewer-1",
      }),
      getOwnerPlanFeatures: async () => ({ maxWorkspaces: 5 }),
    } as unknown as AppContext;

    // 1. View-only pull reads legacy snapshotKey without modifying DB row
    const viewerPull = await handleReplicachePull({
      context: viewerCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-viewer",
        clientGroupID: "cg-viewer",
        cookie: null,
      },
    });
    expect(legacyDb.getRow().snapshotId).toBeNull();
    expect(legacyDb.getRow().snapshotKey).toBe(legacyKey);
    expect(viewerPull.lastMutationIDChanges).toEqual({ "client-legacy": 1 });
    expect(JSON.stringify(viewerPull)).toContain("From Legacy Key");
    expect(JSON.stringify(viewerPull)).not.toContain(legacyKey);

    // 2. Editor pull transparently converts legacy snapshotKey -> opaque snapshotId,
    //    preserving sync state and leaving the old legacy object intact for GC/shared aliases
    const editorPull = await handleReplicachePull({
      context: writeCtx,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-editor",
        clientGroupID: "cg-editor",
        cookie: null,
      },
    });
    const upgradedId = legacyDb.getRow().snapshotId;
    expect(upgradedId).toMatch(UUID_PATTERN);
    expect(legacyDb.getRow().snapshotKey).toBeNull();
    expect(store.objects.has(`builds/project-1/${upgradedId}.json`)).toBe(true);
    expect(store.objects.has(legacyKey)).toBe(true);
    expect(editorPull.lastMutationIDChanges).toEqual({ "client-legacy": 1 });
    expect(JSON.stringify(editorPull)).toContain("From Legacy Key");
  });

  test("recording conflict metadata does not cause healthy Replicache clients to hit spurious version_mismatched while preserving conflict durability", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const context = createAppContext({ store, writeEnabled: true });

    // 1. Healthy Client A commits a real edit (v0 -> v1, payloadVersion=1)
    const pushA1 = await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 1,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-a1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "add",
                        path: ["prop-1"],
                        value: {
                          id: "prop-1",
                          instanceId: "child-a",
                          name: "title",
                          type: "string",
                          value: "Client A v1",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    expect(pushA1).toEqual({ status: "ok", version: 1 });

    // 2. Stale Client B pushes from baseVersion=0 -> rejected, metadata-only commit bumps Build.version to 2
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-b",
            timestamp: 2,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-b1-stale",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Stale Clobber",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    expect(mockDb.getRow().version).toBe(2);

    // Pull exposes version=2 and payloadVersion=1
    const pullAfterConflict = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        cookie: null,
      },
    });
    const metaAfterConflict = pullAfterConflict.patch.find(
      (op) => op.op === "put" && op.key === "build/meta"
    );
    expect(metaAfterConflict).toMatchObject({
      op: "put",
      key: "build/meta",
      value: {
        version: 2,
        payloadVersion: 1,
      },
    });

    // 3. Healthy Client A pushes next edit from baseVersion=1 BEFORE pulling v2 -> MUST SUCCEED
    const pushA2 = await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 3,
            args: {
              baseVersion: 1,
              transaction: {
                id: "tx-a2",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Client A v3 after conflict metadata bump",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    expect(pushA2).toEqual({ status: "ok", version: 3 });

    // 4. Another stale conflict from Client B bumps Build.version 3 -> 4 (payloadVersion stays 3)
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        mutations: [
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-b",
            timestamp: 4,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-b2-stale",
                payload: [],
              },
            },
          },
        ],
      },
    });
    expect(mockDb.getRow().version).toBe(4);

    // 5. Fresh healthy Client C (loaded at v3, never pushed before) pushes from baseVersion=3 before pulling v4 -> MUST SUCCEED
    const pushC1 = await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-c",
        clientGroupID: "cg-c",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-c",
            timestamp: 5,
            args: {
              baseVersion: 3,
              transaction: {
                id: "tx-c1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Client C v5 after conflict metadata bump",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    expect(pushC1).toEqual({ status: "ok", version: 5 });

    // 6. Now Client A (still at baseVersion=3) pushes AFTER Client C's real payload change at v5 -> MUST BE REJECTED
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 3,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 6,
            args: {
              baseVersion: 3,
              transaction: {
                id: "tx-a3-now-stale",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Should NOT clobber Client C",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

    // Verify Client C's payload is preserved, Client A's tx-a2 had NO conflict, Client B's conflicts stayed durable, and Client A's tx-a3 was rejected
    const loaded = await loadDevBuildByProjectId(context, "project-1");
    expect(loaded.props.find((p) => p.id === "prop-1")?.value).toBe(
      "Client C v5 after conflict metadata bump"
    );

    const finalPull = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        cookie: null,
      },
    });
    expect(finalPull.lastMutationIDChanges).toEqual({
      "client-a": 3,
      "client-b": 2,
      "client-c": 1,
    });
    const conflictsValue = (
      finalPull.patch.find(
        (op) => op.op === "put" && op.key === "build/conflicts"
      ) as { op: "put"; key: string; value: Record<string, unknown> }
    ).value;
    expect(conflictsValue["client-a:2"]).toBeUndefined();
    expect(conflictsValue["client-c:1"]).toBeUndefined();
    expect(conflictsValue["client-b:1"]).toMatchObject({
      code: "version_mismatched",
      transactionId: "tx-b1-stale",
    });
    expect(conflictsValue["client-b:2"]).toMatchObject({
      code: "version_mismatched",
      transactionId: "tx-b2-stale",
    });
    expect(conflictsValue["client-a:3"]).toMatchObject({
      code: "version_mismatched",
      transactionId: "tx-a3-now-stale",
    });

    // 7. A client with a permanent non-version error at the current payloadVersion
    // cannot have a subsequent queued mutation at that same baseVersion silently apply,
    // while another healthy client at that baseVersion remains unaffected.
    const versionBeforeD = mockDb.getRow().version;
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-d",
        clientGroupID: "cg-d",
        mutations: [
          {
            id: 1,
            name: "unsupportedMutator",
            clientID: "client-d",
            timestamp: 7,
            args: {},
          },
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-d",
            timestamp: 8,
            args: {
              baseVersion: versionBeforeD,
              transaction: {
                id: "tx-d2-after-failed-d1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Client D skipped m1 should not apply m2",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    const afterD = await loadDevBuildByProjectId(context, "project-1");
    expect(afterD.props.find((p) => p.id === "prop-1")?.value).toBe(
      "Client C v5 after conflict metadata bump"
    );
    const pullD = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-d",
        clientGroupID: "cg-d",
        cookie: null,
      },
    });
    const conflictsAfterD = (
      pullD.patch.find(
        (op) => op.op === "put" && op.key === "build/conflicts"
      ) as { op: "put"; key: string; value: Record<string, unknown> }
    ).value;
    expect(conflictsAfterD["client-d:1"]).toMatchObject({ code: "error" });
    expect(conflictsAfterD["client-d:2"]).toMatchObject({
      code: "version_mismatched",
      transactionId: "tx-d2-after-failed-d1",
    });
  });

  test("non-Replicache patchLoadedBuild advances payloadVersion so stale Replicache clients still conflict", async () => {
    const mockDb = setupMockDb(createBaseBuildRow());
    const store = createMemoryJsonObjectStore();
    const context = createAppContext({ store, writeEnabled: true });

    // Commit v1 via Replicache, then record a metadata-only conflict at v2 (payloadVersion=1)
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 1,
            args: {
              baseVersion: 0,
              transaction: {
                id: "tx-a1",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "add",
                        path: ["prop-1"],
                        value: {
                          id: "prop-1",
                          instanceId: "child-a",
                          name: "title",
                          type: "string",
                          value: "Initial",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-b",
        clientGroupID: "cg-b",
        mutations: [
          {
            id: 1,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-b",
            timestamp: 2,
            args: {
              baseVersion: 0,
              transaction: { id: "tx-b1", payload: [] },
            },
          },
        ],
      },
    });
    expect(mockDb.getRow().version).toBe(2);

    // Non-Replicache patchLoadedBuild edits payload at v2 -> v3 (no nextSyncState passed)
    const resolvedV2 = await resolveBuildRowPayload(
      mockDb.getRow(),
      context.buildStorage
    );
    const legacyPatchResult = await patchLoadedBuild(
      {
        build: resolvedV2,
        buildId: "build-1",
        projectId: "project-1",
        clientVersion: 2,
        transactions: [
          {
            id: "tx-legacy-v3",
            payload: [
              {
                namespace: "props",
                patches: [
                  {
                    op: "replace",
                    path: ["prop-1", "value"],
                    value: "Legacy Writer Won",
                  },
                ],
              },
            ],
          },
        ],
      },
      context
    );
    expect(legacyPatchResult.status).toBe("ok");
    expect(mockDb.getRow().version).toBe(3);

    // Client A (still at baseVersion=1) pushes -> MUST conflict because legacy patch changed payload at v3
    await handleReplicachePush({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pushVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        mutations: [
          {
            id: 2,
            name: REPLICACHE_BUILD_MUTATOR_NAME,
            clientID: "client-a",
            timestamp: 3,
            args: {
              baseVersion: 1,
              transaction: {
                id: "tx-a2-stale-after-legacy",
                payload: [
                  {
                    namespace: "props",
                    patches: [
                      {
                        op: "replace",
                        path: ["prop-1", "value"],
                        value: "Should NOT clobber legacy edit",
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

    const loaded = await loadDevBuildByProjectId(context, "project-1");
    expect(loaded.props.find((p) => p.id === "prop-1")?.value).toBe(
      "Legacy Writer Won"
    );
    const pullA = await handleReplicachePull({
      context,
      projectId: "project-1",
      buildId: "build-1",
      request: {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "p-a",
        clientGroupID: "cg-a",
        cookie: null,
      },
    });
    const conflicts = (
      pullA.patch.find(
        (op) => op.op === "put" && op.key === "build/conflicts"
      ) as { op: "put"; key: string; value: Record<string, unknown> }
    ).value;
    expect(conflicts["client-a:2"]).toMatchObject({
      code: "version_mismatched",
      transactionId: "tx-a2-stale-after-legacy",
    });
  });
});
