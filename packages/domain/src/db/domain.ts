import {
  authorizeProject,
  type AppContext,
  AuthorizationError,
  createErrorResponse,
  getPlanFeaturesByOwnerId,
} from "@webstudio-is/trpc-interface/index.server";
import { createId } from "@webstudio-is/sdk";
import * as projectApi from "@webstudio-is/project/index.server";
import { unpublishBuild } from "@webstudio-is/project-build/server";
import { validateDomain } from "./validate";
import { cnameFromUserId } from "./cname-from-user-id";
import type { Project } from "@webstudio-is/project";
import type { Database } from "@webstudio-is/postgrest/index.server";

type Result = { success: false; error: string } | { success: true };

/**
 * Creates 2 entries in the database:
 * at the "domain" table and at the "projectDomain" table
 */
export const create = async (
  props: {
    projectId: Project["id"];
    domain: string;
  },
  context: AppContext
): Promise<Result> => {
  // Only owner or admin of the project can create domains
  const canCreateDomain = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "admin" },
    context
  );

  if (canCreateDomain === false) {
    throw new AuthorizationError(
      "You don't have access to create this project domains"
    );
  }

  const project = await projectApi.loadById(props.projectId, context);

  const { userId: ownerId } = project;

  if (ownerId === null) {
    throw new AuthorizationError("Project must have project userId defined");
  }

  const ownerPlan = await getPlanFeaturesByOwnerId(ownerId, context);
  const totalDomainsCount = await countTotalDomains(ownerId, context);

  if (totalDomainsCount >= ownerPlan.maxDomainsAllowedPerUser) {
    return {
      success: false,
      error:
        "You have reached the maximum number of allowed domains. Please upgrade to the Pro plan or higher to add unlimited domains.",
    };
  }

  const validationResult = validateDomain(props.domain);

  if (validationResult.success === false) {
    return validationResult;
  }

  const { domain } = validationResult;

  // Create domain in domain table
  const upsertResult = await context.postgrest.client
    .from("Domain")
    .upsert(
      {
        id: createId(),
        domain,
        status: "INITIALIZING",
      },
      // Do not update if exists
      { onConflict: "domain", ignoreDuplicates: true }
    )
    .eq("domain", domain);

  if (upsertResult.error) {
    return createErrorResponse(upsertResult.error);
  }

  // Get domain id (upsert in postgrest does not return anything in case of conflict and ignoreDuplicates)
  const domainRow = await context.postgrest.client
    .from("Domain")
    .select("id")
    .eq("domain", domain)
    .single();

  if (domainRow.error) {
    return createErrorResponse(domainRow.error);
  }

  const domainId = domainRow.data.id;
  const txtRecord = createId();

  const result = await context.postgrest.client.from("ProjectDomain").insert({
    domainId,
    projectId: props.projectId,
    txtRecord,
    cname: await cnameFromUserId(ownerId),
  });

  if (result.error) {
    return createErrorResponse(result.error);
  }

  return { success: true };
};

/**
 * Verify TXT record of the domain, update domain status, start 3rd party domain initialization process
 */
export const verify = async (
  props: {
    projectId: string;
    domainId: string;
  },
  context: AppContext
): Promise<Result> => {
  // Only owner or admin of the project can register domains
  const canRegisterDomain = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "admin" },
    context
  );

  if (canRegisterDomain === false) {
    throw new Error("You don't have access to create this project domains");
  }

  const projectDomain = await context.postgrest.client
    .from("ProjectDomain")
    .select(
      `
      txtRecord,
      cname,
      domain:Domain(*)
      `
    )
    .eq("domainId", props.domainId)
    .eq("projectId", props.projectId)
    .single();

  if (projectDomain.error) {
    return createErrorResponse(projectDomain.error);
  }

  const domainRow = projectDomain.data.domain;

  if (domainRow == null) {
    return createErrorResponse("Domain not found");
  }

  // @todo: TXT verification and domain initialization should be implemented in the future as queue service
  const createDomainResult = await context.domain.domainTrpc.create.mutate({
    domain: domainRow.domain,
    txtRecord: projectDomain.data.txtRecord,
  });

  if (createDomainResult.success === false) {
    return createDomainResult;
  }

  const status = domainRow.status === "ACTIVE" ? "ACTIVE" : "PENDING";
  const stateChanged =
    domainRow.status !== status ||
    domainRow.error !== null ||
    domainRow.txtRecord !== projectDomain.data.txtRecord;

  const domainUpdateResult = await context.postgrest.client
    .from("Domain")
    .update({
      ...(domainRow.status === status ? {} : { status }),
      ...(domainRow.error === null ? {} : { error: null }),
      txtRecord: projectDomain.data.txtRecord,
      ...(stateChanged
        ? {
            updatedAt: new Date().toISOString(),
            lastStatusCheckAttemptAt: null,
          }
        : {}),
    } as DomainStatusCheckAttemptUpdate)
    .eq("id", props.domainId);

  if (domainUpdateResult.error) {
    return createErrorResponse(domainUpdateResult.error);
  }

  return { success: true };
};

/**
 * Removes projectDomain entry
 */
export const remove = async (
  props: {
    projectId: string;
    domainId: string;
  },
  context: AppContext
): Promise<Result> => {
  // Only owner or admin of the project can register domains
  const canDeleteDomain = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "admin" },
    context
  );

  if (canDeleteDomain === false) {
    throw new Error("You don't have access to delete this project domains");
  }

  const projectDomainResult = await context.postgrest.client
    .from("ProjectDomain")
    .select("domain:Domain(id, domain)")
    .eq("domainId", props.domainId)
    .eq("projectId", props.projectId)
    .single();

  if (projectDomainResult.error) {
    return createErrorResponse(projectDomainResult.error);
  }

  const domain = projectDomainResult.data.domain;
  if (domain === null) {
    return createErrorResponse("Domain not found");
  }

  const deploymentResult = await context.deployment.deploymentTrpc.unpublish
    .mutate({
      domain: domain.domain,
    })
    .catch((error) => createErrorResponse(error));

  if (
    deploymentResult.success === false &&
    deploymentResult.error !== "NOT_IMPLEMENTED"
  ) {
    return deploymentResult;
  }

  await unpublishBuild(
    { projectId: props.projectId, domain: domain.domain },
    context
  );

  const connections = await context.postgrest.client
    .from("ProjectDomain")
    .select("domainId", { count: "exact", head: true })
    .eq("domainId", props.domainId);

  if (connections.error) {
    return createErrorResponse(connections.error);
  }

  if (connections.count === 1) {
    const releaseResult = await context.domain.domainTrpc.remove
      .mutate({ domain: domain.domain })
      .catch((error) => createErrorResponse(error));
    if (releaseResult.success === false) {
      return releaseResult;
    }
  }

  const deleteResult = await context.postgrest.client
    .from("ProjectDomain")
    .delete()
    .eq("domainId", props.domainId)
    .eq("projectId", props.projectId);

  if (deleteResult.error) {
    return createErrorResponse(deleteResult.error);
  }

  const remainingDomains = await context.postgrest.client
    .from("ProjectDomain")
    .select("domainId", { count: "exact", head: true })
    .eq("domainId", props.domainId);

  if (remainingDomains.error) {
    return createErrorResponse(remainingDomains.error);
  }

  if (remainingDomains.count === 0) {
    const updateResult = await context.postgrest.client
      .from("Domain")
      .update({
        status: "INITIALIZING",
        error: "Removed from project",
        txtRecord: null,
        updatedAt: new Date().toISOString(),
        lastStatusCheckAttemptAt: null,
      } as DomainStatusCheckAttemptUpdate)
      .eq("id", props.domainId);

    if (updateResult.error) {
      return createErrorResponse(updateResult.error);
    }
  }

  return { success: true };
};

type Status = "active" | "pending" | "error";
type StatusEnum = Uppercase<Status>;

type Domain = Database["public"]["Tables"]["Domain"]["Row"];
type DomainWithStatusCheckAttempt = Domain & {
  lastStatusCheckAttemptAt: string | null;
};
type DomainStatusCheckAttemptUpdate =
  Database["public"]["Tables"]["Domain"]["Update"] & {
    lastStatusCheckAttemptAt: string | null;
  };

type RefreshResult =
  | { success: false; error: string }
  | { success: true; domain: Domain };

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const WEEK_IN_MS = 7 * DAY_IN_MS;
const AUTO_STATUS_CHECK_INTERVAL_MS = 2 * 60 * 1000;
const AGED_AUTO_STATUS_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const STALE_AUTO_STATUS_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const MANUAL_STATUS_CHECK_INTERVAL_MS = 30 * 1000;

const statusToStatusEnum = (status: Status): StatusEnum =>
  status.toUpperCase() as StatusEnum;

/**
 * Reads provider status for a verified hostname and saves only actual state changes.
 */
export const updateStatus = async (
  props: {
    projectId: Project["id"];
    domain: string;
    mode?: "automatic" | "manual";
  },
  context: AppContext
): Promise<RefreshResult> => {
  // Only owner or admin of the project can register domains
  const canRefreshDomain = await authorizeProject.hasProjectPermit(
    { projectId: props.projectId, permit: "admin" },
    context
  );

  if (canRefreshDomain === false) {
    throw new Error("You don't have access to refresh this project domains");
  }

  const validationResult = validateDomain(props.domain);

  if (validationResult.success === false) {
    return validationResult;
  }

  const { domain } = validationResult;

  const projectDomains = await context.postgrest.client
    .from("ProjectDomain")
    .select("txtRecord,domain:Domain(*)")
    .eq("projectId", props.projectId);

  if (projectDomains.error) {
    return createErrorResponse(projectDomains.error);
  }

  const projectDomain = projectDomains.data.find(
    (item) => item.domain?.domain === domain
  );
  if (projectDomain?.domain == null) {
    return createErrorResponse("Domain not found");
  }

  const domainRow = projectDomain.domain as DomainWithStatusCheckAttempt;
  if (domainRow.txtRecord !== projectDomain.txtRecord) {
    return createErrorResponse("Domain is not verified");
  }

  const now = new Date();
  const statusAgeMs = now.getTime() - new Date(domainRow.updatedAt).getTime();
  const mode = props.mode ?? "manual";
  let cooldownMs = MANUAL_STATUS_CHECK_INTERVAL_MS;
  if (mode === "automatic") {
    cooldownMs =
      statusAgeMs >= WEEK_IN_MS
        ? STALE_AUTO_STATUS_CHECK_INTERVAL_MS
        : statusAgeMs >= DAY_IN_MS
          ? AGED_AUTO_STATUS_CHECK_INTERVAL_MS
          : AUTO_STATUS_CHECK_INTERVAL_MS;
  }
  const cutoff = new Date(now.getTime() - cooldownMs).toISOString();

  const claimResult = await context.postgrest.client
    .from("Domain")
    .update({
      lastStatusCheckAttemptAt: now.toISOString(),
    } as DomainStatusCheckAttemptUpdate)
    .eq("id", domainRow.id)
    .or(
      `lastStatusCheckAttemptAt.is.null,lastStatusCheckAttemptAt.lte.${cutoff}`
    )
    .select("*")
    .maybeSingle();

  if (claimResult.error) {
    return createErrorResponse(claimResult.error);
  }

  if (claimResult.data == null) {
    return { success: true, domain: domainRow };
  }

  const statusResult = await context.domain.domainTrpc.getStatus.query({
    domain,
  });
  if (statusResult.success === false) {
    return statusResult;
  }

  const { data } = statusResult;
  const status = statusToStatusEnum(data.status);
  const error = data.status === "error" ? data.error : null;

  if (status === claimResult.data.status && error === claimResult.data.error) {
    return { success: true, domain: claimResult.data };
  }

  const updatedDomainResult = await context.postgrest.client
    .from("Domain")
    .update({
      status,
      error,
      updatedAt: now.toISOString(),
    })
    .eq("id", domainRow.id)
    .select("*")
    .single();
  if (updatedDomainResult.error) {
    return createErrorResponse(updatedDomainResult.error);
  }
  return { success: true, domain: updatedDomainResult.data };
};

export const countTotalDomains = async (
  userId: string,
  context: AppContext
): Promise<number> => {
  const result = await context.postgrest.client
    .from("Domain")
    .select("Project!ProjectDomain!inner(id)", {
      count: "exact",
      head: true,
    })
    .eq("Project.userId", userId)
    .eq("Project.isDeleted", false);

  if (result.error) {
    throw result.error;
  }

  return result.count ?? 0;
};
