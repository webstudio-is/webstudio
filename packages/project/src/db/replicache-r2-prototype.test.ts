import { describe, expect, test } from "vitest";

// Test-only model of the write-order invariant, not a Replicache endpoint, Durable Object, or R2 adapter.
type BuildSnapshot = {
  version: number;
  document: Record<string, unknown>;
};

type DurableRecord = {
  head: { version: number; key: string };
  lastMutationID: Map<string, number>;
  commitKeys: Map<string, string>;
};

type DurableState = { record: DurableRecord };

type BuildMutation = { type: "append-child"; childId: string };

type PushInput = {
  buildId: string;
  clientGroupID: string;
  clientID: string;
  mutationID: number;
  mutation: BuildMutation;
  failpoint?: "after-r2" | "after-head-commit";
};

class TestR2 {
  objects = new Map<string, BuildSnapshot>();
  available = true;

  putIfAbsent = async (key: string, value: BuildSnapshot) => {
    if (this.available === false) {
      throw new Error("R2 unavailable");
    }
    const existing = this.objects.get(key);
    if (existing !== undefined) {
      if (JSON.stringify(existing) !== JSON.stringify(value)) {
        throw new Error("Commit key has different content");
      }
      return;
    }
    this.objects.set(key, structuredClone(value));
  };

  get = async (key: string) => {
    if (this.available === false) {
      throw new Error("R2 unavailable");
    }
    const value = this.objects.get(key);
    if (value === undefined) {
      throw new Error("Missing R2 object");
    }
    return structuredClone(value);
  };
}

class TestBuildCoordinator {
  private readonly state: DurableState;
  private readonly r2: TestR2;
  private pushQueue: Promise<void> = Promise.resolve();

  constructor(state: DurableState, r2: TestR2) {
    this.state = state;
    this.r2 = r2;
  }

  push = (input: PushInput) => {
    const result = this.pushQueue.then(() => this.pushMutation(input));
    this.pushQueue = result.then(
      () => {},
      () => {}
    );
    return result;
  };

  private pushMutation = async ({
    buildId,
    clientGroupID,
    clientID,
    mutationID,
    mutation,
    failpoint,
  }: PushInput) => {
    const clientKey = `${buildId}/${clientGroupID}/${clientID}`;
    const commitKey = `${clientKey}/${mutationID}`;
    const lastMutationID = this.state.record.lastMutationID.get(clientKey) ?? 0;
    if (mutationID <= lastMutationID) {
      return {
        status: "duplicate" as const,
        version: this.state.record.head.version,
      };
    }
    if (mutationID !== lastMutationID + 1) {
      throw new Error("Mutation sequence is not contiguous");
    }

    const version = this.state.record.head.version + 1;
    const key = `builds/${buildId}/commits/${commitKey}`;
    const current = await this.r2.get(this.state.record.head.key);
    const document = {
      ...current.document,
      children: [...(current.document.children as string[]), mutation.childId],
    };
    await this.r2.putIfAbsent(key, { version, document });
    if (failpoint === "after-r2") {
      throw new Error("Simulated crash after R2 write");
    }

    this.state.record = {
      head: { version, key },
      lastMutationID: new Map(this.state.record.lastMutationID).set(
        clientKey,
        mutationID
      ),
      commitKeys: new Map(this.state.record.commitKeys).set(commitKey, key),
    };
    if (failpoint === "after-head-commit") {
      throw new Error("Simulated lost response after durable commit");
    }
    return { status: "accepted" as const, version };
  };

  pull = () => this.r2.get(this.state.record.head.key);
}

const createPrototype = () => {
  const r2 = new TestR2();
  r2.objects.set("builds/build-1/base", {
    version: 0,
    document: { children: ["a", "b"] },
  });
  const state: DurableState = {
    record: {
      head: { version: 0, key: "builds/build-1/base" },
      lastMutationID: new Map(),
      commitKeys: new Map(),
    },
  };
  return { r2, state, coordinator: new TestBuildCoordinator(state, r2) };
};

describe("R2-backed Build commit write-order model", () => {
  test("an R2 write without a committed head is safe to retry after restart", async () => {
    const { r2, state, coordinator } = createPrototype();
    const mutation = {
      buildId: "build-1",
      clientGroupID: "group-1",
      clientID: "client-1",
      mutationID: 1,
      mutation: { type: "append-child", childId: "c" } as const,
    };

    await expect(
      coordinator.push({ ...mutation, failpoint: "after-r2" })
    ).rejects.toThrow("Simulated crash after R2 write");
    expect(state.record.head.version).toBe(0);
    expect(state.record.lastMutationID.size).toBe(0);

    const restartedCoordinator = new TestBuildCoordinator(state, r2);
    await expect(restartedCoordinator.push(mutation)).resolves.toEqual({
      status: "accepted",
      version: 1,
    });
    await expect(restartedCoordinator.pull()).resolves.toEqual({
      version: 1,
      document: { children: ["a", "b", "c"] },
    });
    expect(r2.objects.size).toBe(2);
  });

  test("a retry after a committed head returns the existing acknowledgement", async () => {
    const { r2, state, coordinator } = createPrototype();
    const mutation = {
      buildId: "build-1",
      clientGroupID: "group-1",
      clientID: "client-1",
      mutationID: 1,
      mutation: { type: "append-child", childId: "c" } as const,
    };

    await expect(
      coordinator.push({ ...mutation, failpoint: "after-head-commit" })
    ).rejects.toThrow("Simulated lost response after durable commit");
    const restartedCoordinator = new TestBuildCoordinator(state, r2);
    await expect(restartedCoordinator.push(mutation)).resolves.toEqual({
      status: "duplicate",
      version: 1,
    });
    expect(state.record.lastMutationID.get("build-1/group-1/client-1")).toBe(1);
    expect(state.record.commitKeys.size).toBe(1);
    expect(r2.objects.size).toBe(2);
    await expect(restartedCoordinator.pull()).resolves.toEqual({
      version: 1,
      document: { children: ["a", "b", "c"] },
    });
  });

  test("an R2 outage leaves the head and mutation sequence unchanged", async () => {
    const { r2, state, coordinator } = createPrototype();
    r2.available = false;

    await expect(
      coordinator.push({
        buildId: "build-1",
        clientGroupID: "group-1",
        clientID: "client-1",
        mutationID: 1,
        mutation: { type: "append-child", childId: "c" },
      })
    ).rejects.toThrow("R2 unavailable");
    expect(state.record.head.version).toBe(0);
    expect(state.record.lastMutationID.size).toBe(0);
  });

  test("concurrent clients are serialized against the latest Build head", async () => {
    const { coordinator } = createPrototype();
    const [first, second] = await Promise.all([
      coordinator.push({
        buildId: "build-1",
        clientGroupID: "group-1",
        clientID: "client-1",
        mutationID: 1,
        mutation: { type: "append-child", childId: "c" },
      }),
      coordinator.push({
        buildId: "build-1",
        clientGroupID: "group-1",
        clientID: "client-2",
        mutationID: 1,
        mutation: { type: "append-child", childId: "d" },
      }),
    ]);
    const pulled = await coordinator.pull();

    expect([first.version, second.version]).toEqual([1, 2]);
    expect(pulled.document.children).toEqual(["a", "b", "c", "d"]);
  });
});
