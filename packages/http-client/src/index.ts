import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import { Upload } from "tus-js-client";
import {
  getAssetContentHash,
  formatAssetName,
  getAssetMime,
  type AssetQueryResourceConfigurationInput,
  type AssetFolder,
  type CustomResponseHeader,
  type ExpressionBindingMode,
  type Templates,
} from "@webstudio-is/sdk";
import {
  assetContentDescriptor,
  assetContentDescriptorHeader,
  assetDescriptionEncoding,
  assetDescriptionEncodingHeader,
  assetDescriptionHeader,
  parseAssetContentDescriptor,
  type AssetFolderUpdateRequest,
  type AssetMetadataUpdate,
  type AssetQueryRequestInput,
  type AssetUploadResult,
} from "@webstudio-is/protocol/asset-resource-api";
import {
  getAssetApiUrl,
  getAssetContentApiUrl,
  getAssetFolderApiUrl,
  getAssetUploadApiUrl,
} from "@webstudio-is/sdk/runtime";
import {
  apiClientHeader,
  apiClientContractVersionHeader,
  apiClientVersionHeader,
  getApiCompatibilityPayload,
} from "@webstudio-is/trpc-interface/api-compatibility";
import {
  buildPatchTransaction,
  restorePointPatchTransaction,
  buildPatchNamespaces,
  bundleVersion as currentBundleVersion,
  importProjectBundleResult,
  getMissingImportedAssetFiles,
  historicalPublishedProjectBundle,
  publishedProjectBundle,
  maxProjectBundleSize,
  stagedUploadPath,
  stagedUploadProjectIdHeader,
  parseBuilderUrl,
  projectSessionRestorePointPath,
  type BuildPatchTransaction,
  getPublicApiOperation,
  getPublicApiOperationPath,
  type ImportProjectBundleResult,
  isPublicApiRemoteErrorCode,
  type PublishedProjectBundle,
  type PublicApiCommand,
  type IssueReportInput,
  type IssueReportResult,
} from "@webstudio-is/protocol";
export { getBundleVersion, bundleVersion } from "@webstudio-is/protocol";
export { parseBuilderUrl } from "@webstudio-is/protocol";
export type {
  BuildPatchTransaction,
  PublishedProjectBundle,
  ProjectBundle,
  PublicApiRemoteErrorCode,
} from "@webstudio-is/protocol";

const maxResponsePreviewLength = 500;

type WebstudioFragmentPayload = {
  children: unknown[];
  instances: unknown[];
  assets: unknown[];
  dataSources: unknown[];
  resources: unknown[];
  props: unknown[];
  breakpoints: unknown[];
  styleSourceSelections: unknown[];
  styleSources: unknown[];
  styles: unknown[];
};

const getResponsePreview = async (response: Response) => {
  try {
    const text = await response.clone().text();
    return text.replace(/\s+/g, " ").trim().slice(0, maxResponsePreviewLength);
  } catch {
    return "";
  }
};

const createApiResponseErrorMessage = async (
  request: RequestInfo | URL,
  response: Response
) => {
  const contentType = response.headers.get("content-type") ?? "unknown";
  const status = `${response.status} ${response.statusText}`.trim();
  const url =
    typeof request === "string" || request instanceof URL
      ? request.toString()
      : request.url;
  const preview = await getResponsePreview(response);
  const hint =
    response.status === 413
      ? "The request may be too large for the API."
      : undefined;

  return [
    `API returned ${contentType} instead of JSON from ${url}.`,
    `HTTP status: ${status}.`,
    preview === "" ? undefined : `Response preview: ${preview}`,
    hint,
  ]
    .filter(Boolean)
    .join("\n");
};

export class MissingJsonPropValueError extends Error {
  constructor(diagnostics: string[]) {
    super(
      [
        "This build cannot be published because it contains JSON props with no value:",
        ...diagnostics.map((diagnostic) => `- ${diagnostic}`),
        "Open the project in Webstudio, set or reset the affected prop, then publish again.",
      ].join("\n")
    );
    this.name = "MissingJsonPropValueError";
  }
}

const getMissingJsonPropValueDiagnostics = (data: unknown) => {
  const build = (data as { build?: PublishedProjectBundle["build"] } | null)
    ?.build;
  if (!Array.isArray(build?.props)) {
    return;
  }

  const instances = new Map(
    Array.isArray(build.instances) ? build.instances : []
  );
  const diagnostics = build.props.flatMap((entry) => {
    const prop = Array.isArray(entry) ? entry[1] : undefined;
    if (!prop || prop.type !== "json" || prop.value !== undefined) {
      return [];
    }
    const instance = instances.get(prop.instanceId);
    const target = instance?.label ?? `instance ${prop.instanceId}`;
    const component = instance?.component ? ` (${instance.component})` : "";
    return [`“${target}”${component}: JSON prop “${prop.name}” has no value`];
  });
  return diagnostics.length > 0 ? diagnostics : undefined;
};

const createTrpcFetch =
  (requestFn?: typeof fetch): typeof fetch =>
  async (request, init) => {
    const response = await (requestFn ?? fetch)(request, {
      ...init,
      redirect: init?.redirect ?? "error",
      cache: init?.cache ?? "no-store",
    });
    const contentType = response.headers.get("content-type");

    if (contentType?.includes("json") !== true) {
      throw Object.assign(
        new Error(await createApiResponseErrorMessage(request, response)),
        { status: response.status }
      );
    }

    return response;
  };

const fetchJsonResponse: typeof fetch = createTrpcFetch();

const createTrpcClient = (
  origin: string,
  headers: RequestHeaders,
  options?: {
    requestOrigin?: string;
    request?: typeof fetch;
  }
) => {
  const { sourceOrigin } = parseBuilderUrl(origin);
  const url = new URL("/trpc", options?.requestOrigin ?? sourceOrigin);

  return createTRPCUntypedClient({
    links: [
      httpBatchLink({
        url: url.href,
        headers: createHeadersObject(headers),
        fetch: createTrpcFetch(options?.request),
      }),
    ],
  });
};

const createAuthTrpcClient = (params: {
  origin: string;
  authToken?: string;
  headers?: RequestHeaders;
  requestOrigin?: string;
  request?: typeof fetch;
}) => {
  const client = createTrpcClient(
    params.origin,
    {
      ...params.headers,
      "x-auth-token": params.authToken,
    },
    {
      requestOrigin: params.requestOrigin,
      request: params.request,
    }
  );
  return {
    query: <Result = unknown>(
      path: string,
      input?: unknown,
      options?: { signal?: AbortSignal }
    ) => client.query(path, input, options) as Promise<Result>,
    mutation: <Result = unknown>(
      path: string,
      input?: unknown,
      options?: { signal?: AbortSignal }
    ) => client.mutation(path, input, options) as Promise<Result>,
  };
};

const createHeaders = (headers: Record<string, string | undefined>) => {
  return new Headers(createHeadersObject(headers));
};

const createHeadersObject = (headers: Record<string, string | undefined>) => {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) {
      result[name] = value;
    }
  }
  return result;
};

type RequestHeaders = Record<string, string | undefined>;
type ApiClientName = "browser" | "cli" | "service";

export const createApiClientHeaders = ({
  name,
  version,
  contractVersion,
}: {
  name: ApiClientName;
  version: string;
  contractVersion?: string;
}): RequestHeaders => ({
  [apiClientHeader]: name,
  [apiClientVersionHeader]: version,
  ...(contractVersion === undefined
    ? {}
    : { [apiClientContractVersionHeader]: contractVersion }),
});

export const getApiCompatibilityMessage = (
  error: unknown,
  {
    runLatestCommand,
    updateCommand,
  }: {
    runLatestCommand: string;
    updateCommand: string;
  }
) => {
  const payload = getApiCompatibilityPayload(error);
  if (payload?.action.type !== "updateCli") {
    return;
  }

  return `${payload.message}

Update the CLI with:
  ${updateCommand}

Or run the latest version once with:
  ${runLatestCommand}`;
};

export const getApiErrorCode = (error: unknown) => {
  const data =
    typeof error === "object" && error !== null
      ? (error as { data?: unknown }).data
      : undefined;
  if (typeof data !== "object" || data === null) {
    return;
  }
  const code =
    (data as { webstudioCode?: unknown }).webstudioCode ??
    (data as { code?: unknown }).code;
  return typeof code === "string" && isPublicApiRemoteErrorCode(code)
    ? code
    : undefined;
};

type AuthProjectParams = {
  projectId: string;
  origin: string;
  authToken: string;
  headers?: RequestHeaders;
};

type PaginatedQueryInput = {
  cursor?: string;
  limit?: number;
  verbose?: boolean;
};

type AuthTokenParams = {
  origin: string;
  authToken: string;
  headers?: RequestHeaders;
};

const queryProjectApi = async <Result = unknown>(
  params: AuthProjectParams,
  path: string,
  input: Record<string, unknown> = {}
) => {
  return await createAuthTrpcClient(params).query<Result>(path, {
    projectId: params.projectId,
    ...input,
  });
};

const mutateProjectApi = async <Result = unknown>(
  params: AuthProjectParams,
  path: string,
  input: Record<string, unknown> = {},
  options?: { signal?: AbortSignal }
) => {
  return await createAuthTrpcClient(params).mutation<Result>(
    path,
    { projectId: params.projectId, ...input },
    options
  );
};

const pickInput = <Params extends object, Key extends keyof Params>(
  params: Params,
  keys: readonly Key[]
) => {
  const input: Record<string, unknown> = {};
  for (const key of keys) {
    input[String(key)] = params[key];
  }
  return input;
};

const projectQuery =
  <Params extends AuthProjectParams, Result = unknown>(
    path: string,
    getInput: (params: Params) => Record<string, unknown> = () => ({})
  ) =>
  async (params: Params) =>
    await queryProjectApi<Result>(params, path, getInput(params));

const projectMutation =
  <Params extends AuthProjectParams, Result = unknown>(
    path: string,
    getInput: (params: Params) => Record<string, unknown> = () => ({})
  ) =>
  async (params: Params) =>
    await mutateProjectApi<Result>(params, path, getInput(params));

const projectQueryInput = <Params extends AuthProjectParams, Result = unknown>(
  command: PublicApiCommand
) => {
  const operation = getPublicApiOperation(command);
  return projectQuery<Params, Result>(
    getPublicApiOperationPath(command),
    (params) =>
      pickInput(params, operation.inputFields as readonly (keyof Params)[])
  );
};

const projectMutationInput = <
  Params extends AuthProjectParams,
  Result = unknown,
>(
  command: PublicApiCommand
) => {
  const operation = getPublicApiOperation(command);
  return projectMutation<Params, Result>(
    getPublicApiOperationPath(command),
    (params) => ({
      ...pickInput(params, operation.inputFields as readonly (keyof Params)[]),
      ...(operation.requiresAssets || operation.requiresConfirm
        ? { confirm: true }
        : {}),
    })
  );
};

const projectConfirmedMutationInput = <
  Params extends AuthProjectParams,
  Result = unknown,
>(
  command: PublicApiCommand
) => {
  const operation = getPublicApiOperation(command);
  return projectMutation<Params, Result>(
    getPublicApiOperationPath(command),
    (params) => ({
      ...pickInput(params, operation.inputFields as readonly (keyof Params)[]),
      confirm: true,
    })
  );
};

type RuntimeOperationParams = AuthProjectParams & Record<string, unknown>;

const runtimeProjectMutation = <Command extends PublicApiCommand>(
  command: Command
) => projectMutationInput<RuntimeOperationParams>(command);

const stagedUploadChunkSize = 3 * 1024 * 1024;

const formatMebibytes = (bytes: number) =>
  `${Math.round(bytes / 1024 / 1024)} MiB`;

type Asset = PublishedProjectBundle["assets"][number];
type BinaryAssetData = Blob | ArrayBuffer | ArrayBufferView<ArrayBuffer>;
type AssetContentData = BinaryAssetData | string;

type AssetUpload = {
  asset: Asset;
  data: BinaryAssetData;
  force?: boolean;
  detectMetadata?: boolean;
};

type AssetUploadDescriptor = {
  name: string;
  type: Asset["type"];
  format?: string;
  meta?: Record<string, unknown>;
  description?: string | null;
  folderId?: string;
  force?: boolean;
};

type UploadedAsset = Asset & { deduplicated?: boolean };
type AssetUploadBatchResult =
  | { status: "fulfilled"; uploadedAssets: UploadedAsset[] }
  | { status: "rejected"; asset: Asset; index: number; error: unknown }
  | { status: "ambiguous"; asset: Asset; index: number; error: unknown };

const encodeAssetDescriptionHeader = (value: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(value)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const formatError = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const getErrorStatus = (error: unknown) => {
  const visited = new Set<unknown>();
  let current = error;
  while (
    typeof current === "object" &&
    current !== null &&
    visited.has(current) === false
  ) {
    visited.add(current);
    const record = current as Record<string, unknown>;
    const data =
      typeof record.data === "object" && record.data !== null
        ? (record.data as Record<string, unknown>)
        : undefined;
    const status = record.status ?? data?.status ?? data?.httpStatus;
    if (typeof status === "number") {
      return status;
    }
    current = record.cause ?? data?.cause;
  }
};

const retryOnce = async <Result>(
  task: () => Promise<Result>,
  delayMs = 0,
  shouldRetry?: (error: unknown) => boolean
) => {
  try {
    return await task();
  } catch (error) {
    if (shouldRetry?.(error) === false) {
      throw error;
    }
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return await task();
  }
};

const isRetryableAssetUploadError = (error: unknown) => {
  const status = getErrorStatus(error);
  return (
    status === undefined || status === 408 || status === 429 || status >= 500
  );
};

const assetUploadRetryExhaustedCode = "ASSET_UPLOAD_RETRY_EXHAUSTED";

class AssetUploadRetryError extends Error {
  readonly webstudioCode = assetUploadRetryExhaustedCode;
  readonly retryable = true;
  readonly status: number | undefined;

  constructor(assetName: string, cause: unknown) {
    const status = getErrorStatus(cause);
    super(
      `Asset "${assetName}" failed after 2 attempts${
        status === undefined ? "" : ` (HTTP ${status})`
      }. Retry this file by itself. If it still fails, verify that it opens and matches its declared format, then report ${assetUploadRetryExhaustedCode} and the HTTP status.`,
      { cause }
    );
    this.status = status;
  }
}

const getBinaryAssetDataHash = async (data: BinaryAssetData) => {
  return getAssetContentHash(
    data instanceof Blob ? await data.arrayBuffer() : data
  );
};

const getAssetUploadUrl = ({
  asset,
  force,
  detectMetadata,
  origin,
  projectId,
}: {
  asset: Asset;
  force?: boolean;
  detectMetadata?: boolean;
  origin: string;
  projectId: string;
}) => {
  const { sourceOrigin } = parseBuilderUrl(origin);
  const url = new URL(getAssetUploadApiUrl(asset.name), sourceOrigin);
  url.searchParams.set("projectId", projectId);
  url.searchParams.set("type", asset.type);
  if (asset.folderId !== undefined) {
    url.searchParams.set("folderId", asset.folderId);
  }
  if (
    detectMetadata !== true &&
    (asset.type === "image" || asset.type === "video")
  ) {
    url.searchParams.set("width", String(asset.meta.width));
    url.searchParams.set("height", String(asset.meta.height));
  }
  if (detectMetadata !== true && asset.format !== undefined) {
    url.searchParams.set("format", asset.format);
  }
  if (force === true) {
    url.searchParams.set("force", "true");
  }
  return url;
};

export const uploadAsset = async (
  params: AuthProjectParams & {
    upload: AssetUpload;
  }
): Promise<Asset[]> => {
  const { authToken, headers, origin, projectId, upload } = params;
  const description = upload.asset.description ?? undefined;
  const result = await requestAssetRestJson<AssetUploadResult>(
    fetchJsonResponse,
    getAssetUploadUrl({
      asset: upload.asset,
      force: upload.force,
      detectMetadata: upload.detectMetadata,
      origin,
      projectId,
    }),
    {
      method: "POST",
      body: upload.data,
      headers: createHeaders({
        ...headers,
        "x-auth-token": authToken,
        [assetDescriptionHeader]:
          description === undefined
            ? undefined
            : encodeAssetDescriptionHeader(description),
        [assetDescriptionEncodingHeader]:
          description === undefined ? undefined : assetDescriptionEncoding,
        "x-webstudio-asset-meta": upload.detectMetadata
          ? undefined
          : JSON.stringify(upload.asset.meta),
        "content-type": "application/octet-stream",
      }),
    }
  );
  if (
    Array.isArray(result.uploadedAssets) === false ||
    typeof result.deduplicated !== "boolean"
  ) {
    throw new Error("Assets API returned an invalid upload response");
  }
  return result.deduplicated
    ? result.uploadedAssets.map((asset) => ({
        ...asset,
        deduplicated: true,
      }))
    : result.uploadedAssets;
};

const uploadAssetsSettled = async (
  params: AuthProjectParams & {
    assets: Asset[];
    readAssetData: (asset: Asset) => Promise<BinaryAssetData>;
    force?: (asset: Asset) => boolean;
  }
): Promise<AssetUploadBatchResult[]> => {
  const results: AssetUploadBatchResult[] = Array(params.assets.length);
  const prepared = await Promise.all(
    params.assets.map(async (asset, index) => {
      try {
        const data = await retryOnce(() => params.readAssetData(asset));
        const force = params.force?.(asset);
        return {
          asset,
          data,
          force,
          index,
          group:
            force === true
              ? `force:${index}`
              : await getBinaryAssetDataHash(data),
        };
      } catch (error) {
        results[index] = { status: "rejected", asset, index, error };
      }
    })
  );
  const uploads = prepared.flatMap((upload) =>
    upload === undefined ? [] : [upload]
  );
  const groups = new Map<string, typeof uploads>();
  for (const upload of uploads) {
    const group = groups.get(upload.group) ?? [];
    group.push(upload);
    groups.set(upload.group, group);
  }
  await Promise.all(
    Array.from(groups.values(), async (uploads) => {
      for (const { asset, data, force, index } of uploads) {
        try {
          const upload = async () => {
            return await uploadAsset({
              authToken: params.authToken,
              headers: params.headers,
              origin: params.origin,
              projectId: params.projectId,
              upload: {
                asset,
                data,
                force,
              },
            });
          };
          const uploadedAssets =
            force === true
              ? await upload()
              : await retryOnce(upload, 100, isRetryableAssetUploadError);
          results[index] = { status: "fulfilled", uploadedAssets };
        } catch (cause) {
          const error =
            force !== true && isRetryableAssetUploadError(cause)
              ? new AssetUploadRetryError(asset.name, cause)
              : cause;
          const status = getErrorStatus(error);
          results[index] = {
            status:
              force === true && (status === undefined || status >= 500)
                ? "ambiguous"
                : "rejected",
            asset,
            index,
            error,
          };
        }
      }
    })
  );

  return results;
};

export const uploadAssets = async (
  params: AuthProjectParams & {
    assets: Asset[];
    readAssetData: (asset: Asset) => Promise<BinaryAssetData>;
    force?: (asset: Asset) => boolean;
  }
): Promise<UploadedAsset[]> => {
  const results = await uploadAssetsSettled(params);
  const ambiguous = results.flatMap((result) =>
    result.status === "ambiguous" ? [result] : []
  );
  if (ambiguous.length > 0) {
    throw new Error(
      `Forced asset upload may already be committed: ${ambiguous
        .map(({ asset, error }) => `${asset.name}: ${formatError(error)}`)
        .join("; ")}. Inspect the Assets list before retrying.`
    );
  }
  const failed = results.flatMap((result) =>
    result.status === "rejected"
      ? [{ asset: result.asset, error: result.error }]
      : []
  );
  if (failed.length > 0) {
    if (
      failed.length === 1 &&
      failed[0]?.error instanceof AssetUploadRetryError
    ) {
      throw failed[0].error;
    }
    throw new Error(
      `Failed to upload assets: ${failed
        .map(({ asset, error }) => `${asset.name}: ${formatError(error)}`)
        .join("; ")}`,
      { cause: failed.length === 1 ? failed[0]?.error : undefined }
    );
  }
  return results.flatMap((result) =>
    result.status === "fulfilled" ? result.uploadedAssets : []
  );
};

const toUploadAsset = ({
  descriptor,
  projectId,
}: {
  descriptor: AssetUploadDescriptor;
  projectId: string;
}): Asset => {
  const base = {
    id: "",
    projectId,
    name: descriptor.name,
    filename: descriptor.name,
    description: descriptor.description ?? null,
    folderId: descriptor.folderId,
    size: 0,
    createdAt: new Date().toISOString(),
  };
  if (descriptor.type === "image" || descriptor.type === "video") {
    const width = descriptor.meta?.width;
    const height = descriptor.meta?.height;
    if (
      typeof width !== "number" ||
      typeof height !== "number" ||
      descriptor.format === undefined
    ) {
      throw new Error(
        `${descriptor.type === "image" ? "Image" : "Video"} asset "${
          descriptor.name
        }" requires format, meta.width, and meta.height.`
      );
    }
    return {
      ...base,
      type: descriptor.type,
      format: descriptor.format,
      meta: { width, height },
    };
  }
  if (descriptor.type === "font") {
    return {
      ...base,
      type: "font",
      format: descriptor.format ?? "woff2",
      meta: descriptor.meta ?? {},
    } as Asset;
  }
  return {
    ...base,
    type: "file",
    format: descriptor.format ?? descriptor.name.split(".").at(-1) ?? "",
    meta: {},
  };
};

export const uploadProjectAsset = async (
  params: AuthProjectParams & {
    asset: AssetUploadDescriptor;
    readAssetData: (asset: AssetUploadDescriptor) => Promise<BinaryAssetData>;
  }
) => {
  const asset = toUploadAsset({
    descriptor: params.asset,
    projectId: params.projectId,
  });
  const uploaded = await uploadAssets({
    authToken: params.authToken,
    headers: params.headers,
    origin: params.origin,
    projectId: params.projectId,
    assets: [asset],
    readAssetData: () => params.readAssetData(params.asset),
    force: () => params.asset.force === true,
  });
  return { uploaded };
};

export const uploadProjectAssets = async (
  params: AuthProjectParams & {
    assets: AssetUploadDescriptor[];
    readAssetData: (asset: AssetUploadDescriptor) => Promise<BinaryAssetData>;
  }
) => {
  const assets = params.assets.map((descriptor) =>
    toUploadAsset({ descriptor, projectId: params.projectId })
  );
  const descriptorByAsset = new Map(
    assets.map((asset, index) => [asset, params.assets[index]!])
  );
  const results = await uploadAssetsSettled({
    authToken: params.authToken,
    headers: params.headers,
    origin: params.origin,
    projectId: params.projectId,
    assets,
    readAssetData: (asset) => {
      const descriptor = descriptorByAsset.get(asset);
      if (descriptor === undefined) {
        throw new Error(`Asset descriptor not found for ${asset.name}.`);
      }
      return params.readAssetData(descriptor);
    },
    force: (asset) => descriptorByAsset.get(asset)?.force === true,
  });
  return {
    uploaded: results.flatMap((result) =>
      result.status === "fulfilled" ? result.uploadedAssets : []
    ),
    failed: results.flatMap((result) =>
      result.status === "rejected"
        ? [
            {
              index: result.index,
              name: result.asset.name,
              error: formatError(result.error),
              ...(result.error instanceof AssetUploadRetryError
                ? {
                    code: result.error.webstudioCode,
                    retryable: result.error.retryable,
                    ...(result.error.status === undefined
                      ? {}
                      : { status: result.error.status }),
                  }
                : {}),
            },
          ]
        : []
    ),
    ambiguous: results.flatMap((result) =>
      result.status === "ambiguous"
        ? [
            {
              index: result.index,
              name: result.asset.name,
              error: formatError(result.error),
            },
          ]
        : []
    ),
  };
};

const createAssetRestUrl = ({
  origin,
  requestOrigin,
  path,
  projectId,
}: {
  origin: string;
  requestOrigin?: string;
  path: string;
  projectId: string;
}) => {
  const { sourceOrigin } = parseBuilderUrl(origin);
  const url = new URL(path, requestOrigin ?? sourceOrigin);
  url.searchParams.set("projectId", projectId);
  return url;
};

const createAssetRestHeaders = (
  {
    authToken,
    headers,
  }: {
    authToken?: string;
    headers?: RequestHeaders;
  },
  contentType?: string
) =>
  createHeaders({
    ...headers,
    "x-auth-token": authToken,
    "content-type": contentType,
  });

const getAssetRestFailure = async (
  response: Response,
  fallback: string
): Promise<Error & { status: number }> => {
  let message = fallback;
  try {
    const result = (await response.json()) as { errors?: unknown };
    if (typeof result.errors === "string") {
      message = result.errors;
    }
  } catch {
    // Preserve the HTTP status when the server cannot return a JSON error.
  }
  return Object.assign(new Error(message), {
    status: response.status,
    ...(response.status === 403 ? { code: "FORBIDDEN" } : {}),
    requestId:
      response.headers.get("x-request-id") ?? response.headers.get("cf-ray"),
  });
};

const requestAssetRestJson = async <Result>(
  request: typeof fetch,
  url: URL,
  init: RequestInit
): Promise<Result> => {
  const response = await request(url, init);
  if (response.ok === false) {
    throw await getAssetRestFailure(response, "Assets API request failed");
  }
  const result = (await response.json()) as Result | { errors?: unknown };
  if (typeof result === "object" && result !== null && "errors" in result) {
    throw Object.assign(
      new Error(
        typeof result.errors === "string"
          ? result.errors
          : "Assets API request failed"
      ),
      { status: response.status }
    );
  }
  return result as Result;
};

const requestAssetRest = async (
  request: typeof fetch,
  url: URL,
  init: RequestInit,
  failureMessage: string
) => {
  const response = await request(url, init);
  if (response.ok === false) {
    throw await getAssetRestFailure(response, failureMessage);
  }
  return response;
};

const toAssetContentBytes = async (data: AssetContentData) =>
  new Uint8Array(await new Response(data).arrayBuffer());

const hasEqualAssetContent = async (
  response: Response,
  expected: AssetContentData
) => {
  const [actualBytes, expectedBytes] = await Promise.all([
    response.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
    toAssetContentBytes(expected),
  ]);
  return (
    actualBytes.byteLength === expectedBytes.byteLength &&
    actualBytes.every((byte, index) => byte === expectedBytes[index])
  );
};

const createUncertainAssetUpdateError = (cause: unknown) =>
  Object.assign(
    new Error(
      "ASSET_UPDATE_COMMIT_UNCERTAIN: The asset update response failed and the saved content could not be confirmed. Do not retry with the previous expectedName. Read the current asset and download its content before deciding whether another update is needed.",
      { cause }
    ),
    { code: "ASSET_UPDATE_COMMIT_UNCERTAIN" }
  );

export const updateProjectAssetContent = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    assetId: string;
    expectedName: string;
    extension?: string;
    readAssetData: () => Promise<AssetContentData>;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ asset: Asset }> => {
  const request = params.request ?? fetch;
  const data = await params.readAssetData();
  const url = createAssetRestUrl({
    ...params,
    path: getAssetContentApiUrl(params.assetId),
  });
  url.searchParams.set("expectedName", params.expectedName);
  if (params.extension !== undefined) {
    url.searchParams.set("extension", params.extension);
  }
  try {
    return await requestAssetRestJson(request, url, {
      method: "PUT",
      body: data,
      headers: createAssetRestHeaders(params, "application/octet-stream"),
    });
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? error.status
        : undefined;
    if (typeof status === "number" && status < 500) {
      throw error;
    }
    try {
      const { asset: before } = await getProjectAsset({ ...params, request });
      const content = await readProjectAssetContent({
        ...params,
        request,
        assetId: params.assetId,
      });
      const { asset } = await getProjectAsset({ ...params, request });
      if (
        asset.name === before.name &&
        asset.name !== params.expectedName &&
        (await hasEqualAssetContent(content, data))
      ) {
        return { asset };
      }
    } catch {
      // Fall through to an explicit ambiguous-result error.
    }
    throw createUncertainAssetUpdateError(error);
  }
};

export const updateProjectAsset = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    assetId: string;
    values: AssetMetadataUpdate;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ asset: Asset }> => {
  const request = params.request ?? fetch;
  return await requestAssetRestJson(
    request,
    createAssetRestUrl({ ...params, path: getAssetApiUrl(params.assetId) }),
    {
      method: "PATCH",
      body: JSON.stringify(params.values),
      headers: createAssetRestHeaders(params, "application/json"),
    }
  );
};

export const deleteProjectAsset = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    assetId: string;
    request?: typeof fetch;
    requestOrigin?: string;
  }
) => {
  await requestAssetRest(
    params.request ?? fetch,
    createAssetRestUrl({ ...params, path: getAssetApiUrl(params.assetId) }),
    {
      method: "DELETE",
      headers: createAssetRestHeaders(params),
    },
    "Asset deletion failed"
  );
};

export const listProjectAssets = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    request?: typeof fetch;
    requestOrigin?: string;
    signal?: AbortSignal;
  }
): Promise<{ assets: Asset[] }> =>
  await createAuthTrpcClient(params).query<{ assets: Asset[] }>(
    "build.listProjectAssets",
    { projectId: params.projectId },
    { signal: params.signal }
  );

export const getProjectAsset = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    assetId: string;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ asset: Asset }> =>
  await requestAssetRestJson(
    params.request ?? fetch,
    createAssetRestUrl({ ...params, path: getAssetApiUrl(params.assetId) }),
    { headers: createAssetRestHeaders(params) }
  );

export const readProjectAssetContent = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    assetId: string;
    range?: { offset: number; length: number };
    request?: typeof fetch;
    requestOrigin?: string;
  }
) => {
  const response = await (params.request ?? fetch)(
    createAssetRestUrl({
      ...params,
      path: getAssetContentApiUrl(params.assetId),
    }),
    {
      redirect: "error",
      cache: "no-store",
      headers: createHeaders({
        ...params.headers,
        "x-auth-token": params.authToken,
        range:
          params.range === undefined
            ? undefined
            : `bytes=${params.range.offset}-${
                params.range.offset + params.range.length - 1
              }`,
      }),
    }
  );
  if (response.ok === false) {
    throw await getAssetRestFailure(response, "Asset content download failed");
  }
  return response;
};

export const createProjectAssetContentTransport = ({
  projectId,
  origin,
  requestOrigin = origin,
  authToken = () => undefined,
  headers,
  request = fetch,
}: {
  projectId: string;
  origin: string;
  requestOrigin?: string;
  authToken?: () => string | undefined;
  headers?: RequestHeaders;
  request?: typeof fetch;
}) => ({
  read: ({
    assetId,
    range,
  }: {
    assetId: string;
    range?: { offset: number; length: number };
  }) =>
    readProjectAssetContent({
      projectId,
      origin,
      requestOrigin,
      authToken: authToken(),
      headers,
      request,
      assetId,
      range,
    }),
  update: async ({
    assetId,
    expectedName,
    data,
  }: {
    assetId: string;
    expectedName: string;
    data: Uint8Array;
  }) => {
    const { asset } = await updateProjectAssetContent({
      projectId,
      origin,
      requestOrigin,
      authToken: authToken(),
      headers,
      request,
      assetId,
      expectedName,
      readAssetData: async () => Uint8Array.from(data),
    });
    return assetContentDescriptor.parse(asset);
  },
  parseAsset: (response: Response) =>
    parseAssetContentDescriptor(
      response.headers.get(assetContentDescriptorHeader)
    ),
});

export const listProjectAssetFolders = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    request?: typeof fetch;
    requestOrigin?: string;
    signal?: AbortSignal;
  }
): Promise<{ folders: AssetFolder[] }> =>
  await createAuthTrpcClient(params).query<{ folders: AssetFolder[] }>(
    "build.listProjectAssetFolders",
    { projectId: params.projectId },
    { signal: params.signal }
  );

export const getProjectAssetFolder = async (
  params: AuthProjectParams & {
    folderId: string;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ folder: AssetFolder }> =>
  await requestAssetRestJson(
    params.request ?? fetch,
    createAssetRestUrl({
      ...params,
      path: getAssetFolderApiUrl(params.folderId),
    }),
    { headers: createAssetRestHeaders(params) }
  );

export const createProjectAssetFolder = async (
  params: Omit<AuthProjectParams, "authToken"> & {
    authToken?: string;
    name: string;
    parentId?: string;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ folder: AssetFolder }> =>
  await createAuthTrpcClient(params).mutation<{ folder: AssetFolder }>(
    "build.createProjectAssetFolder",
    {
      projectId: params.projectId,
      name: params.name,
      ...(params.parentId === undefined ? {} : { parentId: params.parentId }),
    }
  );

export const updateProjectAssetFolder = async (
  params: AuthProjectParams & {
    folderId: string;
    values: AssetFolderUpdateRequest;
    request?: typeof fetch;
    requestOrigin?: string;
  }
): Promise<{ folder: AssetFolder }> =>
  await requestAssetRestJson(
    params.request ?? fetch,
    createAssetRestUrl({
      ...params,
      path: getAssetFolderApiUrl(params.folderId),
    }),
    {
      method: "PATCH",
      body: JSON.stringify(params.values),
      headers: createAssetRestHeaders(params, "application/json"),
    }
  );

export const deleteProjectAssetFolder = async (
  params: AuthProjectParams & {
    folderId: string;
    request?: typeof fetch;
    requestOrigin?: string;
  }
) => {
  await requestAssetRest(
    params.request ?? fetch,
    createAssetRestUrl({
      ...params,
      path: getAssetFolderApiUrl(params.folderId),
    }),
    {
      method: "DELETE",
      headers: createAssetRestHeaders(params),
    },
    "Asset folder deletion failed"
  );
};

export const loadProjectBundleByBuildId = async (
  params: {
    buildId: string;
    origin: string;
    headers?: RequestHeaders;
    contentIndex?: "client";
  } & (
    | {
        serviceToken: string;
      }
    | { authToken: string }
    | { authToken?: undefined; serviceToken?: undefined }
  )
): Promise<PublishedProjectBundle> => {
  const headers: RequestHeaders =
    "serviceToken" in params
      ? { Authorization: params.serviceToken }
      : "authToken" in params
        ? { "x-auth-token": params.authToken }
        : {};

  const client = createTrpcClient(params.origin, {
    ...params.headers,
    ...headers,
  });
  const data = await client.query("build.loadProjectBundleByBuildId", {
    buildId: params.buildId,
    bundleVersion: currentBundleVersion,
    contentIndex: params.contentIndex,
  });
  const missingJsonPropValues = getMissingJsonPropValueDiagnostics(data);
  if (missingJsonPropValues !== undefined) {
    throw new MissingJsonPropValueError(missingJsonPropValues);
  }
  return historicalPublishedProjectBundle.parse(data);
};

export const loadProjectBundleByProjectId = async (
  params: AuthProjectParams
): Promise<PublishedProjectBundle> => {
  const client = createAuthTrpcClient(params);
  const data = await client.query("build.loadProjectBundleByProjectId", {
    projectId: params.projectId,
    bundleVersion: currentBundleVersion,
  });
  return historicalPublishedProjectBundle.parse(data);
};

export const toLocalProjectBundle = (project: PublishedProjectBundle) => {
  if (
    "formComponentIdentityVersion" in project.build.pages ||
    project.build.instances.some(
      ([, instance]) =>
        instance.component === "Form" || instance.component === "NativeForm"
    )
  ) {
    throw new Error(
      "Historical form identities must be normalized before export."
    );
  }
  const normalizedProject = publishedProjectBundle.parse(project);
  const {
    assets,
    assetFolders,
    build,
    origin,
    page,
    pages,
    projectDomain,
    projectTitle,
    user,
    assetIndex,
  } = normalizedProject;
  return {
    bundleVersion: currentBundleVersion,
    build,
    page,
    pages,
    assets,
    assetFolders,
    user,
    projectDomain,
    projectTitle,
    assetIndex,
    origin,
  };
};

export const checkProjectBuildPermission = async (
  params: AuthProjectParams
): Promise<{ supportsStructuredImportErrors: boolean }> => {
  const result = await createAuthTrpcClient(params).query(
    "build.checkProjectBuildPermission",
    {
      projectId: params.projectId,
    }
  );
  return {
    supportsStructuredImportErrors:
      typeof result === "object" &&
      result !== null &&
      "supportsStructuredImportErrors" in result &&
      result.supportsStructuredImportErrors === true,
  };
};

const formatSchemaIssues = (
  issues: Array<{ path: PropertyKey[]; message: string }>
) =>
  issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join(", ");

export const parseBuildPatchTransactions = (transactions: unknown) => {
  const input =
    typeof transactions === "object" &&
    transactions !== null &&
    "transactions" in transactions
      ? (transactions as { transactions: unknown }).transactions
      : transactions;

  const result = buildPatchTransaction.array().safeParse(input);
  if (result.success === false) {
    throw Object.assign(
      new Error(
        `Invalid patch JSON: ${formatSchemaIssues(result.error.issues)}`
      ),
      { code: "INVALID_PATCH", issues: result.error.issues }
    );
  }
  return result.data;
};

const parseRestorePointPatchTransactions = (transactions: unknown) => {
  const result = restorePointPatchTransaction.array().safeParse(transactions);
  if (result.success === false) {
    throw new Error(
      `Invalid restore point transaction: ${formatSchemaIssues(
        result.error.issues
      )}`
    );
  }
  return result.data;
};

export const getBuildPatchSummary = (transactions: BuildPatchTransaction[]) => {
  const namespaces = new Set<(typeof buildPatchNamespaces)[number]>();
  let patchCount = 0;
  for (const transaction of transactions) {
    for (const item of transaction.payload) {
      namespaces.add(item.namespace);
      patchCount += item.patches.length;
    }
  }
  return {
    transactionCount: transactions.length,
    patchCount,
    namespaces: [...namespaces],
  };
};

export const getApiTokenInfo = async (params: AuthTokenParams) => {
  return await createAuthTrpcClient(params).query(
    getPublicApiOperationPath("whoami")
  );
};

export const getProjectInfo = projectQuery(
  getPublicApiOperationPath("inspect")
);

export const loadBuilderDataByProjectId = (params: AuthProjectParams) =>
  createAuthTrpcClient(params).query("build.loadData", {
    projectId: params.projectId,
  });

export const getProjectPermissions = projectQuery(
  getPublicApiOperationPath("permissions")
);

export const simulateFormSubmission = async (
  params: AuthProjectParams & {
    formId: string;
    path: string;
    siteOrigin?: string;
    values: readonly { name: string; value: string }[];
    arrayNames?: readonly string[];
  }
) =>
  await mutateProjectApi<{
    success: boolean;
    status: number;
    results: { status: number; resourceId?: string }[];
    errors: { status?: number; message: string }[];
  }>(params, getPublicApiOperationPath("simulate-form-submission"), {
    formId: params.formId,
    path: params.path,
    siteOrigin: params.siteOrigin,
    values: params.values,
    arrayNames: params.arrayNames,
  });

export const getBuildSnapshot = projectQueryInput<
  AuthProjectParams & {
    include?: string[];
    version?: number;
    verbose?: boolean;
    cursor?: string;
    limit?: number;
  }
>("snapshot");

const buildPatchRequestTimeoutMs = 120_000;

export const applyBuildPatch = async (
  params: AuthProjectParams & {
    baseVersion: number;
    transactions: unknown;
  }
) => {
  return await mutateProjectApi(
    params,
    getPublicApiOperationPath("apply-patch"),
    {
      baseVersion: params.baseVersion,
      transactions: parseBuildPatchTransactions(params.transactions),
    },
    { signal: AbortSignal.timeout(buildPatchRequestTimeoutMs) }
  );
};

export const applyRestorePointPatch = async (
  params: AuthProjectParams & {
    baseVersion: number;
    transactions: unknown;
  }
) =>
  await mutateProjectApi(
    params,
    projectSessionRestorePointPath,
    {
      baseVersion: params.baseVersion,
      transactions: parseRestorePointPatchTransactions(params.transactions),
    },
    { signal: AbortSignal.timeout(buildPatchRequestTimeoutMs) }
  );

type PageMetaInput = {
  description?: string;
  language?: string;
  redirect?: string;
  status?: string;
  socialImageUrl?: string;
  socialImageAssetId?: string;
  excludePageFromSearch?: boolean;
  documentType?: "html" | "xml" | "text";
  content?: string;
  auth?: { method: "basic"; login: string; password: string };
  custom?: Array<{ property: string; content: string }>;
};

type PageFieldsInput = {
  name?: string;
  path?: string;
  title?: string;
  isDraft?: boolean;
  parentFolderId?: string;
  meta?: PageMetaInput;
};

export const listPages = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-pages");

export const getPage = projectQueryInput<
  AuthProjectParams & {
    pageId: string;
  }
>("get-page");

export const getPageByPath = projectQueryInput<
  AuthProjectParams & {
    path: string;
  }
>("get-page-by-path");

export const createPage = projectMutationInput<
  AuthProjectParams & {
    name: string;
    path: string;
    title?: string;
    parentFolderId?: string;
    meta?: PageMetaInput;
  }
>("create-page");

export const updatePage = projectMutationInput<
  AuthProjectParams & {
    pageId: string;
    values: PageFieldsInput;
  }
>("update-page");

export const updatePageSettings = runtimeProjectMutation(
  "update-page-settings"
);

export const updatePageMarketplace = runtimeProjectMutation(
  "update-page-marketplace"
);

export const savePagePathInHistory = runtimeProjectMutation(
  "save-page-path-history"
);

export const setHomePage = runtimeProjectMutation("set-home-page");

export const updateMarketplaceProduct = runtimeProjectMutation(
  "update-marketplace-product"
);

export const getMarketplaceProduct = projectQueryInput<AuthProjectParams>(
  "get-marketplace-product"
);

export const submitMarketplaceProduct = projectMutationInput<
  AuthProjectParams & { acknowledgePublicSubmission: true },
  { marketplaceApprovalStatus: "PENDING" }
>("submit-marketplace-product");

export const setRedirects = runtimeProjectMutation("set-redirects");

export const copyPage = runtimeProjectMutation("copy-page");

export const createPageTemplate = runtimeProjectMutation(
  "create-page-template"
);

export const updatePageTemplate = runtimeProjectMutation(
  "update-page-template"
);

export const deletePageTemplate = runtimeProjectMutation(
  "delete-page-template"
);

export const duplicatePageTemplate = runtimeProjectMutation(
  "duplicate-page-template"
);

export const reorderPageTemplate = runtimeProjectMutation(
  "reorder-page-template"
);

export const duplicateFolder = runtimeProjectMutation("duplicate-folder");

export const insertPageTransferItem = runtimeProjectMutation(
  "insert-page-transfer-item"
);

export const movePageTreeItem = runtimeProjectMutation("move-page-tree-item");

export const reparentPageTreeOrphans = runtimeProjectMutation(
  "reparent-page-tree-orphans"
);

export const reparentInstance = runtimeProjectMutation("reparent-instance");

export const fillGrid = runtimeProjectMutation("fill-grid");

export const wrapInstance = runtimeProjectMutation("wrap-instance");

export const convertInstance = runtimeProjectMutation("convert-instance");

export const unwrapInstance = runtimeProjectMutation("unwrap-instance");

export const duplicateInstance = runtimeProjectMutation("duplicate-instance");

export const deleteInstanceBySelector = runtimeProjectMutation(
  "delete-instance-by-selector"
);

export const setTextContent = runtimeProjectMutation("set-text-content");

export const updateTextTree = runtimeProjectMutation("update-text-tree");

export const setInstanceTag = runtimeProjectMutation("set-instance-tag");

export const setInstanceLabel = runtimeProjectMutation("set-instance-label");

export const setInstanceName = runtimeProjectMutation("set-instance-name");

export const updateSelectedStyleDeclarations = runtimeProjectMutation(
  "update-selected-styles"
);

export const deleteSelectedStyleDeclarations = runtimeProjectMutation(
  "delete-selected-styles"
);

export const createAttachedDesignTokens = runtimeProjectMutation(
  "create-attached-design-token"
);

export const renameStyleSource = runtimeProjectMutation("rename-style-source");

export const deleteStyleSources = runtimeProjectMutation("delete-style-source");

export const setStyleSourceLock = runtimeProjectMutation(
  "set-style-source-lock"
);

export const reorderStyleSources = runtimeProjectMutation(
  "reorder-style-sources"
);

export const clearStyleSourceStyles = runtimeProjectMutation(
  "clear-style-source-styles"
);

export const duplicateStyleSource = runtimeProjectMutation(
  "duplicate-style-source"
);

export const convertLocalStyleSourceToToken = runtimeProjectMutation(
  "convert-local-style-source-to-token"
);

export const renameCssVariable = runtimeProjectMutation("rename-css-variable");

export const renameGlobalKeyframes = runtimeProjectMutation("rename-keyframes");

export const deleteUnusedVariables = runtimeProjectMutation(
  "delete-unused-variables"
);

export const upsertResource = runtimeProjectMutation("upsert-resource");

export const upsertResourceProp = runtimeProjectMutation(
  "upsert-resource-prop"
);

export const integrateRuntimeUi = runtimeProjectMutation(
  "integrate-runtime-ui"
);

export const updateAsset = runtimeProjectMutation("update-asset");

export const addAsset = runtimeProjectMutation("add-asset");

export const inspectContentBlockSource =
  projectQueryInput<RuntimeOperationParams>("inspect-content-block-source");

export const connectContentBlockSource = runtimeProjectMutation(
  "connect-content-block-source"
);

export const switchContentBlockSource = runtimeProjectMutation(
  "switch-content-block-source"
);

export const disconnectContentBlockSource = runtimeProjectMutation(
  "disconnect-content-block-source"
);

export const editContentBlockSource = runtimeProjectMutation(
  "edit-content-block-source"
);

export const updateContentBlockFrontmatter = runtimeProjectMutation(
  "update-content-block-frontmatter"
);

export const reloadContentBlockSource =
  projectQueryInput<RuntimeOperationParams>("reload-content-block-source");

export const migrateContentBlockTemplateReferences = runtimeProjectMutation(
  "migrate-content-block-template-references"
);

export const insertMdxText = runtimeProjectMutation("insert-mdx-text");

type ProjectSettingsInput = {
  meta?: {
    siteName?: string | null;
    contactEmail?: string | null;
    faviconAssetId?: string | null;
    code?: string | null;
    auth?: string | null;
    customHeaders?: CustomResponseHeader[] | null;
  };
  compiler?: {
    atomicStyles?: boolean | null;
  };
};

export const getProjectSettings = projectQueryInput<
  AuthProjectParams & Pick<PaginatedQueryInput, "verbose">
>("get-project-settings");

export const updateProjectSettings = projectMutationInput<
  AuthProjectParams & ProjectSettingsInput
>("update-project-settings");

export const listRedirects = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-redirects");

export const listResponseHeaders = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-response-headers");

export const setResponseHeader = projectMutationInput<
  AuthProjectParams & CustomResponseHeader
>("set-response-header");

export const deleteResponseHeader = projectMutationInput<
  AuthProjectParams & Pick<CustomResponseHeader, "route" | "name">
>("delete-response-header");

export const createRedirect = projectMutationInput<
  AuthProjectParams & {
    old: string;
    new: string;
    status?: "301" | "302";
  }
>("create-redirect");

export const updateRedirect = projectMutationInput<
  AuthProjectParams & {
    old: string;
    values: {
      old?: string;
      new?: string;
      status?: "301" | "302" | null;
    };
  }
>("update-redirect");

export const deleteRedirect = projectMutationInput<
  AuthProjectParams & {
    old: string;
  }
>("delete-redirect");

export const listBreakpoints = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-breakpoints");

type BreakpointInput = {
  id: string;
  label: string;
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
};

type BreakpointCreateInput = Omit<BreakpointInput, "id">;
type BreakpointUpdateInput = Partial<Omit<BreakpointInput, "id">>;
type NullableBreakpointUpdateInput = {
  [Key in keyof BreakpointUpdateInput]?: BreakpointUpdateInput[Key] | null;
};

export const createBreakpoint = projectMutationInput<
  AuthProjectParams & BreakpointCreateInput
>("create-breakpoint");

export const updateBreakpoint = projectMutationInput<
  AuthProjectParams & {
    breakpointId: string;
    values: NullableBreakpointUpdateInput;
  }
>("update-breakpoint");

export const deleteBreakpoint = projectMutationInput<
  AuthProjectParams & {
    breakpointId: string;
  }
>("delete-breakpoint");

export const deletePage = projectMutationInput<
  AuthProjectParams & {
    pageId: string;
  }
>("delete-page");

export const duplicatePage = projectMutationInput<
  AuthProjectParams & {
    pageId: string;
    parentFolderId?: string;
    name?: string;
    path?: string;
  }
>("duplicate-page");

export const listPageTemplates = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-page-templates");

export const createPageFromTemplate = projectMutationInput<
  AuthProjectParams & {
    templateId: string;
    parentFolderId?: string;
    name: string;
    path: string;
  }
>("create-page-from-template");

export const listFolders = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-folders");

export const createFolder = projectMutationInput<
  AuthProjectParams & {
    name: string;
    slug: string;
    parentFolderId?: string;
  }
>("create-folder");

export const updateFolder = projectMutationInput<
  AuthProjectParams & {
    folderId: string;
    values: {
      name?: string;
      slug?: string;
      parentFolderId?: string;
    };
  }
>("update-folder");

export const deleteFolder = projectMutationInput<
  AuthProjectParams & {
    folderId: string;
  }
>("delete-folder");

export const searchProject = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput & Record<string, unknown>
>("search-project");

export const audit = projectQueryInput<
  AuthProjectParams & Record<string, unknown>
>("audit");

export const reportIssue = projectMutationInput<
  AuthProjectParams & IssueReportInput,
  IssueReportResult
>("report-issue");

export const verifyBindings = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput & Record<string, unknown>
>("verify-bindings");

export const listFonts = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput & Record<string, unknown>
>("list-fonts");

export const replacePropText = projectMutationInput<
  AuthProjectParams & Record<string, unknown>
>("replace-prop-text");

export const replaceText = projectMutationInput<
  AuthProjectParams & Record<string, unknown>
>("replace-text");

export const replaceResourceText = projectMutationInput<
  AuthProjectParams & Record<string, unknown>
>("replace-resource-text");

export const setImageDescriptions = projectMutationInput<
  AuthProjectParams & Record<string, unknown>
>("set-image-descriptions");

export const listInstances = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      pageId?: string;
      pagePath?: string;
      rootInstanceId?: string;
      maxDepth?: number;
      topLevelOnly?: boolean;
      component?: string;
      tag?: string;
      labelContains?: string;
    }
>("list-instances");

export const inspectInstance = projectQueryInput<
  AuthProjectParams & {
    instanceId: string;
    include?: string[];
    childDepth?: number;
  }
>("inspect-instance");

export const insertComponent = projectMutationInput<
  AuthProjectParams & {
    parentInstanceId: string;
    component: string;
    mode?: "append" | "prepend" | "replace";
    insertIndex?: number;
    rootStyleConflictResolution?: "ours" | "theirs" | "keepBoth";
  }
>("insert-component");

export const insertCollection = runtimeProjectMutation("insert-collection");

export const attachSharedSlot = runtimeProjectMutation("attach-slot");

export const extractSharedSlot = runtimeProjectMutation("extract-slot");

export const insertFragment = projectMutationInput<
  AuthProjectParams & {
    parentInstanceId: string;
    fragment: WebstudioFragmentPayload;
    mode?: "append" | "prepend" | "replace";
    insertIndex?: number;
  }
>("insert-fragment");

export const insertHtml = runtimeProjectMutation("insert-html");

export const moveInstance = projectMutationInput<
  AuthProjectParams & {
    moves: Array<{
      instanceId: string;
      parentInstanceId: string;
      insertIndex?: number;
    }>;
  }
>("move-instance");

export const cloneInstance = projectMutationInput<
  AuthProjectParams & {
    sourceInstanceId: string;
    targetParentInstanceId?: string;
    insertIndex?: number;
  }
>("clone-instance");

export const deleteInstance = projectMutationInput<
  AuthProjectParams & {
    instanceIds: string[];
  }
>("delete-instance");

type PropValueInput = {
  instanceId: string;
  name: string;
  required?: boolean;
} & (
  | {
      type: "expression";
      value: string;
      mode?: ExpressionBindingMode;
    }
  | {
      type:
        | "number"
        | "string"
        | "boolean"
        | "json"
        | "asset"
        | "page"
        | "string[]"
        | "parameter"
        | "resource"
        | "action"
        | "animationAction";
      value: unknown;
    }
);

type PropBindingInput = {
  instanceId: string;
  name: string;
  binding:
    | {
        type: "expression";
        value: string;
        mode?: ExpressionBindingMode;
      }
    | { type: "parameter"; value: string }
    | { type: "resource"; value: string }
    | {
        type: "action";
        value: Array<{ type: "execute"; args: string[]; code: string }>;
      };
};

export const updateProps = projectMutationInput<
  AuthProjectParams & {
    updates: PropValueInput[];
  }
>("update-props");

export const deleteProps = projectMutationInput<
  AuthProjectParams & {
    deletions: Array<{ instanceId: string; name: string }>;
  }
>("delete-props");

export const bindProps = projectMutationInput<
  AuthProjectParams & {
    bindings: PropBindingInput[];
  }
>("bind-props");

export const listTexts = projectQueryInput<
  AuthProjectParams & {
    pageId?: string;
    pagePath?: string;
    instanceId?: string;
    mode?: "text" | "expression" | "all";
    contains?: string;
  } & PaginatedQueryInput
>("list-texts");

export const updateText = projectMutationInput<
  AuthProjectParams & {
    instanceId: string;
    childIndex: number;
    text: string;
  } & (
      | {
          mode: "expression";
          expressionBindingMode?: ExpressionBindingMode;
        }
      | { mode?: "text"; expressionBindingMode?: never }
    )
>("update-text");

export const getStyleDeclarations = projectQueryInput<
  AuthProjectParams & {
    instanceIds?: string[];
    pageId?: string;
    pagePath?: string;
    breakpoint?: string;
    state?: string;
    property?: string;
    propertyFilter?: string;
    includeTokens?: boolean;
  }
>("get-styles");

type StyleDeclarationUpdateInput = {
  instanceId: string;
  property: string;
  value: unknown;
  breakpoint?: string;
  state?: string;
  createLocalIfMissing?: boolean;
};

type StyleDeclarationDeleteInput = {
  instanceId: string;
  property: string;
  breakpoint?: string;
  state?: string;
};

export const updateStyleDeclarations = projectMutationInput<
  AuthProjectParams & {
    updates: StyleDeclarationUpdateInput[];
  }
>("update-styles");

export const deleteStyleDeclarations = projectMutationInput<
  AuthProjectParams & {
    deletions: StyleDeclarationDeleteInput[];
  }
>("delete-styles");

export const replaceStyleValues = projectMutationInput<
  AuthProjectParams & {
    property: string;
    fromValue: unknown;
    toValue: unknown;
    pageId?: string;
    pagePath?: string;
  }
>("replace-styles");

export const listDesignTokens = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      filter?: string;
      withUsage?: boolean;
      sort?: "name" | "usage";
    }
>("list-design-tokens");

export const listTagStyles = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput & { tag?: string }
>("list-tag-styles");

const queryCopyDesignToken = projectQueryInput<
  AuthProjectParams & { tokenId: string; sourceOrigin?: string },
  { data: string }
>("copy-design-token");

export const copyDesignToken = (
  params: AuthProjectParams & { tokenId: string; sourceOrigin?: string }
) =>
  queryCopyDesignToken({
    ...params,
    sourceOrigin:
      params.sourceOrigin ?? parseBuilderUrl(params.origin).sourceOrigin,
  });

const queryCopyStyleSource = projectQueryInput<
  AuthProjectParams & {
    styleSourceId: string;
    sourceType: "token" | "tag" | "local";
    sourceOrigin?: string;
  },
  { data: string }
>("copy-design-token");

export const copyStyleSource = (
  params: AuthProjectParams & {
    styleSourceId: string;
    sourceType: "token" | "tag" | "local";
    sourceOrigin?: string;
  }
) =>
  queryCopyStyleSource({
    ...params,
    sourceOrigin:
      params.sourceOrigin ?? parseBuilderUrl(params.origin).sourceOrigin,
  });

export const pasteDesignToken = projectMutationInput<
  AuthProjectParams & { data: string; instanceId?: string },
  { tokenId: string }
>("paste-design-token");

const queryPasteStyleSource = projectMutationInput<
  AuthProjectParams & { data: string; instanceId?: string },
  { styleSourceId: string } | { tokenId: string }
>("paste-design-token");

export const pasteStyleSource = async (
  params: AuthProjectParams & { data: string; instanceId?: string }
) => {
  const result = await queryPasteStyleSource(params);
  return {
    styleSourceId:
      "styleSourceId" in result ? result.styleSourceId : result.tokenId,
  };
};

type DesignTokenStyleInput = {
  property: string;
  value: unknown;
  breakpoint?: string;
  state?: string;
};

export const createDesignTokens = projectMutationInput<
  AuthProjectParams & {
    tokens: Array<{
      name: string;
      styles?: Record<string, unknown>;
      declarations?: DesignTokenStyleInput[];
    }>;
  }
>("create-design-token");

export const importDesignTokens = runtimeProjectMutation(
  "import-design-tokens"
);

export const updateDesignTokenStyles = projectMutationInput<
  AuthProjectParams & {
    designTokenId: string;
    updates: DesignTokenStyleInput[];
  }
>("update-design-token-styles");

export const deleteDesignTokenStyles = projectMutationInput<
  AuthProjectParams & {
    designTokenId: string;
    deletions: Array<Omit<StyleDeclarationDeleteInput, "instanceId">>;
  }
>("delete-design-token-styles");

export const attachDesignToken = projectMutationInput<
  AuthProjectParams & {
    designTokenId: string;
    instanceIds: string[];
    position?: "before-local" | "after-local";
  }
>("attach-design-token");

export const detachDesignToken = projectMutationInput<
  AuthProjectParams & {
    designTokenId: string;
    instanceIds: string[];
  }
>("detach-design-token");

export const extractDesignToken = projectMutationInput<
  AuthProjectParams & {
    instanceIds: string[];
    name: string;
    removeLocalProps?: string[];
  }
>("extract-design-token");

export const createStyleManagerGroup = projectMutationInput<
  AuthProjectParams & {
    name: string;
    tokenIds?: string[];
  },
  {
    version: number;
    groupId: string;
  }
>("create-style-manager-group");

export const updateStyleManagerGroup = projectMutationInput<
  AuthProjectParams & {
    groupId: string;
    name?: string;
    tokenIds?: string[];
  },
  {
    version: number;
    groupId: string;
  }
>("update-style-manager-group");

export const deleteStyleManagerGroup = projectConfirmedMutationInput<
  AuthProjectParams & {
    groupId: string;
  },
  {
    version: number;
    groupId: string;
  }
>("delete-style-manager-group");

export const createStyleManagerTheme = projectMutationInput<
  AuthProjectParams & {
    name: string;
    tokenIds?: string[];
  },
  {
    version: number;
    themeId: string;
    name: string;
  }
>("create-style-manager-theme");

export const updateStyleManagerTheme = projectMutationInput<
  AuthProjectParams & {
    themeId: string;
    name?: string;
    tokenIds?: string[];
  },
  {
    version: number;
    themeId: string;
    name: string;
  }
>("update-style-manager-theme");

export const deleteStyleManagerTheme = projectConfirmedMutationInput<
  AuthProjectParams & {
    themeId: string;
    deleteTokens?: boolean;
  },
  {
    version: number;
    themeId: string;
    deletedTokenIds: string[];
    sharedTokenIds: string[];
  }
>("delete-style-manager-theme");

export const setStyleManagerActiveTheme = projectMutationInput<
  AuthProjectParams & {
    themeId: string | null;
    instanceId?: string;
  },
  {
    version: number;
    target: "document" | "instance";
    instanceId?: string;
    themeId: string | null;
    themeName: string | null;
  }
>("set-style-manager-active-theme");

export const listCssVariables = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      filter?: string;
      withUsage?: boolean;
    }
>("list-css-variables");

export const defineCssVariables = projectMutationInput<
  AuthProjectParams & {
    vars: Record<string, string | Record<string, unknown>>;
    overwrite?: boolean;
  }
>("define-css-variable");

export const deleteCssVariables = projectConfirmedMutationInput<
  AuthProjectParams & {
    names: string[];
    force?: boolean;
  }
>("delete-css-variable");

export const listGlobalKeyframes = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      name?: string;
      breakpoint?: string;
      includeHidden?: boolean;
      withUsage?: boolean;
    }
>("list-keyframes");

export const deleteGlobalKeyframes = projectConfirmedMutationInput<
  AuthProjectParams & {
    names: string[];
    breakpoint?: string;
    force?: boolean;
  }
>("delete-keyframes");

export const rewriteCssVariableRefs = projectMutationInput<
  AuthProjectParams & {
    map: Record<string, string>;
    scopeRegex?: string;
  }
>("rewrite-css-variable-refs");

type VariableValueInput =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "json"; value: unknown };

export const listVariables = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      scopeInstanceId?: string;
    }
>("list-variables");

export const createVariable = projectMutationInput<
  AuthProjectParams & {
    scopeInstanceId: string;
    name: string;
    value: VariableValueInput;
  }
>("create-variable");

export const updateVariable = projectMutationInput<
  AuthProjectParams & {
    dataSourceId: string;
    values: {
      scopeInstanceId?: string;
      name?: string;
      value?: VariableValueInput;
    };
  }
>("update-variable");

export const deleteVariable = projectMutationInput<
  AuthProjectParams & {
    dataSourceId: string;
  }
>("delete-variable");

type ResourceFieldsInput = {
  name: string;
  control?: "system" | "graphql";
  method: "get" | "post" | "put" | "delete";
  url: string;
  searchParams?: Array<{ name: string; value: string }>;
  headers: Array<{ name: string; value: string }>;
  body?: string;
};

export const listResources = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      scopeInstanceId?: string;
    }
>("list-resources");

export const listAssetsResources = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      scopeInstanceId?: string;
    }
>("list-assets-resources");

export const getAssetsResource = projectQueryInput<
  AuthProjectParams & { resourceId: string }
>("get-assets-resource");

export const createAssetsResource = projectMutationInput<
  AuthProjectParams & {
    name: string;
    query?: AssetQueryResourceConfigurationInput;
    scopeInstanceId: string;
    dataSourceName?: string;
  }
>("create-assets-resource");

export const updateAssetsResource = projectMutationInput<
  AuthProjectParams & {
    resourceId: string;
    values: {
      name?: string;
      query?: AssetQueryResourceConfigurationInput | null;
    };
    scopeInstanceId?: string;
    dataSourceName?: string;
  }
>("update-assets-resource");

export const validateAssetQuery = projectQueryInput<
  AuthProjectParams & { query: AssetQueryRequestInput["query"] }
>("validate-asset-query");

export const previewAssetQuery = projectQueryInput<
  AuthProjectParams & AssetQueryRequestInput
>("preview-asset-query");

export const getAssetFieldCatalog = projectQueryInput<AuthProjectParams>(
  "get-asset-field-catalog"
);

export const createResource = projectMutationInput<
  AuthProjectParams & {
    resource: ResourceFieldsInput;
    scopeInstanceId?: string;
    dataSourceName?: string;
  }
>("create-resource");

export const updateResource = projectMutationInput<
  AuthProjectParams & {
    resourceId: string;
    values: Partial<ResourceFieldsInput>;
    dataSourceName?: string;
    scopeInstanceId?: string;
  }
>("update-resource");

export const deleteResource = projectMutationInput<
  AuthProjectParams & {
    resourceId: string;
    force?: boolean;
  }
>("delete-resource");

export const listPublishes = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-publishes");

export const validatePublish = projectQueryInput<
  AuthProjectParams & {
    target: "staging" | "production";
    domains?: string[];
  }
>("validate-publish");

export const publish = projectMutationInput<
  AuthProjectParams &
    (
      | {
          target: "staging" | "production";
          domains?: string[];
          message?: string;
          idempotencyKey?: string;
        }
      | {
          target: "static";
          templates?: Templates[];
          idempotencyKey?: string;
        }
    )
>("publish");

export const getPublishJob = projectQueryInput<
  AuthProjectParams & { jobId: string; logHandle?: string }
>("get-publish-job");

export const getPublishLog = projectQueryInput<
  AuthProjectParams & {
    buildId: string;
    logHandle: string;
    cursor?: number;
  }
>("get-publish-log");

export const unpublish = projectConfirmedMutationInput<
  AuthProjectParams & {
    target: "staging" | "production";
    domains?: string[];
    message?: string;
    idempotencyKey?: string;
  }
>("unpublish");

export const listDomains = projectQueryInput<
  AuthProjectParams & PaginatedQueryInput
>("list-domains");

export const createDomain = projectMutationInput<
  AuthProjectParams & { domain: string }
>("create-domain");

export const updateDomain = projectMutationInput<
  AuthProjectParams & {
    domainId: string;
    updates: { domain?: string };
  }
>("update-domain");

export const deleteDomain = projectConfirmedMutationInput<
  AuthProjectParams & { domainId: string }
>("delete-domain");

export const verifyDomain = projectMutationInput<
  AuthProjectParams & { domainId: string }
>("verify-domain");

export const listAssetFolders =
  projectQueryInput<AuthProjectParams>("list-asset-folders");

export const createAssetFolder = projectMutationInput<
  AuthProjectParams & {
    name: string;
    parentId?: string;
  }
>("create-asset-folder");

export const updateAssetFolder = projectMutationInput<
  AuthProjectParams & {
    folderId: string;
    values: {
      name?: string;
      parentId?: string | null;
    };
  }
>("update-asset-folder");

export const deleteAssetFolder = projectMutationInput<
  AuthProjectParams & { folderId: string }
>("delete-asset-folder");

export const duplicateAssetFolder = projectMutationInput<
  AuthProjectParams & {
    folderId: string;
    parentId?: string | null;
  }
>("duplicate-asset-folder");

export const listAssets = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      type?: "image" | "font";
      sort?: "name" | "size" | "createdAt" | "usage";
      withUsage?: boolean;
    }
>("list-assets");

export const getAsset = projectQueryInput<
  AuthProjectParams & { assetId: string }
>("get-asset");

export const findAssetUsage = projectQueryInput<
  AuthProjectParams &
    PaginatedQueryInput & {
      assetId: string;
    }
>("find-asset-usage");

export const replaceAsset = projectConfirmedMutationInput<
  AuthProjectParams & {
    fromAssetId: string;
    toAssetId: string;
  }
>("replace-asset");

export const deleteAssets = projectConfirmedMutationInput<
  AuthProjectParams & {
    assetIdsOrPrefixes: string[];
    force?: boolean;
  }
>("delete-asset");

export const duplicateAsset = projectMutationInput<
  AuthProjectParams & {
    assetId: string;
    folderId?: string | null;
  }
>("duplicate-asset");

const getUploadIdFromUrl = (uploadUrl: string | null) => {
  if (uploadUrl === null) {
    throw new Error("Project bundle upload did not return an upload URL.");
  }

  const { pathname } = new URL(uploadUrl);
  const uploadId = pathname.split("/").filter(Boolean).at(-1);
  if (uploadId === undefined) {
    throw new Error("Project bundle upload did not return an upload id.");
  }

  return decodeURIComponent(uploadId);
};

const uploadProjectBundleData = async (
  params: AuthProjectParams & {
    data: PublishedProjectBundle;
  }
) => {
  const { sourceOrigin } = parseBuilderUrl(params.origin);
  const endpoint = new URL(stagedUploadPath, sourceOrigin);
  // The asset index is derived from destination assets and must not transport
  // stale metadata across project imports.
  const { assetIndex: _assetIndex, ...portableData } = params.data;
  const data = JSON.stringify(portableData);
  if (new TextEncoder().encode(data).byteLength > maxProjectBundleSize) {
    throw new Error(
      `Project bundle is too large to import. Maximum size is ${formatMebibytes(
        maxProjectBundleSize
      )}.`
    );
  }
  const file =
    typeof Buffer === "undefined"
      ? new Blob([data], { type: "application/json" })
      : Buffer.from(data);

  return await new Promise<string>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: endpoint.href,
      chunkSize: stagedUploadChunkSize,
      retryDelays: [0, 1000],
      removeFingerprintOnSuccess: true,
      storeFingerprintForResuming: false,
      headers: createHeadersObject({
        ...params.headers,
        "x-auth-token": params.authToken,
        [stagedUploadProjectIdHeader]: params.projectId,
      }),
      metadata: {
        projectId: params.projectId,
      },
      onError: reject,
      onSuccess: () => resolve(getUploadIdFromUrl(upload.url)),
    });
    upload.start();
  });
};

export const importProjectBundle = async (
  params: AuthProjectParams & {
    data: PublishedProjectBundle;
    ignoreVersionCheck?: boolean;
  }
): Promise<ImportProjectBundleResult> => {
  const uploadId = await uploadProjectBundleData(params);
  const result = await createAuthTrpcClient(params).mutation(
    "build.importProjectBundle",
    {
      projectId: params.projectId,
      uploadId,
      ignoreVersionCheck: params.ignoreVersionCheck,
    }
  );
  return importProjectBundleResult.parse(result);
};

export const importProjectBundleWithAssets = async (
  params: AuthProjectParams & {
    data: PublishedProjectBundle;
    ignoreVersionCheck?: boolean;
    maxMissingAssetImportRetries?: number;
    onImportAttempt?: () => void;
    onMissingAssets?: (assets: Asset[]) => void;
    onUploadAssets?: (assets: Asset[]) => void;
  } & (
      | {
          skipAssets: true;
          readAssetData?: undefined;
        }
      | {
          skipAssets?: false;
          readAssetData: (asset: Asset) => Promise<BinaryAssetData>;
        }
    )
): Promise<ImportProjectBundleResult> => {
  const capabilities = await checkProjectBuildPermission(params);

  let dataToImport =
    params.skipAssets === true ? { ...params.data, assets: [] } : params.data;

  const maxRetries = params.maxMissingAssetImportRetries ?? 5;
  let uploadAttempts = 0;
  const uploadImportAssets = async (
    assetsToUpload: Asset[],
    readAssetData: (asset: Asset) => Promise<BinaryAssetData>
  ) => {
    if (uploadAttempts === 0) {
      params.onUploadAssets?.(assetsToUpload);
    } else {
      params.onMissingAssets?.(assetsToUpload);
    }
    const originalAssetsById = new Map(
      assetsToUpload.map((asset) => [asset.id, asset])
    );
    const uploadedAssets = await uploadAssets({
      ...params,
      // Source folders do not exist in the destination yet. The final
      // bundle import creates them and restores the original assignments.
      assets: assetsToUpload.map((asset) => ({
        ...asset,
        folderId: undefined,
      })),
      readAssetData: (asset) =>
        readAssetData(originalAssetsById.get(asset.id)!),
    });
    if (uploadedAssets.length !== assetsToUpload.length) {
      throw new Error(
        `Expected ${assetsToUpload.length} uploaded assets, received ${uploadedAssets.length}.`
      );
    }
    const uploadedNamesById = new Map(
      assetsToUpload.map((asset, index) => [
        asset.id,
        uploadedAssets[index].name,
      ])
    );
    dataToImport = {
      ...dataToImport,
      assets: dataToImport.assets.map((asset) => {
        const name = uploadedNamesById.get(asset.id);
        return name === undefined ? asset : { ...asset, name };
      }),
    };
    uploadAttempts += 1;
  };

  // Older servers return no capabilities. Upload first rather than inferring
  // missing files from their unstructured import error messages.
  if (
    capabilities.supportsStructuredImportErrors === false &&
    params.skipAssets !== true &&
    dataToImport.assets.length > 0
  ) {
    await uploadImportAssets(params.data.assets, params.readAssetData);
  }

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    params.onImportAttempt?.();
    try {
      return await importProjectBundle({
        ...params,
        data: dataToImport,
        ignoreVersionCheck: params.ignoreVersionCheck,
      });
    } catch (error) {
      const missingAssetNames =
        params.skipAssets === true
          ? undefined
          : getMissingImportedAssetFiles(error);
      const assetNames = missingAssetNames ?? [];
      if (assetNames.length === 0 || attempt === maxRetries) {
        throw error;
      }

      const missingImportAssets = dataToImport.assets.filter((asset) =>
        assetNames.includes(asset.name)
      );
      if (missingImportAssets.length !== assetNames.length) {
        throw error;
      }

      const missingAssetIds = new Set(
        missingImportAssets.map((asset) => asset.id)
      );
      const missingAssets = params.data.assets.filter((asset) =>
        missingAssetIds.has(asset.id)
      );
      if (missingAssets.length !== missingImportAssets.length) {
        throw error;
      }

      const readAssetData =
        params.skipAssets === true ? undefined : params.readAssetData;
      if (readAssetData === undefined) {
        throw error;
      }

      await uploadImportAssets(missingAssets, readAssetData);
    }
  }

  throw new Error("Project import failed.");
};

type PageCopyConnection = Omit<AuthProjectParams, "authToken"> & {
  authToken?: string;
  request?: typeof fetch;
  requestOrigin?: string;
};

const recognizedPageCopyErrorMessages: Record<string, string> = {
  UNAUTHORIZED: "Authentication is required for this page copy request.",
  FORBIDDEN: "You do not have permission for this page copy request.",
  NOT_FOUND: "The requested page copy resource was not found.",
  CONFLICT: "The page copy request conflicted with existing project state.",
  PAYLOAD_TOO_LARGE: "The page copy request exceeded the allowed size limit.",
  PRECONDITION_FAILED: "A page copy precondition failed.",
  TOO_MANY_REQUESTS: "Too many page copy requests; retry later.",
  BAD_REQUEST: "The page copy request is invalid.",
  TIMEOUT: "The page copy request timed out.",
  CLIENT_CLOSED_REQUEST:
    "The page copy request was canceled before completion.",
  API_CONTRACT_MISMATCH: "The server API contract does not match this client.",
};

const statusToPageCopyCode: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  408: "TIMEOUT",
  409: "CONFLICT",
  412: "PRECONDITION_FAILED",
  413: "PAYLOAD_TOO_LARGE",
  429: "TOO_MANY_REQUESTS",
  499: "CLIENT_CLOSED_REQUEST",
};

export const toPageCopyTrpcError = (error: unknown) => {
  const data =
    typeof error === "object" && error !== null
      ? (error as { data?: unknown }).data
      : undefined;
  const status = getErrorStatus(error);
  const webstudioCode =
    typeof data === "object" && data !== null
      ? (data as { webstudioCode?: unknown }).webstudioCode
      : undefined;
  if (
    typeof webstudioCode === "string" &&
    /^PAGE_COPY_[A-Z_]+$/.test(webstudioCode)
  ) {
    return Object.assign(new Error(webstudioCode), {
      code: webstudioCode,
      status,
      cause: error,
    });
  }
  const trpcCode =
    typeof data === "object" && data !== null
      ? (data as { code?: unknown }).code
      : undefined;
  const recognizedCode =
    (typeof webstudioCode === "string" &&
    webstudioCode in recognizedPageCopyErrorMessages
      ? webstudioCode
      : undefined) ??
    (typeof trpcCode === "string" && trpcCode in recognizedPageCopyErrorMessages
      ? trpcCode
      : undefined) ??
    (status !== undefined ? statusToPageCopyCode[status] : undefined);
  if (recognizedCode !== undefined) {
    return Object.assign(
      new Error(recognizedPageCopyErrorMessages[recognizedCode]),
      {
        code: recognizedCode,
        status,
        cause: error,
      }
    );
  }
  if (status !== undefined) {
    return Object.assign(new Error("PAGE_COPY_REQUEST_FAILED"), {
      code: "PAGE_COPY_REQUEST_FAILED",
      status,
      cause: error,
    });
  }
  return Object.assign(new Error("PAGE_COPY_REQUEST_UNKNOWN"), {
    code: "PAGE_COPY_REQUEST_UNKNOWN",
    cause: error,
  });
};

const callPageCopyTrpc = async <Result>(task: () => Promise<Result>) => {
  try {
    return await task();
  } catch (error) {
    throw toPageCopyTrpcError(error);
  }
};

const pageCopyRequest = async (
  origin: string,
  pathname: string,
  request: typeof fetch,
  init: RequestInit
) => {
  let response: Response;
  try {
    response = await request(new URL(pathname, origin), {
      ...init,
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw Object.assign(new Error("PAGE_COPY_REQUEST_UNKNOWN"), {
      code: "PAGE_COPY_REQUEST_UNKNOWN",
    });
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as
      | { code?: unknown }
      | undefined;
    const code =
      typeof body?.code === "string" && /^PAGE_COPY_[A-Z_]+$/.test(body.code)
        ? body.code
        : "PAGE_COPY_REQUEST_FAILED";
    throw Object.assign(new Error(code), { code, status: response.status });
  }
  return response;
};

export const issuePageCopySourceGrant = async (
  connection: PageCopyConnection,
  input: { pageId?: string } & (
    | {
        assetIds: string[];
        expectedRevision?: { buildId: string; version?: number };
      }
    | { renewGrant: string }
  )
): Promise<{
  grant: string;
  storageScope: string;
  buildId: string;
  version: number;
}> =>
  await callPageCopyTrpc(() =>
    createAuthTrpcClient(connection).mutation(
      "build.issuePageCopySourceGrant",
      {
        projectId: connection.projectId,
        ...input,
      }
    )
  );

export const readPageCopySourceManifest = async (
  origin: string,
  grant: string,
  request = fetch
): Promise<{
  source: {
    projectId: string;
    pageId?: string;
    buildId: string;
    version?: number;
  };
  storageScope: string;
  assets: Asset[];
  folders: AssetFolder[];
}> =>
  await (
    await pageCopyRequest(origin, "/rest/page-copy/content", request, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "manifest", grant }),
    })
  ).json();

export const readPageCopySourceAsset = async (
  origin: string,
  grant: string,
  asset: Asset,
  request = fetch
) =>
  await pageCopyRequest(origin, "/rest/page-copy/content", request, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "asset",
      grant,
      assetId: asset.id,
      expectedName: asset.name,
    }),
  });

type PageCopyCapability = {
  storageScope: string;
  contractVersion: string;
  buildId: string;
  version: number;
  pageExists?: boolean;
  targetExists?: boolean;
  supportsRelinkFilename?: boolean;
};

export type PageCopyDestinationCapability = PageCopyCapability & {
  supportsRelinkFilename: boolean;
};

const readPageCopyCapability = async (
  kind: "source" | "destination",
  connection: PageCopyConnection,
  pageId?: string,
  targetId?: string
): Promise<PageCopyCapability> => {
  const code =
    kind === "source"
      ? "PAGE_COPY_SOURCE_UNSUPPORTED"
      : "PAGE_COPY_DESTINATION_UNSUPPORTED";
  try {
    const result = (await callPageCopyTrpc(() =>
      createAuthTrpcClient(connection).query<Partial<PageCopyCapability>>(
        kind === "source"
          ? "build.getPageCopySource"
          : "build.getPageCopyDestination",
        {
          projectId: connection.projectId,
          ...(pageId === undefined ? {} : { pageId }),
          ...(targetId === undefined ? {} : { targetId }),
        }
      )
    )) as Partial<PageCopyCapability> | undefined;
    if (
      typeof result?.storageScope !== "string" ||
      typeof result?.contractVersion !== "string" ||
      typeof result?.buildId !== "string" ||
      !Number.isSafeInteger(result?.version)
    ) {
      throw Object.assign(new Error(code), { code });
    }
    return result as PageCopyCapability;
  } catch (error) {
    const status = getErrorStatus(error);
    const cause =
      typeof error === "object" && error !== null && "cause" in error
        ? (error as { cause?: unknown }).cause
        : error;
    const compatPayload = getApiCompatibilityPayload(
      typeof cause === "object" && cause !== null && "data" in cause
        ? (cause as { data?: unknown }).data
        : cause
    );
    const webstudioCode =
      typeof cause === "object" &&
      cause !== null &&
      "data" in cause &&
      typeof (cause as { data?: unknown }).data === "object" &&
      (cause as { data?: { webstudioCode?: unknown } }).data !== null
        ? (cause as { data?: { webstudioCode?: unknown } }).data?.webstudioCode
        : undefined;
    if (
      (status === 404 && webstudioCode !== "NOT_FOUND") ||
      status === 405 ||
      status === 501 ||
      compatPayload?.reason === "apiProcedureNotFound"
    ) {
      throw Object.assign(new Error(code), { code });
    }
    throw error;
  }
};

export const getPageCopySource = (connection: PageCopyConnection) =>
  readPageCopyCapability("source", connection);

export const getPageCopyDestination = async (
  connection: PageCopyConnection,
  pageId?: string,
  targetId?: string
): Promise<PageCopyDestinationCapability> => {
  const result = await readPageCopyCapability(
    "destination",
    connection,
    pageId,
    targetId
  );
  return {
    ...result,
    supportsRelinkFilename: result.supportsRelinkFilename === true,
  };
};

const pageCopyDestinationAssetMismatch = () =>
  Object.assign(new Error("PAGE_COPY_DESTINATION_ASSET_MISMATCH"), {
    code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH",
  });

export const relinkPageCopyAssets = async (
  connection: PageCopyConnection,
  input: {
    expectedVersion: number;
    assets: {
      sourceId: string;
      expectedName: string;
      targetId: string;
      folderId?: string;
      filename?: string;
    }[];
  } & ({ grant: string } | { sourceProjectId: string })
): Promise<{ created: Asset[]; reused: Asset[] }> => {
  const result = (await callPageCopyTrpc(() =>
    createAuthTrpcClient(connection).mutation<{
      created?: Asset[];
      reused?: Asset[];
    }>("build.relinkPageCopyAssets", {
      projectId: connection.projectId,
      ...input,
    })
  )) as { created?: Asset[]; reused?: Asset[] };
  if (!Array.isArray(result?.created) || !Array.isArray(result?.reused)) {
    throw pageCopyDestinationAssetMismatch();
  }
  const returned = new Map<string, Asset>();
  for (const asset of [...result.created, ...result.reused]) {
    if (typeof asset?.id !== "string" || returned.has(asset.id)) {
      throw pageCopyDestinationAssetMismatch();
    }
    returned.set(asset.id, asset);
  }
  if (returned.size !== input.assets.length) {
    throw pageCopyDestinationAssetMismatch();
  }
  for (const requested of input.assets) {
    const asset = returned.get(requested.targetId);
    if (
      asset === undefined ||
      asset.projectId !== connection.projectId ||
      asset.name !== requested.expectedName ||
      asset.folderId !== requested.folderId ||
      (requested.filename !== undefined &&
        asset.filename !== requested.filename)
    ) {
      throw pageCopyDestinationAssetMismatch();
    }
  }
  return { created: result.created, reused: result.reused };
};

export const commitPageCopyPatch = async (
  connection: PageCopyConnection,
  input: {
    transactionId: string;
    pageId: string;
    transfer: {
      item: unknown;
      targetFolderId: string;
      conflictResolution?: "ours" | "theirs" | "merge";
      rootStyleConflictResolution?: "ours" | "theirs";
    };
    guard: {
      buildId: string;
      baseVersion: number;
      assetCatalogRevision: string;
    };
  }
): Promise<{ version: number; pageId?: string }> =>
  await callPageCopyTrpc(() =>
    createAuthTrpcClient(connection).mutation("build.commitPageCopyPatch", {
      projectId: connection.projectId,
      ...input,
    })
  );

export const uploadPageCopyAsset = async ({
  connection,
  source,
  target,
  read,
  document,
  onReserved,
  onReserveStarted,
}: {
  connection: PageCopyConnection;
  source: Asset;
  target: Asset;
  read: (asset: Asset) => Promise<Response>;
  document?: string;
  onReserved: (reservation: { assetId: string; fileName: string }) => void;
  onReserveStarted?: () => void;
}) => {
  const data =
    document === undefined
      ? await (await read(source)).blob()
      : new Blob([document]);
  const request = connection.request ?? fetch;
  onReserveStarted?.();
  const reservation = (await callPageCopyTrpc(() =>
    createAuthTrpcClient(connection).mutation<{
      name: string;
      assetId: string;
      deduplicated: boolean;
    }>("build.reservePageCopyAsset", {
      projectId: connection.projectId,
      assetId: target.id,
      filename: formatAssetName(source),
      type: source.type,
      ...(target.folderId === undefined ? {} : { folderId: target.folderId }),
      ...(source.description == null
        ? {}
        : { description: source.description }),
    })
  )) as { name: string; assetId: string; deduplicated: boolean };
  if (reservation.assetId !== target.id || reservation.deduplicated) {
    throw Object.assign(new Error("PAGE_COPY_DESTINATION_ASSET_MISMATCH"), {
      code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH",
    });
  }
  onReserved({ assetId: reservation.assetId, fileName: reservation.name });
  const dimensions =
    source.type === "image" || source.type === "video"
      ? new URLSearchParams({
          width: String(source.meta.width),
          height: String(source.meta.height),
        })
      : undefined;
  const path =
    getAssetUploadApiUrl(reservation.name) +
    (dimensions === undefined ? "" : "?" + dimensions);
  const { uploadedAssets } = (await (
    await pageCopyRequest(
      connection.requestOrigin ??
        parseBuilderUrl(connection.origin).sourceOrigin,
      path,
      request,
      {
        method: "POST",
        body: data,
        headers: createAssetRestHeaders(
          connection,
          getAssetMime(source) ?? "application/octet-stream"
        ),
      }
    )
  ).json()) as { uploadedAssets: Asset[] };
  const [asset] = uploadedAssets;
  if (
    asset === undefined ||
    asset.id !== target.id ||
    asset.type !== source.type ||
    formatAssetName(asset) !== formatAssetName(source) ||
    asset.folderId !== target.folderId
  ) {
    throw Object.assign(new Error("PAGE_COPY_DESTINATION_ASSET_MISMATCH"), {
      code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH",
    });
  }
  return asset;
};
