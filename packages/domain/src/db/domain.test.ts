import { describe, test, expect } from "vitest";
import {
  createTestServer,
  db,
  json,
  empty,
  testContext,
} from "@webstudio-is/postgrest/testing";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import {
  countTotalDomains,
  create,
  remove,
  updateStatus,
  verify,
} from "./domain";

const server = createTestServer();

const createContext = (overrides: Partial<AppContext> = {}): AppContext =>
  ({
    ...testContext,
    authorization: { type: "user", userId: "owner-1" },
    getOwnerPlanFeatures: () =>
      Promise.resolve({ maxDomainsAllowedPerUser: 5, maxWorkspaces: 20 }),
    domain: {},
    deployment: {
      deploymentTrpc: {
        unpublish: {
          mutate: () => Promise.resolve({ success: true }),
        },
      },
      env: {
        BUILDER_ORIGIN: "https://apps.webstudio.is",
        GITHUB_REF_NAME: "main",
        GITHUB_SHA: undefined,
        PUBLISHER_HOST: "wstd.io",
      },
    },
    entri: {},
    ...overrides,
  }) as unknown as AppContext;

/**
 * hasProjectPermit checks ownership via:
 *   GET /Project?id=eq.{id}&userId=eq.{userId}
 * Returning a row grants access.
 *
 * loadById (called inside domain.create) queries:
 *   GET /Project?id=eq.{id}&isDeleted=eq.false&select=*,...
 * We dispatch on whether the userId param is present.
 */
const projectHandler = db.get("Project", ({ request }) => {
  const url = new URL(request.url);
  if (url.searchParams.has("userId")) {
    // ownership check — confirm user-1 owns proj-1
    return json({ id: "proj-1" });
  }
  // loadById full select
  return json({
    id: "proj-1",
    userId: "owner-1",
    title: "Test",
    domain: "test",
    isDeleted: false,
    previewImageAsset: null,
    latestBuildVirtual: null,
    domainsVirtual: [],
    latestStaticBuild: [],
  });
});

// ---------------------------------------------------------------------------
// countTotalDomains
// Verifies the JOIN-based HEAD query hits the right table and filter.
// ---------------------------------------------------------------------------

describe("countTotalDomains (msw)", () => {
  test("returns count from Content-Range header", async () => {
    server.use(
      db.head("Domain", ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("Project.userId")).toBe("eq.owner-1");
        expect(url.searchParams.get("Project.isDeleted")).toBe("eq.false");
        return empty({ headers: { "Content-Range": "*/3" } });
      })
    );

    const count = await countTotalDomains("owner-1", createContext());
    expect(count).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// create — domain limit guard
// Verifies that reaching maxDomainsAllowedPerUser returns an error without
// touching the Domain or ProjectDomain tables.
// ---------------------------------------------------------------------------

describe("create — domain limit guard (msw)", () => {
  test("returns error when owner is at the domain limit", async () => {
    server.use(
      projectHandler,
      db.head("Domain", () => empty({ headers: { "Content-Range": "*/5" } }))
    );

    const result = await create(
      {
        projectId: "proj-1",
        domain: "example.com",
      },
      createContext()
    );

    expect(result).toEqual({
      success: false,
      error: expect.stringContaining("maximum number of allowed domains"),
    });
  });

  test("creates domain entries when under the limit", async () => {
    server.use(
      projectHandler,
      // countTotalDomains — owner has 0
      db.head("Domain", () => empty({ headers: { "Content-Range": "*/0" } })),
      // upsert into Domain (ignoreDuplicates)
      db.post("Domain", () => empty({ status: 204 })),
      // fetch domain id after upsert
      db.get("Domain", () => json({ id: "domain-id-1" })),
      // insert into ProjectDomain
      db.post("ProjectDomain", () => empty({ status: 201 }))
    );

    const result = await create(
      {
        projectId: "proj-1",
        domain: "example.com",
      },
      createContext()
    );

    expect(result).toEqual({ success: true });
  });

  test("uses project owner's domain limit for workspace member admins", async () => {
    const ownerPlanCalls: string[] = [];
    let projectDomainInserted = false;

    server.use(
      db.get("Project", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.has("userId")) {
          return json(null);
        }
        return json({
          id: "proj-1",
          userId: "owner-1",
          workspaceId: "ws-1",
          title: "Test",
          domain: "test",
          isDeleted: false,
          previewImageAsset: null,
          latestBuildVirtual: null,
          domainsVirtual: [],
          latestStaticBuild: [],
        });
      }),
      db.get("WorkspaceProjectAuthorization", () =>
        json([{ relation: "administrators" }])
      ),
      db.head("Domain", () => empty({ headers: { "Content-Range": "*/1" } })),
      db.post("Domain", () => empty({ status: 204 })),
      db.get("Domain", () => json({ id: "domain-id-1" })),
      db.post("ProjectDomain", () => {
        projectDomainInserted = true;
        return empty({ status: 201 });
      })
    );

    const result = await create(
      {
        projectId: "proj-1",
        domain: "example.com",
      },
      createContext({
        authorization: { type: "user", userId: "member-1" },
        planFeatures: { maxDomainsAllowedPerUser: 0 },
        getOwnerPlanFeatures: (userId: string) => {
          ownerPlanCalls.push(userId);
          return Promise.resolve({
            maxDomainsAllowedPerUser: 5,
            maxWorkspaces: 20,
          });
        },
      } as unknown as Partial<AppContext>)
    );

    expect(result).toEqual({ success: true });
    expect(projectDomainInserted).toBe(true);
    expect(ownerPlanCalls).toEqual(["owner-1"]);
  });
});

const domainLink = db.get("ProjectDomain", () =>
  json({
    txtRecord: "txt-1",
    cname: "example.wstd.io",
    domain: { id: "domain-id-1", domain: "example.com" },
  })
);

describe("remove (msw)", () => {
  test.each([
    "last",
    "shared",
    "cleanup failure",
    "transport failure",
    "unpublish failure",
    "count failure",
  ])("handles %s connection removal", async (scenario) => {
    const events: string[] = [];
    let links = scenario === "shared" ? 2 : 1;
    server.use(
      projectHandler,
      domainLink,
      db.get("Build", () => json([])),
      db.head("ProjectDomain", ({ request }) => {
        expect(new URL(request.url).searchParams.get("domainId")).toBe(
          "eq.domain-id-1"
        );
        if (scenario === "count failure") {
          return json({ message: "failed" }, { status: 500 });
        }
        return empty({ headers: { "Content-Range": `*/${links}` } });
      }),
      db.delete("ProjectDomain", ({ request }) => {
        const params = new URL(request.url).searchParams;
        expect(params.get("domainId")).toBe("eq.domain-id-1");
        expect(params.get("projectId")).toBe("eq.proj-1");
        events.push("detach");
        links -= 1;
        return empty({ status: 204 });
      }),
      db.patch("Domain", () => {
        events.push("reset");
        return empty({ status: 204 });
      })
    );
    const result = await remove(
      { projectId: "proj-1", domainId: "domain-id-1" },
      createContext({
        domain: {
          domainTrpc: {
            remove: {
              mutate: async () => {
                events.push("release");
                if (scenario === "transport failure") {
                  throw new Error("failed");
                }
                return scenario === "cleanup failure"
                  ? { success: false, error: "failed" }
                  : { success: true };
              },
            },
          },
        },
        deployment: {
          ...createContext().deployment,
          deploymentTrpc: {
            unpublish: {
              mutate: async () => {
                events.push("unpublish");
                return scenario === "unpublish failure"
                  ? { success: false, error: "failed" }
                  : { success: true };
              },
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );
    if (scenario === "last") {
      expect(result.success).toBe(true);
      expect(events).toEqual(["unpublish", "release", "detach", "reset"]);
      expect(links).toBe(0);
    } else if (scenario === "shared") {
      expect(result.success).toBe(true);
      expect(events).toEqual(["unpublish", "detach"]);
      expect(links).toBe(1);
    } else {
      expect(result.success).toBe(false);
      expect(events).not.toContain("detach");
      expect(events).not.toContain("reset");
      expect(links).toBe(1);
    }
  });
});

describe("updateStatus (msw)", () => {
  const projectDomain = (overrides: Record<string, unknown> = {}) => ({
    txtRecord: "txt-1",
    domain: {
      id: "domain-id-1",
      domain: "example.com",
      txtRecord: "txt-1",
      status: "INITIALIZING",
      error: null,
      updatedAt: new Date().toISOString(),
      lastStatusCheckAttemptAt: null,
      ...overrides,
    },
  });

  test("does not check a hostname removed from the project", async () => {
    let checked = false;
    server.use(
      projectHandler,
      db.get("ProjectDomain", () => json([]))
    );

    const result = await updateStatus(
      { projectId: "proj-1", domain: "example.com" },
      createContext({
        domain: {
          domainTrpc: {
            getStatus: {
              query: () => {
                checked = true;
                return Promise.resolve({
                  success: true,
                  data: { status: "active" },
                });
              },
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );

    expect(result.success).toBe(false);
    expect(checked).toBe(false);
  });

  test("checks verified domains and updates timestamps for separate purposes", async () => {
    let checked = false;
    let attemptPatch: Record<string, unknown> | undefined;
    let statePatch: Record<string, unknown> | undefined;
    const claimFilters: string[] = [];
    const before = Date.now();
    server.use(
      projectHandler,
      db.get("ProjectDomain", () =>
        json([
          projectDomain({
            updatedAt: new Date(
              Date.now() - 2 * 24 * 60 * 60 * 1000
            ).toISOString(),
            lastStatusCheckAttemptAt: new Date(
              Date.now() - 20 * 60 * 1000
            ).toISOString(),
          }),
        ])
      ),
      db.patch("Domain", async ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("id")).toBe("eq.domain-id-1");
        const patch = (await request.json()) as Record<string, unknown>;
        if ("lastStatusCheckAttemptAt" in patch) {
          attemptPatch = patch;
          const claimFilter = url.searchParams.get("or");
          if (claimFilter !== null) {
            claimFilters.push(claimFilter);
          }
        } else {
          statePatch = patch;
        }
        return json({
          id: "domain-id-1",
          domain: "example.com",
          txtRecord: "txt-1",
          status: statePatch?.status ?? "INITIALIZING",
          error: statePatch?.error ?? null,
          updatedAt: statePatch?.updatedAt ?? new Date().toISOString(),
          lastStatusCheckAttemptAt:
            attemptPatch?.lastStatusCheckAttemptAt ?? null,
        });
      })
    );

    const result = await updateStatus(
      { projectId: "proj-1", domain: "example.com", mode: "automatic" },
      createContext({
        domain: {
          domainTrpc: {
            getStatus: {
              query: () => {
                checked = true;
                return Promise.resolve({
                  success: true,
                  data: { status: "pending" },
                });
              },
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );
    const after = Date.now();

    expect(result.success).toBe(true);
    expect(checked).toBe(true);
    expect(typeof attemptPatch?.lastStatusCheckAttemptAt).toBe("string");
    const cutoffTimestamp = claimFilters[0]
      ?.split("lastStatusCheckAttemptAt.lte.")[1]
      ?.slice(0, -1);
    const cutoffMs = Date.parse(cutoffTimestamp ?? "");
    expect(cutoffMs).toBeGreaterThanOrEqual(before - 15 * 60 * 1000);
    expect(cutoffMs).toBeLessThanOrEqual(after - 15 * 60 * 1000);
    expect(statePatch).toMatchObject({
      status: "PENDING",
      error: null,
    });
    expect(typeof statePatch?.updatedAt).toBe("string");
    const updatedAtMs = Date.parse(statePatch?.updatedAt as string);
    expect(updatedAtMs).toBeGreaterThanOrEqual(before);
    expect(updatedAtMs).toBeLessThanOrEqual(after);
  });

  test.each([
    {
      statusAgeMs: 12 * 60 * 60 * 1000,
      attemptAgeMs: 60 * 1000,
      cooldownMs: 2 * 60 * 1000,
    },
    {
      statusAgeMs: 2 * 24 * 60 * 60 * 1000,
      attemptAgeMs: 3 * 60 * 1000,
      cooldownMs: 15 * 60 * 1000,
    },
    {
      statusAgeMs: 8 * 24 * 60 * 60 * 1000,
      attemptAgeMs: 60 * 1000,
      cooldownMs: 60 * 60 * 1000,
    },
  ])(
    "skips a verified domain within its $cooldownMs ms cooldown",
    async ({ statusAgeMs, attemptAgeMs, cooldownMs }) => {
      let checked = false;
      let attemptClaimed = false;
      let statePatched = false;
      const claimFilters: string[] = [];
      const before = Date.now();
      server.use(
        projectHandler,
        db.get("ProjectDomain", () =>
          json([
            projectDomain({
              updatedAt: new Date(Date.now() - statusAgeMs).toISOString(),
              lastStatusCheckAttemptAt: new Date(
                Date.now() - attemptAgeMs
              ).toISOString(),
            }),
          ])
        ),
        db.patch("Domain", async ({ request }) => {
          const url = new URL(request.url);
          const patch = (await request.json()) as Record<string, unknown>;
          if ("lastStatusCheckAttemptAt" in patch) {
            attemptClaimed = true;
            const claimFilter = url.searchParams.get("or");
            if (claimFilter !== null) {
              claimFilters.push(claimFilter);
            }
            expect(url.searchParams.get("id")).toBe("eq.domain-id-1");
            return json(
              {
                code: "PGRST116",
                details: "The result contains 0 rows",
                hint: null,
                message: "JSON object requested, no rows returned",
              },
              { status: 406 }
            );
          }
          statePatched = true;
          return json(projectDomain().domain);
        })
      );

      const result = await updateStatus(
        { projectId: "proj-1", domain: "example.com", mode: "automatic" },
        createContext({
          domain: {
            domainTrpc: {
              getStatus: {
                query: () => {
                  checked = true;
                  return Promise.resolve({
                    success: true,
                    data: { status: "active" },
                  });
                },
              },
            },
          },
        } as unknown as Partial<AppContext>)
      );
      const after = Date.now();
      const cutoffTimestamp = claimFilters[0]
        ?.split("lastStatusCheckAttemptAt.lte.")[1]
        ?.slice(0, -1);
      const cutoffMs = Date.parse(cutoffTimestamp ?? "");

      expect(result.success).toBe(true);
      expect(checked).toBe(false);
      expect(attemptClaimed).toBe(true);
      expect(claimFilters[0]).toContain("lastStatusCheckAttemptAt.is.null");
      expect(claimFilters[0]).toContain("lastStatusCheckAttemptAt.lte.");
      expect(cutoffMs).toBeGreaterThanOrEqual(before - cooldownMs);
      expect(cutoffMs).toBeLessThanOrEqual(after - cooldownMs);
      expect(statePatched).toBe(false);
    }
  );

  test("does not check a domain until its TXT record is verified", async () => {
    let checked = false;
    let patched = false;
    server.use(
      projectHandler,
      db.get("ProjectDomain", () =>
        json([
          {
            ...projectDomain(),
            domain: { ...projectDomain().domain, txtRecord: null },
          },
        ])
      ),
      db.patch("Domain", () => {
        patched = true;
        return json({});
      })
    );

    const result = await updateStatus(
      { projectId: "proj-1", domain: "example.com" },
      createContext({
        domain: {
          domainTrpc: {
            getStatus: {
              query: () => {
                checked = true;
                return Promise.resolve({
                  success: true,
                  data: { status: "active" },
                });
              },
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );

    expect(result.success).toBe(false);
    expect(checked).toBe(false);
    expect(patched).toBe(false);
  });

  test("does not update Domain when provider status read fails", async () => {
    let attemptRecorded = false;
    let stateChanged = false;
    server.use(
      projectHandler,
      db.get("ProjectDomain", () => json([projectDomain()])),
      db.patch("Domain", async ({ request }) => {
        const patch = (await request.json()) as Record<string, unknown>;
        if ("lastStatusCheckAttemptAt" in patch) {
          attemptRecorded = true;
        } else {
          stateChanged = true;
        }
        return json({ ...projectDomain().domain, ...patch });
      })
    );

    const result = await updateStatus(
      { projectId: "proj-1", domain: "example.com" },
      createContext({
        domain: {
          domainTrpc: {
            getStatus: {
              query: () =>
                Promise.resolve({
                  success: false,
                  error: "Provider unavailable",
                }),
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );

    expect(result).toEqual({
      success: false,
      error: "Provider unavailable",
    });
    expect(attemptRecorded).toBe(true);
    expect(stateChanged).toBe(false);
  });
});

describe("verify (msw)", () => {
  test("does not downgrade an already ACTIVE domain to PENDING", async () => {
    const createCalls: Array<{ domain: string; txtRecord: string }> = [];
    let patchBody: unknown;

    server.use(
      projectHandler,
      db.get("ProjectDomain", () =>
        json({
          txtRecord: "txt-1",
          cname: "example.wstd.io",
          domain: {
            id: "domain-id-1",
            domain: "example.com",
            status: "ACTIVE",
            txtRecord: "txt-1",
            error: null,
            lastStatusCheckAttemptAt: new Date().toISOString(),
          },
        })
      ),
      db.patch("Domain", async ({ request }) => {
        expect(new URL(request.url).searchParams.get("id")).toBe(
          "eq.domain-id-1"
        );
        patchBody = await request.json();
        return empty({ status: 204 });
      })
    );

    const result = await verify(
      { projectId: "proj-1", domainId: "domain-id-1" },
      createContext({
        domain: {
          domainTrpc: {
            create: {
              mutate: async (input: { domain: string; txtRecord: string }) => {
                createCalls.push(input);
                return { success: true };
              },
            },
          },
        },
      } as unknown as Partial<AppContext>)
    );

    expect(result).toEqual({ success: true });
    expect(createCalls).toEqual([
      { domain: "example.com", txtRecord: "txt-1" },
    ]);
    expect(patchBody).toEqual({ txtRecord: "txt-1" });
  });

  test.each(["INITIALIZING", "PENDING", "ERROR"] as const)(
    "sets status to PENDING when verifying a %s domain",
    async (initialStatus) => {
      const createCalls: Array<{ domain: string; txtRecord: string }> = [];
      let patchBody: unknown;

      server.use(
        projectHandler,
        db.get("ProjectDomain", () =>
          json({
            txtRecord: "txt-1",
            cname: "example.wstd.io",
            domain: {
              id: "domain-id-1",
              domain: "example.com",
              status: initialStatus,
              txtRecord: null,
              error: initialStatus === "ERROR" ? "old error" : null,
              lastStatusCheckAttemptAt: new Date().toISOString(),
            },
          })
        ),
        db.patch("Domain", async ({ request }) => {
          expect(new URL(request.url).searchParams.get("id")).toBe(
            "eq.domain-id-1"
          );
          patchBody = await request.json();
          return empty({ status: 204 });
        })
      );

      const result = await verify(
        { projectId: "proj-1", domainId: "domain-id-1" },
        createContext({
          domain: {
            domainTrpc: {
              create: {
                mutate: async (input: {
                  domain: string;
                  txtRecord: string;
                }) => {
                  createCalls.push(input);
                  return { success: true };
                },
              },
            },
          },
        } as unknown as Partial<AppContext>)
      );

      expect(result).toEqual({ success: true });
      expect(createCalls).toEqual([
        { domain: "example.com", txtRecord: "txt-1" },
      ]);
      expect(patchBody).toMatchObject({
        txtRecord: "txt-1",
        lastStatusCheckAttemptAt: null,
      });
      if (initialStatus === "ERROR") {
        expect(patchBody).toMatchObject({ error: null });
      } else {
        expect(patchBody).not.toHaveProperty("error");
      }
      expect(typeof (patchBody as { updatedAt?: unknown }).updatedAt).toBe(
        "string"
      );
      if (initialStatus === "PENDING") {
        expect(patchBody).not.toHaveProperty("status");
      } else {
        expect(patchBody).toMatchObject({ status: "PENDING" });
      }
    }
  );
});
