import type { Database } from "@webstudio-is/postgrest/index.server";
import {
  AuthorizationError,
  authorizeProject,
  getProjectPlanFeatures,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { db as authDb } from "@webstudio-is/authorization-token/index.server";
import {
  createId,
  hasCustomResponseHeaders,
  dataSource,
  type Deployment,
  type Resource,
  type StyleSource,
  type Prop,
  type DataSource,
  type Instance,
  type Breakpoint,
  type StyleSourceSelection,
  type StyleDecl,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import { loadAssetsByProjectWithClient } from "@webstudio-is/asset-uploader/patch-assets-core.server";
import {
  hasHistoricalFormComponentIdentityVersion,
  migratePages,
  serializePages,
} from "@webstudio-is/project-migrations/pages";
import {
  migrateCodeTextContentMutable,
  migrateContentBlockDocumentBindingsMutable,
  migrateResourceFormInstancesMutable,
} from "@webstudio-is/project-migrations";
import { migrateResourcesMutable } from "@webstudio-is/project-migrations/resources";
import type { Build, CompactBuild } from "../types";
import { parseDeployment } from "./deployment";
import { marketplaceProduct } from "../shared/marketplace";
import {
  createProjectSettingsFromPages,
  parseProjectSettings,
  removeLegacyProjectSettingsFromPages,
} from "../shared/project-settings";
import { createPages } from "../template";
import { serializeStyles } from "./styles";
import { serializeStyleSourceSelections } from "./style-source-selections";
import {
  parseCompactInstanceData,
  parseConfig,
  serializeData,
} from "./build-parser";
import {
  PrePublishAuditError,
  runPrePublishAudit,
} from "../runtime/pre-publish-audit";
import {
  COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
  commitBuildSnapshotWrite,
  createBuildSnapshotDocument,
  createUniqueBuildSnapshotKey,
  resolveBuildRowPayload,
} from "./build-snapshot";

export {
  parseConfig,
  parseData,
  parseInstanceData,
  serializeConfig,
  serializeData,
} from "./build-parser";

const parseCompactData = <Item>(serialized: string) =>
  JSON.parse(serialized) as Item[];

const parseMarketplaceProduct = (serialized: string | null | undefined) => {
  const value =
    serialized === undefined || serialized === null
      ? undefined
      : parseConfig<unknown>(serialized);
  if (
    value === undefined ||
    (typeof value === "object" &&
      value !== null &&
      Object.keys(value).length === 0)
  ) {
    return undefined;
  }
  return marketplaceProduct.parse(value);
};

type ContentEngineBuildRow = Pick<
  Database["public"]["Tables"]["Build"]["Row"],
  "props" | "dataSources" | "resources"
>;

const parseCompactContentEngineData = (build: ContentEngineBuildRow) => {
  const resources = parseCompactData<Resource>(build.resources);
  migrateResourcesMutable(resources);
  return {
    props: parseCompactData<Prop>(build.props),
    dataSources: parseCompactData<unknown>(build.dataSources).map((value) =>
      dataSource.parse(value)
    ),
    resources,
  } satisfies Pick<CompactBuild, "props" | "dataSources" | "resources">;
};

const parseCompactBuild = async (
  build: Database["public"]["Tables"]["Build"]["Row"]
) => {
  const rawPages = parseConfig<unknown>(build.pages);
  const hasModernFormMarker =
    hasHistoricalFormComponentIdentityVersion(rawPages);
  const pages = migratePages(rawPages);
  const instances = parseCompactInstanceData(build.instances);
  migrateResourceFormInstancesMutable(instances, hasModernFormMarker);
  const contentEngineData = parseCompactContentEngineData(build);
  const contentData = {
    instances: new Map(instances.map((instance) => [instance.id, instance])),
    props: new Map(contentEngineData.props.map((prop) => [prop.id, prop])),
  };
  migrateCodeTextContentMutable(contentData, { codeOnly: true });
  migrateContentBlockDocumentBindingsMutable(contentData);
  contentEngineData.props = Array.from(contentData.props.values());
  const parsedProjectSettings =
    build.projectSettings === undefined || build.projectSettings === null
      ? createProjectSettingsFromPages(pages)
      : parseProjectSettings(parseConfig<unknown>(build.projectSettings));
  return {
    id: build.id,
    projectId: build.projectId,
    version: build.version,
    createdAt: build.createdAt,
    updatedAt: build.updatedAt,
    pages: removeLegacyProjectSettingsFromPages(pages),
    projectSettings: parsedProjectSettings,
    breakpoints: parseCompactData<Breakpoint>(build.breakpoints),
    styles: parseCompactData<StyleDecl>(build.styles),
    styleSources: parseCompactData<StyleSource>(build.styleSources),
    styleSourceSelections: parseCompactData<StyleSourceSelection>(
      build.styleSourceSelections
    ),
    ...contentEngineData,
    instances,
    deployment: parseDeployment(build.deployment),
    marketplaceProduct: parseMarketplaceProduct(build.marketplaceProduct),
  } satisfies CompactBuild;
};

type AuthorizationToken = Awaited<ReturnType<typeof authDb.getTokenInfo>>;

const canTokenPublishDeployment = (
  token: AuthorizationToken,
  deployment: Deployment
) => {
  if (token.canPublish) {
    return true;
  }

  if (token.relation !== "builders" || deployment.destination !== "saas") {
    return false;
  }

  return (
    deployment.domains.length > 0 &&
    deployment.domains.every((domain) => domain === deployment.assetsDomain)
  );
};

export const loadRawBuildById = async (
  context: AppContext,
  id: Build["id"]
) => {
  const build = await context.postgrest.client
    .from("Build")
    .select("*")
    .eq("id", id);
  // .single(); Note: Single response is not compressed. Uncomment the following line once the issue is resolved: https://github.com/orgs/supabase/discussions/28757

  if (build.error) {
    throw build.error;
  }

  if (build.data.length !== 1) {
    throw new Error(
      `Results contain ${build.data.length} row(s) requires 1 row`
    );
  }

  return await resolveBuildRowPayload(build.data[0], context.buildStorage);
};

export const loadBuildById = async (context: AppContext, id: Build["id"]) => {
  const build = await loadRawBuildById(context, id);

  return parseCompactBuild(build);
};

export const loadDevBuildByProjectId = async (
  context: AppContext,
  projectId: Build["projectId"],
  signal?: AbortSignal
) => {
  const query = context.postgrest.client
    .from("Build")
    .select("*")
    .eq("projectId", projectId)
    .is("deployment", null)
    .order("createdAt", { ascending: false })
    .limit(1);
  const build = await (signal === undefined
    ? query
    : query.abortSignal(signal));
  // .single(); Note: Single response is not compressed. Uncomment the following line once the issue is resolved: https://github.com/orgs/supabase/discussions/28757

  if (build.error) {
    throw build.error;
  }

  if (build.data.length === 0) {
    throw new Error("No dev build found");
  }

  signal?.throwIfAborted();
  const resolved = await resolveBuildRowPayload(
    build.data[0],
    context.buildStorage
  );
  signal?.throwIfAborted();
  return parseCompactBuild(resolved);
};

export const loadDevBuildContentEngineDataByProjectId = async (
  context: AppContext,
  projectId: Build["projectId"],
  signal?: AbortSignal
) => {
  const selectColumns =
    context.buildStorage === undefined
      ? "props,dataSources,resources"
      : "id,projectId,version,deployment,snapshotKey,props,dataSources,resources";
  const query = context.postgrest.client
    .from("Build")
    .select(selectColumns)
    .eq("projectId", projectId)
    .is("deployment", null)
    .order("createdAt", { ascending: false })
    .limit(1);
  const build = await (signal === undefined
    ? query
    : query.abortSignal(signal));
  if (build.error) {
    throw build.error;
  }
  if (build.data.length === 0) {
    throw new Error("No dev build found");
  }
  signal?.throwIfAborted();
  const row = build.data[0] as unknown as ContentEngineBuildRow & {
    id?: string;
    projectId?: string;
    version?: number;
    deployment?: string | null;
    snapshotKey?: string | null;
  };
  const resolved =
    row.id === undefined
      ? row
      : await resolveBuildRowPayload(
          { ...row, id: row.id },
          context.buildStorage
        );
  signal?.throwIfAborted();
  return parseCompactContentEngineData(resolved);
};

export const loadApprovedProdBuildByProjectId = async (
  context: AppContext,
  projectId: Build["projectId"]
) => {
  const project = await context.postgrest.client
    .from("Project")
    .select(
      `
        id,
        latestBuildVirtual(buildId)
      `
    )
    .eq("id", projectId)
    .eq("isDeleted", false)
    .eq("marketplaceApprovalStatus", "APPROVED")
    .single();
  if (project.error) {
    throw project.error;
  }
  if (project.data.latestBuildVirtual === null) {
    throw Error("Build not found");
  }

  const build = await context.postgrest.client
    .from("Build")
    .select()
    .eq("id", project.data.latestBuildVirtual.buildId);
  // .single(); Note: Single response is not compressed. Uncomment the following line once the issue is resolved: https://github.com/orgs/supabase/discussions/28757

  if (build.error) {
    throw build.error;
  }

  if (build.data.length !== 1) {
    throw new Error(
      `Results contain ${build.data.length} row(s) requires 1 row`
    );
  }

  const resolved = await resolveBuildRowPayload(
    build.data[0],
    context.buildStorage
  );
  return parseCompactBuild(resolved);
};

/*
 * We create "dev" build in two cases:
 *   1. when we create a new project
 *   2. when we clone a project
 * We create "prod" build when we publish a dev build.
 */
export const createBuild = async (
  props: {
    projectId: Build["projectId"];
    beforeCommit?: () => Promise<void>;
  },
  context: AppContext
): Promise<void> => {
  const data = createPages();
  const pages = removeLegacyProjectSettingsFromPages(data.pages);
  const buildId = createId();
  const payload = {
    pages: JSON.stringify(serializePages(pages)),
    projectSettings: JSON.stringify({ meta: {}, compiler: {} }),
    breakpoints: serializeData<Breakpoint>(data.breakpoints),
    styles: serializeStyles(data.styles),
    styleSources: serializeData<StyleSource>(data.styleSources),
    styleSourceSelections: serializeStyleSourceSelections(
      data.styleSourceSelections
    ),
    props: serializeData<Prop>(data.props),
    dataSources: serializeData<DataSource>(data.dataSources),
    resources: serializeData<Resource>(data.resources),
    instances: serializeData<Instance>(data.instances),
    marketplaceProduct: "{}",
  };

  const buildStorage = context.buildStorage;
  if (buildStorage?.writeEnabled) {
    const document = createBuildSnapshotDocument({
      buildId,
      projectId: props.projectId,
      version: 0,
      lastTransactionId: null,
      payload,
    });
    const snapshotKey = createUniqueBuildSnapshotKey({
      prefix: buildStorage.keyPrefix,
      projectId: props.projectId,
      buildId,
      version: 0,
    });
    await commitBuildSnapshotWrite({
      context,
      buildStorage,
      buildId,
      snapshotKey,
      document,
      beforeCommit: props.beforeCommit,
      runPostCommitGc: false,
      commit: async (key) => {
        const newBuild = await context.postgrest.client.from("Build").insert({
          id: buildId,
          projectId: props.projectId,
          snapshotKey: key,
          ...COMPACT_CLEANED_BUILD_SQL_PAYLOAD,
        });
        return { error: newBuild.error, committed: newBuild.error === null };
      },
    });
    return;
  }

  await props.beforeCommit?.();

  const newBuild = await context.postgrest.client.from("Build").insert({
    id: buildId,
    projectId: props.projectId,
    ...payload,
  });
  if (newBuild.error) {
    throw newBuild.error;
  }
};

export const unpublishBuild = async (
  props: {
    projectId: Build["projectId"];
    domain: string;
  },
  context: AppContext
) => {
  const canEdit = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "edit" },
    context
  );

  if (canEdit === false) {
    throw new AuthorizationError(
      "You don't have access to unpublish this project"
    );
  }

  // Find all builds that have this domain in their deployment
  const buildsResult = await context.postgrest.client
    .from("Build")
    .select("id, deployment")
    .eq("projectId", props.projectId)
    .not("deployment", "is", null)
    .order("createdAt", { ascending: false });

  if (buildsResult.error) {
    throw buildsResult.error;
  }

  // Find all builds with this specific domain in deployment.domains
  const targetBuilds = buildsResult.data.filter((build) => {
    const deployment = parseDeployment(build.deployment);
    if (deployment === undefined) {
      return false;
    }
    if (deployment.destination === "static") {
      return false;
    }
    return deployment.domains.includes(props.domain);
  });

  // Process all builds that contain this domain
  for (const targetBuild of targetBuilds) {
    const deployment = parseDeployment(targetBuild.deployment);

    if (deployment === undefined || deployment.destination !== "saas") {
      continue;
    }

    // Remove the domain from the deployment
    const remainingDomains = deployment.domains.filter(
      (d) => d !== props.domain
    );

    if (remainingDomains.length === 0) {
      // Delete the production build entirely when no domains remain
      // Don't set deployment=null as that would create a duplicate "dev build"
      const result = await context.postgrest.client
        .from("Build")
        .delete()
        .eq("id", targetBuild.id);

      if (result.error) {
        throw result.error;
      }
    } else {
      // Update with remaining domains
      const newDeployment = JSON.stringify({
        ...deployment,
        domains: remainingDomains,
      });

      const result = await context.postgrest.client
        .from("Build")
        .update({ deployment: newDeployment })
        .eq("id", targetBuild.id);

      if (result.error) {
        throw result.error;
      }
    }
  }
};

export const createProductionBuild = async (
  props: {
    projectId: Build["projectId"];
    deployment: Deployment;
  },
  context: AppContext
) => {
  const canBuild = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "edit" },
    context
  );

  if (canBuild === false) {
    throw new AuthorizationError("You don't have access to build this project");
  }

  if (context.authorization.type === "token") {
    const token = await authDb.getTokenInfo(
      context.authorization.authToken,
      context
    );

    if (
      token.projectId !== props.projectId ||
      canTokenPublishDeployment(token, props.deployment) === false
    ) {
      throw new AuthorizationError(
        "The token does not have permission to build this project."
      );
    }
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const devBuild = await loadDevBuildByProjectId(context, props.projectId);
    const projectAssets = await loadAssetsByProjectWithClient(
      props.projectId,
      context.postgrest.client
    );
    const findings = runPrePublishAudit({
      pages: devBuild.pages,
      projectSettings: devBuild.projectSettings,
      instances: new Map(devBuild.instances.map((item) => [item.id, item])),
      props: new Map(devBuild.props.map((item) => [item.id, item])),
      dataSources: new Map(devBuild.dataSources.map((item) => [item.id, item])),
      resources: new Map(devBuild.resources.map((item) => [item.id, item])),
      metas: componentMetas,
      assets: new Map(projectAssets.map((item) => [item.id, item])),
    });
    if (findings.some(({ severity }) => severity === "error")) {
      throw new PrePublishAuditError(findings);
    }

    const build = await (
      context.postgrest.client as unknown as {
        rpc: (
          name: string,
          args: Record<string, unknown>
        ) => Promise<{ data: string | null; error: unknown }>;
      }
    ).rpc("create_production_build_expected", {
      project_id: props.projectId,
      deployment: JSON.stringify(props.deployment),
      expected_version: devBuild.version,
    });
    if (build.error) {
      throw build.error;
    }
    if (build.data !== null) {
      const savedBuildId = build.data;
      if (props.deployment.destination === "static") {
        return { id: savedBuildId, auditFindings: findings };
      }

      try {
        // Check the saved snapshot so concurrent development edits cannot bypass
        // the Pro requirement. The caller publishes only after this check passes.
        const snapshotColumns =
          context.buildStorage === undefined
            ? "projectSettings,pages"
            : "id,projectId,version,deployment,snapshotKey,projectSettings,pages";
        const snapshot = await context.postgrest.client
          .from("Build")
          .select(snapshotColumns)
          .eq("id", savedBuildId);
        if (snapshot.error) {
          throw snapshot.error;
        }
        if (snapshot.data.length !== 1) {
          throw new Error("Cannot verify published response headers");
        }
        const rawSavedBuild = snapshot.data[0] as unknown as {
          id?: string;
          projectId?: string;
          version?: number;
          deployment?: string | null;
          snapshotKey?: string | null;
          projectSettings: string | null | undefined;
          pages: string;
        };
        const savedBuild =
          rawSavedBuild.id === undefined
            ? rawSavedBuild
            : await resolveBuildRowPayload(
                {
                  id: rawSavedBuild.id,
                  projectId: rawSavedBuild.projectId,
                  version: rawSavedBuild.version,
                  deployment: rawSavedBuild.deployment,
                  snapshotKey: rawSavedBuild.snapshotKey,
                  pages: rawSavedBuild.pages,
                  projectSettings: rawSavedBuild.projectSettings ?? undefined,
                },
                context.buildStorage
              );
        const settings =
          savedBuild.projectSettings === undefined ||
          savedBuild.projectSettings === null
            ? createProjectSettingsFromPages(
                migratePages(parseConfig<unknown>(savedBuild.pages ?? "{}"))
              )
            : parseProjectSettings(
                parseConfig<unknown>(savedBuild.projectSettings)
              );
        if (!hasCustomResponseHeaders(settings.meta.customHeaders)) {
          return { id: savedBuildId, auditFindings: findings };
        }
        // Use the saved staging domain, not caller-supplied deployment metadata.
        const project = await context.postgrest.client
          .from("Project")
          .select("domain")
          .eq("id", props.projectId)
          .single();
        if (project.error) {
          throw project.error;
        }
        if (
          props.deployment.domains.every(
            (domain) => domain === project.data.domain
          )
        ) {
          return { id: savedBuildId, auditFindings: findings };
        }
        const plan = await getProjectPlanFeatures(props.projectId, context);
        if (plan.allowDynamicData !== true) {
          throw new AuthorizationError(
            "Custom headers are a Pro feature. Upgrade to Pro or reset the response headers to defaults to publish to custom domains. You can still publish to staging."
          );
        }
      } catch (error) {
        const cleanup = await context.postgrest.client
          .from("Build")
          .delete()
          .eq("id", savedBuildId);
        if (cleanup.error) {
          throw new AggregateError(
            [error, cleanup.error],
            "Could not verify response headers or remove the unpublished build"
          );
        }
        throw error;
      }

      return { id: savedBuildId, auditFindings: findings };
    }
  }
  throw Error(
    "The project changed during validation. Review the latest audit and publish again."
  );
};

export const __testing__ = { canTokenPublishDeployment };
