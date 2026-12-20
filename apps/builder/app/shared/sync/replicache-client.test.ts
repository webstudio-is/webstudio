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
});
