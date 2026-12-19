import {
  AuthorizationError,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import {
  baseBuildPatchColumns,
  getBuildPatchColumns,
  patchLoadedBuild,
  requireBuildColumn,
  selectBuildColumns,
  type BuildPatchColumn,
  type BuildPatchRow,
} from "@webstudio-is/project/index.server";
import type { AssetObjectReader } from "@webstudio-is/asset-uploader/server";
import { loadAssetFoldersByProject } from "@webstudio-is/asset-uploader/server";
import { createAssetClient } from "~/shared/asset-client";
import { validatePageCopyGuard } from "../page-copy-guard.server";
import {
  assertProjectPermit,
  authorizePatchEntries,
  createContentModeCapabilities,
  createWriterContext,
  type AuthorizedPatchEntry,
} from "./patch-auth.server";
import type {
  NormalizedPatchRequest,
  PatchEntry,
} from "./patch-normalize.server";

const contentModeBuildColumns = [
  "pages",
  "instances",
  "props",
  "styleSources",
  "styleSourceSelections",
  "styles",
  "breakpoints",
] as const satisfies readonly BuildPatchColumn[];

type PatchEntryResult =
  | { seq?: number; transactionId: string; status: "accepted" }
  | {
      seq?: number;
      transactionId: string;
      status: "rejected" | "failed";
      errors: string;
    };

type PatchResult =
  | { status: "ok"; version?: number; entries?: PatchEntryResult[] }
  | { status: "partial"; version: number; entries: PatchEntryResult[] }
  | { status: "version_mismatched"; errors: string }
  | { status: "authorization_error"; errors: string }
  | { status: "error"; errors: string };

export const toPatchResult = async (error: unknown): Promise<PatchResult> => {
  if (error instanceof AuthorizationError) {
    return {
      status: "authorization_error",
      errors: error.message,
    };
  }

  if (error instanceof Response && error.ok === false) {
    return {
      status: "authorization_error",
      errors: error.statusText,
    };
  }

  if (error instanceof Response) {
    return {
      status: "error",
      errors: await error.text(),
    };
  }

  console.error(error);
  return {
    status: "error",
    errors: error instanceof Error ? error.message : JSON.stringify(error),
  };
};

const loadBuildState = async (context: AppContext, buildId: string) => {
  const build = await context.postgrest.client
    .from("Build")
    .select("projectId, version")
    .eq("id", buildId)
    .single();

  if (build.error) {
    throw build.error;
  }

  return {
    projectId: String(build.data.projectId),
    version: Number(build.data.version),
  };
};

const loadBuildForContentMode = async (
  context: AppContext,
  buildId: string
) => {
  return selectBuildColumns(context, buildId, contentModeBuildColumns);
};

const loadBuildForPatch = async ({
  authorized,
  context,
  state,
  clientVersion,
  buildId,
}: {
  authorized: AuthorizedPatchEntry[];
  context: AppContext;
  state: Awaited<ReturnType<typeof loadBuildState>>;
  clientVersion: number;
  buildId: string;
}): Promise<BuildPatchRow> => {
  const columns =
    authorized.length === 1 && state.version > clientVersion
      ? baseBuildPatchColumns
      : getBuildPatchColumns(authorized.map(({ entry }) => entry.transaction));
  const build = await selectBuildColumns(context, buildId, columns);

  return {
    ...build,
    projectId: String(requireBuildColumn(build, "projectId")),
    version: Number(requireBuildColumn(build, "version")),
    lastTransactionId: build.lastTransactionId ?? null,
  };
};

const assertBuildProject = (
  state: { projectId: string },
  patch: Pick<NormalizedPatchRequest, "buildId" | "projectId">
) => {
  if (state.projectId !== patch.projectId) {
    throw new Error("Build does not belong to project");
  }
};

const acceptedResult = (entry: PatchEntry): PatchEntryResult => ({
  seq: entry.seq,
  transactionId: entry.transaction.id,
  status: "accepted",
});

const failedResult = (entry: PatchEntry, errors: string): PatchEntryResult => ({
  seq: entry.seq,
  transactionId: entry.transaction.id,
  status: "failed",
  errors,
});

const rejectedResult = ({
  entry,
  errors,
}: {
  entry: PatchEntry;
  errors: string;
}): PatchEntryResult => ({
  seq: entry.seq,
  transactionId: entry.transaction.id,
  status: "rejected",
  errors,
});

const applyAuthorizedEntries = async ({
  authorized,
  build,
  patch,
  version,
  assetStore,
}: {
  authorized: AuthorizedPatchEntry[];
  build?: BuildPatchRow;
  patch: NormalizedPatchRequest;
  version: number;
  assetStore: AssetObjectReader;
}) => {
  if (authorized.length === 0) {
    return {
      version,
      entries: [] satisfies PatchEntryResult[],
      status: "ok" as const,
    };
  }
  if (build === undefined) {
    throw new Error("Build data is required to apply patch entries.");
  }
  let currentBuild = build;

  const applyContext = authorized[0].context;
  const hasSharedContext = authorized.every(
    ({ context }) => context === applyContext
  );

  const hasPageCopyGuard = authorized.some(
    ({ entry }) => entry.transaction.pageCopyGuard !== undefined
  );
  if (hasSharedContext && hasPageCopyGuard === false) {
    const batchResult = await patchLoadedBuild(
      {
        build: currentBuild,
        buildId: patch.buildId,
        projectId: patch.projectId,
        clientVersion: version,
        transactions: authorized.map(({ entry }) => entry.transaction),
        assetStore,
      },
      applyContext
    );

    if (batchResult.status === "ok") {
      return {
        status: "ok" as const,
        version: batchResult.version,
        entries: authorized.map(({ entry }) => acceptedResult(entry)),
      };
    }

    if (batchResult.status === "version_mismatched") {
      return batchResult;
    }
  }

  const entries: PatchEntryResult[] = [];
  let currentVersion = version;
  let previousError: string | undefined;

  for (const { entry, context: entryContext } of authorized) {
    if (previousError !== undefined) {
      entries.push(failedResult(entry, previousError));
      continue;
    }
    if (entry.transaction.pageCopyGuard !== undefined) {
      if (currentBuild.lastTransactionId === entry.transaction.id) {
        currentVersion = currentBuild.version;
        entries.push(acceptedResult(entry));
        continue;
      }
      if (
        (await validatePageCopyGuard({
          guard: entry.transaction.pageCopyGuard,
          context: entryContext,
          projectId: patch.projectId,
          buildId: patch.buildId,
          version: currentBuild.version,
        })) === false
      ) {
        previousError = "VERSION_CONFLICT";
        entries.push(failedResult(entry, previousError));
        continue;
      }
    }
    const entryResult = await patchLoadedBuild(
      {
        build: currentBuild,
        buildId: patch.buildId,
        projectId: patch.projectId,
        clientVersion: currentVersion,
        transactions: [entry.transaction],
        assetStore,
      },
      entryContext
    );

    if (entryResult.status === "ok") {
      currentVersion = entryResult.version;
      currentBuild = entryResult.build;
      entries.push(acceptedResult(entry));
      continue;
    }
    if (entryResult.status === "version_mismatched") {
      return entryResult;
    }
    previousError = entryResult.errors;
    entries.push(failedResult(entry, entryResult.errors));
  }

  return {
    status: "partial" as const,
    version: currentVersion,
    entries,
  };
};

export const applyPatchRequest = async (
  context: AppContext,
  patch: NormalizedPatchRequest
): Promise<PatchResult> => {
  const state = await loadBuildState(context, patch.buildId);
  assertBuildProject(state, patch);
  const { authorized, rejected } = await authorizePatchEntries(
    context,
    patch,
    async () => {
      const build = await loadBuildForContentMode(context, patch.buildId);
      const capabilities = createContentModeCapabilities({
        pages: build.pages,
        instances: build.instances,
        props: build.props,
        styleSources: build.styleSources,
        styleSourceSelections: build.styleSourceSelections,
        styles: build.styles,
        breakpoints: build.breakpoints,
      });
      if (
        patch.entries.some(({ transaction }) =>
          transaction.payload.some(
            ({ namespace }) => namespace === "assetFolders"
          )
        )
      ) {
        const folders = await loadAssetFoldersByProject(
          patch.projectId,
          context,
          {
            skipPermissionsCheck: true,
          }
        );
        capabilities.assetFolders = new Map(
          folders.map((folder) => [folder.id, folder])
        );
      }
      return capabilities;
    }
  );
  const build =
    authorized.length === 0
      ? undefined
      : await loadBuildForPatch({
          authorized,
          context,
          state,
          clientVersion: patch.clientVersion,
          buildId: patch.buildId,
        });
  const applied = await applyAuthorizedEntries({
    authorized,
    build,
    patch,
    version: authorized.length === 0 ? state.version : patch.clientVersion,
    assetStore: createAssetClient(),
  });

  if (applied.status === "version_mismatched") {
    return applied;
  }

  const entriesByTransactionId = new Map<string, PatchEntryResult[]>();
  for (const entryResult of [
    ...rejected.map(rejectedResult),
    ...applied.entries,
  ]) {
    const entries = entriesByTransactionId.get(entryResult.transactionId) ?? [];
    entries.push(entryResult);
    entriesByTransactionId.set(entryResult.transactionId, entries);
  }
  const entries = patch.entries.flatMap((entry) => {
    return entriesByTransactionId.get(entry.transaction.id)?.shift() ?? [];
  });
  const hasPartialResult = entries.some((entry) => entry.status !== "accepted");
  if (hasPartialResult) {
    return {
      status: "partial",
      version: applied.version,
      entries,
    };
  }

  return { status: "ok", version: applied.version, entries };
};

export const loadAuthorizedPatchState = async ({
  authToken,
  buildId,
  context,
}: {
  authToken: string;
  buildId: string;
  context: AppContext;
}) => {
  const state = await loadBuildState(context, buildId);
  const writerContext = await createWriterContext(context, authToken);
  await assertProjectPermit({
    context: writerContext,
    permit: "edit",
    projectId: state.projectId,
  });
  return state;
};
