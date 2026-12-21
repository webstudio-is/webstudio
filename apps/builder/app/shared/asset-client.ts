import * as path from "node:path";
import { maxSize } from "@webstudio-is/asset-uploader";
import {
  createFsAssetObjectStore,
  createS3AssetObjectStore,
} from "@webstudio-is/asset-uploader/server";
import env, { type ServerEnv } from "~/env/env.server";

export const fileUploadPath = "public/cgi/asset";

export const getMaxAssetUploadSize = () => maxSize.parse(env.MAX_UPLOAD_SIZE);

const s3EnvNames = [
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_BUCKET",
] as const;

export type S3StorageEnvironment = Pick<
  ServerEnv,
  (typeof s3EnvNames)[number] | "S3_ACL"
>;

type S3StorageConfig = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  acl: string | undefined;
};

export const resolveS3StorageConfig = (
  serverEnv: S3StorageEnvironment = env
) => {
  const missingEnvVars = s3EnvNames.filter((name) => {
    const value = serverEnv[name];
    return typeof value !== "string" || value.trim().length === 0;
  });
  const config: S3StorageConfig | undefined =
    missingEnvVars.length === 0
      ? {
          endpoint: serverEnv.S3_ENDPOINT!,
          region: serverEnv.S3_REGION!,
          accessKeyId: serverEnv.S3_ACCESS_KEY_ID!,
          secretAccessKey: serverEnv.S3_SECRET_ACCESS_KEY!,
          bucket: serverEnv.S3_BUCKET!,
          acl: serverEnv.S3_ACL,
        }
      : undefined;
  const hasAnyConfiguredValue = s3EnvNames.some((name) => {
    const value = serverEnv[name];
    return typeof value === "string" && value.trim().length > 0;
  });
  return { config, missingEnvVars, hasAnyConfiguredValue };
};

export const isS3Configured = () =>
  resolveS3StorageConfig().config !== undefined;

export const createAssetClient = () => {
  const maxUploadSize = getMaxAssetUploadSize();
  const { config } = resolveS3StorageConfig();
  if (config !== undefined) {
    return createS3AssetObjectStore({
      ...config,
      maxUploadSize,
    });
  } else {
    return createFsAssetObjectStore({
      maxUploadSize,
      fileDirectory: path.join(process.cwd(), fileUploadPath),
    });
  }
};
