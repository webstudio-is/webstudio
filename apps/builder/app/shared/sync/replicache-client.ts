import {
  Replicache,
  type PullRequest,
  type PullResponseV1,
  type Puller,
  type Pusher,
  type ReadonlyJSONValue,
  type WriteTransaction,
} from "replicache";
import type { Project } from "@webstudio-is/project";
import type { Build } from "@webstudio-is/project-build";
import type { BuilderPatchChange } from "@webstudio-is/project-build/contracts";
import type { AuthPermit } from "@webstudio-is/trpc-interface/index.server";
import { toast } from "@webstudio-is/design-system";
import {
  $syncStatus,
  stripRevisePatchesFromTransaction,
  type Transaction,
} from "@webstudio-is/sync-client";
import { publicStaticEnv } from "~/env/env.static";
import type { LoadedBuilderData } from "~/shared/builder-data";
import type { SyncStorage } from "~/shared/sync-client";
import { createNativeClient, nativeClient } from "~/shared/trpc/trpc-client";
import { draftPersistence } from "./draft-persistence";
import { rejectGuardedPageCopy } from "./page-copy-guards";
import {
  $committedVersion,
  $lastTransactionId,
  reportTransactionCompletion,
} from "./project-queue";
import { requireBuilderReload } from "./reload-required";
import type { ServerSyncState } from "./sync-stores";

export type ReplicacheSyncClient = {
  storages: SyncStorage[];
  destroy(): void;
  onDataLoaded(data: { id: Build["id"]; version: number }): void;
  setSignal(signal: AbortSignal): void;
};

type SyncConflictRecord = {
  code: "version_mismatched" | "authorization_error" | "error";
  transactionId: string;
  message: string;
  version: number;
};

type BuildMetaRecord = {
  buildId: string;
  projectId: string;
  version: number;
  payloadVersion?: number;
  lastTransactionId: string | null;
};

type ApplyBuildTransactionArgs = {
  transaction: ReadonlyJSONValue;
  baseVersion: number;
};

const createMutators = (
  onInitialMutationId: (transactionId: string, mutationId: number) => void
) => ({
  applyBuildTransaction: async (
    tx: WriteTransaction,
    args: ApplyBuildTransactionArgs
  ) => {
    const txObject = args.transaction as { id?: string };
    const id = txObject.id ?? "";
    if (tx.reason === "initial" && id.length > 0) {
      onInitialMutationId(id, tx.mutationID);
    }
    await tx.set("local/last-transaction", {
      id,
      baseVersion: args.baseVersion,
    });
  },
});

type ReplicacheTransport = {
  push: (input: {
    appVersion: string;
    authToken?: string;
    buildId: string;
    projectId: string;
    request: Extract<Parameters<Pusher>[0], { pushVersion: 1 }>;
  }) => Promise<
    | { status: "ok"; version: number }
    | { status: "version_mismatched"; errors: string }
  >;
  pull: (input: {
    authToken?: string;
    buildId: string;
    projectId: string;
    request: Extract<PullRequest, { pullVersion: 1 }>;
  }) => Promise<PullResponseV1>;
};

const createDefaultTransport = (
  authToken: string | undefined
): ReplicacheTransport => {
  const client =
    authToken === undefined
      ? nativeClient
      : createNativeClient({ "x-auth-token": authToken });

  return {
    push: (input) => client.build.replicachePush.mutate(input),
    pull: async (input) =>
      (await client.build.replicachePull.mutate(
        input
      )) as unknown as PullResponseV1,
  };
};

type TrackedTransaction = {
  transaction: Transaction<BuilderPatchChange[]>;
  mutationId?: number;
};

export const createReplicacheSyncClient = ({
  authPermit,
  authToken,
  initialServerState,
  projectId,
  signal,
  kvStore = "idb",
  pullInterval = 5_000,
  pushDelay = 150,
  transport,
  onFatalConflict,
  loadRemoteBuilderData,
  onRemoteDataLoaded,
}: {
  authPermit: AuthPermit;
  authToken: string | undefined;
  initialServerState?: ServerSyncState;
  projectId: Project["id"];
  signal?: AbortSignal;
  kvStore?: "idb" | "mem";
  pullInterval?: number | null;
  pushDelay?: number;
  transport?: ReplicacheTransport;
  onFatalConflict?: (error: string) => void;
  loadRemoteBuilderData?: (signal: AbortSignal) => Promise<LoadedBuilderData>;
  onRemoteDataLoaded?: (data: LoadedBuilderData) => void;
}): ReplicacheSyncClient => {
  const canEdit = authPermit !== "view" && initialServerState !== undefined;
  const rpc = transport ?? createDefaultTransport(authToken);
  let activeSignal = signal;
  let currentBuildId: string | undefined;
  let committedVersion = 0;
  let committedPayloadVersion = 0;
  let lastSelfPushedVersion = 0;
  let lastConfirmedMutationId = 0;
  let latestConflicts: Record<string, SyncConflictRecord> = {};
  let rep: Replicache<ReturnType<typeof createMutators>> | undefined;
  let destroyed = false;
  let fatal = false;
  let hydratingRemoteVersion: number | undefined;
  let queuedRemoteVersion: number | undefined;
  let remoteHydrationController: AbortController | undefined;
  const queuedBeforeReady: Transaction<BuilderPatchChange[]>[] = [];
  const pendingTransactions = new Map<string, TrackedTransaction>();
  const handledConflictKeys = new Set<string>();
  const conflictHandler =
    onFatalConflict ??
    ((error: string) => {
      requireBuilderReload({
        error,
        toastId: "replicache-sync-conflict",
      });
    });

  const hasPendingLocalEdits = () =>
    pendingTransactions.size > 0 || queuedBeforeReady.length > 0;

  const abortRemoteHydration = () => {
    queuedRemoteVersion = undefined;
    remoteHydrationController?.abort();
    remoteHydrationController = undefined;
    hydratingRemoteVersion = undefined;
  };

  const runRemoteHydration = (targetVersion: number) => {
    if (
      destroyed ||
      fatal ||
      hasPendingLocalEdits() ||
      loadRemoteBuilderData === undefined ||
      onRemoteDataLoaded === undefined ||
      currentBuildId === undefined ||
      targetVersion <= committedVersion
    ) {
      return;
    }

    if (hydratingRemoteVersion !== undefined) {
      queuedRemoteVersion = Math.max(queuedRemoteVersion ?? 0, targetVersion);
      return;
    }

    const expectedBuildId = currentBuildId;
    hydratingRemoteVersion = targetVersion;
    const controller = new AbortController();
    remoteHydrationController = controller;
    const parentSignal = activeSignal;
    const onParentAbort = () => controller.abort();
    if (parentSignal !== undefined) {
      if (parentSignal.aborted) {
        controller.abort();
      } else {
        parentSignal.addEventListener("abort", onParentAbort, { once: true });
      }
    }

    void loadRemoteBuilderData(controller.signal)
      .then((reloaded) => {
        if (
          destroyed ||
          fatal ||
          controller.signal.aborted ||
          hasPendingLocalEdits() ||
          currentBuildId !== expectedBuildId ||
          reloaded.id !== expectedBuildId ||
          reloaded.version <= committedVersion
        ) {
          return;
        }
        onRemoteDataLoaded(reloaded);
        committedVersion = reloaded.version;
        committedPayloadVersion = Math.max(
          committedPayloadVersion,
          reloaded.version
        );
        $committedVersion.set(reloaded.version);
      })
      .catch((error) => {
        if (!controller.signal.aborted && !destroyed) {
          console.warn(
            "[replicache-sync] failed to hydrate remote build update:",
            error
          );
        }
      })
      .finally(() => {
        parentSignal?.removeEventListener("abort", onParentAbort);
        if (remoteHydrationController === controller) {
          remoteHydrationController = undefined;
        }
        hydratingRemoteVersion = undefined;
        const followUp = queuedRemoteVersion;
        queuedRemoteVersion = undefined;
        if (
          followUp !== undefined &&
          followUp > committedVersion &&
          !destroyed &&
          !fatal &&
          !hasPendingLocalEdits()
        ) {
          runRemoteHydration(followUp);
        }
      });
  };

  const handleObservedMeta = (meta: BuildMetaRecord | undefined) => {
    if (destroyed || fatal || meta === undefined) {
      return;
    }
    if (currentBuildId !== undefined && meta.buildId !== currentBuildId) {
      return;
    }
    // Never advance committedVersion or hydrate remote state while local
    // unconfirmed edits exist; let local pushes hit version CAS cleanly.
    if (hasPendingLocalEdits()) {
      return;
    }
    if (meta.version <= committedVersion) {
      return;
    }
    const metaPayloadVersion = meta.payloadVersion ?? meta.version;
    if (
      metaPayloadVersion <= committedPayloadVersion ||
      metaPayloadVersion <= lastSelfPushedVersion
    ) {
      committedVersion = meta.version;
      committedPayloadVersion = Math.max(
        committedPayloadVersion,
        metaPayloadVersion
      );
      $committedVersion.set(meta.version);
      return;
    }
    if (
      loadRemoteBuilderData !== undefined &&
      onRemoteDataLoaded !== undefined
    ) {
      runRemoteHydration(meta.version);
      return;
    }
    committedVersion = meta.version;
    committedPayloadVersion = Math.max(
      committedPayloadVersion,
      metaPayloadVersion
    );
    $committedVersion.set(meta.version);
  };

  const updateSyncStatus = () => {
    if (fatal || $syncStatus.get().status === "fatal") {
      return;
    }
    $syncStatus.set(
      pendingTransactions.size > 0 ? { status: "syncing" } : { status: "idle" }
    );
  };

  const failAllPending = () => {
    for (const { transaction } of pendingTransactions.values()) {
      draftPersistence.complete(projectId, transaction.id, false);
      reportTransactionCompletion(transaction.id, false);
    }
    pendingTransactions.clear();
  };

  const settleConfirmedTransactions = (
    clientID: string,
    confirmedMutationId: number,
    conflicts: Record<string, SyncConflictRecord>
  ) => {
    lastConfirmedMutationId = Math.max(
      lastConfirmedMutationId,
      confirmedMutationId
    );
    for (const [txId, tracked] of Array.from(pendingTransactions.entries())) {
      if (
        tracked.mutationId === undefined ||
        tracked.mutationId > lastConfirmedMutationId
      ) {
        continue;
      }
      pendingTransactions.delete(txId);
      const conflictKey = `${clientID}:${tracked.mutationId}`;
      const conflict = conflicts[conflictKey];
      if (conflict === undefined) {
        draftPersistence.complete(projectId, txId, true);
        reportTransactionCompletion(txId, true);
        continue;
      }

      if (handledConflictKeys.has(conflictKey)) {
        continue;
      }
      handledConflictKeys.add(conflictKey);

      if (
        tracked.transaction.pageCopyGuard !== undefined &&
        (conflict.code === "authorization_error" ||
          conflict.message === "VERSION_CONFLICT") &&
        rejectGuardedPageCopy(txId)
      ) {
        draftPersistence.complete(projectId, txId, true);
        reportTransactionCompletion(txId, false);
        continue;
      }

      if (
        conflict.code === "version_mismatched" ||
        conflict.code === "authorization_error"
      ) {
        fatal = true;
        draftPersistence.complete(projectId, txId, false);
        reportTransactionCompletion(txId, false);
        failAllPending();
        conflictHandler(conflict.message);
        return;
      }

      draftPersistence.complete(projectId, txId, false);
      reportTransactionCompletion(txId, false);
      toast.error(conflict.message, { id: "replicache-sync-error" });
    }

    updateSyncStatus();
  };

  const enqueueMutationOnReplicache = (
    transaction: Transaction<BuilderPatchChange[]>
  ) => {
    if (destroyed || fatal) {
      draftPersistence.complete(projectId, transaction.id, false);
      reportTransactionCompletion(transaction.id, false);
      return;
    }
    if (rep === undefined) {
      queuedBeforeReady.push(transaction);
      return;
    }

    const sanitized = stripRevisePatchesFromTransaction(transaction);
    const tracked: TrackedTransaction = { transaction: sanitized };
    pendingTransactions.set(sanitized.id, tracked);
    updateSyncStatus();

    const activeRep = rep;
    void activeRep.mutate
      .applyBuildTransaction({
        transaction: sanitized as unknown as ReadonlyJSONValue,
        baseVersion: committedVersion,
      })
      .then(() => {
        settleConfirmedTransactions(
          activeRep.clientID,
          lastConfirmedMutationId,
          latestConflicts
        );
      })
      .catch((error) => {
        console.error("[replicache-sync] failed to queue mutation:", error);
        pendingTransactions.delete(sanitized.id);
        draftPersistence.complete(projectId, sanitized.id, false);
        reportTransactionCompletion(sanitized.id, false);
        updateSyncStatus();
      });
  };

  const storage: SyncStorage = {
    name: "server",
    sendTransaction(transaction: Transaction<BuilderPatchChange[]>) {
      if (transaction.object !== "server" || !canEdit) {
        return;
      }
      // Cancel any in-flight remote hydration immediately so a newly-started
      // local edit cannot be overwritten by an older remote reload response.
      abortRemoteHydration();
      draftPersistence.begin(projectId, transaction.id);
      $lastTransactionId.set(transaction.id);
      $syncStatus.set({ status: "syncing" });
      enqueueMutationOnReplicache(transaction);
    },
    subscribe(setState: (state: unknown) => void, signal: AbortSignal) {
      if (signal.aborted || initialServerState === undefined) {
        return;
      }
      setState(new Map([["server", initialServerState]]));
    },
  };

  return {
    storages: canEdit ? [storage] : [],
    setSignal(nextSignal: AbortSignal) {
      activeSignal = nextSignal;
    },
    destroy() {
      destroyed = true;
      abortRemoteHydration();
      queuedBeforeReady.length = 0;
      const active = rep;
      rep = undefined;
      if (active !== undefined) {
        void active.close().catch(() => {});
      }
    },
    onDataLoaded(data) {
      if (destroyed) {
        return;
      }
      abortRemoteHydration();
      currentBuildId = data.id;
      committedVersion = data.version;
      committedPayloadVersion = data.version;
      lastSelfPushedVersion = data.version;
      $committedVersion.set(data.version);

      const loadedBuildId = data.id;
      const previousRep = rep;
      if (previousRep !== undefined) {
        void previousRep.close().catch(() => {});
      }

      const pusher: Pusher = async (requestBody) => {
        if (!canEdit) {
          return {
            httpRequestInfo: {
              httpStatusCode: 403,
              errorMessage: "Read-only client cannot push mutations",
            },
          };
        }
        if (requestBody.pushVersion !== 1) {
          return {
            httpRequestInfo: {
              httpStatusCode: 400,
              errorMessage: "Unsupported pushVersion",
            },
          };
        }
        try {
          const result = await rpc.push({
            appVersion: publicStaticEnv.VERSION,
            authToken,
            buildId: loadedBuildId,
            projectId,
            request: requestBody,
          });
          if (result.status === "version_mismatched") {
            fatal = true;
            abortRemoteHydration();
            failAllPending();
            conflictHandler(result.errors);
            return {
              httpRequestInfo: {
                httpStatusCode: 409,
                errorMessage: result.errors,
              },
            };
          }
          lastSelfPushedVersion = Math.max(
            lastSelfPushedVersion,
            result.version
          );
          // Self-poke immediately after a committed push so lastMutationIDChanges
          // and any server-recorded conflicts are confirmed without waiting for pullInterval.
          if (rep !== undefined && !destroyed) {
            queueMicrotask(() => {
              if (rep !== undefined && !destroyed) {
                void rep.pull({ now: true }).catch(() => {});
              }
            });
          }
          return {
            httpRequestInfo: { httpStatusCode: 200, errorMessage: "" },
          };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          if (!fatal) {
            $syncStatus.set({ status: "recovering" });
          }
          return {
            httpRequestInfo: {
              httpStatusCode: 500,
              errorMessage: message,
            },
          };
        }
      };

      const puller: Puller = async (requestBody) => {
        if (requestBody.pullVersion !== 1) {
          return {
            httpRequestInfo: {
              httpStatusCode: 400,
              errorMessage: "Unsupported pullVersion",
            },
          };
        }
        try {
          const response = await rpc.pull({
            authToken,
            buildId: loadedBuildId,
            projectId,
            request: requestBody,
          });
          if ("patch" in response && rep !== undefined) {
            let pulledMeta: BuildMetaRecord | undefined;
            for (const op of response.patch) {
              if (
                op.op === "put" &&
                op.key === "build/meta" &&
                typeof op.value === "object" &&
                op.value !== null &&
                "version" in op.value &&
                typeof op.value.version === "number"
              ) {
                pulledMeta = op.value as BuildMetaRecord;
              }
              if (
                op.op === "put" &&
                op.key === "build/conflicts" &&
                typeof op.value === "object" &&
                op.value !== null
              ) {
                latestConflicts = op.value as Record<
                  string,
                  SyncConflictRecord
                >;
              }
            }
            if (
              "lastMutationIDChanges" in response &&
              typeof response.lastMutationIDChanges[rep.clientID] === "number"
            ) {
              lastConfirmedMutationId = Math.max(
                lastConfirmedMutationId,
                response.lastMutationIDChanges[rep.clientID]
              );
              settleConfirmedTransactions(
                rep.clientID,
                lastConfirmedMutationId,
                latestConflicts
              );
            }
            handleObservedMeta(pulledMeta);
          }
          return {
            response,
            httpRequestInfo: { httpStatusCode: 200, errorMessage: "" },
          };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          return {
            httpRequestInfo: {
              httpStatusCode: 500,
              errorMessage: message,
            },
          };
        }
      };

      const mutators = createMutators((transactionId, mutationId) => {
        const tracked = pendingTransactions.get(transactionId);
        if (tracked !== undefined) {
          tracked.mutationId = mutationId;
        }
      });

      const instance = new Replicache({
        name: `webstudio-build:${projectId}:${loadedBuildId}`,
        schemaVersion: "1",
        kvStore,
        pullInterval,
        pushDelay,
        mutators,
        pusher,
        puller,
      });
      rep = instance;

      instance.subscribe(
        async (tx) => {
          const meta = (await tx.get("build/meta")) as
            | BuildMetaRecord
            | undefined;
          const conflicts = ((await tx.get("build/conflicts")) ?? {}) as Record<
            string,
            SyncConflictRecord
          >;
          return { meta, conflicts };
        },
        ({ meta, conflicts }) => {
          if (destroyed || rep !== instance) {
            return;
          }
          latestConflicts = conflicts;
          settleConfirmedTransactions(
            instance.clientID,
            lastConfirmedMutationId,
            conflicts
          );
          handleObservedMeta(meta);
        }
      );

      // Pull initial confirmed snapshot & flush any transactions queued before load.
      void instance.pull({ now: true }).catch(() => {});
      const pendingBeforeLoad = queuedBeforeReady.splice(0);
      for (const tx of pendingBeforeLoad) {
        enqueueMutationOnReplicache(tx);
      }
    },
  };
};
