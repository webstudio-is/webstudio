import { TRPCError } from "@trpc/server";
import { z, ZodError } from "zod";
import {
  AssetRepositoryConflictError,
  AssetRepositoryNotFoundError,
  AssetRevisionConflictError,
  AssetUploadCountLimitError,
  AssetUploadSizeLimitError,
  loadAssetDataByProject,
  loadAssetFoldersByProjectWithClient,
  PostgresAssetRepository,
} from "@webstudio-is/asset-uploader/server";
import {
  ContentCollectionError,
  MarkdownMetadataError,
} from "@webstudio-is/content-engine";
import { ByteLimitExceededError } from "@webstudio-is/content-engine/compiler";
import { pageTransferInsertInput } from "@webstudio-is/project-build/runtime";
import { pageTransferItemInput } from "@webstudio-is/project-build/transfer";
import { assetFolderCreateRequest } from "@webstudio-is/protocol/asset-resource-api";
import { InvalidAssetFileNameError } from "@webstudio-is/sdk";
import { db as authDb } from "@webstudio-is/authorization-token/index.server";
import {
  AuthorizationError,
  authorizeProject,
  type AppContext,
  type ProjectPermit,
} from "@webstudio-is/trpc-interface/index.server";
import { assertCliApiContractVersion } from "~/services/api-compatibility.server";
import { assertApiProjectPermit } from "~/services/api-permits.server";
import { AssetRestRequestError } from "~/services/asset-rest.server";
import {
  executeCommitPageCopyPatch,
  executeGetPageCopyDestination,
  executeRelinkPageCopyAssets,
  executeReservePageCopyAsset,
  pageCopyCommitGuardInput,
  pageCopyReserveInput,
  relinkAssetItemInput,
} from "~/services/page-copy-destination-route.server";
import {
  executeGetPageCopySource,
  executeIssuePageCopySourceGrant,
  PageCopyControlError,
  pageCopyGrantInput,
} from "~/services/page-copy-grant-route.server";
import { pageCopyGrantRequestBytes } from "~/services/page-copy-grant.server";
import { createAssetClient } from "~/shared/asset-client";
import { parseError } from "~/shared/error/error-parse";

const identifier = z.string().min(1).max(256);

export const projectScopeInput = z.strictObject({
  projectId: identifier,
});

export const createProjectAssetFolderInput = assetFolderCreateRequest.extend({
  projectId: identifier,
});

export const getPageCopyDestinationInput = z.strictObject({
  projectId: identifier,
  pageId: identifier.optional(),
  targetId: identifier.optional(),
});

export const reservePageCopyAssetInput = pageCopyReserveInput.extend({
  projectId: identifier,
});

const hasUniqueRelinkTargetIds = (
  assets: readonly z.infer<typeof relinkAssetItemInput>[]
) => new Set(assets.map(({ targetId }) => targetId)).size === assets.length;

export const relinkPageCopyAssetsInput = z.union([
  z.strictObject({
    projectId: identifier,
    grant: z.string().min(1).max(pageCopyGrantRequestBytes),
    expectedVersion: z.number().int().nonnegative(),
    assets: z
      .array(relinkAssetItemInput)
      .max(500)
      .refine(hasUniqueRelinkTargetIds, {
        message: "Duplicate relink targetId",
      }),
  }),
  z.strictObject({
    projectId: identifier,
    sourceProjectId: identifier,
    expectedVersion: z.number().int().nonnegative(),
    assets: z
      .array(relinkAssetItemInput)
      .max(500)
      .refine(hasUniqueRelinkTargetIds, {
        message: "Duplicate relink targetId",
      }),
  }),
]);

export const commitPageCopyPatchInput = z.strictObject({
  projectId: identifier,
  transactionId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
  pageId: z.string().regex(/^[a-zA-Z0-9_-]{21}$/),
  transfer: pageTransferInsertInput
    .omit({ projectId: true, item: true })
    .extend({
      item: pageTransferItemInput,
    }),
  guard: pageCopyCommitGuardInput,
});

export const authorizePageCopyProject = async (
  ctx: AppContext,
  projectId: string,
  permit: Extract<ProjectPermit, "view" | "edit" | "build">,
  dependencies: {
    assertApiProjectPermit: typeof assertApiProjectPermit;
    hasProjectPermit: typeof authorizeProject.hasProjectPermit;
    enforceCanCopy?: boolean;
  } = {
    assertApiProjectPermit,
    hasProjectPermit: authorizeProject.hasProjectPermit,
  }
) => {
  const assertTokenCanCopy = async () => {
    if (
      dependencies.enforceCanCopy !== true ||
      permit !== "view" ||
      ctx.authorization.type !== "token"
    ) {
      return;
    }
    try {
      const permissions = await authDb.getTokenPermissions(
        { projectId, token: ctx.authorization.authToken },
        ctx
      );
      if (permissions.canCopy !== true) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You don't have access to this project",
        });
      }
    } catch (error) {
      if (error instanceof AuthorizationError) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You don't have access to this project",
        });
      }
      throw error;
    }
  };
  if (ctx.authorization.type === "token" && ctx.apiClient.type === "browser") {
    if (
      (await dependencies.hasProjectPermit({ projectId, permit }, ctx)) ===
      false
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You don't have access to this project",
      });
    }
    await assertTokenCanCopy();
    return;
  }
  if (ctx.authorization.type === "token" || ctx.authorization.type === "user") {
    await dependencies.assertApiProjectPermit(ctx, projectId, permit);
    await assertTokenCanCopy();
    return;
  }
  throw new TRPCError({
    code: "FORBIDDEN",
    message: "You don't have access to this project",
  });
};

const toTrpcErrorCode = (status: number): TRPCError["code"] => {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 501:
      return "NOT_IMPLEMENTED";
    default:
      return "INTERNAL_SERVER_ERROR";
  }
};

export const toPageCopyTrpcError = (error: unknown): TRPCError => {
  if (error instanceof TRPCError) {
    return error;
  }
  if (error instanceof PageCopyControlError) {
    return new TRPCError({
      code: toTrpcErrorCode(error.status),
      message: error.code,
      cause: { webstudioCode: error.code },
    });
  }
  if (error instanceof AuthorizationError) {
    return new TRPCError({
      code: "FORBIDDEN",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof AssetRepositoryNotFoundError) {
    return new TRPCError({
      code: "NOT_FOUND",
      message: parseError(error).message,
      cause: { webstudioCode: "NOT_FOUND" },
    });
  }
  if (
    error instanceof AssetRepositoryConflictError ||
    error instanceof ContentCollectionError ||
    error instanceof MarkdownMetadataError ||
    error instanceof AssetRevisionConflictError ||
    error instanceof AssetUploadCountLimitError ||
    (error instanceof ZodError &&
      error.issues.some(
        (issue) =>
          issue.code === "custom" &&
          issue.params?.assetFolderIssue === "duplicateName"
      ))
  ) {
    return new TRPCError({
      code: "CONFLICT",
      message: parseError(error).message,
      cause: error,
    });
  }
  if (
    error instanceof ByteLimitExceededError ||
    error instanceof AssetUploadSizeLimitError
  ) {
    return new TRPCError({
      code: "PAYLOAD_TOO_LARGE",
      message: parseError(error).message,
      cause: error,
    });
  }
  if (
    error instanceof AssetRestRequestError ||
    error instanceof InvalidAssetFileNameError ||
    error instanceof ZodError
  ) {
    return new TRPCError({
      code: "BAD_REQUEST",
      message: parseError(error).message,
      cause: error,
    });
  }
  console.error(error);
  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Internal Page Copy API error",
    cause: error,
  });
};

export const listPageCopyAssets = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof projectScopeInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "view");
    const { assets } = await loadAssetDataByProject(input.projectId, ctx, {
      skipPermissionsCheck: true,
    });
    return { assets };
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const listPageCopyAssetFolders = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof projectScopeInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "view");
    const folders = await loadAssetFoldersByProjectWithClient(
      input.projectId,
      ctx.postgrest.client
    );
    return { folders };
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const createPageCopyAssetFolder = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof createProjectAssetFolderInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "edit");
    const repository = new PostgresAssetRepository({
      projectId: input.projectId,
      context: ctx,
      assetStore: createAssetClient(),
    });
    const folder = await repository.createFolder({
      name: input.name,
      parentId: input.parentId,
    });
    return { folder };
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

const authorizePageCopySourceProject = (
  ctx: AppContext,
  projectId: string
) =>
  authorizePageCopyProject(ctx, projectId, "view", {
    assertApiProjectPermit,
    hasProjectPermit: authorizeProject.hasProjectPermit,
    enforceCanCopy: true,
  });

export const getPageCopySource = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof projectScopeInput>;
}) => {
  try {
    await authorizePageCopySourceProject(ctx, input.projectId);
    return await executeGetPageCopySource({
      context: ctx,
      projectId: input.projectId,
    });
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const issuePageCopySourceGrant = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof pageCopyGrantInput>;
}) => {
  try {
    await authorizePageCopySourceProject(ctx, input.projectId);
    return await executeIssuePageCopySourceGrant(input, ctx);
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const getPageCopyDestination = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof getPageCopyDestinationInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "build");
    return await executeGetPageCopyDestination({
      context: ctx,
      projectId: input.projectId,
      pageId: input.pageId,
      targetId: input.targetId,
    });
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const reservePageCopyAsset = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof reservePageCopyAssetInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "build");
    assertCliApiContractVersion(ctx);
    const { projectId, ...reserveInput } = input;
    return await executeReservePageCopyAsset({
      context: ctx,
      projectId,
      input: reserveInput,
    });
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const relinkPageCopyAssets = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof relinkPageCopyAssetsInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "build");
    assertCliApiContractVersion(ctx);
    if ("sourceProjectId" in input) {
      await authorizePageCopySourceProject(ctx, input.sourceProjectId);
    }
    const { projectId, ...relinkInput } = input;
    return await executeRelinkPageCopyAssets({
      context: ctx,
      projectId,
      input: relinkInput,
    });
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

export const commitPageCopyPatch = async ({
  ctx,
  input,
}: {
  ctx: AppContext;
  input: z.infer<typeof commitPageCopyPatchInput>;
}) => {
  try {
    await authorizePageCopyProject(ctx, input.projectId, "build");
    assertCliApiContractVersion(ctx);
    const { projectId, ...commitInput } = input;
    return await executeCommitPageCopyPatch({
      context: ctx,
      projectId,
      input: commitInput,
    });
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};
