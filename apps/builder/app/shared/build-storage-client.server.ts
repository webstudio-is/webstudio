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
import { resolveS3StorageConfig } from "~/shared/asset-client";

export const defaultLocalBuildSnapshotsDir = ".cache/build-snapshots";

export type BuildStorageBackendKind =
  | "disabled"
  | "misconfigured"
  | "s3"
  | "fs-local";

export class BuildStorageConfigurationError extends ObjectStoreUnavailableError {
  readonly missingEnvVars: readonly string[];

  constructor(message: string, missingEnvVars: readonly string[]) {
    super(message);
    this.name = "BuildStorageConfigurationError";
    this.missingEnvVars = missingEnvVars;
  }
}

const isLocalFilesystemAllowed = (serverEnv: ServerEnv) =>
  serverEnv.VERCEL === undefined &&
  serverEnv.VERCEL_ENV === undefined &&
  (serverEnv.DEPLOYMENT_ENVIRONMENT === undefined ||
    serverEnv.DEPLOYMENT_ENVIRONMENT === "development");

const createMisconfiguredJsonObjectStore = (
  missingEnvVars: readonly string[]
): BuildSnapshotObjectStore => {
  const createError = () =>
    new BuildStorageConfigurationError(
      `Build object storage is enabled outside local development without the existing S3_* settings. Missing: ${missingEnvVars.join(", ")}.`,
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
  missingEnvVars: string[];
} => {
  if (
    serverEnv.DEPLOYMENT_ENVIRONMENT === "production" ||
    serverEnv.VERCEL_ENV === "production"
  ) {
    return {
      active: false,
      writeEnabled: false,
      backend: "disabled",
      missingEnvVars: [],
    };
  }

  const { config: s3Config, missingEnvVars } =
    resolveS3StorageConfig(serverEnv);
  const featureEnabled = parseFeatureFlags(serverEnv.FEATURE_FLAGS).includes(
    "buildStorage"
  );
  const explicitEnabled = serverEnv.BUILD_STORAGE_ENABLED === "true";
  const explicitReadOnly = serverEnv.BUILD_STORAGE_ENABLED === "false";
  const writeEnabled =
    explicitEnabled ||
    (serverEnv.BUILD_STORAGE_ENABLED === undefined && featureEnabled);
  const active =
    writeEnabled ||
    (explicitReadOnly &&
      (s3Config !== undefined || isLocalFilesystemAllowed(serverEnv)));

  if (!active) {
    return {
      active: false,
      writeEnabled: false,
      backend: "disabled",
      missingEnvVars: [],
    };
  }

  if (s3Config !== undefined) {
    return {
      active: true,
      writeEnabled,
      backend: "s3",
      missingEnvVars: [],
    };
  }

  if (isLocalFilesystemAllowed(serverEnv)) {
    return {
      active: true,
      writeEnabled,
      backend: "fs-local",
      missingEnvVars: [],
    };
  }

  return {
    active: true,
    writeEnabled,
    backend: "misconfigured",
    missingEnvVars,
  };
};

export const isBuildStorageSyncEnabled = (serverEnv: ServerEnv = env) => {
  const status = getBuildStorageStatus(serverEnv);
  return status.active && status.writeEnabled;
};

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
      gcEnabled: false,
    };
  }

  if (status.backend === "s3") {
    const { config } = resolveS3StorageConfig(serverEnv);
    return {
      store: createS3JsonObjectStore(config!),
      writeEnabled: status.writeEnabled,
      gcEnabled: status.writeEnabled,
    };
  }

  return {
    store: createFsJsonObjectStore({
      directory: path.join(process.cwd(), defaultLocalBuildSnapshotsDir),
    }),
    writeEnabled: status.writeEnabled,
    gcEnabled: status.writeEnabled,
  };
};
