import {
  json,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import isValidFilename from "valid-filename";
import {
  assertAssetCapacity,
  chunkPostgrestFileNames,
  createAssetRows,
  getCollectionFolderIds,
  loadAssetDataByProject,
  loadAssetFoldersByProjectWithClient,
  validateCollectionAssetPatch,
  PostgresAssetRepository,
} from "@webstudio-is/asset-uploader/server";
import {
  collectionConfigFilename,
  RequestByteLimitError,
  readBoundedRequestBytes,
} from "@webstudio-is/content-engine";
import {
  isAssetFileName,
  publicApiContractVersion,
} from "@webstudio-is/protocol";
import { createAssetFolderHierarchy, formatAssetName } from "@webstudio-is/sdk";
import { assetResourceLimits } from "@webstudio-is/sdk/asset-resource-limits";
import { pageTransferInsertInput } from "@webstudio-is/project-build/runtime";
import { executeApiRuntimeMutation } from "~/services/api-runtime.server";
import {
  createClipboardAssetPaths,
  pageTransferPageInput,
} from "@webstudio-is/project-build/transfer";
import {
  loadDevBuildByProjectId,
  loadRawBuildById,
} from "@webstudio-is/project-build/server";
import {
  authorizeProject,
  type AppContext,
  type ProjectPermit,
} from "@webstudio-is/trpc-interface/index.server";
import { z } from "zod";
import { createAssetClient } from "~/shared/asset-client";
import { patchLoadedBuild } from "@webstudio-is/project/index.server";
import { assertCliApiContractVersion } from "~/services/api-compatibility.server";
import { validatePageCopyGuardWithAssets } from "~/shared/sync/page-copy-guard.server";
import { authorizeApiProject, ensureApiCsrf } from "~/services/api-auth.server";
import {
  AssetRestPayloadTooLargeError,
  assetRestErrorResponse,
  parseAssetRestIdentifier,
} from "~/services/asset-rest.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import {
  getPageCopyStorageScope,
  isCurrentPageCopyGrant,
  isPageCopyGrantExpired,
  matchesGrantedAssetRevisions,
  pageCopyGrantRequestBytes,
  readPageCopyGrant,
} from "~/services/page-copy-grant.server";
import { PageCopyControlError } from "~/services/page-copy-grant-route.server";

export const relinkAssetItemInput = z.object({
  sourceId: z.string().min(1),
  expectedName: z.string().min(1),
  targetId: z.string().min(1).max(256),
  folderId: z.string().min(1).max(256).optional(),
  filename: z
    .string()
    .min(1)
    .max(assetResourceLimits.assetFilenameCharacters)
    .refine(isValidFilename)
    .optional(),
});

const relinkInput = z.object({
  kind: z.literal("relink"),
  grant: z.string().min(1).max(pageCopyGrantRequestBytes),
  expectedVersion: z.number().int().nonnegative(),
  assets: z
    .array(relinkAssetItemInput)
    .max(500)
    .refine(
      (assets) =>
        new Set(assets.map(({ targetId }) => targetId)).size === assets.length,
      { message: "Duplicate relink targetId" }
    ),
});

export const pageCopyReserveInput = z.object({
  assetId: z.string().min(1).max(256),
  filename: z
    .string()
    .min(1)
    .max(assetResourceLimits.assetFilenameCharacters)
    .refine(isAssetFileName),
  type: z.enum(["image", "font", "file", "video"]),
  folderId: z.string().min(1).max(256).optional(),
  description: z.string().max(4096).optional(),
});

export const pageCopyCommitGuardInput = z.object({
  buildId: z.string(),
  baseVersion: z.number().int().nonnegative(),
  assetCatalogRevision: z.string(),
});

const requestInput = z.discriminatedUnion("kind", [
  relinkInput,
  pageCopyReserveInput.extend({ kind: z.literal("reserve") }),
  z.object({
    kind: z.literal("commit"),
    transactionId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
    pageId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
    transfer: pageTransferInsertInput
      .omit({ projectId: true, item: true })
      .extend({
        item: pageTransferPageInput,
      }),
    guard: pageCopyCommitGuardInput,
  }),
]);

const authorizeDestination = async (
  request: Request,
  permit: ProjectPermit = "build",
  {
    authorizeApiProject: authorizeProjectApi = authorizeApiProject,
    hasProjectPermit = authorizeProject.hasProjectPermit,
  }: {
    authorizeApiProject?: typeof authorizeApiProject;
    hasProjectPermit?: typeof authorizeProject.hasProjectPermit;
  } = {}
) => {
  const projectId = parseAssetRestIdentifier(
    new URL(request.url).searchParams.get("projectId")
  );
  const context = await authorizeProjectApi(request, projectId, permit);
  if ((await hasProjectPermit({ projectId, permit }, context)) === false) {
    throw new Response(null, { status: 403, statusText: "Forbidden" });
  }
  return { projectId, context };
};

export const destinationDependencies = {
  authorizeApiProject,
  hasProjectPermit: authorizeProject.hasProjectPermit,
  authorize: authorizeDestination,
  getStorageScope: getPageCopyStorageScope,
  checkCsrf: ensureApiCsrf,
  loadBuild: loadDevBuildByProjectId,
  loadRawBuild: loadRawBuildById,
  patchBuild: patchLoadedBuild,
  loadAssets: loadAssetDataByProject,
  loadFolders: loadAssetFoldersByProjectWithClient,
  readGrant: readPageCopyGrant,
  isGrantExpired: isPageCopyGrantExpired,
  isCurrentGrant: isCurrentPageCopyGrant,
  assertCapacity: assertAssetCapacity,
  createAssetStore: createAssetClient,
  createAssetRepository: ({
    projectId,
    context,
    assetStore,
  }: {
    projectId: string;
    context: AppContext;
    assetStore: ReturnType<typeof createAssetClient>;
  }) =>
    new PostgresAssetRepository({
      projectId,
      context,
      assetStore,
    }),
};

export const executeGetPageCopyDestination = async ({
  context,
  projectId,
  pageId,
  targetId,
  dependencies = destinationDependencies,
}: {
  context: AppContext;
  projectId: string;
  pageId?: string | null;
  targetId?: string | null;
  dependencies?: typeof destinationDependencies;
}) => {
  const storageScope = dependencies.getStorageScope();
  if (storageScope === undefined) {
    throw new PageCopyControlError(501, "PAGE_COPY_UNSUPPORTED");
  }
  const build = await dependencies.loadBuild(context, projectId);
  return {
    storageScope,
    contractVersion: publicApiContractVersion,
    buildId: build.id,
    version: build.version,
    supportsRelinkFilename: true,
    ...(pageId == null ? {} : { pageExists: build.pages.pages.has(pageId) }),
    ...(targetId == null
      ? {}
      : {
          targetExists:
            build.pages.pages.has(targetId) ||
            build.pages.folders.has(targetId) ||
            build.pages.pageTemplates?.has(targetId) === true,
        }),
  };
};

export const executeReservePageCopyAsset = async ({
  context,
  projectId,
  input,
  dependencies = destinationDependencies,
}: {
  context: AppContext;
  projectId: string;
  input: z.infer<typeof pageCopyReserveInput>;
  dependencies?: typeof destinationDependencies;
}) => {
  if (input.folderId !== undefined) {
    const folders = await dependencies.loadFolders(
      projectId,
      context.postgrest.client
    );
    if (!folders.some(({ id }) => id === input.folderId)) {
      throw new PageCopyControlError(
        409,
        "PAGE_COPY_DESTINATION_FOLDER_MISMATCH"
      );
    }
  }
  const repository = dependencies.createAssetRepository({
    projectId,
    context,
    assetStore: dependencies.createAssetStore(),
  });
  try {
    return await repository.createUploadTicket(
      {
        type: input.type,
        filename: input.filename,
        folderId: input.folderId,
        description: input.description,
      },
      () => input.assetId
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
    }
    throw error;
  }
};

export type PageCopyCommitInput = {
  transactionId: string;
  pageId: string;
  transfer: Omit<z.infer<typeof pageTransferInsertInput>, "projectId">;
  guard: z.infer<typeof pageCopyCommitGuardInput>;
};

export const executeCommitPageCopyPatch = async ({
  context,
  projectId,
  input,
  dependencies = destinationDependencies,
}: {
  context: AppContext;
  projectId: string;
  input: PageCopyCommitInput;
  dependencies?: typeof destinationDependencies;
}) => {
  const current = await dependencies.loadBuild(context, projectId);
  if (current.id !== input.guard.buildId) {
    throw new PageCopyControlError(409, "PAGE_COPY_STALE");
  }
  const build = await dependencies.loadRawBuild(context, input.guard.buildId);
  if (build.projectId !== projectId || build.deployment !== null) {
    throw new PageCopyControlError(404, "NOT_FOUND");
  }
  const hasInsertedTarget =
    input.transfer.item.type === "page"
      ? current.pages.pages.has(input.pageId)
      : input.transfer.item.type === "template"
        ? current.pages.pageTemplates?.has(input.pageId) === true
        : current.pages.folders.has(input.pageId);
  if (build.lastTransactionId === input.transactionId && hasInsertedTarget) {
    return { version: build.version, pageId: input.pageId };
  }
  const guardResult = await validatePageCopyGuardWithAssets({
    guard: input.guard,
    context,
    projectId,
    buildId: input.guard.buildId,
    version: build.version,
    loadAssets: dependencies.loadAssets,
  });
  if (
    current.pages.pages.has(input.pageId) ||
    current.pages.folders.has(input.pageId) ||
    current.pages.pageTemplates?.has(input.pageId) === true ||
    current.version !== build.version ||
    guardResult.valid === false
  ) {
    throw new PageCopyControlError(409, "PAGE_COPY_STALE");
  }
  const { assets, assetFolders } = guardResult;
  const mutation = await executeApiRuntimeMutation<{ id: string }>({
    id: "pageTransfer.insert",
    build: current,
    assets,
    assetFolders,
    input: { ...input.transfer, projectId },
    context: { createPageId: () => input.pageId },
  });
  if (
    mutation.result.id !== input.pageId ||
    mutation.payload.some(
      ({ namespace }) => namespace === "assets" || namespace === "assetFolders"
    )
  ) {
    throw new PageCopyControlError(409, "PAGE_COPY_STALE");
  }
  const result = await dependencies.patchBuild(
    {
      build,
      buildId: input.guard.buildId,
      projectId,
      clientVersion: input.guard.baseVersion,
      transactions: [{ id: input.transactionId, payload: mutation.payload }],
    },
    context
  );
  if (result.status === "version_mismatched") {
    throw new PageCopyControlError(409, "PAGE_COPY_STALE");
  }
  if (result.status !== "ok") {
    throw new Error(result.errors);
  }
  return { version: result.version, pageId: mutation.result.id };
};

export type PageCopyRelinkInput = {
  expectedVersion: number;
  assets: z.infer<typeof relinkAssetItemInput>[];
} & ({ grant: string } | { sourceProjectId: string });

export const executeRelinkPageCopyAssets = async ({
  context,
  projectId,
  input,
  dependencies = destinationDependencies,
}: {
  context: AppContext;
  projectId: string;
  input: PageCopyRelinkInput;
  dependencies?: typeof destinationDependencies;
}) => {
  let grant: Awaited<ReturnType<typeof dependencies.readGrant>>;
  let sourceProjectId: string;
  if ("grant" in input) {
    grant = await dependencies.readGrant(input.grant);
    if (grant === undefined) {
      const assetIds = input.assets.map(({ sourceId }) => sourceId);
      if (await dependencies.isGrantExpired(input.grant, assetIds)) {
        throw new PageCopyControlError(403, "PAGE_COPY_GRANT_EXPIRED");
      }
      throw new PageCopyControlError(403, "FORBIDDEN");
    }
    if (
      input.assets.some(({ sourceId }) => !grant!.assetIds.includes(sourceId))
    ) {
      throw new PageCopyControlError(403, "FORBIDDEN");
    }
    sourceProjectId = grant.projectId;
  } else {
    sourceProjectId = input.sourceProjectId;
  }
  const [build, source, target, sourceIsCurrent] = await Promise.all([
    dependencies.loadBuild(context, projectId),
    dependencies.loadAssets(sourceProjectId, context, {
      skipPermissionsCheck: true,
    }),
    dependencies.loadAssets(projectId, context, {
      skipPermissionsCheck: true,
    }),
    grant === undefined
      ? Promise.resolve(true)
      : dependencies.isCurrentGrant(grant, context.postgrest.client),
  ]);
  if (!sourceIsCurrent || build.version !== input.expectedVersion) {
    throw new PageCopyControlError(409, "PAGE_COPY_STALE");
  }
  const sourceAssets = new Map(source.assets.map((asset) => [asset.id, asset]));
  const targetAssets = new Map(target.assets.map((asset) => [asset.id, asset]));
  const sourceFolders = new Map(
    source.assetFolders.map((folder) => [folder.id, folder])
  );
  const targetFolders = new Map(
    target.assetFolders.map((folder) => [folder.id, folder])
  );
  const sourceHierarchy = createAssetFolderHierarchy(sourceFolders);
  const targetHierarchy = createAssetFolderHierarchy(targetFolders);
  const sourceCollectionFolderIds = getCollectionFolderIds(source.assets);
  const targetCollectionFolderIds = getCollectionFolderIds(target.assets);
  const sourcePaths = createClipboardAssetPaths(source.assets, sourceFolders);
  const initialTargetPathList = Object.entries(
    createClipboardAssetPaths(target.assets, targetFolders)
  );
  const initialTargetPaths = new Set(
    initialTargetPathList.map(([, path]) => path)
  );
  const targetPaths = new Map(
    initialTargetPathList.map(([id, path]) => [path, id])
  );
  const beforeBasenameCounts = new Map<string, number>();
  for (const asset of target.assets) {
    const name = formatAssetName(asset);
    beforeBasenameCounts.set(name, (beforeBasenameCounts.get(name) ?? 0) + 1);
  }
  const created = [];
  const reused = [];
  for (const item of input.assets) {
    const sourceAsset = sourceAssets.get(item.sourceId);
    if (
      sourceAsset === undefined ||
      sourceAsset.name !== item.expectedName ||
      (grant !== undefined &&
        !matchesGrantedAssetRevisions(
          grant,
          [sourceAsset],
          source.assetFolders
        ))
    ) {
      throw new PageCopyControlError(409, "PAGE_COPY_STALE");
    }
    if (item.folderId !== undefined && !targetFolders.has(item.folderId)) {
      throw new PageCopyControlError(409, "PAGE_COPY_STALE");
    }
    const sourceFolderNames = sourceHierarchy
      .getPath(sourceAsset.folderId)
      .map(({ name }) => name);
    const targetFolderNames = targetHierarchy
      .getPath(item.folderId)
      .map(({ name }) => name);
    if (
      sourceFolderNames.length !== targetFolderNames.length ||
      sourceFolderNames.some((name, index) => name !== targetFolderNames[index])
    ) {
      throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
    }
    const existing = targetAssets.get(item.targetId);
    const alias = {
      ...sourceAsset,
      id: item.targetId,
      projectId,
      folderId: item.folderId,
      ...(item.filename === undefined ? {} : { filename: item.filename }),
    };
    const displayName = formatAssetName(alias);
    if (
      item.filename !== undefined &&
      (displayName.length > assetResourceLimits.assetFilenameCharacters ||
        isAssetFileName(displayName) === false)
    ) {
      throw new PageCopyControlError(400, "PAGE_COPY_INVALID_INPUT");
    }
    const path = createClipboardAssetPaths([alias], targetFolders)[alias.id];
    if (existing !== undefined) {
      if (
        existing.name !== alias.name ||
        existing.filename !== alias.filename ||
        (existing.description ?? undefined) !==
          (alias.description ?? undefined) ||
        existing.folderId !== alias.folderId
      ) {
        throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
      }
      reused.push(existing);
    } else {
      if (targetPaths.has(path)) {
        throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
      }
      const sourceDisplayName = formatAssetName(sourceAsset);
      const isRenamed = displayName !== sourceDisplayName;
      if (isRenamed) {
        const hasCollision =
          initialTargetPaths.has(sourcePaths[item.sourceId]) ||
          beforeBasenameCounts.get(sourceDisplayName) === 1;
        const isCollectionProtocol =
          sourceDisplayName === collectionConfigFilename ||
          displayName === collectionConfigFilename ||
          (sourceAsset.folderId !== undefined &&
            sourceCollectionFolderIds.has(sourceAsset.folderId)) ||
          (item.folderId !== undefined &&
            targetCollectionFolderIds.has(item.folderId));
        if (!hasCollision || isCollectionProtocol) {
          throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
        }
      }
      if (beforeBasenameCounts.get(displayName) === 1) {
        throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
      }
      created.push(alias);
      targetAssets.set(alias.id, alias);
      targetPaths.set(path, alias.id);
    }
  }
  if (created.length > 0) {
    await dependencies.assertCapacity(projectId, context, created.length);
    await validateCollectionAssetPatch({
      current: new Map(target.assets.map((asset) => [asset.id, asset])),
      next: targetAssets,
      assetStore: dependencies.createAssetStore(),
      canBuild: true,
    });
    const result = await context.postgrest.client
      .from("Asset")
      .insert(createAssetRows(created, projectId));
    if (result.error) {
      if (result.error.code === "23505") {
        throw new PageCopyControlError(409, "PAGE_COPY_ASSET_CONFLICT");
      }
      throw result.error;
    }
    try {
      // The source may have been deleted after the grant was checked. Its
      // deletion can mark the shared File row as deleted, so restore files
      // after the destination Asset references have been inserted.
      const restoredNames = new Set<string>();
      for (const names of chunkPostgrestFileNames(
        created.map(({ name }) => name)
      )) {
        const restoredFiles = await context.postgrest.client
          .from("File")
          .update({ isDeleted: false })
          .in("name", names)
          .eq("status", "UPLOADED")
          .select("name");
        if (restoredFiles.error) {
          throw restoredFiles.error;
        }
        for (const { name } of restoredFiles.data ?? []) {
          restoredNames.add(name);
        }
      }
      if (created.some(({ name }) => !restoredNames.has(name))) {
        throw new PageCopyControlError(409, "PAGE_COPY_SOURCE_ASSET_MISSING");
      }
    } catch (error) {
      const createdIds = created.map(({ id }) => id);
      for (const chunk of chunkPostgrestFileNames(createdIds)) {
        try {
          const rollbackResult = await context.postgrest.client
            .from("Asset")
            .delete()
            .eq("projectId", projectId)
            .in("id", chunk);
          if (rollbackResult.error) {
            console.error(
              "Failed to roll back relinked assets:",
              rollbackResult.error
            );
          }
        } catch (rollbackError) {
          console.error(
            "Failed to roll back relinked assets:",
            rollbackError
          );
        }
      }
      throw error;
    }
  }
  return { created, reused };
};

const toRestControlResponse = (error: PageCopyControlError) => {
  if (error.status === 404) {
    return new Response(null, { status: 404 });
  }
  if (error.status === 403 && error.code === "FORBIDDEN") {
    return new Response(null, { status: 403 });
  }
  return json(
    { code: error.code },
    { status: error.status, headers: privateNoStoreResponseHeaders }
  );
};

export const createPageCopyDestinationLoader =
  (overrides: Partial<typeof destinationDependencies> = {}) =>
  async ({ request }: LoaderFunctionArgs) => {
    const dependencies = { ...destinationDependencies, ...overrides };
    preventCrossOriginCookie(request);
    try {
      const { projectId, context } = await dependencies.authorize(
        request,
        "build",
        {
          authorizeApiProject: dependencies.authorizeApiProject,
          hasProjectPermit: dependencies.hasProjectPermit,
        }
      );
      const pageId = new URL(request.url).searchParams.get("pageId");
      const result = await executeGetPageCopyDestination({
        context,
        projectId,
        pageId,
        dependencies,
      });
      return json(result, { headers: privateNoStoreResponseHeaders });
    } catch (error) {
      if (error instanceof PageCopyControlError) {
        return toRestControlResponse(error);
      }
      return assetRestErrorResponse(error);
    }
  };

export const loadPageCopyRoute = createPageCopyDestinationLoader();

export const createPageCopyDestinationAction =
  (overrides: Partial<typeof destinationDependencies> = {}) =>
  async ({ request }: ActionFunctionArgs) => {
    const dependencies = { ...destinationDependencies, ...overrides };
    if (request.method !== "POST") {
      return new Response(null, { status: 405 });
    }
    preventCrossOriginCookie(request);
    await dependencies.checkCsrf(request);
    try {
      const { projectId, context } = await dependencies.authorize(
        request,
        "build",
        {
          authorizeApiProject: dependencies.authorizeApiProject,
          hasProjectPermit: dependencies.hasProjectPermit,
        }
      );
      assertCliApiContractVersion(context);
      const parseInput = async () => {
        try {
          const body = await readBoundedRequestBytes(request, 8 * 1024 * 1024);
          return requestInput.safeParse(
            JSON.parse(new TextDecoder().decode(body))
          );
        } catch (error) {
          if (error instanceof RequestByteLimitError) {
            throw new AssetRestPayloadTooLargeError(
              "Page copy request exceeds the byte limit",
              { cause: error }
            );
          }
          // JSON parser errors may contain fragments of the request body.
          return;
        }
      };
      const parsed = await parseInput();
      if (parsed?.success !== true) {
        return json({ code: "PAGE_COPY_INVALID_INPUT" }, { status: 400 });
      }
      const input = parsed.data;
      if (input.kind === "reserve") {
        const ticket = await executeReservePageCopyAsset({
          context,
          projectId,
          input,
          dependencies,
        });
        return json(ticket, { headers: privateNoStoreResponseHeaders });
      }
      if (input.kind === "commit") {
        const result = await executeCommitPageCopyPatch({
          context,
          projectId,
          input,
          dependencies,
        });
        return json(result, { headers: privateNoStoreResponseHeaders });
      }
      const result = await executeRelinkPageCopyAssets({
        context,
        projectId,
        input,
        dependencies,
      });
      return json(result, { headers: privateNoStoreResponseHeaders });
    } catch (error) {
      if (error instanceof PageCopyControlError) {
        return toRestControlResponse(error);
      }
      return assetRestErrorResponse(error);
    }
  };

export const handlePageCopyRoute = createPageCopyDestinationAction();
