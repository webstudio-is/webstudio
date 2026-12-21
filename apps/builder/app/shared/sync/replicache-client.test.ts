import { describe, expect, test, vi } from "vitest";
import { type PullResponseOKV1 } from "replicache";
import { $syncStatus } from "@webstudio-is/sync-client";
import { createReplicacheSyncClient } from "./replicache-client";
import { draftPersistence } from "./draft-persistence";
import { $committedVersion } from "./project-queue";

describe("createReplicacheSyncClient", () => {
  test("persists mutations via Replicache, resolves draftPersistence, and reports fatal version_mismatched conflicts", async () => {
    let version = 0;
    const lastMutationIDChanges: Record<string, number> = {};
    const conflicts: Record<
      string,
      {
        code: "version_mismatched" | "authorization_error" | "error";
        transactionId: string;
        message: string;
        version: number;
      }
    > = {};
    let injectStaleConflict = false;

    const onFatalConflict = vi.fn();
    draftPersistence.reset("project-1");
    $syncStatus.set({ status: "idle" });

    const client = createReplicacheSyncClient({
      authPermit: "own",
      authToken: undefined,
      initialServerState: new Map(),
      projectId: "project-1",
      kvStore: "mem",
      pullInterval: null,
      pushDelay: 10,
      onFatalConflict,
      transport: {
        push: async ({ request }) => {
          for (const mutation of request.mutations) {
            version += 1;
            lastMutationIDChanges[mutation.clientID] = mutation.id;
            const args = mutation.args as { transaction: { id: string } };
            if (injectStaleConflict) {
              conflicts[`${mutation.clientID}:${mutation.id}`] = {
                code: "version_mismatched",
                transactionId: args.transaction.id,
                message: "Build changed in another tab",
                version,
              };
            }
          }
          return { status: "ok", version };
        },
        pull: async ({ request }): Promise<PullResponseOKV1> => {
          const cookieVersion =
            typeof request.cookie === "object" &&
            request.cookie !== null &&
            "version" in request.cookie
              ? Number(request.cookie.version)
              : -1;
          const unchanged = cookieVersion === version;
          return {
            cookie: { order: version, version },
            lastMutationIDChanges: unchanged
              ? {}
              : { ...lastMutationIDChanges },
            patch: unchanged
              ? []
              : [
                  {
                    op: "put",
                    key: "build/meta",
                    value: {
                      buildId: "build-1",
                      projectId: "project-1",
                      version,
                      lastTransactionId: null,
                    },
                  },
                  {
                    op: "put",
                    key: "build/conflicts",
                    value: { ...conflicts },
                  },
                ],
          };
        },
      },
    });

    try {
      client.onDataLoaded({ id: "build-1", version: 0 });
      const storage = client.storages[0];

      storage.sendTransaction({
        id: "tx-1",
        object: "server",
        payload: [],
      });

      const controller = new AbortController();
      await draftPersistence.wait("project-1", {
        signal: controller.signal,
        timeoutMs: 5_000,
      });

      expect($committedVersion.get()).toBe(1);
      expect($syncStatus.get().status).toBe("idle");
      expect(onFatalConflict).not.toHaveBeenCalled();

      injectStaleConflict = true;
      storage.sendTransaction({
        id: "tx-stale",
        object: "server",
        payload: [],
      });

      await vi.waitFor(
        () => {
          expect(onFatalConflict).toHaveBeenCalledWith(
            "Build changed in another tab"
          );
        },
        { timeout: 5_000 }
      );
    } finally {
      client.destroy();
      draftPersistence.reset();
    }
  });

  test("skips remote reload on metadata-only version bumps and still hydrates real remote payload updates", async () => {
    let version = 1;
    let payloadVersion = 1;
    const loadRemoteBuilderData = vi.fn(async () => ({
      id: "build-1",
      version,
    }));
    const onRemoteDataLoaded = vi.fn();

    draftPersistence.reset("project-1");
    $syncStatus.set({ status: "idle" });

    const client = createReplicacheSyncClient({
      authPermit: "own",
      authToken: undefined,
      initialServerState: new Map(),
      projectId: "project-1",
      kvStore: "mem",
      pullInterval: 30,
      pushDelay: 10,
      loadRemoteBuilderData: loadRemoteBuilderData as never,
      onRemoteDataLoaded: onRemoteDataLoaded as never,
      transport: {
        push: async () => ({ status: "ok", version }),
        pull: async ({ request }): Promise<PullResponseOKV1> => {
          const cookieVersion =
            typeof request.cookie === "object" &&
            request.cookie !== null &&
            "version" in request.cookie
              ? Number(request.cookie.version)
              : -1;
          const unchanged = cookieVersion === version;
          return {
            cookie: { order: version, version },
            lastMutationIDChanges: {},
            patch: unchanged
              ? []
              : [
                  {
                    op: "put",
                    key: "build/meta",
                    value: {
                      buildId: "build-1",
                      projectId: "project-1",
                      version,
                      payloadVersion,
                      lastTransactionId: null,
                    },
                  },
                  {
                    op: "put",
                    key: "build/conflicts",
                    value: {},
                  },
                ],
          };
        },
      },
    });

    try {
      client.onDataLoaded({ id: "build-1", version: 1 });

      // Simulate another client's rejected conflict bumping version 1 -> 2 without changing payloadVersion (1)
      version = 2;
      payloadVersion = 1;
      await vi.waitFor(
        () => {
          expect($committedVersion.get()).toBe(2);
        },
        { timeout: 3_000 }
      );
      expect(loadRemoteBuilderData).not.toHaveBeenCalled();
      expect(onRemoteDataLoaded).not.toHaveBeenCalled();

      // Now simulate a real remote payload edit advancing version 2 -> 3 and payloadVersion -> 3
      version = 3;
      payloadVersion = 3;
      await vi.waitFor(
        () => {
          expect(onRemoteDataLoaded).toHaveBeenCalledTimes(1);
        },
        { timeout: 3_000 }
      );
      expect(loadRemoteBuilderData).toHaveBeenCalledTimes(1);
      expect($committedVersion.get()).toBe(3);
    } finally {
      client.destroy();
      draftPersistence.reset();
    }
  });
});
