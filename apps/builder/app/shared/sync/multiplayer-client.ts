import { fetch as builderFetch } from "../fetch.client";
import { refreshPageCopyCatalog } from "./page-copy-catalog.client";
import type { Project } from "@webstudio-is/project";
import { createId } from "@webstudio-is/sdk";
import type { AuthPermit } from "@webstudio-is/trpc-interface/index.server";
import { toast } from "@webstudio-is/design-system";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { loadBuilderData, type LoadedBuilderData } from "~/shared/builder-data";
import {
  createMultiplayerSyncEmitter,
  startMultiplayerPresenceSync,
} from "./multiplayer-sync";
import type { SyncStorage } from "~/shared/sync-client";

export type MultiplayerSyncClient = {
  clientId: string;
  emitter: ReturnType<typeof createMultiplayerSyncEmitter>;
  storages: SyncStorage[];
  destroy(): void;
  onDataLoaded(data: LoadedBuilderData): void;
  setSignal(signal: AbortSignal): void;
};

const combineAbortSignals = (first: AbortSignal, second: AbortSignal) => {
  const controller = new AbortController();
  const abort = (reason: unknown) => {
    if (controller.signal.aborted === false) {
      controller.abort(reason);
    }
  };
  if (first.aborted) {
    abort(first.reason);
    return { signal: controller.signal, cleanup: () => {} };
  }
  if (second.aborted) {
    abort(second.reason);
    return { signal: controller.signal, cleanup: () => {} };
  }
  const onFirstAbort = () => abort(first.reason);
  const onSecondAbort = () => abort(second.reason);
  first.addEventListener("abort", onFirstAbort, { once: true });
  second.addEventListener("abort", onSecondAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      first.removeEventListener("abort", onFirstAbort);
      second.removeEventListener("abort", onSecondAbort);
    },
  };
};

const createCollabAuthTokenLoader = ({
  authPermit,
  authToken,
  buildId,
  projectId,
}: {
  authPermit: AuthPermit;
  authToken: string | undefined;
  buildId: () => string | undefined;
  projectId: Project["id"];
}): (() => Promise<string | undefined>) => {
  if (authPermit === "view") {
    return async () => undefined;
  }
  if (authToken !== undefined) {
    return async () => authToken;
  }
  return async () => {
    const currentBuildId = buildId();
    if (currentBuildId === undefined) {
      throw new Error("Build id is not ready for collaboration token");
    }
    const result = await nativeClient.build.createCollabToken.query({
      buildId: currentBuildId,
      projectId,
    });
    return result.token;
  };
};

export const createMultiplayerSyncClient = ({
  applyBuilderData,
  authPermit,
  authToken,
  projectId,
  relayUrl,
  signal,
  createTransport,
}: {
  applyBuilderData: (data: LoadedBuilderData) => void;
  authPermit: AuthPermit;
  authToken: string | undefined;
  projectId: Project["id"];
  relayUrl: string;
  signal: AbortSignal;
  createTransport?: Parameters<
    typeof createMultiplayerSyncEmitter
  >[0]["createTransport"];
}): MultiplayerSyncClient => {
  let buildId: string | undefined;
  let activeSignal = signal;
  let unsubscribePresence: (() => void) | undefined;
  const clientId = createId();
  const emitter = createMultiplayerSyncEmitter({
    projectId,
    getAuthToken: createCollabAuthTokenLoader({
      authPermit,
      authToken,
      buildId: () => buildId,
      projectId,
    }),
    clientId,
    url: relayUrl,
    createTransport,
    refreshPageCopyCatalog: (catalog, refreshSignal) => {
      const origin = window.location.origin;
      return refreshPageCopyCatalog(
        {
          origin,
          requestOrigin: origin,
          projectId,
          authToken,
          request: builderFetch,
        },
        catalog,
        refreshSignal
      );
    },
    onReload: async (_message, reloadSignal) => {
      const { signal: combinedSignal, cleanup } = combineAbortSignals(
        activeSignal,
        reloadSignal
      );
      try {
        combinedSignal.throwIfAborted();
        const reloaded = await loadBuilderData({
          projectId,
          signal: combinedSignal,
          silent: true,
          skipCache: true,
        });
        combinedSignal.throwIfAborted();
        applyBuilderData(reloaded);
        return reloaded.version;
      } catch (error) {
        if (combinedSignal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        throw error;
      } finally {
        cleanup();
      }
    },
    onUserMessage: (message) => {
      if (activeSignal.aborted) {
        return;
      }
      toast.error(message, { id: "multiplayer-sync-message" });
    },
  });

  return {
    clientId,
    emitter,
    storages: [],
    destroy() {
      emitter.close();
      unsubscribePresence?.();
      unsubscribePresence = undefined;
    },
    onDataLoaded(data) {
      buildId = data.id;
      emitter.connect(data.id);
      unsubscribePresence?.();
      unsubscribePresence = startMultiplayerPresenceSync(emitter);
    },
    setSignal(nextSignal) {
      activeSignal = nextSignal;
    },
  };
};
