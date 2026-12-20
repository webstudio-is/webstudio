// Test-only protocol harness. Production Postgres and R2 adapters are not included.
import {
  Replicache,
  TEST_LICENSE_KEY,
  type PullRequest,
  type Puller,
  type Pusher,
  type WriteTransaction,
} from "replicache";

export type BuildChild = { id: string; value: string };
export type BuildDocument = { children: Record<string, BuildChild[]> };

type MutationArgs =
  | { parentId: string; child: BuildChild; beforeId: string }
  | { parentId: string; childId: string; value: string }
  | { parentId: string; childId: string };

type BuildMutationName = "insertBefore" | "replaceById" | "deleteById";

export type BuildSnapshot = {
  version: number;
  document: BuildDocument;
  lastMutationIDChanges: Record<string, number>;
  conflicts: Record<string, string>;
};

type BuildHead = { version: number; lastTransactionId: string | null };

export type R2ObjectStore = {
  get: (key: string) => Promise<BuildSnapshot>;
  putIfAbsent: (key: string, value: BuildSnapshot) => Promise<void>;
};

export type PostgresBuildHead = {
  get: () => Promise<BuildHead>;
  compareAndSet: (expectedVersion: number, next: BuildHead) => Promise<boolean>;
};

export class BuildConflictError extends Error {
  readonly code = "build_conflict";
}

const findChild = (
  document: BuildDocument,
  parentId: string,
  childId: string
) =>
  document.children[parentId]?.findIndex((child) => child.id === childId) ?? -1;

const getObjectKey = (buildId: string, head: BuildHead) =>
  head.lastTransactionId === null
    ? `builds/${buildId}/versions/${head.version}/legacy`
    : `builds/${buildId}/versions/${head.version}/${encodeURIComponent(head.lastTransactionId)}`;

const applyMutation = (
  document: BuildDocument,
  name: BuildMutationName,
  args: MutationArgs
) => {
  if (name === "insertBefore") {
    const { parentId, child, beforeId } = args as Extract<
      MutationArgs,
      { beforeId: string }
    >;
    const children = document.children[parentId];
    const index = findChild(document, parentId, beforeId);
    if (index === -1) {
      throw new BuildConflictError(`Anchor ${beforeId} no longer exists`);
    }
    children?.splice(index, 0, child);
    return;
  }

  const { parentId, childId } = args as Extract<
    MutationArgs,
    { childId: string }
  >;
  const children = document.children[parentId];
  const index = findChild(document, parentId, childId);
  if (index === -1) {
    throw new BuildConflictError(`Child ${childId} no longer exists`);
  }
  if (name === "replaceById") {
    const { value } = args as Extract<MutationArgs, { value: string }>;
    if (children !== undefined) {
      children[index] = { id: childId, value };
    }
    return;
  }
  children?.splice(index, 1);
};

const mutators = {
  insertBefore: async (
    tx: WriteTransaction,
    args: Extract<MutationArgs, { beforeId: string }>
  ) => {
    const document = structuredClone((await tx.get("build")) as BuildDocument);
    applyMutation(document, "insertBefore", args);
    await tx.set("build", document);
  },
  replaceById: async (
    tx: WriteTransaction,
    args: Extract<MutationArgs, { value: string }>
  ) => {
    const document = structuredClone((await tx.get("build")) as BuildDocument);
    applyMutation(document, "replaceById", args);
    await tx.set("build", document);
  },
  deleteById: async (
    tx: WriteTransaction,
    args: Extract<MutationArgs, { childId: string }>
  ) => {
    const document = structuredClone((await tx.get("build")) as BuildDocument);
    applyMutation(document, "deleteById", args);
    await tx.set("build", document);
  },
};

export class BuildSyncPrototype {
  failAfterObjectWrite = false;
  failAfterPostgresCommit = false;
  private readonly buildId: string;
  private readonly r2: R2ObjectStore;
  private readonly postgres: PostgresBuildHead;

  constructor(buildId: string, r2: R2ObjectStore, postgres: PostgresBuildHead) {
    this.buildId = buildId;
    this.r2 = r2;
    this.postgres = postgres;
  }

  readonly push: Pusher = async (request) => {
    if (request.pushVersion !== 1) {
      throw new Error("Push version 0 is not supported by this prototype");
    }
    await this.applyPush(request.mutations);
    return { httpRequestInfo: { httpStatusCode: 200, errorMessage: "" } };
  };

  readonly pull: Puller = async (request: PullRequest) => {
    if (request.pullVersion !== 1) {
      throw new Error("Pull version 0 is not supported by this prototype");
    }
    const head = await this.postgres.get();
    const snapshot = await this.r2.get(getObjectKey(this.buildId, head));
    const cookieVersion =
      typeof request.cookie === "number"
        ? request.cookie
        : typeof request.cookie === "object" && request.cookie !== null
          ? Number(
              "version" in request.cookie ? request.cookie.version : undefined
            )
          : -1;
    const patch =
      cookieVersion === head.version
        ? []
        : [
            { op: "put" as const, key: "build", value: snapshot.document },
            ...Object.entries(snapshot.conflicts).map(([key, message]) => ({
              op: "put" as const,
              key: `conflicts/${key}`,
              value: message,
            })),
          ];
    return {
      response: {
        cookie: { order: head.version, version: head.version },
        lastMutationIDChanges: snapshot.lastMutationIDChanges,
        patch,
      },
      httpRequestInfo: { httpStatusCode: 200, errorMessage: "" },
    };
  };

  private applyPush = async (
    mutations: Extract<Parameters<Pusher>[0], { pushVersion: 1 }>["mutations"]
  ) => {
    for (const mutation of mutations) {
      let committed = false;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const head = await this.postgres.get();
        const current = await this.r2.get(getObjectKey(this.buildId, head));
        const lastMutationID =
          current.lastMutationIDChanges[mutation.clientID] ?? 0;
        if (mutation.id <= lastMutationID) {
          committed = true;
          break;
        }
        if (mutation.id !== lastMutationID + 1) {
          throw new Error("Mutation sequence is not contiguous");
        }

        const version = head.version + 1;
        const next: BuildSnapshot = {
          version,
          document: structuredClone(current.document),
          lastMutationIDChanges: {
            ...current.lastMutationIDChanges,
            [mutation.clientID]: mutation.id,
          },
          conflicts: { ...current.conflicts },
        };
        try {
          applyMutation(
            next.document,
            mutation.name as BuildMutationName,
            mutation.args as MutationArgs
          );
        } catch (error) {
          if (!(error instanceof BuildConflictError)) {
            throw error;
          }
          next.conflicts[`${mutation.clientID}/${mutation.id}`] = error.message;
        }

        const lastTransactionId = `replicache:${mutation.clientID}:${mutation.id}`;
        const nextHead = { version, lastTransactionId };
        const objectKey = getObjectKey(this.buildId, nextHead);
        await this.r2.putIfAbsent(objectKey, next);
        if (this.failAfterObjectWrite) {
          this.failAfterObjectWrite = false;
          throw new Error("Simulated crash after R2 write");
        }
        if (!(await this.postgres.compareAndSet(head.version, nextHead))) {
          continue;
        }
        committed = true;
        if (this.failAfterPostgresCommit) {
          this.failAfterPostgresCommit = false;
          throw new Error("Simulated lost response after Postgres commit");
        }
        break;
      }
      if (!committed) {
        throw new Error("Postgres Build version changed too often");
      }
    }
  };
}

export const createBuildSyncClient = (
  name: string,
  server: BuildSyncPrototype
) =>
  new Replicache({
    name,
    licenseKey: TEST_LICENSE_KEY,
    schemaVersion: "1",
    mutators,
    kvStore: "mem",
    pullInterval: null,
    pushDelay: 60_000,
    puller: server.pull,
    pusher: server.push,
  });
