import { describe, test, expect } from "vitest";
import {
  createTestServer,
  db,
  json,
  empty,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  AuthorizationError,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { defaultPlanFeatures } from "@webstudio-is/plans";
import { accept, cancel, create, __testing__ } from "./notification";

const { describeNotification } = __testing__;

describe("describeNotification", () => {
  test("workspace invite with workspace name and relation", () => {
    expect(
      describeNotification({
        type: "workspaceInvite",
        senderLabel: "Alice",
        workspaceName: "Design Team",
        invite: { workspaceId: "ws-1", relation: "editors" },
      })
    ).toBe('Alice invited you to "Design Team" as editor');
  });

  test("workspace invite without workspace name falls back", () => {
    expect(
      describeNotification({
        type: "workspaceInvite",
        senderLabel: "Bob",
        workspaceName: undefined,
        invite: { workspaceId: "ws-1", relation: "viewers" },
      })
    ).toBe('Bob invited you to "a workspace" as viewer');
  });

  test("workspace invite with administrators relation", () => {
    expect(
      describeNotification({
        type: "workspaceInvite",
        senderLabel: "Carol",
        workspaceName: "Acme",
        invite: { workspaceId: "ws-1", relation: "administrators" },
      })
    ).toBe('Carol invited you to "Acme" as admin');
  });

  test("workspace invite with builders relation", () => {
    expect(
      describeNotification({
        type: "workspaceInvite",
        senderLabel: "Dave",
        workspaceName: "Studio",
        invite: { workspaceId: "ws-1", relation: "builders" },
      })
    ).toBe('Dave invited you to "Studio" as builder');
  });

  test("workspace invite type without invite payload returns generic", () => {
    expect(
      describeNotification({
        type: "workspaceInvite",
        senderLabel: "Eve",
      })
    ).toBe("You have a new notification");
  });

  test("project transfer with project title", () => {
    expect(
      describeNotification({
        type: "projectTransfer",
        senderLabel: "Frank",
        projectTitle: "My Portfolio",
      })
    ).toBe('Frank wants to transfer "My Portfolio" to you');
  });

  test("project transfer without project title falls back", () => {
    expect(
      describeNotification({
        type: "projectTransfer",
        senderLabel: "Grace",
        projectTitle: undefined,
      })
    ).toBe('Grace wants to transfer "a project" to you');
  });

  test("unknown type returns generic message", () => {
    expect(
      describeNotification({
        type: "unknownType",
        senderLabel: "Someone",
      })
    ).toBe("You have a new notification");
  });
});

// ---------------------------------------------------------------------------
// accept() — domain guard (MSW integration)
// Verifies the correct table and filter are used in the ProjectDomain query.
// ---------------------------------------------------------------------------

const server = createTestServer();

const makeAcceptCtx = (
  planOverrides: Partial<typeof defaultPlanFeatures> = {}
): AppContext =>
  ({
    authorization: { type: "user", userId: "recipient-1" },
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

const notificationRow = {
  id: "notif-1",
  type: "projectTransfer",
  status: "pending",
  senderId: "sender-1",
  recipientId: "recipient-1",
  createdAt: new Date(Date.now() - 1000).toISOString(),
  respondedAt: null,
  payload: { projectId: "proj-1" },
};

/** Handlers shared by all accept() tests: notification load + claim */
const baseHandlers = [
  db.get("Notification", () => json(notificationRow)),
  db.patch("Notification", () => json({ id: "notif-1" })),
  // existence check — project exists, sender owns it
  db.get("Project", () => json({ id: "proj-1", userId: "sender-1" })),
  // receiver's project count — 0 projects owned
  db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
];

describe("accept — domain guard (msw)", () => {
  test("throws when free receiver tries to accept a project with a custom domain", async () => {
    server.use(
      ...baseHandlers,
      // ProjectDomain count — 1 domain attached
      db.head("ProjectDomain", ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("projectId")).toBe("eq.proj-1");
        return empty({ headers: { "Content-Range": "*/1" } });
      })
    );

    const ctx = makeAcceptCtx({
      maxDomainsAllowedPerUser: 0,
      maxProjectsAllowedPerUser: 100,
    });

    await expect(accept({ notificationId: "notif-1" }, ctx)).rejects.toThrow(
      "custom domains attached"
    );
  });

  test("succeeds when free receiver accepts a project with no custom domains", async () => {
    server.use(
      ...baseHandlers,
      // ProjectDomain count — 0 domains
      db.head("ProjectDomain", () =>
        empty({ headers: { "Content-Range": "*/0" } })
      ),
      // default workspace lookup
      db.get("Workspace", () => json({ id: "ws-1" })),
      // project reassign
      db.patch("Project", () => json({ id: "proj-1" }))
    );

    const ctx = makeAcceptCtx({
      maxDomainsAllowedPerUser: 0,
      maxProjectsAllowedPerUser: 100,
    });

    await expect(
      accept({ notificationId: "notif-1" }, ctx)
    ).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// cancel() — owner-scoped, non-expired, race-safe (MSW integration)
// ---------------------------------------------------------------------------

const makeSenderCtx = (userId = "sender-1"): AppContext =>
  ({
    ...makeAcceptCtx(),
    authorization: { type: "user", userId },
  }) as unknown as AppContext;

describe("cancel (msw)", () => {
  test("throws AuthorizationError for non-user auth", async () => {
    const ctx = {
      ...makeSenderCtx(),
      authorization: { type: "anonymous" },
    } as unknown as AppContext;

    await expect(cancel({ notificationId: "notif-1" }, ctx)).rejects.toThrow(
      AuthorizationError
    );
  });

  test("cancels sender's own pending notification with atomic filters", async () => {
    let capturedUrl: URL | undefined;
    let capturedBody: Record<string, unknown> | undefined;

    server.use(
      db.patch("Notification", async ({ request }) => {
        capturedUrl = new URL(request.url);
        capturedBody = (await request.json()) as Record<string, unknown>;
        return json({ id: "notif-1" });
      })
    );

    await expect(
      cancel({ notificationId: "notif-1" }, makeSenderCtx("sender-1"))
    ).resolves.toBeUndefined();

    expect(capturedUrl?.searchParams.get("id")).toBe("eq.notif-1");
    expect(capturedUrl?.searchParams.get("senderId")).toBe("eq.sender-1");
    expect(capturedUrl?.searchParams.get("status")).toBe("eq.pending");
    expect(capturedBody?.status).toBe("declined");
    expect(typeof capturedBody?.respondedAt).toBe("string");
  });

  test("throws when notification is not owned by sender or already acted on", async () => {
    server.use(db.patch("Notification", () => json(null)));

    await expect(
      cancel({ notificationId: "notif-1" }, makeSenderCtx("other-user"))
    ).rejects.toThrow("Notification not found or already acted on");
  });

  test("does not allow both accept and cancel to succeed in a race", async () => {
    const state: {
      status: "pending" | "accepted" | "declined";
      projectReassigned: boolean;
    } = {
      status: "pending",
      projectReassigned: false,
    };

    server.use(
      db.get("Notification", () =>
        json({ ...notificationRow, status: state.status })
      ),
      db.patch("Notification", async ({ request }) => {
        const url = new URL(request.url);
        const body = (await request.json()) as { status?: string };
        // Enforce the atomic WHERE status = 'pending' check in the mock DB
        if (url.searchParams.get("status") === "eq.pending") {
          if (state.status !== "pending") {
            return json(null);
          }
          if (body.status === "accepted" || body.status === "declined") {
            state.status = body.status;
          }
          return json({ id: notificationRow.id });
        }
        return json({ id: notificationRow.id });
      }),
      db.get("Project", () => json({ id: "proj-1", userId: "sender-1" })),
      db.head("Project", () => empty({ headers: { "Content-Range": "*/0" } })),
      db.get("Workspace", () => json({ id: "ws-1" })),
      db.patch("Project", () => {
        state.projectReassigned = true;
        return json({ id: "proj-1" });
      })
    );

    const [cancelOutcome, acceptOutcome] = await Promise.allSettled([
      cancel({ notificationId: "notif-1" }, makeSenderCtx("sender-1")),
      accept(
        { notificationId: "notif-1" },
        makeAcceptCtx({ maxDomainsAllowedPerUser: 5 })
      ),
    ]);

    const fulfilled = [cancelOutcome, acceptOutcome].filter(
      (r) => r.status === "fulfilled"
    );
    const rejected = [cancelOutcome, acceptOutcome].filter(
      (r) => r.status === "rejected"
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (state.status === "declined") {
      expect(state.projectReassigned).toBe(false);
    } else {
      expect(state.status).toBe("accepted");
      expect(state.projectReassigned).toBe(true);
    }
  });

  test("canceled transfer no longer blocks creating a new transfer for the project", async () => {
    const rows = [
      {
        id: "notif-1",
        type: "projectTransfer",
        status: "pending",
        senderId: "sender-1",
        recipientId: "recipient-1",
        createdAt: new Date(Date.now() - 1000).toISOString(),
        payload: { projectId: "proj-1" },
      },
    ];

    server.use(
      db.patch("Notification", async ({ request }) => {
        const url = new URL(request.url);
        const body = (await request.json()) as { status?: string };
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const senderId = url.searchParams.get("senderId")?.replace(/^eq\./, "");
        const statusFilter = url.searchParams
          .get("status")
          ?.replace(/^eq\./, "");
        const match = rows.find(
          (r) =>
            r.id === id &&
            r.senderId === senderId &&
            (statusFilter === undefined || r.status === statusFilter)
        );
        if (!match) {
          return json(null);
        }
        if (body.status !== undefined) {
          match.status = body.status;
        }
        return json({ id: match.id });
      }),
      db.get("Notification", ({ request }) => {
        const url = new URL(request.url);
        const statusFilter = url.searchParams
          .get("status")
          ?.replace(/^eq\./, "");
        const matched =
          statusFilter === undefined
            ? rows
            : rows.filter((r) => r.status === statusFilter);
        if (url.searchParams.get("select") === "id") {
          return json(matched[0] ?? null);
        }
        return json(matched);
      }),
      db.post("Notification", async ({ request }) => {
        const body = (await request.json()) as (typeof rows)[number];
        const inserted = { ...body, createdAt: new Date().toISOString() };
        rows.push(inserted);
        return json(inserted, { status: 201 });
      })
    );

    const ctx = makeSenderCtx("sender-1");
    await cancel({ notificationId: "notif-1" }, ctx);

    const newNotificationId = await create(
      {
        type: "projectTransfer",
        recipientId: "recipient-2",
        payload: { projectId: "proj-1" },
      },
      ctx
    );

    expect(newNotificationId).toBeTruthy();
    expect(newNotificationId).not.toBe("notif-1");
  });
});
