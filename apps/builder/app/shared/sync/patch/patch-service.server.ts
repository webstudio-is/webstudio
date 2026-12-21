import {
  AuthorizationError,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import {
  patchLoadedBuild,
  type PatchableBuildRow,
} from "@webstudio-is/project/index.server";
import {
  BUILD_SNAPSHOT_PAYLOAD_COLUMNS,
  resolveBuildRowPayload,
} from "@webstudio-is/project-build/server";
import type { Database } from "@webstudio-is/postgrest/index.server";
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

type BuildRow = Database["public"]["Tables"]["Build"]["Row"];
type BuildColumn = keyof BuildRow;

const baseBuildPatchColumns = [
  "projectId",
  "version",
  "lastTransactionId",
] as const satisfies BuildColumn[];

const contentModeBuildColumns = [
  "pages",
  "instances",
  "props",
  "styleSources",
  "styleSourceSelections",
  "styles",
  "breakpoints",
] as const satisfies BuildColumn[];

const namespaceBuildColumns = {
  pages: ["pages", "instances", "props"],
  projectSettings: ["projectSettings"],
  breakpoints: ["breakpoints"],
  instances: ["pages", "instances", "props"],
  props: ["props", "instances"],
  assets: ["props", "instances"],
  styleSourceSelections: ["styleSourceSelections"],
  styleSources: ["styleSources"],
  styles: ["styles"],
  dataSources: ["dataSources"],
  resources: ["resources"],
  marketplaceProduct: ["marketplaceProduct"],
} as const satisfies Record<string, readonly BuildColumn[]>;

type BuildPatchNamespace = keyof typeof namespaceBuildColumns;

const isBuildPatchNamespace = (
  namespace: string
): namespace is BuildPatchNamespace => {
  return Object.hasOwn(namespaceBuildColumns, namespace);
};

const getNamespaceBuildColumns = (namespace: string) => {
  if (isBuildPatchNamespace(namespace)) {
    return namespaceBuildColumns[namespace];
  }
  return [];
};

const getBuildPatchColumns = (
  authorized: AuthorizedPatchEntry[],
  context: AppContext
) => {
  const columns = new Set<BuildColumn>(baseBuildPatchColumns);
  if (context.buildStorage?.writeEnabled) {
    for (const column of BUILD_SNAPSHOT_PAYLOAD_COLUMNS) {
      columns.add(column);
    }
    return Array.from(columns);
  }
  for (const { entry } of authorized) {
    for (const change of entry.transaction.payload) {
      for (const column of getNamespaceBuildColumns(change.namespace)) {
        columns.add(column);
      }
    }
  }
  return Array.from(columns);
};

const selectBuildColumns = async (
  context: AppContext,
  buildId: string,
  columns: readonly BuildColumn[]
) => {
  const selectedColumns =
    context.buildStorage === undefined
      ? columns
      : Array.from(
          new Set<BuildColumn>([
            "id",
            "projectId",
            "version",
            "deployment",
            "snapshotId",
            "snapshotKey",
            ...columns,
          ])
        );
  const build = await context.postgrest.client
    .from("Build")
    .select(selectedColumns.join(", "))
    .eq("id", buildId);

  if (build.error) {
    throw build.error;
  }

  if (build.data.length !== 1) {
    throw new Error(
      `Results contain ${build.data.length} row(s) requires 1 row`
    );
  }

  const row = build.data[0] as unknown as Partial<BuildRow> &
    Pick<BuildRow, (typeof columns)[number]>;
  if (
    context.buildStorage === undefined &&
    row.snapshotId == null &&
    row.snapshotKey == null
  ) {
    return row;
  }
  return (await resolveBuildRowPayload(
    { ...row, id: row.id ?? buildId },
    context.buildStorage
  )) as unknown as Partial<BuildRow> & Pick<BuildRow, (typeof columns)[number]>;
};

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
  buildId,
}: {
  authorized: AuthorizedPatchEntry[];
  context: AppContext;
  state: Awaited<ReturnType<typeof loadBuildState>>;
  buildId: string;
}) => {
  const build = await selectBuildColumns(
    context,
    buildId,
    getBuildPatchColumns(authorized, context)
  );

  return {
    ...build,
    projectId: String(build.projectId),
    version: Number(build.version),
  } as BuildRow;
};

export const assertBuildProject = (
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
  build?: BuildRow;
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
  let currentBuild: PatchableBuildRow = build;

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

export const loadContentModeCapabilitiesForEntries = async ({
  build,
  projectId,
  entries,
  context,
}: {
  build: Parameters<typeof createContentModeCapabilities>[0];
  projectId: string;
  entries: readonly PatchEntry[];
  context: AppContext;
}) => {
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
    entries.some(({ transaction }) =>
      transaction.payload.some(({ namespace }) => namespace === "assetFolders")
    )
  ) {
    const folders = await loadAssetFoldersByProject(projectId, context, {
      skipPermissionsCheck: true,
    });
    capabilities.assetFolders = new Map(
      folders.map((folder) => [folder.id, folder])
    );
  }
  return capabilities;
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
      return await loadContentModeCapabilitiesForEntries({
        build,
        projectId: patch.projectId,
        entries: patch.entries,
        context,
      });
    }
  );
  const build =
    authorized.length === 0
      ? undefined
      : await loadBuildForPatch({
          authorized,
          context,
          state,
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
