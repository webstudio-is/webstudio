import {
  deleteAssetFoldersWithClient,
  patchAssetFoldersWithClient,
  patchAssets,
  loadAssetsByProjectWithClient,
  prepareAssetPatchWithClient,
  type AssetObjectReader,
} from "@webstudio-is/asset-uploader/server";
import type { Build, ProjectSettings } from "@webstudio-is/project-build";
import { parseConfig } from "@webstudio-is/project-build/persistence";
import {
  BUILD_SNAPSHOT_PAYLOAD_COLUMNS,
  commitBuildSnapshotWrite,
  createBuildSnapshotDocument,
  createUniqueBuildSnapshotKey,
  extractBuildPayloadColumns,
  loadRawBuildById,
  loadVerifiedBuildSnapshotForRow,
  type BuildSnapshotSyncState,
} from "@webstudio-is/project-build/server";
import type { Database } from "@webstudio-is/postgrest/index.server";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import type { Project } from "./project";
import { updatePreviewImage } from "./project";
import { validateProjectSettingsContactEmail } from "./project-settings-email";
import {
  createBuildPatchUpdate,
  singlePlayerVersionMismatchResult,
  type BuildPatchChange,
  type BuildPatchTransaction,
  type PatchableBuildRow,
} from "./build-patch-core";

export type { BuildPatchChange, BuildPatchTransaction };

export type PatchBuildResult =
  | { status: "ok"; version: number }
  | { status: "version_mismatched"; errors: string }
  | { status: "error"; errors: string };

type PatchLoadedBuildResult =
  | {
      status: "ok";
      version: number;
      build: PatchableBuildRow;
    }
  | { status: "version_mismatched"; errors: string }
  | { status: "error"; errors: string };

export const patchLoadedBuild = async (
  {
    build,
    buildId,
    projectId,
    transactions,
    clientVersion,
    assetStore,
    nextSyncState,
  }: {
    build: PatchableBuildRow;
    buildId: Build["id"];
    projectId: Project["id"];
    transactions: BuildPatchTransaction[];
    clientVersion: number;
    assetStore?: AssetObjectReader;
    nextSyncState?: BuildSnapshotSyncState;
  },
  context: AppContext
): Promise<PatchLoadedBuildResult> => {
  const result = await createBuildPatchUpdate({
    build,
    clientVersion,
    transactions,
    loadAssets: async (ids, patches) => {
      const client = context.postgrest.client;
      if (patches.length === 0) {
        return {
          assets: await loadAssetsByProjectWithClient(projectId, client, ids),
          changedAssetIds: new Set(),
        };
      }
      const { assetsMap, canonicalAssets } = await prepareAssetPatchWithClient({
        projectId,
        client,
        patches,
      });
      const changedAssetIds = new Set<string>();
      for (const [id, asset] of canonicalAssets) {
        const previous = assetsMap.get(id);
        if (
          previous?.type !== asset.type ||
          previous?.format !== asset.format ||
          previous?.name !== asset.name
        ) {
          changedAssetIds.add(id);
        }
      }
      return { assets: [...canonicalAssets.values()], changedAssetIds };
    },
  });

  if (result.status !== "ok") {
    return result;
  }

  if (result.update === undefined) {
    return { status: "ok", version: result.nextVersion, build };
  }
  const buildUpdate = result.update;
  if (typeof buildUpdate.projectSettings === "string") {
    const nextSettings = parseConfig<ProjectSettings>(
      buildUpdate.projectSettings
    );
    const currentSettings = parseConfig<ProjectSettings>(build.projectSettings);
    const error = await validateProjectSettingsContactEmail({
      projectId,
      currentContactEmail: currentSettings.meta.contactEmail,
      nextContactEmail: nextSettings.meta.contactEmail,
      context,
    });
    if (error !== undefined) {
      return { status: "error", errors: error };
    }
  }
  if (result.assetPatches.length > 0 && assetStore === undefined) {
    throw new Error("Asset object storage is required to patch assets");
  }
  // build.patch does not have the worker's atomic Build+asset commit path.
  // Apply app-side asset mutations before marking the Build with
  // lastTransactionId so a failed asset mutation is not later treated as an
  // already-saved retry. When object storage writes are enabled, stage and
  // readback-verify the R2 candidate BEFORE running asset/folder mutations so
  // R2 failures cannot leave partial asset/folder side effects.
  const applyAssetAndFolderMutations = async () => {
    const deletedAssetFolderIds =
      result.assetFolderPatches.length === 0
        ? []
        : await patchAssetFoldersWithClient(
            { projectId, client: context.postgrest.client },
            result.assetFolderPatches.flat(),
            { deferDeletes: true }
          );
    if (result.assetPatches.length > 0) {
      await patchAssets(
        { projectId, assetStore: assetStore! },
        result.assetPatches.flat(),
        context
      );
    }
    await deleteAssetFoldersWithClient(
      { projectId, ids: deletedAssetFolderIds },
      context.postgrest.client
    );
  };

  let mergedBuildRow: PatchableBuildRow = {
    ...build,
    ...buildUpdate,
    version: result.nextVersion,
  };

  const buildStorage = context.buildStorage;
  if (buildStorage?.writeEnabled) {
    const existingSnapshot =
      build.snapshotKey !== null && build.snapshotKey !== undefined
        ? await loadVerifiedBuildSnapshotForRow(build, buildStorage)
        : undefined;
    const hasAllPayloadColumns = BUILD_SNAPSHOT_PAYLOAD_COLUMNS.every(
      (column) => typeof mergedBuildRow[column] === "string"
    );
    const completeBaseRow: PatchableBuildRow =
      existingSnapshot !== undefined
        ? { ...build, ...existingSnapshot.payload }
        : hasAllPayloadColumns
          ? build
          : await loadRawBuildById(context, buildId);
    mergedBuildRow = {
      ...completeBaseRow,
      ...buildUpdate,
      version: result.nextVersion,
    };

    const snapshotKey = createUniqueBuildSnapshotKey({
      prefix: buildStorage.keyPrefix,
      projectId,
      buildId,
      version: result.nextVersion,
    });
    const syncState: BuildSnapshotSyncState | undefined =
      nextSyncState !== undefined
        ? nextSyncState
        : existingSnapshot?.sync === undefined
          ? undefined
          : {
              ...existingSnapshot.sync,
              payloadVersion: result.nextVersion,
            };
    const document = createBuildSnapshotDocument({
      buildId,
      projectId,
      version: result.nextVersion,
      lastTransactionId: buildUpdate.lastTransactionId ?? null,
      payload: extractBuildPayloadColumns(mergedBuildRow),
      sync: syncState,
    });
    const dbUpdate: Database["public"]["Tables"]["Build"]["Update"] = {
      version: result.nextVersion,
      lastTransactionId: buildUpdate.lastTransactionId,
      updatedAt: buildUpdate.updatedAt,
      snapshotKey,
      // Keep marketplaceProduct in Postgres so ApprovedMarketplaceProduct SQL view stays current.
      ...(buildUpdate.marketplaceProduct !== undefined
        ? { marketplaceProduct: buildUpdate.marketplaceProduct }
        : {}),
    };

    const committed = await commitBuildSnapshotWrite({
      context,
      buildStorage,
      buildId,
      snapshotKey,
      document,
      beforeCommit: applyAssetAndFolderMutations,
      commit: async () => {
        const update = await context.postgrest.client
          .from("Build")
          .update(dbUpdate, { count: "exact" })
          .match({
            id: buildId,
            projectId,
            version: clientVersion,
          });
        return { error: update.error, count: update.count };
      },
    });

    if (committed.status === "conflict") {
      return singlePlayerVersionMismatchResult;
    }

    mergedBuildRow = {
      ...mergedBuildRow,
      version: committed.version,
      snapshotKey: committed.snapshotKey,
    };
  } else {
    let dbUpdate: Database["public"]["Tables"]["Build"]["Update"] = buildUpdate;
    if (build.snapshotKey !== null && build.snapshotKey !== undefined) {
      // Safe rollback when Build object-storage writes are disabled while editing
      // an already-migrated row: always reload the verified full R2 snapshot so
      // compacted SQL columns on a partial row can never overwrite live data,
      // then materialize all 11 updated payload columns back into Postgres and
      // atomically clear snapshotKey in the same CAS write.
      const existingSnapshot = await loadVerifiedBuildSnapshotForRow(
        build,
        buildStorage
      );
      const completeBaseRow: PatchableBuildRow =
        existingSnapshot !== undefined
          ? { ...build, ...existingSnapshot.payload }
          : await loadRawBuildById(context, buildId);
      mergedBuildRow = {
        ...completeBaseRow,
        ...buildUpdate,
        version: result.nextVersion,
        snapshotKey: null,
      };
      dbUpdate = {
        ...extractBuildPayloadColumns(mergedBuildRow),
        version: result.nextVersion,
        lastTransactionId: buildUpdate.lastTransactionId,
        updatedAt: buildUpdate.updatedAt,
        snapshotKey: null,
      };
    }

    await applyAssetAndFolderMutations();

    const update = await context.postgrest.client
      .from("Build")
      .update(dbUpdate, { count: "exact" })
      .match({
        id: buildId,
        projectId,
        version: clientVersion,
      });

    if (update.error) {
      console.error(update.error);
      throw update.error;
    }
    if (update.count == null) {
      console.error("Update count is null");
      throw new Error("Update count is null");
    }

    if (update.count === 0) {
      return singlePlayerVersionMismatchResult;
    }
  }

  if (result.previewImageAssetId !== undefined) {
    // Build commit already succeeded; do not report a committed save as failed
    // if updating the derived project preview pointer encounters an error.
    try {
      await updatePreviewImage(
        { assetId: result.previewImageAssetId, projectId },
        context
      );
    } catch (error) {
      console.error(
        "[build-patch] Failed to update project preview image after Build commit:",
        error
      );
    }
  }

  return {
    status: "ok",
    version: mergedBuildRow.version,
    build: mergedBuildRow,
  };
};

export const patchBuild = async (
  {
    buildId,
    projectId,
    transactions,
    clientVersion,
    assetStore,
  }: {
    buildId: Build["id"];
    projectId: Project["id"];
    transactions: BuildPatchTransaction[];
    clientVersion: number;
    assetStore?: AssetObjectReader;
  },
  context: AppContext
): Promise<PatchBuildResult> => {
  const build = await loadRawBuildById(context, buildId);
  const result = await patchLoadedBuild(
    { build, buildId, projectId, transactions, clientVersion, assetStore },
    context
  );

  if (result.status !== "ok") {
    return result;
  }

  return { status: "ok", version: result.version };
};
