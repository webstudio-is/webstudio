import {
  assetQueryResourceConfigurationInput,
  assetQueryResourceConfigurationPatchInput,
  createDefaultStructuredAssetQueryResourceConfiguration,
  createStructuredAssetQueryResourceBody,
  decodeDataVariableId,
  isAssetsResource,
  parseStructuredAssetQueryResourceBodyResult,
  ROOT_INSTANCE_ID,
  SYSTEM_VARIABLE_ID,
  type AssetQueryWhereExpression,
  type Resource,
  type StructuredAssetQueryWhereBinding,
} from "@webstudio-is/sdk";
import { getExpressionIdentifiers } from "@webstudio-is/expression";
import { mapQueryWhere } from "@webstudio-is/query-builder/runtime";
import { assetsResourceUrl } from "@webstudio-is/sdk/runtime";
import { z } from "zod";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeContext } from "./context";
import {
  createResource,
  normalizeResourceExpressionInput,
  bindExpressionToInstanceScope,
  optionalResourceScopeInstanceIdInput,
  resourceScopeInstanceIdInput,
  unsetExpressionVariables,
  updateResource,
  variableDescriptionInput,
} from "./data";
import { throwBuilderRuntimeError } from "./errors";
import { paginateOutput, paginatedOutputInputSchema } from "./output";

export const assetsResourceListInput = z.object({
  scopeInstanceId: z.string().optional(),
  ...paginatedOutputInputSchema.shape,
});

export const assetsResourceGetInput = z.object({ resourceId: z.string() });

export const assetsResourceCreateInput = z.object({
  name: z.string().min(1),
  query: assetQueryResourceConfigurationInput.optional(),
  scopeInstanceId: resourceScopeInstanceIdInput,
  dataSourceName: z.string().optional(),
  dataSourceDescription: variableDescriptionInput,
});

export const assetsResourceUpdateInput = z
  .object({
    resourceId: z.string(),
    values: z.object({
      name: z.string().min(1).optional(),
      query: assetQueryResourceConfigurationPatchInput.nullable().optional(),
    }),
    scopeInstanceId: optionalResourceScopeInstanceIdInput,
    dataSourceName: z.string().optional(),
    dataSourceDescription: variableDescriptionInput,
  })
  .refine(
    ({ values, dataSourceDescription }) =>
      dataSourceDescription !== undefined || Object.keys(values).length > 0,
    {
      path: ["values"],
      error: "At least one Assets resource value is required.",
    }
  );

const normalizeWhere = (
  where: AssetQueryWhereExpression
): StructuredAssetQueryWhereBinding =>
  mapQueryWhere(where, (condition) => ({
    ...condition,
    value: normalizeResourceExpressionInput(condition.value),
  }));

const assertQueryExpressionsInScope = ({
  state,
  scopeInstanceId,
  query,
}: {
  state: Pick<BuilderState, "instances" | "dataSources">;
  scopeInstanceId: string;
  query: z.output<typeof assetQueryResourceConfigurationInput>;
}) => {
  if (state.instances === undefined || state.dataSources === undefined) {
    return;
  }
  const expressions = [query.limit, query.offset];
  mapQueryWhere(query.where, (condition) => {
    if (typeof condition.value === "string") {
      expressions.push(condition.value);
    }
    return condition;
  });
  for (const expression of expressions) {
    if (typeof expression !== "string") {
      continue;
    }
    const boundExpression = bindExpressionToInstanceScope({
      expression,
      instanceId: scopeInstanceId,
      instances: state.instances,
      dataSources: state.dataSources,
    });
    const unknownIdentifier = [
      ...getExpressionIdentifiers(boundExpression),
    ].find((identifier) => decodeDataVariableId(identifier) === undefined);
    if (unknownIdentifier !== undefined) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Asset query expression references unavailable variable ${JSON.stringify(unknownIdentifier)}. Use a scoped variable name for dynamic data or a literal such as ${JSON.stringify(JSON.stringify(unknownIdentifier))}.`
      );
    }
  }
};

const createAssetResourceBody = (
  configuration: z.output<typeof assetQueryResourceConfigurationInput>
) =>
  createStructuredAssetQueryResourceBody({
    result: configuration.result,
    where: normalizeWhere(configuration.where),
    sort: configuration.sort,
    limit: normalizeResourceExpressionInput(configuration.limit),
    offset: normalizeResourceExpressionInput(configuration.offset),
    output: configuration.output,
    content: configuration.content,
  });

const serializeWhere = (
  where: StructuredAssetQueryWhereBinding,
  unsetNameById: Map<string, string>
): AssetQueryWhereExpression =>
  mapQueryWhere(where, (condition) => ({
    ...condition,
    value: unsetExpressionVariables({
      expression: condition.value,
      unsetNameById,
    }),
  }));

const serializeAssetResource = ({
  resource,
  state,
}: {
  resource: Resource;
  state: Pick<BuilderState, "dataSources">;
}) => {
  const parsedConfiguration = parseStructuredAssetQueryResourceBodyResult(
    resource.body
  );
  const configuration = parsedConfiguration.success
    ? parsedConfiguration.value
    : undefined;
  const dataSources = Array.from(state.dataSources?.values() ?? []);
  const unsetNameById = new Map(dataSources.map(({ id, name }) => [id, name]));
  unsetNameById.set(SYSTEM_VARIABLE_ID, "system");
  const dataSource = dataSources.find(
    (item) => item.type === "resource" && item.resourceId === resource.id
  );
  return {
    resourceId: resource.id,
    name: resource.name,
    scopeInstanceId: dataSource?.scopeInstanceId,
    dataSourceId: dataSource?.id,
    dataSourceName: dataSource?.name,
    dataSourceDescription: dataSource?.description,
    mode: (configuration === undefined ? "invalid" : "query") as
      | "invalid"
      | "query",
    ...(configuration === undefined
      ? {
          configurationError:
            parsedConfiguration.success === false
              ? parsedConfiguration.message
              : "Stored Assets query configuration could not be decoded.",
        }
      : {
          query: {
            result: configuration.result,
            where: serializeWhere(configuration.where, unsetNameById),
            sort: configuration.sort,
            limit: unsetExpressionVariables({
              expression: configuration.limit,
              unsetNameById,
            }),
            offset: unsetExpressionVariables({
              expression: configuration.offset,
              unsetNameById,
            }),
            output: configuration.output,
            content: configuration.content,
          },
        }),
  };
};

export const listAssetsResources = (
  state: Pick<BuilderState, "dataSources" | "resources">,
  input: z.output<typeof assetsResourceListInput>
) => {
  const resources = Array.from(state.resources?.values() ?? [])
    .filter(isAssetsResource)
    .map((resource) => serializeAssetResource({ resource, state }))
    .filter(
      (item) =>
        input.scopeInstanceId === undefined ||
        item.scopeInstanceId === input.scopeInstanceId
    );
  const { items, ...pagination } = paginateOutput({
    items: resources,
    cursor: input.cursor,
    limit: input.limit,
    verbose: input.verbose,
    filters: { scopeInstanceId: input.scopeInstanceId },
  });
  return { resources: items, ...pagination };
};

export const getAssetsResource = (
  state: Pick<BuilderState, "dataSources" | "resources">,
  input: z.output<typeof assetsResourceGetInput>
) => {
  const resource = state.resources?.get(input.resourceId);
  if (resource === undefined || isAssetsResource(resource) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Assets resource not found");
  }
  return { resource: serializeAssetResource({ resource, state }) };
};

const createStoredAssetsResource = ({
  name,
  query,
}: {
  name: string;
  query: z.output<typeof assetQueryResourceConfigurationInput>;
}) => {
  return {
    name,
    control: "system" as const,
    method: "post" as const,
    url: JSON.stringify(assetsResourceUrl),
    searchParams: [],
    headers: [
      {
        name: "Content-Type",
        value: { type: "literal" as const, value: "application/json" },
      },
    ],
    body: createAssetResourceBody(query),
  };
};

export const createAssetsResource = (
  state: Parameters<typeof createResource>[0],
  input: z.output<typeof assetsResourceCreateInput>,
  context: BuilderRuntimeContext
) => {
  const { name, scopeInstanceId, dataSourceName, query } = input;
  const configuration = assetQueryResourceConfigurationInput.parse(query ?? {});
  assertQueryExpressionsInScope({
    state,
    scopeInstanceId,
    query: configuration,
  });
  return createResource(
    state,
    {
      resource: createStoredAssetsResource({ name, query: configuration }),
      scopeInstanceId,
      dataSourceName: dataSourceName ?? name,
      dataSourceDescription: input.dataSourceDescription,
      exposeAsDataSource: true,
    },
    context
  );
};

export const updateAssetsResource = (
  state: Parameters<typeof updateResource>[0],
  input: z.output<typeof assetsResourceUpdateInput>,
  context: BuilderRuntimeContext
) => {
  const resource = state.resources?.get(input.resourceId);
  if (resource === undefined || isAssetsResource(resource) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Assets resource not found");
  }
  const { name, query: queryUpdate } = input.values;
  const parsedConfiguration = parseStructuredAssetQueryResourceBodyResult(
    resource.body
  );
  const storedConfiguration = parsedConfiguration.success
    ? parsedConfiguration.value
    : undefined;
  let query: z.output<typeof assetQueryResourceConfigurationInput>;
  if (queryUpdate === undefined) {
    if (storedConfiguration === undefined) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `${
          parsedConfiguration.success === false
            ? parsedConfiguration.message
            : "Stored Assets query configuration could not be decoded."
        } Replace or remove the query to repair it.`
      );
    }
    query = storedConfiguration;
  } else if (queryUpdate === null) {
    query = createDefaultStructuredAssetQueryResourceConfiguration();
  } else {
    query = assetQueryResourceConfigurationInput.parse({
      ...storedConfiguration,
      ...queryUpdate,
    });
  }
  const currentDataSource = Array.from(state.dataSources?.values() ?? []).find(
    (dataSource) =>
      dataSource.type === "resource" && dataSource.resourceId === resource.id
  );
  assertQueryExpressionsInScope({
    state,
    scopeInstanceId:
      input.scopeInstanceId ??
      currentDataSource?.scopeInstanceId ??
      ROOT_INSTANCE_ID,
    query,
  });
  return updateResource(
    state,
    {
      resourceId: input.resourceId,
      values: createStoredAssetsResource({
        name: name ?? resource.name,
        query,
      }),
      scopeInstanceId: input.scopeInstanceId,
      dataSourceName: input.dataSourceName,
      dataSourceDescription: input.dataSourceDescription,
      exposeAsDataSource: true,
    },
    context,
    { clearBody: false }
  );
};
