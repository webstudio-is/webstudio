import * as projectApi from "../db/project";
import { z } from "zod";
import {
  router,
  procedure,
  AuthorizationError,
  authorizeProject,
  createErrorResponse,
  getPlanFeaturesByOwnerId,
  getProjectOwnerId,
} from "@webstudio-is/trpc-interface/index.server";
import { defaultPlanFeatures } from "@webstudio-is/plans";
import { getExtraPaidSeats } from "@webstudio-is/plans/index.server";
import {
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  commitBuildSnapshotWrite,
  createBuildSnapshotDocument,
  createUniqueBuildSnapshotKey,
  extractBuildPayloadColumns,
  resolveBuildRowPayload,
} from "@webstudio-is/project-build/server";
import { projectTitle } from "../shared/project-schema";
import { marketplaceApprovalStatus } from "../shared/marketplace-schema";

export const projectRouter = router({
  rename: procedure
    .input(
      z.object({
        title: projectTitle,
        projectId: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      return await projectApi.rename(input, ctx);
    }),

  delete: procedure
    .input(z.object({ projectId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      return await projectApi.markAsDeleted(input.projectId, ctx);
    }),

  clone: procedure
    .input(
      z.object({
        projectId: z.string(),
        title: z.optional(z.string()),
        authToken: z.optional(z.string()),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const sourceContext = input.authToken
        ? await ctx.createTokenContext(input.authToken)
        : ctx;
      return await projectApi.clone(input, ctx, sourceContext);
    }),

  create: procedure
    .input(
      z.object({ title: projectTitle, workspaceId: z.string().optional() })
    )
    .mutation(async ({ input, ctx }) => {
      return await projectApi.create(input, ctx);
    }),

  setMarketplaceApprovalStatus: procedure
    .input(
      z.object({
        projectId: z.string(),
        marketplaceApprovalStatus: marketplaceApprovalStatus,
      })
    )
    .mutation(async ({ input, ctx }) => {
      return await projectApi.setMarketplaceApprovalStatus(input, ctx);
    }),

  updateTags: procedure
    .input(
      z.object({
        projectId: z.string(),
        tags: z.array(z.string()),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await projectApi.updateProjectTags(input, ctx);
    }),

  findCurrentUserProjectIds: procedure.query(async ({ ctx }) => {
    if (ctx.authorization.type !== "user") {
      return [];
    }
    const projectIds = await projectApi.findProjectIdsByUserId(
      ctx.authorization.userId,
      ctx
    );
    return projectIds.map((project) => project.id);
  }),

  userPublishCount: procedure
    .input(z.object({ projectId: z.string() }).optional())
    .query(async ({ input, ctx }) => {
      try {
        if (
          ctx.authorization.type !== "user" &&
          ctx.authorization.type !== "token"
        ) {
          throw new Error("Not authorized");
        }
        const userId =
          ctx.authorization.type === "user"
            ? ctx.authorization.userId
            : ctx.authorization.ownerId;

        let ownerId = userId;
        let limit: number | undefined;

        if (input?.projectId !== undefined) {
          const canView = await authorizeProject.hasProjectPermit(
            { projectId: input.projectId, permit: "view" },
            ctx
          );

          if (canView === false) {
            throw new AuthorizationError(
              "Not authorized to access this project"
            );
          }

          ownerId = await getProjectOwnerId(input.projectId, ctx);
          const plan = await getPlanFeaturesByOwnerId(ownerId, ctx);
          limit = plan.maxDailyPublishesPerUser;
          if (limit > defaultPlanFeatures.maxDailyPublishesPerUser) {
            const extraSeats = await getExtraPaidSeats(ownerId, ctx);
            limit *= 1 + plan.seatsIncluded + (extraSeats ?? 0);
          }
        }

        const result = await ctx.postgrest.client
          .from("user_publish_count")
          .select("count")
          .eq("user_id", ownerId)
          .maybeSingle();
        if (result.error) {
          throw result.error;
        }
        const count = result.data?.count ?? 0;
        if (limit === undefined) {
          return { success: true, data: count };
        }
        return { success: true, data: count, limit };
      } catch (error) {
        return createErrorResponse(error);
      }
    }),

  publishedBuilds: procedure
    .input(
      z.object({
        projectId: z.string(),
      })
    )
    .query(async ({ input, ctx }) => {
      try {
        if (
          ctx.authorization.type !== "user" &&
          ctx.authorization.type !== "token"
        ) {
          throw new AuthorizationError("Not authorized");
        }
        const permit = await authorizeProject.getProjectPermit(
          {
            projectId: input.projectId,
            permits: ["view", "build", "admin"],
          },
          ctx
        );
        if (permit === undefined) {
          throw new AuthorizationError("Not authorized to access this project");
        }
        const publishedBuilds = await ctx.postgrest.client
          .from("published_builds")
          .select("*")
          .eq("projectId", input.projectId);
        if (publishedBuilds.error) {
          throw publishedBuilds.error;
        }
        return {
          success: true,
          data: publishedBuilds.data,
        };
      } catch (error) {
        return createErrorResponse(error);
      }
    }),

  restoreDevelopmentBuild: procedure
    .input(
      z.object({
        projectId: z.string(),
        fromBuildId: z.string(),
      })
    )
    .mutation(
      async ({
        input,
        ctx,
      }): Promise<{ success: true } | { success: false; error: string }> => {
        try {
          const permit = await authorizeProject.getProjectPermit(
            {
              projectId: input.projectId,
              permits: ["build", "admin"],
            },
            ctx
          );
          if (!permit) {
            throw new AuthorizationError("Not authorized");
          }
          const buildStorage = ctx.buildStorage;
          if (buildStorage !== undefined) {
            const [sourceBuildResult, devBuildResult] = await Promise.all([
              ctx.postgrest.client
                .from("Build")
                .select("*")
                .eq("projectId", input.projectId)
                .eq("id", input.fromBuildId),
              ctx.postgrest.client
                .from("Build")
                .select("id, projectId, version, snapshotKey")
                .eq("projectId", input.projectId)
                .is("deployment", null)
                .order("createdAt", { ascending: false })
                .limit(1),
            ]);
            if (sourceBuildResult.error) {
              throw sourceBuildResult.error;
            }
            if (devBuildResult.error) {
              throw devBuildResult.error;
            }
            const sourceBuild = sourceBuildResult.data[0];
            if (sourceBuild === undefined) {
              throw new Error(`Build "${input.fromBuildId}" not found`);
            }
            const devBuild = devBuildResult.data[0];
            if (devBuild === undefined) {
              throw new Error("No dev build found");
            }
            const resolvedSourceBuild = await resolveBuildRowPayload(
              sourceBuild,
              buildStorage
            );
            const payload = extractBuildPayloadColumns(resolvedSourceBuild);
            // Always advance dev Build version monotonically on restore so
            // open clients, cookies, and versioned snapshot keys never collide.
            const nextVersion =
              Math.max(devBuild.version, sourceBuild.version) + 1;
            const updatedAt = new Date().toISOString();

            if (buildStorage.writeEnabled) {
              const snapshotKey = createUniqueBuildSnapshotKey({
                prefix: buildStorage.keyPrefix,
                projectId: devBuild.projectId,
                buildId: devBuild.id,
                version: nextVersion,
              });
              const document = createBuildSnapshotDocument({
                buildId: devBuild.id,
                projectId: devBuild.projectId,
                version: nextVersion,
                lastTransactionId: null,
                payload,
              });
              const committed = await commitBuildSnapshotWrite({
                context: ctx,
                buildStorage,
                buildId: devBuild.id,
                snapshotKey,
                document,
                commit: async (key) => {
                  const update = await ctx.postgrest.client
                    .from("Build")
                    .update(
                      {
                        version: nextVersion,
                        lastTransactionId: null,
                        updatedAt,
                        ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
                        marketplaceProduct: payload.marketplaceProduct,
                        snapshotKey: key,
                      },
                      { count: "exact" }
                    )
                    .match({
                      id: devBuild.id,
                      projectId: devBuild.projectId,
                      version: devBuild.version,
                    });
                  return { error: update.error, count: update.count };
                },
              });
              if (committed.status === "conflict") {
                throw new Error(
                  "Development build changed during restore. Please try again."
                );
              }
            } else {
              const update = await ctx.postgrest.client
                .from("Build")
                .update(
                  {
                    version: nextVersion,
                    lastTransactionId: null,
                    updatedAt,
                    ...payload,
                    snapshotKey: null,
                  },
                  { count: "exact" }
                )
                .match({
                  id: devBuild.id,
                  projectId: devBuild.projectId,
                  version: devBuild.version,
                });
              if (update.error) {
                throw update.error;
              }
              if (update.count !== 1) {
                throw new Error(
                  "Development build changed during restore. Please try again."
                );
              }
            }

            return {
              success: true,
            };
          }

          const build = await ctx.postgrest.client.rpc(
            "restore_development_build",
            {
              project_id: input.projectId,
              from_build_id: input.fromBuildId,
            }
          );
          if (build.error) {
            throw build.error;
          }

          return {
            success: true,
          };
        } catch (error) {
          return createErrorResponse(error);
        }
      }
    ),
});

export type ProjectRouter = typeof projectRouter;
