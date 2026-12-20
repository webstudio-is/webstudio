import { describe, expect, test } from "vitest";
import {
  BuildSyncPrototype,
  type BuildDocument,
  type BuildSnapshot,
  type PostgresBuildHead,
  type R2ObjectStore,
  createBuildSyncClient,
} from "./replicache-r2-prototype.test-support";

class TestR2 implements R2ObjectStore {
  readonly objects = new Map<string, BuildSnapshot>();
  available = true;

  get = async (key: string) => {
    if (!this.available) {
      throw new Error("R2 unavailable");
    }
    const snapshot = this.objects.get(key);
    if (snapshot === undefined) {
      throw new Error(`Missing R2 object ${key}`);
    }
    return structuredClone(snapshot);
  };

  putIfAbsent = async (key: string, value: BuildSnapshot) => {
    if (!this.available) {
      throw new Error("R2 unavailable");
    }
    const current = this.objects.get(key);
    if (current !== undefined) {
      if (JSON.stringify(current) !== JSON.stringify(value)) {
        throw new Error("Immutable R2 object has different content");
      }
      return;
    }
    this.objects.set(key, structuredClone(value));
  };
}

class TestPostgresBuildHead implements PostgresBuildHead {
  private head: { version: number; lastTransactionId: string | null } = {
    version: 0,
    lastTransactionId: null,
  };

  get = async () => ({ ...this.head });

  compareAndSet = async (
    expectedVersion: number,
    next: { version: number; lastTransactionId: string | null }
  ) => {
    if (this.head.version !== expectedVersion) {
      return false;
    }
    this.head = { ...next };
    return true;
  };
}

const createPrototype = () => {
  const r2 = new TestR2();
  const initial: BuildSnapshot = {
    version: 0,
    document: {
      children: {
        root: [
          { id: "a", value: "A" },
          { id: "b", value: "B" },
        ],
        other: [{ id: "x", value: "X" }],
      },
    },
    lastMutationIDChanges: {},
    conflicts: {},
  };
  r2.objects.set("builds/build-1/versions/0/legacy", initial);
  const postgres = new TestPostgresBuildHead();
  const server = new BuildSyncPrototype("build-1", r2, postgres);
  return { r2, postgres, server };
};

const getDocument = async (rep: ReturnType<typeof createBuildSyncClient>) =>
  rep.query((tx) => tx.get("build")) as Promise<BuildDocument | undefined>;

describe("Replicache Build storage prototype", () => {
  test("replays a replacement by child ID after a sibling insertion", async () => {
    const { server } = createPrototype();
    const first = createBuildSyncClient("first-client", server);
    const second = createBuildSyncClient("second-client", server);
    await Promise.all([first.pull({ now: true }), second.pull({ now: true })]);

    await first.mutate.insertBefore({
      parentId: "root",
      beforeId: "a",
      child: { id: "new", value: "New" },
    });
    await second.mutate.replaceById({
      parentId: "root",
      childId: "a",
      value: "A updated",
    });
    await Promise.all([first.push({ now: true }), second.push({ now: true })]);
    await Promise.all([first.pull({ now: true }), second.pull({ now: true })]);

    const expected = {
      children: {
        root: [
          { id: "new", value: "New" },
          { id: "a", value: "A updated" },
          { id: "b", value: "B" },
        ],
        other: [{ id: "x", value: "X" }],
      },
    };
    expect(await getDocument(first)).toEqual(expected);
    expect(await getDocument(second)).toEqual(expected);
    await Promise.all([first.close(), second.close()]);
  });

  test("rejects a stale replacement by ID and lets later mutations proceed", async () => {
    const { server } = createPrototype();
    const deletingClient = createBuildSyncClient("deleting-client", server);
    const staleClient = createBuildSyncClient("stale-client", server);
    await Promise.all([
      deletingClient.pull({ now: true }),
      staleClient.pull({ now: true }),
    ]);

    await deletingClient.mutate.deleteById({ parentId: "root", childId: "a" });
    await staleClient.mutate.replaceById({
      parentId: "root",
      childId: "a",
      value: "lost edit",
    });
    await deletingClient.push({ now: true });
    await staleClient.push({ now: true });
    await staleClient.pull({ now: true });

    expect(await getDocument(staleClient)).toEqual({
      children: {
        root: [{ id: "b", value: "B" }],
        other: [{ id: "x", value: "X" }],
      },
    });
    expect(
      await staleClient.query((tx) =>
        tx.get(`conflicts/${staleClient.clientID}/1`)
      )
    ).toMatch(/no longer exists/);

    await staleClient.mutate.replaceById({
      parentId: "root",
      childId: "b",
      value: "B updated",
    });
    await staleClient.push({ now: true });
    await staleClient.pull({ now: true });
    expect(await getDocument(staleClient)).toEqual({
      children: {
        root: [{ id: "b", value: "B updated" }],
        other: [{ id: "x", value: "X" }],
      },
    });
    await Promise.all([deletingClient.close(), staleClient.close()]);
  });

  test("rejects replacement when the child moved to another parent", async () => {
    const { server } = createPrototype();
    const movingClient = createBuildSyncClient("moving-client", server);
    const staleClient = createBuildSyncClient("stale-parent-client", server);
    await Promise.all([
      movingClient.pull({ now: true }),
      staleClient.pull({ now: true }),
    ]);

    await movingClient.mutate.deleteById({ parentId: "root", childId: "a" });
    await movingClient.mutate.insertBefore({
      parentId: "other",
      beforeId: "x",
      child: { id: "a", value: "A moved" },
    });
    await staleClient.mutate.replaceById({
      parentId: "root",
      childId: "a",
      value: "stale edit",
    });
    await movingClient.push({ now: true });
    await staleClient.push({ now: true });
    await staleClient.pull({ now: true });

    expect(await getDocument(staleClient)).toEqual({
      children: {
        root: [{ id: "b", value: "B" }],
        other: [
          { id: "a", value: "A moved" },
          { id: "x", value: "X" },
        ],
      },
    });
    expect(
      await staleClient.query((tx) =>
        tx.get(`conflicts/${staleClient.clientID}/1`)
      )
    ).toMatch(/no longer exists/);
    await Promise.all([movingClient.close(), staleClient.close()]);
  });

  test("retries safely after an R2 object write and after a committed head", async () => {
    const { r2, server } = createPrototype();
    const request = {
      pushVersion: 1 as const,
      schemaVersion: "1",
      profileID: "test-profile",
      clientGroupID: "test-group",
      mutations: [
        {
          id: 1,
          name: "replaceById",
          args: { parentId: "root", childId: "a", value: "A updated" },
          clientID: "retry-client",
          timestamp: 1,
        },
      ],
    };

    server.failAfterObjectWrite = true;
    await expect(server.push(request, "request-1")).rejects.toThrow(
      "Simulated crash after R2 write"
    );

    await server.push(request, "request-1-retry");
    expect(r2.objects.size).toBe(2);

    const nextRequest = {
      ...request,
      mutations: [
        {
          ...request.mutations[0],
          id: 2,
          args: { parentId: "root", childId: "b", value: "B updated" },
        },
      ],
    };
    server.failAfterPostgresCommit = true;
    await expect(server.push(nextRequest, "request-2")).rejects.toThrow(
      "Simulated lost response after Postgres commit"
    );
    await server.push(nextRequest, "request-2-retry");
    const pull = await server.pull(
      {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "test-profile",
        clientGroupID: "test-group",
        cookie: null,
      },
      "pull-1"
    );
    const response = pull.response as {
      cookie: { order: number; version: number };
      patch: unknown[];
      lastMutationIDChanges: Record<string, number>;
    };
    expect(response.cookie).toEqual({ order: 2, version: 2 });
    expect(response.patch).toEqual([
      {
        op: "put",
        key: "build",
        value: {
          children: {
            root: [
              { id: "a", value: "A updated" },
              { id: "b", value: "B updated" },
            ],
            other: [{ id: "x", value: "X" }],
          },
        },
      },
    ]);
    expect(response.lastMutationIDChanges).toEqual({ "retry-client": 2 });
    expect(
      (await r2.get("builds/build-1/versions/2/replicache%3Aretry-client%3A2"))
        .document
    ).toEqual({
      children: {
        root: [
          { id: "a", value: "A updated" },
          { id: "b", value: "B updated" },
        ],
        other: [{ id: "x", value: "X" }],
      },
    });
    expect(r2.objects.size).toBe(3);
  });

  test("does not advance the Postgres head when R2 is unavailable", async () => {
    const { r2, postgres, server } = createPrototype();
    const request = {
      pushVersion: 1 as const,
      schemaVersion: "1",
      profileID: "test-profile",
      clientGroupID: "test-group",
      mutations: [
        {
          id: 1,
          name: "replaceById",
          args: { parentId: "root", childId: "a", value: "A updated" },
          clientID: "outage-client",
          timestamp: 1,
        },
      ],
    };
    r2.available = false;

    await expect(server.push(request, "request-1")).rejects.toThrow(
      "R2 unavailable"
    );
    expect(await postgres.get()).toEqual({
      version: 0,
      lastTransactionId: null,
    });

    r2.available = true;
    await server.push(request, "request-1-retry");
    const pull = await server.pull(
      {
        pullVersion: 1,
        schemaVersion: "1",
        profileID: "test-profile",
        clientGroupID: "test-group",
        cookie: null,
      },
      "pull-1"
    );
    const response = pull.response as { patch: unknown[] };
    expect(response.patch[0]).toEqual({
      op: "put",
      key: "build",
      value: {
        children: {
          root: [
            { id: "a", value: "A updated" },
            { id: "b", value: "B" },
          ],
          other: [{ id: "x", value: "X" }],
        },
      },
    });
  });
});
