import { createHash } from "node:crypto";
import { z } from "zod";
import {
  AuthorizationError,
  authorizeProject,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import {
  patchLoadedBuild,
  singlePlayerVersionMismatchError,
  type BuildPatchTransaction,
} from "@webstudio-is/project/index.server";
import {
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  commitBuildSnapshotWrite,
  createBuildSnapshotDocument,
  createEmptyBuildSnapshotSyncState,
  createUniqueBuildSnapshotKey,
  extractBuildPayloadColumns,
  loadVerifiedBuildSnapshotForRow,
  migrateLegacyBuildToSnapshot,
  type BuildRow,
  type BuildSnapshotDocument,
  type BuildSnapshotSyncState,
  type BuildSyncConflict,
} from "@webstudio-is/project-build/server";
import { loadAssetFoldersByProject } from "@webstudio-is/asset-uploader/server";
import { stripRevisePatchesFromPayload } from "@webstudio-is/sync-client";
import { createAssetClient } from "~/shared/asset-client";
import { validatePageCopyGuard } from "./page-copy-guard.server";
import {
  authorizePatchEntries,
  createContentModeCapabilities,
} from "./patch/patch-auth.server";
import type { NormalizedPatchRequest } from "./patch/patch-normalize.server";

export const REPLICACHE_BUILD_MUTATOR_NAME = "applyBuildTransaction" as const;
export const REPLICACHE_BUILD_SCHEMA_VERSION = "1" as const;

export type ReplicacheBuildMutationArgs = {
  transaction: BuildPatchTransaction;
  baseVersion: number;
};

export const replicacheMutationSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  args: z.unknown(),
  timestamp: z.number(),
  clientID: z.string().min(1),
});

export const replicachePushRequestSchema = z.object({
  pushVersion: z.literal(1),
  schemaVersion: z.string(),
  profileID: z.string(),
  clientGroupID: z.string().min(1),
  mutations: z.array(replicacheMutationSchema),
});

export const replicachePullRequestSchema = z.object({
  pullVersion: z.literal(1),
  schemaVersion: z.string(),
  profileID: z.string(),
  clientGroupID: z.string().min(1),
  cookie: z.unknown(),
});

export type ReplicachePushRequest = z.infer<typeof replicachePushRequestSchema>;
export type ReplicachePullRequest = z.infer<typeof replicachePullRequestSchema>;

const applyBuildTransactionArgsSchema = z.object({
  transaction: z.custom<BuildPatchTransaction>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "id" in value &&
      typeof value.id === "string" &&
      "payload" in value &&
      Array.isArray(value.payload)
  ),
  baseVersion: z.number().int().nonnegative(),
});

// Lightweight in-process poke pubsub (no Durable Object). Multi-instance
// deployments fall back cleanly to Replicache pull-after-push and pullInterval.
type BuildPokeListener = (event: { buildId: string; version: number }) => void;
const buildPokeListeners = new Map<string, Set<BuildPokeListener>>();

export const subscribeBuildPoke = (
  buildId: string,
  listener: BuildPokeListener
) => {
  let listeners = buildPokeListeners.get(buildId);
  if (listeners === undefined) {
    listeners = new Set();
    buildPokeListeners.set(buildId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      buildPokeListeners.delete(buildId);
    }
  };
};

export const notifyBuildPoke = (buildId: string, version: number) => {
  const listeners = buildPokeListeners.get(buildId);
  if (listeners === undefined) {
    return;
  }
  for (const listener of listeners) {
    try {
      listener({ buildId, version });
    } catch (error) {
      console.warn("[replicache-sync] poke listener error:", error);
    }
  }
};

const getActorIdentity = (context: AppContext): string => {
  if (context.authorization.type === "user") {
    return `user:${context.authorization.userId}`;
  }
  if (context.authorization.type === "token") {
    const tokenHash = createHash("sha256")
      .update(context.authorization.authToken)
      .digest("hex")
      .slice(0, 24);
    return `token:${tokenHash}`;
  }
  throw new AuthorizationError("Unauthorized Replicache client");
};

const loadRawDatabaseBuild = async (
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

const assertBuildBelongsToProject = (row: BuildRow, projectId: string) => {
  if (row.projectId !== projectId) {
    throw new Error("Build does not belong to project");
  }
};

const assertClientGroupOwnership = (
  sync: BuildSnapshotSyncState,
  clientGroupID: string,
  actorIdentity: string
) => {
  const existingOwner = sync.clientGroupUsers[clientGroupID];
  if (existingOwner !== undefined && existingOwner !== actorIdentity) {
    throw new AuthorizationError(
      "Replicache clientGroupID belongs to a different actor"
    );
  }
};

const readCookieVersion = (cookie: unknown): number => {
  if (typeof cookie === "number" && Number.isInteger(cookie)) {
    return cookie;
  }
  if (
    typeof cookie === "object" &&
    cookie !== null &&
    "version" in cookie &&
    typeof cookie.version === "number" &&
    Number.isInteger(cookie.version)
  ) {
    return cookie.version;
  }
  return -1;
};

const commitSyncMetadataOnly = async ({
  context,
  row,
  payload,
  nextSync,
}: {
  context: AppContext;
  row: BuildRow;
  payload: BuildSnapshotDocument["payload"];
  nextSync: BuildSnapshotSyncState;
}): Promise<{ committed: boolean; version: number; snapshotKey?: string }> => {
  const buildStorage = context.buildStorage;
  if (buildStorage === undefined || buildStorage.writeEnabled === false) {
    throw new Error("Build object storage writes are disabled");
  }

  const nextVersion = row.version + 1;
  const snapshotKey = createUniqueBuildSnapshotKey({
    prefix: buildStorage.keyPrefix,
    projectId: row.projectId,
    buildId: row.id,
    version: nextVersion,
  });
  const document = createBuildSnapshotDocument({
    buildId: row.id,
    projectId: row.projectId,
    version: nextVersion,
    lastTransactionId: row.lastTransactionId,
    payload,
    sync: nextSync,
  });
  const result = await commitBuildSnapshotWrite({
    context,
    buildStorage,
    buildId: row.id,
    snapshotKey,
    document,
    commit: async (key) => {
      const update = await context.postgrest.client
        .from("Build")
        .update(
          {
            version: nextVersion,
            snapshotKey: key,
            updatedAt: new Date().toISOString(),
          },
          { count: "exact" }
        )
        .match({
          id: row.id,
          projectId: row.projectId,
          version: row.version,
        });
      return { error: update.error, count: update.count };
    },
  });

  if (result.status === "conflict") {
    return { committed: false, version: row.version };
  }

  return {
    committed: true,
    version: result.version,
    snapshotKey: result.snapshotKey,
  };
};

const buildConflictKey = (clientID: string, mutationID: number) =>
  `${clientID}:${mutationID}`;

const normalizeBuildTransaction = (
  transaction: BuildPatchTransaction
): BuildPatchTransaction => {
  const payload = stripRevisePatchesFromPayload(transaction.payload);
  return payload === transaction.payload
    ? transaction
    : { ...transaction, payload };
};

const MAX_CAS_RETRIES = 6;

export const handleReplicachePush = async ({
  context,
  projectId,
  buildId,
  request,
}: {
  context: AppContext;
  projectId: string;
  buildId: string;
  request: ReplicachePushRequest;
}): Promise<{ status: "ok"; version: number }> => {
  const buildStorage = context.buildStorage;
  if (buildStorage === undefined || buildStorage.writeEnabled === false) {
    throw new Error(
      "Build object storage Replicache sync is disabled for this environment"
    );
  }

  const actorIdentity = getActorIdentity(context);
  const canEdit = await authorizeProject.hasProjectPermit(
    { projectId, permit: "edit" },
    context
  );
  if (canEdit === false) {
    throw new AuthorizationError(
      "You don't have permission to edit this project."
    );
  }

  let latestCommittedVersion = 0;

  mutationLoop: for (const mutation of request.mutations) {
    let handled = false;

    for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
      let row = await loadRawDatabaseBuild(context, buildId);
      assertBuildBelongsToProject(row, projectId);
      latestCommittedVersion = row.version;

      // Gradual migration: migrate legacy Postgres Build row into verified R2
      // snapshot before advancing any Replicache mutation state.
      if (row.snapshotKey === null || row.snapshotKey === undefined) {
        const migration = await migrateLegacyBuildToSnapshot({
          context,
          buildId,
        });
        if (migration.status === "conflict") {
          continue;
        }
        row = await loadRawDatabaseBuild(context, buildId);
      }

      const currentSnapshot = await loadVerifiedBuildSnapshotForRow(
        row,
        buildStorage
      );
      if (currentSnapshot === undefined) {
        continue;
      }

      assertClientGroupOwnership(
        currentSnapshot.sync,
        request.clientGroupID,
        actorIdentity
      );

      const lastMutationID =
        currentSnapshot.sync.lastMutationIDs[mutation.clientID] ?? 0;
      if (mutation.id <= lastMutationID) {
        handled = true;
        break;
      }
      if (mutation.id > lastMutationID + 1) {
        // Per Replicache push spec: ignore mutations from the future and stop
        // processing later mutations in the batch.
        break mutationLoop;
      }

      const currentPayloadVersion =
        currentSnapshot.sync.payloadVersion ?? row.version;
      const baseSync: BuildSnapshotSyncState = {
        clientGroupUsers: {
          ...currentSnapshot.sync.clientGroupUsers,
          [request.clientGroupID]: actorIdentity,
        },
        lastMutationIDs: {
          ...currentSnapshot.sync.lastMutationIDs,
          [mutation.clientID]: mutation.id,
        },
        clientLastVersions: { ...currentSnapshot.sync.clientLastVersions },
        conflicts: { ...currentSnapshot.sync.conflicts },
        payloadVersion: currentPayloadVersion,
      };

      const recordPermanentConflict = async (conflict: BuildSyncConflict) => {
        const conflictKey = buildConflictKey(mutation.clientID, mutation.id);
        const nextSync: BuildSnapshotSyncState = {
          ...baseSync,
          conflicts: {
            ...baseSync.conflicts,
            [conflictKey]: conflict,
          },
        };
        // Clear consecutive-batch tracking for this client so later queued
        // mutations from the same stale batch do not silently apply.
        delete nextSync.clientLastVersions[mutation.clientID];
        const committed = await commitSyncMetadataOnly({
          context,
          row,
          payload: currentSnapshot.payload,
          nextSync,
        });
        if (committed.committed) {
          latestCommittedVersion = committed.version;
          notifyBuildPoke(buildId, committed.version);
        }
        return committed.committed;
      };

      const parsedArgs =
        mutation.name === REPLICACHE_BUILD_MUTATOR_NAME
          ? applyBuildTransactionArgsSchema.safeParse(mutation.args)
          : undefined;
      if (parsedArgs === undefined || parsedArgs.success === false) {
        const committed = await recordPermanentConflict({
          code: "error",
          transactionId: `invalid:${mutation.clientID}:${mutation.id}`,
          message: `Unsupported or malformed mutation "${mutation.name}"`,
          version: row.version,
        });
        if (!committed) {
          continue;
        }
        handled = true;
        break;
      }

      const transaction = normalizeBuildTransaction(
        parsedArgs.data.transaction
      );
      const baseVersion = parsedArgs.data.baseVersion;

      // Preserve singleplayer stale-version safety without making healthy
      // clients fail when another client's rejected mutation bumped
      // Build.version via a metadata-only conflict commit. Compare against
      // currentPayloadVersion (the last version that actually modified the
      // Build payload), while still rejecting mutations from a client that
      // already has a recorded conflict at or after its baseVersion.
      const hasPriorClientConflictAtOrAfterBase = Object.entries(
        currentSnapshot.sync.conflicts
      ).some(
        ([key, conflict]) =>
          key.startsWith(`${mutation.clientID}:`) &&
          conflict.version >= baseVersion
      );
      const isConsecutiveSelfEdit =
        !hasPriorClientConflictAtOrAfterBase &&
        currentSnapshot.sync.clientLastVersions[mutation.clientID] ===
          currentPayloadVersion &&
        baseVersion <= currentPayloadVersion;
      const expectedPayloadVersion = isConsecutiveSelfEdit
        ? currentPayloadVersion
        : baseVersion;

      if (
        hasPriorClientConflictAtOrAfterBase ||
        expectedPayloadVersion < currentPayloadVersion ||
        expectedPayloadVersion > row.version
      ) {
        if (row.lastTransactionId === transaction.id) {
          const committed = await commitSyncMetadataOnly({
            context,
            row,
            payload: currentSnapshot.payload,
            nextSync: {
              ...baseSync,
              payloadVersion: currentPayloadVersion,
              clientLastVersions: {
                ...baseSync.clientLastVersions,
                [mutation.clientID]: currentPayloadVersion,
              },
            },
          });
          if (!committed.committed) {
            continue;
          }
          latestCommittedVersion = committed.version;
          notifyBuildPoke(buildId, committed.version);
          handled = true;
          break;
        }

        const committed = await recordPermanentConflict({
          code: "version_mismatched",
          transactionId: transaction.id,
          message: singlePlayerVersionMismatchError,
          version: row.version,
        });
        if (!committed) {
          continue;
        }
        handled = true;
        break;
      }

      const resolvedRow: BuildRow = {
        ...row,
        ...currentSnapshot.payload,
      };

      const normalizedPatch: NormalizedPatchRequest = {
        buildId,
        projectId,
        clientVersion: row.version,
        entries: [
          {
            transaction,
            writer: { type: "context", context },
          },
        ],
      };

      const { authorized, rejected } = await authorizePatchEntries(
        context,
        normalizedPatch,
        async () => {
          const capabilities = createContentModeCapabilities({
            pages: resolvedRow.pages,
            instances: resolvedRow.instances,
            props: resolvedRow.props,
            styleSources: resolvedRow.styleSources,
            styleSourceSelections: resolvedRow.styleSourceSelections,
            styles: resolvedRow.styles,
            breakpoints: resolvedRow.breakpoints,
          });
          if (
            transaction.payload.some(
              ({ namespace }) => namespace === "assetFolders"
            )
          ) {
            const folders = await loadAssetFoldersByProject(
              projectId,
              context,
              { skipPermissionsCheck: true }
            );
            capabilities.assetFolders = new Map(
              folders.map((folder) => [folder.id, folder])
            );
          }
          return capabilities;
        }
      );

      if (rejected.length > 0 || authorized.length === 0) {
        const committed = await recordPermanentConflict({
          code: "authorization_error",
          transactionId: transaction.id,
          message:
            rejected[0]?.errors ??
            "You don't have permission to save this change.",
          version: row.version,
        });
        if (!committed) {
          continue;
        }
        handled = true;
        break;
      }

      if (transaction.pageCopyGuard !== undefined) {
        const guardValid = await validatePageCopyGuard({
          guard: transaction.pageCopyGuard,
          context: authorized[0].context,
          projectId,
          buildId,
          version: row.version,
        });
        if (guardValid === false) {
          const committed = await recordPermanentConflict({
            code: "error",
            transactionId: transaction.id,
            message: "VERSION_CONFLICT",
            version: row.version,
          });
          if (!committed) {
            continue;
          }
          handled = true;
          break;
        }
      }

      const nextSync: BuildSnapshotSyncState = {
        ...baseSync,
        payloadVersion: row.version + 1,
        clientLastVersions: {
          ...baseSync.clientLastVersions,
          [mutation.clientID]: row.version + 1,
        },
      };

      const patchResult = await patchLoadedBuild(
        {
          build: resolvedRow,
          buildId,
          projectId,
          clientVersion: row.version,
          transactions: [transaction],
          assetStore: createAssetClient(),
          nextSyncState: nextSync,
        },
        authorized[0].context
      );

      if (patchResult.status === "version_mismatched") {
        continue;
      }

      if (patchResult.status === "error") {
        const committed = await recordPermanentConflict({
          code: "error",
          transactionId: transaction.id,
          message: patchResult.errors,
          version: row.version,
        });
        if (!committed) {
          continue;
        }
        handled = true;
        break;
      }

      latestCommittedVersion = patchResult.version;
      notifyBuildPoke(buildId, patchResult.version);
      handled = true;
      break;
    }

    if (!handled) {
      throw new Error(
        `Failed to commit Replicache mutation ${mutation.clientID}:${mutation.id} after ${MAX_CAS_RETRIES} CAS attempts`
      );
    }
  }

  return { status: "ok", version: latestCommittedVersion };
};

export type ReplicachePullResponse = {
  cookie: { order: number; version: number };
  lastMutationIDChanges: Record<string, number>;
  patch: Array<
    | { op: "put"; key: string; value: Record<string, unknown> }
    | { op: "del"; key: string }
    | { op: "clear" }
  >;
};

export const handleReplicachePull = async ({
  context,
  projectId,
  buildId,
  request,
}: {
  context: AppContext;
  projectId: string;
  buildId: string;
  request: ReplicachePullRequest;
}): Promise<ReplicachePullResponse> => {
  const canView = await authorizeProject.hasProjectPermit(
    { projectId, permit: "view" },
    context
  );
  if (canView === false) {
    throw new AuthorizationError("You don't have access to this project");
  }

  let row = await loadRawDatabaseBuild(context, buildId);
  assertBuildBelongsToProject(row, projectId);

  // If writeEnabled is active and the caller can edit, transparently migrate a
  // legacy Postgres row into a confirmed R2 snapshot before returning a pointer.
  // View-only pulls stay strictly read-only.
  if (
    (row.snapshotKey === null || row.snapshotKey === undefined) &&
    context.buildStorage?.writeEnabled
  ) {
    const canEdit = await authorizeProject.hasProjectPermit(
      { projectId, permit: "edit" },
      context
    );
    if (canEdit) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const outcome = await migrateLegacyBuildToSnapshot({
          context,
          buildId,
        });
        row = await loadRawDatabaseBuild(context, buildId);
        if (
          outcome.status !== "conflict" ||
          (row.snapshotKey !== null && row.snapshotKey !== undefined)
        ) {
          break;
        }
      }
    }
  }

  const verifiedSnapshot = await loadVerifiedBuildSnapshotForRow(
    row,
    context.buildStorage
  );
  const payload =
    verifiedSnapshot !== undefined
      ? verifiedSnapshot.payload
      : extractBuildPayloadColumns(row);
  const sync = verifiedSnapshot?.sync ?? createEmptyBuildSnapshotSyncState();

  if (
    context.authorization.type === "user" ||
    context.authorization.type === "token"
  ) {
    assertClientGroupOwnership(
      sync,
      request.clientGroupID,
      getActorIdentity(context)
    );
  }

  const cookieVersion = readCookieVersion(request.cookie);
  const unchanged = cookieVersion === row.version;
  const patch: ReplicachePullResponse["patch"] = unchanged
    ? []
    : [
        {
          op: "put",
          key: "build/meta",
          value: {
            buildId: row.id,
            projectId: row.projectId,
            version: row.version,
            payloadVersion: sync.payloadVersion ?? row.version,
            lastTransactionId: row.lastTransactionId,
          },
        },
        {
          op: "put",
          key: "build/payload",
          value: payload,
        },
        {
          op: "put",
          key: "build/conflicts",
          value: sync.conflicts,
        },
      ];

  return {
    cookie: { order: row.version, version: row.version },
    lastMutationIDChanges: unchanged ? {} : sync.lastMutationIDs,
    patch,
  };
};

export const __testing__ = {
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  buildConflictKey,
};
