import { Readable } from "node:stream";
import {
  json,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import {
  loadAssetsByProjectWithClient,
  loadAssetFoldersByProjectWithClient,
} from "@webstudio-is/asset-uploader/server";
import { contentEngineLimits } from "@webstudio-is/content-engine";
import {
  ByteLimitExceededError,
  decodeUtf8,
  readBoundedBytes,
} from "@webstudio-is/content-engine/compiler";
import { loadDevBuildByProjectId } from "@webstudio-is/project-build/server";
import { includeMdxAssetDependencies } from "@webstudio-is/project-build/transfer";
import { isMdxFileAsset, type Asset } from "@webstudio-is/sdk";
import { z } from "zod";
import { publicApiContractVersion } from "@webstudio-is/protocol";
import { db as authDb } from "@webstudio-is/authorization-token/index.server";
import {
  AuthorizationError,
  authorizeProject,
} from "@webstudio-is/trpc-interface/index.server";
import { createAssetClient } from "~/shared/asset-client";
import { authorizeApiProject, ensureApiCsrf } from "~/services/api-auth.server";
import {
  AssetRestPayloadTooLargeError,
  assetRestErrorResponse,
  parseAssetRestIdentifier,
  readAssetRestJson,
} from "~/services/asset-rest.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import {
  getPageCopyStorageScope,
  getGrantedAssetRevisions,
  matchesGrantedAssetRevisions,
  readPageCopyGrantForRenewal,
  loadPageCopyBuildIdentity,
  pageCopySourceInput,
  pageCopyGrantRequestBytes,
  signPageCopyGrant,
} from "~/services/page-copy-grant.server";

export const authorizeSource = async (
  request: Request,
  projectId: string,
  {
    authorizeApiProject: authorizeProjectApi = authorizeApiProject,
    hasProjectPermit = authorizeProject.hasProjectPermit,
  }: {
    authorizeApiProject?: typeof authorizeApiProject;
    hasProjectPermit?: typeof authorizeProject.hasProjectPermit;
  } = {}
) => {
  const context = await authorizeProjectApi(request, projectId, "view");
  if (!(await hasProjectPermit({ projectId, permit: "view" }, context))) {
    throw new Response(null, { status: 403, statusText: "Forbidden" });
  }
  if (context.authorization.type === "token") {
    try {
      const permissions = await authDb.getTokenPermissions(
        { projectId, token: context.authorization.authToken },
        context
      );
      if (permissions.canCopy !== true) {
        throw new Response(null, { status: 403, statusText: "Forbidden" });
      }
    } catch (error) {
      if (error instanceof AuthorizationError) {
        throw new Response(null, { status: 403, statusText: "Forbidden" });
      }
      throw error;
    }
  }
  return context;
};

export class PageCopyControlError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const executeGetPageCopySource = async ({
  context,
  projectId,
  getStorageScope = getPageCopyStorageScope,
  loadBuildIdentity = loadPageCopyBuildIdentity,
}: {
  context: Awaited<ReturnType<typeof authorizeApiProject>>;
  projectId: string;
  getStorageScope?: typeof getPageCopyStorageScope;
  loadBuildIdentity?: typeof loadPageCopyBuildIdentity;
}) => {
  const storageScope = getStorageScope();
  if (storageScope === undefined) {
    throw new PageCopyControlError(501, "PAGE_COPY_SOURCE_UNSUPPORTED");
  }
  const build = await loadBuildIdentity(projectId, context.postgrest.client);
  if (build === null) {
    throw new PageCopyControlError(404, "NOT_FOUND");
  }
  return {
    storageScope,
    contractVersion: publicApiContractVersion,
    buildId: build.id,
    version: build.version,
  };
};

export const loadPageCopyRoute = async ({ request }: LoaderFunctionArgs) => {
  preventCrossOriginCookie(request);
  try {
    const projectId = parseAssetRestIdentifier(
      new URL(request.url).searchParams.get("projectId")
    );
    const context = await authorizeSource(request, projectId);
    const result = await executeGetPageCopySource({ context, projectId });
    return json(result, { headers: privateNoStoreResponseHeaders });
  } catch (error) {
    if (error instanceof PageCopyControlError) {
      return error.status === 404
        ? new Response(null, { status: 404 })
        : json({ code: error.code }, { status: error.status });
    }
    return assetRestErrorResponse(error);
  }
};

export const pageCopyGrantInput = z.union([
  pageCopySourceInput
    .extend({
      expectedRevision: z
        .object({
          buildId: z.string(),
          version: z.number().int().nonnegative().optional(),
        })
        .optional(),
    })
    .strict(),
  pageCopySourceInput
    .pick({ projectId: true, pageId: true })
    .extend({ renewGrant: z.string().min(1).max(pageCopyGrantRequestBytes) })
    .strict(),
]);

const isContentDocument = (asset: Asset) =>
  isMdxFileAsset(asset) ||
  (asset.type === "file" &&
    ["md", "json"].includes(asset.format.toLowerCase()));

const emptyGrantFragment = {
  children: [],
  instances: [],
  props: [],
  assets: [],
  dataSources: [],
  resources: [],
  breakpoints: [],
  styleSources: [],
  styleSourceSelections: [],
  styles: [],
};

const maxGrantTotalReadBytes = 8 * 1024 * 1024;

const dependencies = {
  authorize: authorizeSource,
  checkCsrf: ensureApiCsrf,
  getStorageScope: getPageCopyStorageScope,
  readRenewal: readPageCopyGrantForRenewal,
  loadBuild: loadDevBuildByProjectId,
  loadAssets: loadAssetsByProjectWithClient,
  loadFolders: loadAssetFoldersByProjectWithClient,
  readFileText: async (name: string) => {
    const content = await createAssetClient().readFile(name);
    const bytes = await readBoundedBytes(
      Readable.toWeb(Readable.from(content.data)) as ReadableStream<Uint8Array>,
      contentEngineLimits.hydratedFileBytes
    );
    return decodeUtf8(bytes);
  },
  signGrant: signPageCopyGrant,
};

export const executeIssuePageCopySourceGrant = async (
  source: z.infer<typeof pageCopyGrantInput>,
  context: Awaited<ReturnType<typeof authorizeApiProject>>,
  deps: Partial<Omit<typeof dependencies, "authorize" | "checkCsrf">> = {}
) => {
  const resolvedDeps = {
    getStorageScope: deps.getStorageScope ?? dependencies.getStorageScope,
    readRenewal: deps.readRenewal ?? dependencies.readRenewal,
    loadBuild: deps.loadBuild ?? dependencies.loadBuild,
    loadAssets: deps.loadAssets ?? dependencies.loadAssets,
    loadFolders: deps.loadFolders ?? dependencies.loadFolders,
    readFileText: deps.readFileText ?? dependencies.readFileText,
    signGrant: deps.signGrant ?? dependencies.signGrant,
  };
  const storageScope = resolvedDeps.getStorageScope();
  if (storageScope === undefined) {
    throw new PageCopyControlError(501, "PAGE_COPY_UNSUPPORTED");
  }
  const old =
    "renewGrant" in source
      ? await resolvedDeps.readRenewal(source.renewGrant)
      : undefined;
  if (
    "renewGrant" in source &&
    (old?.projectId !== source.projectId ||
      (source.pageId !== undefined && old.pageId !== source.pageId))
  ) {
    throw new PageCopyControlError(409, "PAGE_COPY_RECOPY_REQUIRED");
  }
  const assetIds =
    "assetIds" in source ? [...new Set(source.assetIds)] : old!.assetIds;
  const [build, requestedAssets, folders] = await Promise.all([
    resolvedDeps.loadBuild(context, source.projectId),
    resolvedDeps.loadAssets(
      source.projectId,
      context.postgrest.client,
      assetIds
    ),
    resolvedDeps.loadFolders(source.projectId, context.postgrest.client),
  ]);
  const targetPageId = source.pageId ?? old?.pageId;
  if (
    (targetPageId !== undefined &&
      build.pages.pages.has(targetPageId) === false) ||
    requestedAssets.length !== assetIds.length
  ) {
    throw new PageCopyControlError(404, "NOT_FOUND");
  }
  if (
    old !== undefined &&
    (old.buildId !== build.id ||
      !matchesGrantedAssetRevisions(old, requestedAssets, folders))
  ) {
    throw new PageCopyControlError(409, "PAGE_COPY_RECOPY_REQUIRED");
  }
  if (
    "expectedRevision" in source &&
    source.expectedRevision !== undefined &&
    source.expectedRevision.buildId !== build.id
  ) {
    throw new PageCopyControlError(409, "PAGE_COPY_SOURCE_STALE");
  }
  let assets = requestedAssets;
  if ("assetIds" in source && requestedAssets.some(isContentDocument)) {
    // Discover transitive Markdown/MDX/JSON dependencies and their folders on the
    // server so browser Copy avoids fetching asset bytes directly.
    const allAssets = await resolvedDeps.loadAssets(
      source.projectId,
      context.postgrest.client
    );
    const allAssetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
    let totalBytesRead = 0;
    const discovered = await includeMdxAssetDependencies({
      fragment: { ...emptyGrantFragment, assets: requestedAssets },
      assets: allAssetsById,
      assetFolders: new Map(folders.map((folder) => [folder.id, folder])),
      shouldAbortReadError: (error) => error instanceof PageCopyControlError,
      readSource: async (assetId) => {
        const asset = allAssetsById.get(assetId);
        if (asset === undefined) {
          throw new PageCopyControlError(404, "NOT_FOUND");
        }
        try {
          const sourceText = await resolvedDeps.readFileText(asset.name);
          totalBytesRead += Buffer.byteLength(sourceText);
          if (totalBytesRead > maxGrantTotalReadBytes) {
            throw new PageCopyControlError(413, "PAGE_COPY_SOURCE_UNSUPPORTED");
          }
          return sourceText;
        } catch (error) {
          if (error instanceof ByteLimitExceededError) {
            throw new PageCopyControlError(413, "PAGE_COPY_SOURCE_UNSUPPORTED");
          }
          throw error;
        }
      },
    });
    if (discovered.skippedAssetIds.length > 0) {
      throw new PageCopyControlError(409, "PAGE_COPY_RECOPY_REQUIRED");
    }
    assets = discovered.fragment.assets;
  }
  const grant = await resolvedDeps.signGrant({
    projectId: source.projectId,
    pageId: targetPageId,
    assetRevisions: getGrantedAssetRevisions(assets, folders),
    buildId: build.id,
    version: build.version,
  });
  if (grant === undefined || grant.length > pageCopyGrantRequestBytes - 2048) {
    throw new PageCopyControlError(413, "PAGE_COPY_SOURCE_UNSUPPORTED");
  }
  return {
    grant,
    buildId: build.id,
    version: build.version,
    storageScope,
  };
};

export const createPageCopyGrantAction = (
  deps: Partial<typeof dependencies> = {}
) => {
  const resolvedDeps = { ...dependencies, ...deps };
  return async ({ request }: ActionFunctionArgs) => {
    if (request.method !== "POST") {
      return new Response(null, { status: 405 });
    }
    preventCrossOriginCookie(request);
    await resolvedDeps.checkCsrf(request);
    try {
      let source;
      try {
        source = pageCopyGrantInput.parse(
          await readAssetRestJson(request, pageCopyGrantRequestBytes)
        );
      } catch (error) {
        if (error instanceof AssetRestPayloadTooLargeError) {
          throw error;
        }
        return json({ code: "PAGE_COPY_INVALID_INPUT" }, { status: 400 });
      }
      const context = await resolvedDeps.authorize(request, source.projectId);
      const result = await executeIssuePageCopySourceGrant(
        source,
        context,
        resolvedDeps
      );
      return json(result, { headers: privateNoStoreResponseHeaders });
    } catch (error) {
      if (error instanceof PageCopyControlError) {
        return error.status === 404
          ? new Response(null, { status: 404 })
          : json({ code: error.code }, { status: error.status });
      }
      return assetRestErrorResponse(error);
    }
  };
};

export const handlePageCopyRoute = createPageCopyGrantAction();
