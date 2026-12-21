import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createTestServer,
  db,
  json,
  empty,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  authorizeProject,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { defaultPlanFeatures } from "@webstudio-is/plans";
import { createMemoryJsonObjectStore } from "@webstudio-is/asset-uploader/server";
import {
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  commitBuildSnapshotWrite,
  resolveBuildRowPayload,
} from "@webstudio-is/project-build/server";
import { clone, create, loadById, ProjectNotFoundError } from "./project";
import { projectRouter } from "../trpc/project-router";

const server = createTestServer();

const createContext = (
  planOverrides: Partial<typeof defaultPlanFeatures> = {}
): AppContext =>
  ({
    authorization: { type: "user", userId: "owner-1" },
    planFeatures: defaultPlanFeatures,
    purchases: [],
    trpcCache: new Map(),
    domain: {},
    deployment: {},
    entri: {},
    ...testContext,
    createTokenContext: () => {},
    getOwnerPlanFeatures: async () => ({
      ...defaultPlanFeatures,
      ...planOverrides,
    }),
  }) as unknown as AppContext;

describe("create — maxProjectsAllowedPerUser guard", () => {
  test("throws when owner is at the project limit", async () => {
    server.use(
      // Project count HEAD — owner already has 100 projects
      db.head("Project", () => empty({ headers: { "Content-Range": "*/100" } }))
    );

    const ctx = createContext({ maxProjectsAllowedPerUser: 100 });

    await expect(create({ title: "New Project" }, ctx)).rejects.toThrow(
      "You've reached the project limit"
    );
  });

  test("proceeds when owner is under the project limit", async () => {
    const projectRow = {
      id: "proj-new",
      title: "New Project",
      userId: "owner-1",
      workspaceId: null,
      domain: "new-project",
      isDeleted: false,
    };

    server.use(
      // Project count HEAD — owner has 99 projects, limit is 100
      db.head("Project", () => empty({ headers: { "Content-Range": "*/99" } })),
      // Project insert
      db.post("Project", () => json([projectRow], { status: 201 })),
      // Project update (assign userId)
      db.patch("Project", () => json(projectRow)),
      // createBuild inserts into Build table
      db.post("Build", () => empty({ status: 201 }))
    );

    const ctx = createContext({ maxProjectsAllowedPerUser: 100 });

    const result = await create({ title: "New Project" }, ctx);
    expect(result).toMatchObject({ id: "proj-new", title: "New Project" });
  });

  test("does not insert an orphaned Project row when R2 snapshot staging fails during project creation", async () => {
    const projectInserts: unknown[] = [];
    const buildInserts: unknown[] = [];

    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        projectInserts.push(await request.json());
        return json([{ id: "should-not-insert" }], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        buildInserts.push(await request.json());
        return empty({ status: 201 });
      })
    );

    const baseStore = createMemoryJsonObjectStore();
    const ctx = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: {
          ...baseStore,
          putIfAbsent: async () => {
            throw new Error("Object storage PUT failed with status 503");
          },
        },
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;

    await expect(create({ title: "Failing R2 Project" }, ctx)).rejects.toThrow(
      "status 503"
    );
    expect(projectInserts).toHaveLength(0);
    expect(buildInserts).toHaveLength(0);
  });

  test("cleans up staged R2 snapshot when Project insert fails and cleans up unowned Project when Build insert or ownership update fails", async () => {
    // 1. Project insert fails after R2 staging -> R2 candidate deleted immediately
    const store1 = createMemoryJsonObjectStore();
    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", () =>
        json({ code: "23505", message: "duplicate domain" }, { status: 409 })
      )
    );
    const ctx1 = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: store1,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    await expect(create({ title: "Dup Domain" }, ctx1)).rejects.toMatchObject({
      code: "23505",
    });
    expect(store1.objects.size).toBe(0);

    // 2. Build insert fails after Project insert -> unowned Project row deleted
    const store2 = createMemoryJsonObjectStore();
    const projects2 = new Map<string, { id: string; userId: string | null }>();
    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects2.set(body.id, { id: body.id, userId: null });
        return json([projects2.get(body.id)], { status: 201 });
      }),
      db.post("Build", () =>
        json(
          { code: "23503", message: "build insert rejected" },
          { status: 400 }
        )
      ),
      db.get("Build", () => json([])),
      db.delete("Build", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.delete("Project", ({ request }) => {
        const url = new URL(request.url);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const userIdFilter = url.searchParams.get("userId");
        if (
          id &&
          userIdFilter === "is.null" &&
          projects2.get(id)?.userId === null
        ) {
          projects2.delete(id);
          return empty({ headers: { "Content-Range": "0-0/1" } });
        }
        return empty({ headers: { "Content-Range": "*/0" } });
      })
    );
    const ctx2 = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: store2,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    await expect(create({ title: "Build Fails" }, ctx2)).rejects.toMatchObject({
      code: "23503",
    });
    expect(projects2.size).toBe(0);
    expect(store2.objects.size).toBe(0);

    // 3. Ownership PATCH fails definitively -> Build, unowned Project, and R2 snapshot cleaned up
    const store3 = createMemoryJsonObjectStore();
    const projects3 = new Map<string, { id: string; userId: string | null }>();
    const builds3 = new Map<
      string,
      {
        id: string;
        projectId: string;
        snapshotId: string | null;
        snapshotKey: string | null;
      }
    >();
    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects3.set(body.id, { id: body.id, userId: null });
        return json([projects3.get(body.id)], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        const body = (await request.json()) as {
          id: string;
          projectId: string;
          snapshotId?: string | null;
          snapshotKey?: string | null;
        };
        builds3.set(body.id, {
          id: body.id,
          projectId: body.projectId,
          snapshotId: body.snapshotId ?? null,
          snapshotKey: body.snapshotKey ?? null,
        });
        return empty({ status: 201 });
      }),
      db.patch("Project", () =>
        json(
          { code: "23503", message: "owner update rejected" },
          { status: 400 }
        )
      ),
      db.get("Project", ({ request }) => {
        const id = new URL(request.url).searchParams
          .get("id")
          ?.replace(/^eq\./, "");
        const row = id ? projects3.get(id) : undefined;
        return json(row ? [row] : []);
      }),
      db.get("Build", ({ request }) => {
        const projectId = new URL(request.url).searchParams
          .get("projectId")
          ?.replace(/^eq\./, "");
        return json(
          [...builds3.values()].filter((b) => b.projectId === projectId)
        );
      }),
      db.delete("Build", ({ request }) => {
        const projectId = new URL(request.url).searchParams
          .get("projectId")
          ?.replace(/^eq\./, "");
        let deleted = 0;
        for (const [id, b] of builds3.entries()) {
          if (b.projectId === projectId) {
            builds3.delete(id);
            deleted += 1;
          }
        }
        return empty({
          headers: {
            "Content-Range":
              deleted > 0 ? `0-${deleted - 1}/${deleted}` : "*/0",
          },
        });
      }),
      db.delete("Project", ({ request }) => {
        const url = new URL(request.url);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const userIdFilter = url.searchParams.get("userId");
        if (
          id &&
          userIdFilter === "is.null" &&
          projects3.get(id)?.userId === null
        ) {
          projects3.delete(id);
          return empty({ headers: { "Content-Range": "0-0/1" } });
        }
        return empty({ headers: { "Content-Range": "*/0" } });
      })
    );
    const ctx3 = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: store3,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    await expect(
      create({ title: "Owner Patch Fails" }, ctx3)
    ).rejects.toMatchObject({
      code: "23503",
    });
    expect(projects3.size).toBe(0);
    expect(builds3.size).toBe(0);
    expect(store3.objects.size).toBe(0);
  });

  test("does not delete a live project or its Build/snapshot if ownership PATCH times out after actually committing", async () => {
    const store = createMemoryJsonObjectStore();
    const projects = new Map<string, { id: string; userId: string | null }>();
    const builds = new Map<
      string,
      {
        id: string;
        projectId: string;
        snapshotId: string | null;
        snapshotKey: string | null;
      }
    >();
    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects.set(body.id, { id: body.id, userId: null });
        return json([projects.get(body.id)], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        const body = (await request.json()) as {
          id: string;
          projectId: string;
          snapshotId?: string | null;
          snapshotKey?: string | null;
        };
        builds.set(body.id, {
          id: body.id,
          projectId: body.projectId,
          snapshotId: body.snapshotId ?? null,
          snapshotKey: body.snapshotKey ?? null,
        });
        return empty({ status: 201 });
      }),
      db.patch("Project", async ({ request }) => {
        // Simulate server committing userId before gateway returns 504
        const id = new URL(request.url).searchParams
          .get("id")
          ?.replace(/^eq\./, "");
        const body = (await request.json()) as { userId: string | null };
        if (id && projects.has(id)) {
          projects.set(id, { id, userId: body.userId });
        }
        return json({ message: "Gateway Timeout" }, { status: 504 });
      }),
      db.get("Project", ({ request }) => {
        const id = new URL(request.url).searchParams
          .get("id")
          ?.replace(/^eq\./, "");
        const row = id ? projects.get(id) : undefined;
        return json(row ? [row] : []);
      })
    );
    const ctx = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    await expect(
      create({ title: "Committed Before 504" }, ctx)
    ).rejects.toMatchObject({
      message: "Gateway Timeout",
    });
    expect(projects.size).toBe(1);
    expect([...projects.values()][0].userId).toBe("owner-1");
    expect(builds.size).toBe(1);
    expect(store.objects.size).toBe(1);
  });

  test("deletes newly committed R2 snapshot before deleting Build/Project when Build insert returns an uncertain error", async () => {
    const baseStore = createMemoryJsonObjectStore();
    const operations: string[] = [];
    const store = {
      ...baseStore,
      delete: async (key: string) => {
        operations.push(`r2.delete:${key}`);
        return await baseStore.delete(key);
      },
    };
    const projects = new Map<string, { id: string; userId: string | null }>();
    const builds = new Map<
      string,
      {
        id: string;
        projectId: string;
        snapshotId: string | null;
        snapshotKey: string | null;
      }
    >();
    let buildProbeCalls = 0;

    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects.set(body.id, { id: body.id, userId: null });
        return json([projects.get(body.id)], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        // Postgres commits Build row, then PostgREST returns an uncertain 504
        const body = (await request.json()) as {
          id: string;
          projectId: string;
          snapshotId?: string | null;
          snapshotKey?: string | null;
        };
        builds.set(body.id, {
          id: body.id,
          projectId: body.projectId,
          snapshotId: body.snapshotId ?? null,
          snapshotKey: body.snapshotKey ?? null,
        });
        return json({ message: "Gateway Timeout" }, { status: 504 });
      }),
      db.get("Build", ({ request }) => {
        const url = new URL(request.url);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        if (id !== undefined) {
          // commitBuildSnapshotWrite probe fails so createBuild throws with ownershipUpdateAttempted=false
          buildProbeCalls += 1;
          return json({ message: "Probe 503" }, { status: 503 });
        }
        const projectId = url.searchParams
          .get("projectId")
          ?.replace(/^eq\./, "");
        return json(
          [...builds.values()].filter((b) => b.projectId === projectId)
        );
      }),
      db.delete("Build", ({ request }) => {
        operations.push("db.delete.Build");
        const projectId = new URL(request.url).searchParams
          .get("projectId")
          ?.replace(/^eq\./, "");
        let deleted = 0;
        for (const [id, b] of builds.entries()) {
          if (b.projectId === projectId) {
            builds.delete(id);
            deleted += 1;
          }
        }
        return empty({
          headers: {
            "Content-Range":
              deleted > 0 ? `0-${deleted - 1}/${deleted}` : "*/0",
          },
        });
      }),
      db.delete("Project", ({ request }) => {
        operations.push("db.delete.Project");
        const url = new URL(request.url);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const userIdFilter = url.searchParams.get("userId");
        if (
          id &&
          userIdFilter === "is.null" &&
          projects.get(id)?.userId === null
        ) {
          projects.delete(id);
          return empty({ headers: { "Content-Range": "0-0/1" } });
        }
        return empty({ headers: { "Content-Range": "*/0" } });
      })
    );

    const ctx = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;

    await expect(
      create({ title: "Uncertain Build Insert" }, ctx)
    ).rejects.toMatchObject({ message: "Gateway Timeout" });

    expect(buildProbeCalls).toBe(1);
    expect(baseStore.objects.size).toBe(0);
    expect(builds.size).toBe(0);
    expect(projects.size).toBe(0);
    // R2 deletion must precede DB row deletion so a failed R2 delete never erases the pointer
    expect(operations[0]).toMatch(/^r2\.delete:builds\//);
    expect(operations.slice(1)).toEqual([
      "db.delete.Build",
      "db.delete.Project",
    ]);
  });

  test("preserves Build/Project rows and snapshot pointers when cleanup Build lookup or R2 delete fails", async () => {
    // 1. Cleanup Build lookup errors -> must NOT delete Build/Project rows
    const store1 = createMemoryJsonObjectStore();
    const projects1 = new Map<string, { id: string; userId: string | null }>();
    const builds1 = new Map<
      string,
      {
        id: string;
        projectId: string;
        snapshotId: string | null;
        snapshotKey: string | null;
      }
    >();
    let buildDeletes1 = 0;
    let projectDeletes1 = 0;

    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects1.set(body.id, { id: body.id, userId: null });
        return json([projects1.get(body.id)], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        const body = (await request.json()) as {
          id: string;
          projectId: string;
          snapshotId?: string | null;
          snapshotKey?: string | null;
        };
        builds1.set(body.id, {
          id: body.id,
          projectId: body.projectId,
          snapshotId: body.snapshotId ?? null,
          snapshotKey: body.snapshotKey ?? null,
        });
        return json({ message: "Gateway Timeout" }, { status: 504 });
      }),
      db.get("Build", () =>
        json({ message: "Build query unavailable" }, { status: 503 })
      ),
      db.delete("Build", () => {
        buildDeletes1 += 1;
        return empty({ headers: { "Content-Range": "*/0" } });
      }),
      db.delete("Project", () => {
        projectDeletes1 += 1;
        return empty({ headers: { "Content-Range": "*/0" } });
      })
    );

    const ctx1 = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: store1,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;

    await expect(
      create({ title: "Cleanup Query Fails" }, ctx1)
    ).rejects.toMatchObject({ message: "Gateway Timeout" });
    expect(buildDeletes1).toBe(0);
    expect(projectDeletes1).toBe(0);
    expect(builds1.size).toBe(1);
    expect(projects1.size).toBe(1);
    expect(store1.objects.size).toBe(1);

    // 2. R2 delete fails during cleanup after definitive ownership PATCH rejection ->
    // must NOT delete Build/Project rows and erase the only discoverable object key
    const baseStore2 = createMemoryJsonObjectStore();
    const projects2 = new Map<string, { id: string; userId: string | null }>();
    const builds2 = new Map<
      string,
      {
        id: string;
        projectId: string;
        snapshotId: string | null;
        snapshotKey: string | null;
      }
    >();
    let buildDeletes2 = 0;
    let projectDeletes2 = 0;

    server.use(
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.post("Project", async ({ request }) => {
        const body = (await request.json()) as { id: string };
        projects2.set(body.id, { id: body.id, userId: null });
        return json([projects2.get(body.id)], { status: 201 });
      }),
      db.post("Build", async ({ request }) => {
        const body = (await request.json()) as {
          id: string;
          projectId: string;
          snapshotId?: string | null;
          snapshotKey?: string | null;
        };
        builds2.set(body.id, {
          id: body.id,
          projectId: body.projectId,
          snapshotId: body.snapshotId ?? null,
          snapshotKey: body.snapshotKey ?? null,
        });
        return empty({ status: 201 });
      }),
      db.patch("Project", () =>
        json(
          { code: "23503", message: "owner update rejected" },
          { status: 400 }
        )
      ),
      db.get("Project", ({ request }) => {
        const id = new URL(request.url).searchParams
          .get("id")
          ?.replace(/^eq\./, "");
        const row = id ? projects2.get(id) : undefined;
        return json(row ? [row] : []);
      }),
      db.get("Build", ({ request }) => {
        const projectId = new URL(request.url).searchParams
          .get("projectId")
          ?.replace(/^eq\./, "");
        return json(
          [...builds2.values()].filter((b) => b.projectId === projectId)
        );
      }),
      db.delete("Build", () => {
        buildDeletes2 += 1;
        return empty({ headers: { "Content-Range": "*/0" } });
      }),
      db.delete("Project", () => {
        projectDeletes2 += 1;
        return empty({ headers: { "Content-Range": "*/0" } });
      })
    );

    const ctx2 = {
      ...createContext({ maxProjectsAllowedPerUser: 100 }),
      buildStorage: {
        store: {
          ...baseStore2,
          delete: async () => {
            throw new Error("R2 DELETE 503");
          },
        },
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;

    await expect(
      create({ title: "R2 Delete Fails On Rollback" }, ctx2)
    ).rejects.toMatchObject({ code: "23503" });
    expect(buildDeletes2).toBe(0);
    expect(projectDeletes2).toBe(0);
    expect(builds2.size).toBe(1);
    expect(projects2.size).toBe(1);
    expect(baseStore2.objects.size).toBe(1);
  });
});

describe("loadById", () => {
  beforeEach(() => {
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  test("treats an absent project as an explicit not-found result", async () => {
    server.use(db.get("Project", () => json([])));
    const result = loadById("missing-project", createContext());
    await expect(result).rejects.toBeInstanceOf(ProjectNotFoundError);
    await expect(result).rejects.toMatchObject({
      code: "NOT_FOUND",
      cause: { webstudioCode: "NOT_FOUND" },
    });
  });

  test("returns the unique project with its optional static build", async () => {
    server.use(
      db.get("Project", () =>
        json([{ id: "project-1", latestStaticBuild: [] }])
      )
    );
    await expect(loadById("project-1", createContext())).resolves.toMatchObject(
      { id: "project-1", latestStaticBuild: null }
    );
  });

  test("preserves database failures instead of reporting a missing project", async () => {
    server.use(
      db.get("Project", () =>
        json(
          { code: "08006", message: "Database unavailable" },
          { status: 503 }
        )
      )
    );
    await expect(loadById("project-1", createContext())).rejects.toMatchObject({
      code: "08006",
    });
  });
});

describe("clone & restore — atomic Build snapshot adoption and crash-gap protection", () => {
  beforeEach(() => {
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(true);
    vi.spyOn(authorizeProject, "getProjectPermit").mockResolvedValue("build");
  });
  afterEach(() => vi.restoreAllMocks());

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  const createMigratedSourceSetup = async () => {
    const store = createMemoryJsonObjectStore();
    const sourceSnapshotId = "00000000-0000-4000-8000-111111111111";
    const sourcePayload = {
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      pages: '{"homePage":{"id":"home-source"}}',
      instances: '[{"id":"root","children":[{"type":"text","value":"hi"}]}]',
      marketplaceProduct: '{"name":"Cloned Template"}',
    };
    await commitBuildSnapshotWrite({
      context: createContext(),
      buildStorage: { store, writeEnabled: true, keyPrefix: "builds" },
      buildId: "source-build",
      projectId: "source-proj",
      version: 4,
      lastTransactionId: "tx-4",
      payload: sourcePayload,
      snapshotId: sourceSnapshotId,
      runPostCommitGc: false,
      commit: async () => ({ error: null, committed: true }),
    });

    const sourceBuildRow = {
      id: "source-build",
      projectId: "source-proj",
      version: 4,
      lastTransactionId: "tx-4" as string | null,
      snapshotId: sourceSnapshotId as string | null,
      snapshotKey: null as string | null,
      deployment: null,
      publishStatus: "PENDING",
      isCleaned: false,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      marketplaceProduct: sourcePayload.marketplaceProduct,
    };

    return { store, sourceSnapshotId, sourcePayload, sourceBuildRow };
  };

  test("clones a migrated SQL-cleaned Build in ONE atomic clone_project RPC after staging verified R2 snapshotId", async () => {
    const { store, sourceSnapshotId, sourcePayload, sourceBuildRow } =
      await createMigratedSourceSetup();

    let clonedBuildRow: typeof sourceBuildRow | undefined;
    let buildPatchCalls = 0;

    server.use(
      db.get("Project", () =>
        json([
          {
            id: "source-proj",
            title: "Source",
            userId: "owner-1",
            workspaceId: null,
            domain: "source",
            isDeleted: false,
            latestStaticBuild: [],
          },
        ])
      ),
      db.get("Build", () => json([sourceBuildRow])),
      db.post("rpc/clone_project", async ({ request }) => {
        const body = (await request.json()) as {
          target_project_id: string;
          target_build_id: string;
          target_snapshot_id: string;
          target_snapshot_key?: string;
          target_payload?: { marketplaceProduct?: string };
        };
        expect(body.target_snapshot_id).toMatch(uuidPattern);
        expect(body.target_snapshot_key).toBeUndefined();
        // Snapshot MUST already exist in R2 under target project prefix before clone_project is invoked
        expect(
          store.objects.has(
            `builds/${body.target_project_id}/${body.target_snapshot_id}.json`
          )
        ).toBe(true);
        clonedBuildRow = {
          ...sourceBuildRow,
          id: body.target_build_id,
          projectId: body.target_project_id,
          version: 0,
          lastTransactionId: null,
          snapshotId: body.target_snapshot_id,
          snapshotKey: null,
          marketplaceProduct: body.target_payload?.marketplaceProduct ?? "{}",
        };
        return json({
          id: body.target_project_id,
          title: "Source (copy)",
          userId: "owner-1",
          workspaceId: null,
          domain: "source-copy",
          isDeleted: false,
        });
      }),
      db.patch("Build", () => {
        buildPatchCalls += 1;
        return json([]);
      })
    );

    const ctx = {
      ...createContext(),
      buildStorage: {
        store,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;

    const result = await clone({ projectId: "source-proj" }, ctx, ctx);
    expect(buildPatchCalls).toBe(0);
    expect(clonedBuildRow).toBeDefined();
    expect(result).toEqual({ id: clonedBuildRow!.projectId });
    expect(clonedBuildRow!.snapshotId).toMatch(uuidPattern);
    expect(clonedBuildRow!.snapshotId).not.toBe(sourceSnapshotId);
    expect(clonedBuildRow!.snapshotKey).toBeNull();
    expect(
      store.objects.has(
        `builds/${clonedBuildRow!.projectId}/${clonedBuildRow!.snapshotId}.json`
      )
    ).toBe(true);
    expect(clonedBuildRow!.marketplaceProduct).toBe(
      sourcePayload.marketplaceProduct
    );

    const resolvedCloned = await resolveBuildRowPayload(
      clonedBuildRow!,
      ctx.buildStorage
    );
    expect(resolvedCloned.pages).toBe(sourcePayload.pages);
    expect(resolvedCloned.instances).toBe(sourcePayload.instances);
  });

  test("clone crash-gap protection: R2 staging failure prevents creating broken project; uncertain RPC error recovers without deleting live snapshot", async () => {
    const { store, sourceBuildRow } = await createMigratedSourceSetup();

    // Case 1: R2 staging failure must fail BEFORE clone_project RPC is called
    let cloneRpcCalled = false;
    const failingPutStore = {
      ...store,
      putIfAbsent: async () => {
        throw new Error("R2 outage during clone");
      },
    };
    server.use(
      db.get("Project", () =>
        json([
          {
            id: "source-proj",
            title: "Source",
            userId: "owner-1",
            workspaceId: null,
            domain: "source",
            isDeleted: false,
            latestStaticBuild: [],
          },
        ])
      ),
      db.get("Build", () => json([sourceBuildRow])),
      db.post("rpc/clone_project", () => {
        cloneRpcCalled = true;
        return json({ id: "should-not-create" });
      })
    );
    const failCtx = {
      ...createContext(),
      buildStorage: {
        store: failingPutStore,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    await expect(
      clone({ projectId: "source-proj" }, failCtx, failCtx)
    ).rejects.toThrow("R2 outage during clone");
    expect(cloneRpcCalled).toBe(false);

    // Case 2: clone_project actually commits, then returns HTTP 502 (uncertain) -> recovers without deleting snapshot
    let committedClonedBuild: typeof sourceBuildRow | undefined;
    server.use(
      db.get("Build", ({ request }) => {
        const url = new URL(request.url);
        const requestedId = url.searchParams.get("id")?.replace("eq.", "");
        if (
          committedClonedBuild !== undefined &&
          requestedId === committedClonedBuild.id
        ) {
          return json([committedClonedBuild]);
        }
        return json([sourceBuildRow]);
      }),
      db.post("rpc/clone_project", async ({ request }) => {
        const body = (await request.json()) as {
          target_project_id: string;
          target_build_id: string;
          target_snapshot_id: string;
        };
        committedClonedBuild = {
          ...sourceBuildRow,
          id: body.target_build_id,
          projectId: body.target_project_id,
          version: 0,
          lastTransactionId: null,
          snapshotId: body.target_snapshot_id,
          snapshotKey: null,
        };
        return json({ message: "502 after clone commit" }, { status: 502 });
      })
    );

    const okCtx = {
      ...createContext(),
      buildStorage: {
        store,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    const recovered = await clone({ projectId: "source-proj" }, okCtx, okCtx);
    expect(committedClonedBuild).toBeDefined();
    expect(recovered).toEqual({ id: committedClonedBuild!.projectId });
    expect(
      store.objects.has(
        `builds/${committedClonedBuild!.projectId}/${committedClonedBuild!.snapshotId}.json`
      )
    ).toBe(true);
  });

  test("restoreDevelopmentBuild stages verified snapshotId before single atomic CAS with monotonic version and protects against R2 failure and commit uncertainty", async () => {
    const store = createMemoryJsonObjectStore();
    const prodSnapshotId = "00000000-0000-4000-8000-222222222222";
    const prodPayload = {
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      pages: '{"homePage":{"id":"restored-home"}}',
      instances: '[{"id":"restored-root","children":[]}]',
      marketplaceProduct: '{"name":"Restored Template"}',
    };
    await commitBuildSnapshotWrite({
      context: createContext(),
      buildStorage: { store, writeEnabled: true, keyPrefix: "builds" },
      buildId: "prod-build",
      projectId: "proj-1",
      version: 2,
      lastTransactionId: "tx-2",
      payload: prodPayload,
      snapshotId: prodSnapshotId,
      runPostCommitGc: false,
      commit: async () => ({ error: null, committed: true }),
    });

    const prodRow = {
      id: "prod-build",
      projectId: "proj-1",
      version: 2,
      lastTransactionId: "tx-2",
      snapshotId: prodSnapshotId as string | null,
      snapshotKey: null as string | null,
      deployment: '{"destination":"saas","domains":["example.com"]}',
      publishStatus: "PUBLISHED",
      isCleaned: false,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
      marketplaceProduct: prodPayload.marketplaceProduct,
    };

    let devRow = {
      ...prodRow,
      id: "dev-build",
      version: 5,
      lastTransactionId: "tx-5",
      snapshotId: null as string | null,
      snapshotKey: "builds/proj-1/dev-build/000000000005/abcd1234.json" as
        | string
        | null,
      deployment: null as string | null,
    };

    let restoreRpcCalled = false;
    let simulateUncertain502 = false;

    server.use(
      db.get("Build", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("id") === "eq.prod-build") {
          return json([prodRow]);
        }
        return json([devRow]);
      }),
      db.post("rpc/restore_development_build", () => {
        restoreRpcCalled = true;
        return json("OK");
      }),
      db.patch("Build", async ({ request }) => {
        const patch = (await request.json()) as Partial<typeof devRow>;
        // Candidate snapshot MUST already exist in R2 before Postgres CAS runs
        expect(patch.snapshotId).toMatch(uuidPattern);
        expect(patch.snapshotKey).toBeNull();
        expect(
          store.objects.has(`builds/proj-1/${patch.snapshotId}.json`)
        ).toBe(true);
        devRow = { ...devRow, ...patch };
        if (simulateUncertain502) {
          return json({ message: "502 after restore commit" }, { status: 502 });
        }
        return empty({ headers: { "Content-Range": "0-0/1" } });
      })
    );

    // 1. R2 failure before DB commit leaves devRow untouched
    const failingCtx = {
      ...createContext(),
      buildStorage: {
        store: {
          ...store,
          putIfAbsent: async () => {
            throw new Error("R2 down during restore");
          },
        },
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    const failCaller = projectRouter.createCaller(failingCtx);
    const failedRestore = await failCaller.restoreDevelopmentBuild({
      projectId: "proj-1",
      fromBuildId: "prod-build",
    });
    expect(failedRestore).toMatchObject({ success: false });
    expect(devRow.version).toBe(5);
    expect(restoreRpcCalled).toBe(false);

    // 2. Successful restore advances version monotonically (5 -> 6, NOT back to 2),
    //    replaces legacy dev snapshotKey with opaque snapshotId, and recovers cleanly
    //    even when Postgres returns uncertain HTTP 502 after commit
    simulateUncertain502 = true;
    const okCtx = {
      ...createContext(),
      buildStorage: {
        store,
        writeEnabled: true,
        keyPrefix: "builds",
      },
    } as unknown as AppContext;
    const okCaller = projectRouter.createCaller(okCtx);
    const restored = await okCaller.restoreDevelopmentBuild({
      projectId: "proj-1",
      fromBuildId: "prod-build",
    });
    expect(restored).toEqual({ success: true });
    expect(restoreRpcCalled).toBe(false);
    expect(devRow.version).toBe(6);
    expect(devRow.snapshotId).toMatch(uuidPattern);
    expect(devRow.snapshotId).not.toBe(prodSnapshotId);
    expect(devRow.snapshotKey).toBeNull();
    expect(store.objects.has(`builds/proj-1/${devRow.snapshotId}.json`)).toBe(
      true
    );

    // Restored dev snapshot verifies cleanly against devRow (buildId="dev-build", version=6)
    const resolvedDev = await resolveBuildRowPayload(
      devRow,
      okCtx.buildStorage
    );
    expect(resolvedDev.pages).toBe(prodPayload.pages);
    expect(resolvedDev.instances).toBe(prodPayload.instances);
  });

  test("clones a legacy full-key snapshotKey source Build into a minimal snapshotId (and materializes SQL in read-only rollback mode)", async () => {
    const { store, sourceSnapshotId, sourcePayload, sourceBuildRow } =
      await createMigratedSourceSetup();
    const legacyKey =
      "builds/source-proj/source-build/000000000004/1234abcd.json";
    const raw = store.objects.get(
      `builds/source-proj/${sourceSnapshotId}.json`
    )!;
    store.objects.clear();
    store.objects.set(legacyKey, raw);

    const legacySourceRow = {
      ...sourceBuildRow,
      snapshotId: null,
      snapshotKey: legacyKey,
    };

    const rpcPayloads: Array<Record<string, unknown>> = [];
    server.use(
      db.get("Project", () =>
        json([
          {
            id: "source-proj",
            title: "Source",
            userId: "owner-1",
            workspaceId: null,
            domain: "source",
            isDeleted: false,
            latestStaticBuild: [],
          },
        ])
      ),
      db.get("Build", () => json([legacySourceRow])),
      db.post("rpc/clone_project", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        rpcPayloads.push(body);
        return json({
          id:
            (body.target_project_id as string | undefined) ?? "cloned-ro-proj",
          title: "Source (copy)",
          userId: "owner-1",
          workspaceId: null,
          domain: "source-copy",
          isDeleted: false,
        });
      })
    );

    // 1. Write-enabled destination stages new snapshotId under cloned project
    const writeCtx = {
      ...createContext(),
      buildStorage: { store, writeEnabled: true, keyPrefix: "builds" },
    } as unknown as AppContext;
    await clone({ projectId: "source-proj" }, writeCtx, writeCtx);
    expect(rpcPayloads[0]?.target_snapshot_id).toMatch(uuidPattern);
    expect(rpcPayloads[0]?.target_snapshot_key).toBeUndefined();
    expect(
      store.objects.has(
        `builds/${rpcPayloads[0]?.target_project_id}/${rpcPayloads[0]?.target_snapshot_id}.json`
      )
    ).toBe(true);

    // 2. Read-only rollback mode materializes verified SQL payload via target_payload
    const readOnlyCtx = {
      ...createContext(),
      buildStorage: { store, writeEnabled: false, keyPrefix: "builds" },
    } as unknown as AppContext;
    await clone({ projectId: "source-proj" }, readOnlyCtx, readOnlyCtx);
    expect(rpcPayloads[1]?.target_snapshot_id).toBeUndefined();
    expect(rpcPayloads[1]?.target_snapshot_key).toBeUndefined();
    expect(rpcPayloads[1]?.target_payload).toMatchObject({
      pages: sourcePayload.pages,
      instances: sourcePayload.instances,
    });
  });
});
