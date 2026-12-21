import * as path from "node:path";
import {
  ObjectStoreUnavailableError,
  createFsJsonObjectStore,
  createS3JsonObjectStore,
} from "@webstudio-is/asset-uploader/server";
import { parse as parseFeatureFlags } from "@webstudio-is/feature-flags";
import type {
  BuildSnapshotObjectStore,
  BuildStorageContext,
} from "@webstudio-is/trpc-interface/index.server";
import env, { type ServerEnv } from "~/env/env.server";

export const defaultLocalBuildSnapshotsDir = ".cache/build-snapshots";

export type BuildStorageBackendKind =
  | "disabled"
  | "misconfigured"
  | "s3-dedicated"
  | "fs-local";

export const REQUIRED_BUILD_S3_ENV_VARS = [
  "BUILD_S3_ENDPOINT",
  "BUILD_S3_REGION",
  "BUILD_S3_ACCESS_KEY_ID",
  "BUILD_S3_SECRET_ACCESS_KEY",
  "BUILD_S3_BUCKET",
] as const;

export class BuildStorageConfigurationError extends ObjectStoreUnavailableError {
  readonly missingEnvVars: readonly string[];

  constructor(message: string, missingEnvVars: readonly string[]) {
    super(message);
    this.name = "BuildStorageConfigurationError";
    this.missingEnvVars = missingEnvVars;
  }
}

const getMissingEnvVars = (
  serverEnv: ServerEnv,
  names: readonly (keyof ServerEnv)[]
): string[] =>
  names.filter((name) => {
    const value = serverEnv[name];
    return typeof value !== "string" || value.trim().length === 0;
  });

const hasDedicatedBuildS3 = (serverEnv: ServerEnv) =>
  getMissingEnvVars(serverEnv, REQUIRED_BUILD_S3_ENV_VARS).length === 0;

const isLocalFilesystemFallbackAllowed = (serverEnv: ServerEnv) =>
  serverEnv.VERCEL === undefined &&
  serverEnv.VERCEL_ENV === undefined &&
  (serverEnv.DEPLOYMENT_ENVIRONMENT === undefined ||
    serverEnv.DEPLOYMENT_ENVIRONMENT === "development");

const createMisconfiguredJsonObjectStore = (
  missingEnvVars: readonly string[]
): BuildSnapshotObjectStore => {
  const createError = () =>
    new BuildStorageConfigurationError(
      `Build object storage is enabled in a non-local environment without dedicated BUILD_S3_* credentials; refusing generic S3_* and ephemeral local filesystem fallbacks. Missing: ${missingEnvVars.join(", ")}.`,
      missingEnvVars
    );
  return {
    get: async () => {
      throw createError();
    },
    putIfAbsent: async () => {
      throw createError();
    },
    delete: async () => {
      throw createError();
    },
    list: async () => {
      throw createError();
    },
    deleteMany: async () => {
      throw createError();
    },
  };
};

export const getBuildStorageStatus = (
  serverEnv: ServerEnv = env
): {
  active: boolean;
  writeEnabled: boolean;
  backend: BuildStorageBackendKind;
  keyPrefix: string;
  missingEnvVars: string[];
} => {
  // Never enable Build object storage in production.
  if (
    serverEnv.DEPLOYMENT_ENVIRONMENT === "production" ||
    serverEnv.VERCEL_ENV === "production"
  ) {
    return {
      active: false,
      writeEnabled: false,
      backend: "disabled",
      keyPrefix: serverEnv.BUILD_S3_KEY_PREFIX,
      missingEnvVars: [],
    };
  }

  const flagEnabled = parseFeatureFlags(serverEnv.FEATURE_FLAGS).includes(
    "buildStorage"
  );
  const explicitEnabled = serverEnv.BUILD_STORAGE_ENABLED === "true";
  const explicitReadOnly = serverEnv.BUILD_STORAGE_ENABLED === "false";
  const writeEnabled = explicitReadOnly
    ? false
    : explicitEnabled || flagEnabled;
  const localFsAllowed = isLocalFilesystemFallbackAllowed(serverEnv);
  const active =
    writeEnabled ||
    (explicitReadOnly &&
      (hasDedicatedBuildS3(serverEnv) ||
        (localFsAllowed && serverEnv.BUILD_STORAGE_LOCAL_DIR !== undefined)));

  if (!active) {
    return {
      active: false,
      writeEnabled: false,
      backend: "disabled",
      keyPrefix: serverEnv.BUILD_S3_KEY_PREFIX,
      missingEnvVars: [],
    };
  }

  if (hasDedicatedBuildS3(serverEnv)) {
    return {
      active: true,
      writeEnabled,
      backend: "s3-dedicated",
      keyPrefix: serverEnv.BUILD_S3_KEY_PREFIX,
      missingEnvVars: [],
    };
  }

  if (!localFsAllowed) {
    return {
      active: true,
      writeEnabled,
      backend: "misconfigured",
      keyPrefix: serverEnv.BUILD_S3_KEY_PREFIX,
      missingEnvVars: getMissingEnvVars(serverEnv, REQUIRED_BUILD_S3_ENV_VARS),
    };
  }

  return {
    active: true,
    writeEnabled,
    backend: "fs-local",
    keyPrefix: serverEnv.BUILD_S3_KEY_PREFIX,
    missingEnvVars: [],
  };
};

export const isBuildStorageSyncEnabled = (serverEnv: ServerEnv = env) => {
  const status = getBuildStorageStatus(serverEnv);
  return status.active && status.writeEnabled;
};

/**
 * Build storage keyPrefix (`BUILD_S3_KEY_PREFIX`, default `"builds"`) is used
 * both to derive object keys from opaque `Build.snapshotId` pointers
 * (`{keyPrefix}/{projectId}/{snapshotId}.json`) and to scope project GC scans.
 * Keep it immutable per environment once any `Build.snapshotId` rows exist.
 */
export const createBuildStorageContext = (
  serverEnv: ServerEnv = env
): BuildStorageContext | undefined => {
  const status = getBuildStorageStatus(serverEnv);
  if (!status.active) {
    return undefined;
  }

  if (status.backend === "misconfigured") {
    return {
      store: createMisconfiguredJsonObjectStore(status.missingEnvVars),
      writeEnabled: status.writeEnabled,
      keyPrefix: status.keyPrefix,
      gcEnabled: false,
    };
  }

  if (status.backend === "s3-dedicated") {
    return {
      store: createS3JsonObjectStore({
        endpoint: serverEnv.BUILD_S3_ENDPOINT!,
        region: serverEnv.BUILD_S3_REGION!,
        accessKeyId: serverEnv.BUILD_S3_ACCESS_KEY_ID!,
        secretAccessKey: serverEnv.BUILD_S3_SECRET_ACCESS_KEY!,
        bucket: serverEnv.BUILD_S3_BUCKET!,
        acl: serverEnv.BUILD_S3_ACL,
      }),
      writeEnabled: status.writeEnabled,
      keyPrefix: status.keyPrefix,
      gcEnabled: status.writeEnabled,
    };
  }

  return {
    store: createFsJsonObjectStore({
      directory:
        serverEnv.BUILD_STORAGE_LOCAL_DIR ??
        path.join(process.cwd(), defaultLocalBuildSnapshotsDir),
    }),
    writeEnabled: status.writeEnabled,
    keyPrefix: status.keyPrefix,
    gcEnabled: status.writeEnabled,
  };
};
