import warnOnce from "warn-once";
import invariant from "tiny-invariant";
import {
  getFileNameParts,
  type Asset,
  type AssetType,
} from "@webstudio-is/sdk";
import { assetsUploadsApiUrl } from "@webstudio-is/sdk/runtime";
import type { AssetUploadResult } from "@webstudio-is/protocol/asset-resource-api";
import type { UploadTicket } from "@webstudio-is/asset-uploader";
import {
  Box,
  toast,
  css,
  theme,
  globalProgress,
} from "@webstudio-is/design-system";
import { sanitizeS3Key } from "@webstudio-is/asset-uploader";
import { getImageAttributes, wsImageLoader } from "@webstudio-is/image";
import { restAssetsUploadPath } from "~/shared/router-utils";
import { fetch } from "~/shared/fetch.client";
import {
  $authToken,
  $uploadingFilesDataStore,
  type UploadingFileData,
} from "~/shared/nano-states";
import { $assets } from "~/shared/sync/data-stores";
import { $project } from "~/shared/sync/data-stores";
import { onNextTransactionComplete } from "~/shared/sync/project-queue";
import { invalidateAssets } from "~/shared/resources";
import {
  executeRuntimeMutation,
  getWebstudioData,
} from "~/shared/instance-utils/data";
import { createTransactionFromBuilderPatchPayload } from "~/shared/sync/builder-patch";
import { formatAssetName } from "@webstudio-is/project-build/runtime";
import {
  getFileName,
  getFileUploadFingerprint,
  getMimeType,
  getSha256Hash,
  getSha256HashOfFile,
} from "./asset-utils";

type AssetActionResponse = AssetUploadResult | { errors: string };
type UploadAssetsOptions = {
  projectId?: string;
  folderId?: string;
  dimensions?: { width: number; height: number };
  deduplicate?: boolean;
  preserveFilename?: boolean;
};

const serverUrlUploadConcurrency = 4;

const createSemaphore = (limit: number) => {
  let active = 0;
  const waiters: (() => void)[] = [];
  const acquire = async () => {
    if (active < limit && waiters.length === 0) {
      active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  };
  const release = () => {
    const next = waiters.shift();
    if (next !== undefined) {
      // Hand the active slot directly to the next waiter so a caller entering
      // before the waiter's microtask resumes cannot exceed `limit`.
      next();
      return;
    }
    active -= 1;
  };
  return async <T,>(task: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
};

const runWithUrlUploadSlot = createSemaphore(serverUrlUploadConcurrency);

let fileUploadTail: Promise<void> = Promise.resolve();
// Browser file uploads stay serial across all callers because their bytes
// share the client's uplink and server content-hash deduplication expects each
// file reservation to complete before the next identical file reserves.
const enqueueSerialFileUpload = <T,>(task: () => Promise<T>): Promise<T> => {
  const run = fileUploadTail.then(task);
  fileUploadTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

const inFlightUploadsByKey = new Map<string, Promise<string | undefined>>();
const inFlightFilenamesByFolder = new Map<string, Set<string>>();

const reserveInFlightFilename = (
  projectId: string,
  folderId: string | undefined,
  filename: string
) => {
  const folderKey = `${projectId}:${folderId ?? "root"}`;
  let names = inFlightFilenamesByFolder.get(folderKey);
  if (names === undefined) {
    names = new Set();
    inFlightFilenamesByFolder.set(folderKey, names);
  }
  names.add(filename);
  return () => {
    names.delete(filename);
    if (names.size === 0) {
      inFlightFilenamesByFolder.delete(folderKey);
    }
  };
};

const forEachConcurrent = async <T,>(
  items: readonly T[],
  concurrency: number,
  callback: (item: T) => Promise<void>
) => {
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;
        await callback(items[index]!);
      }
    })
  );
};

const safeDeleteAssets = (assetIds: Asset["id"][], projectId: string) => {
  const currentProjectId = $project.get()?.id;

  if (currentProjectId !== projectId) {
    toast.error("Project has been changed, files will not be uploaded");
    // Can cause data corruption
    return;
  }

  executeRuntimeMutation({
    id: "assets.delete",
    input: { assetIdsOrPrefixes: assetIds, force: true },
  });

  onNextTransactionComplete(() => {
    invalidateAssets();
  });
};

const safeSetAsset = (asset: Asset, projectId: string): boolean => {
  const currentProjectId = $project.get()?.id;

  if (currentProjectId !== projectId) {
    toast.error("Project has been changed, files will not be uploaded");
    // Can cause data corrupiton
    return false;
  }

  // The upload API already validated and persisted this asset. Commit its
  // canonical server record directly so collection-only creation rules do not
  // reject a valid template repair while syncing it into Builder state.
  createTransactionFromBuilderPatchPayload({
    data: getWebstudioData(),
    payload: [
      {
        namespace: "assets",
        patches: [{ op: "add", path: [asset.id], value: asset }],
      },
    ],
  });

  onNextTransactionComplete(() => {
    invalidateAssets();
  });
  return true;
};

const getFilesData = async <T extends File | URL>(
  type: AssetType,
  filesOrUrls: T[],
  folderId?: string,
  createObjectURL = URL.createObjectURL,
  projectId?: string
): Promise<UploadingFileData[]> => {
  const filesData: UploadingFileData[] = [];
  for (const fileOrUrl of filesOrUrls) {
    if (fileOrUrl instanceof File) {
      const contentHash = await getSha256HashOfFile(fileOrUrl);
      const fingerprintId = await getFileUploadFingerprint(
        fileOrUrl,
        contentHash
      );
      filesData.push({
        source: "file" as const,
        assetId: "",
        projectId,
        fingerprintId,
        uploadName: "",
        type,
        file: fileOrUrl,
        contentHash,
        objectURL: createObjectURL(fileOrUrl),
        folderId,
      });
      continue;
    }

    const fingerprintId = await getSha256Hash(fileOrUrl.href);
    filesData.push({
      source: "url" as const,
      assetId: "",
      projectId,
      fingerprintId,
      uploadName: "",
      type,
      url: fileOrUrl.href,
      objectURL: fileOrUrl.href,
      folderId,
    });
  }

  return filesData;
};

const addUploadingFilesData = (filesData: UploadingFileData[]) => {
  const uploadingFilesData = $uploadingFilesDataStore.get();
  $uploadingFilesDataStore.set([...uploadingFilesData, ...filesData]);
};

const deleteUploadingFileData = (id: UploadingFileData["assetId"]) => {
  const uploadingFilesData = $uploadingFilesDataStore.get();
  $uploadingFilesDataStore.set(
    uploadingFilesData.filter((fileData) => fileData.assetId !== id)
  );
};

const moveExistingAsset = (asset: Asset, folderId: string | undefined) => {
  if (asset.folderId === folderId) {
    return;
  }
  executeRuntimeMutation({
    id: "assets.update",
    input: {
      assetId: asset.id,
      values: { folderId: folderId ?? null },
    },
  });
  onNextTransactionComplete(() => {
    invalidateAssets();
  });
};

const getUniqueFilesData = (
  filesData: UploadingFileData[],
  revokeObjectURL = URL.revokeObjectURL
) => {
  const uniqueFilesData = new Map<string, UploadingFileData>();
  for (const fileData of filesData) {
    const key = getUploadDeduplicationKey(fileData);
    if (uniqueFilesData.has(key)) {
      revokeObjectURL(fileData.objectURL);
      continue;
    }
    uniqueFilesData.set(key, fileData);
  }
  return uniqueFilesData;
};

const getUploadDeduplicationKey = (
  fileData: UploadingFileData,
  projectId = fileData.projectId ?? ""
) => `${projectId}:${fileData.folderId ?? "root"}:${fileData.fingerprintId}`;

export const waitForAssetUpload = (assetId: string): Promise<Asset> => {
  const existingAsset = $assets.get().get(assetId);
  if (existingAsset !== undefined) {
    return Promise.resolve(existingAsset);
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      unsubscribeAssets();
      unsubscribeUploads();
    };
    const check = () => {
      const asset = $assets.get().get(assetId);
      if (asset !== undefined) {
        cleanup();
        resolve(asset);
        return;
      }

      const isUploading = $uploadingFilesDataStore
        .get()
        .some((fileData) => fileData.assetId === assetId);
      if (isUploading === false) {
        cleanup();
        reject(new Error("Failed to upload asset"));
      }
    };
    const unsubscribeAssets = $assets.listen(check);
    const unsubscribeUploads = $uploadingFilesDataStore.listen(check);
    check();
  });
};

const getVideoDimensions = async (file: File) => {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const vid = document.createElement("video");
    vid.preload = "metadata";
    vid.src = url;

    vid.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve({ width: vid.videoWidth, height: vid.videoHeight });
    };
    vid.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Invalid video file"));
    };
  });
};

const deduplicateAssetName = (name: string, existingNames: Set<string>) => {
  const { basename, extension } = getFileNameParts(name);
  const extensionWithDot = extension === "" ? "" : `.${extension}`;
  // eslint-disable-next-line no-constant-condition
  for (let index = 0; true; index += 1) {
    const suffix = index === 0 ? "" : `_${index}`;
    const nameWithSuffix = basename + suffix + extensionWithDot;
    if (!existingNames.has(nameWithSuffix)) {
      return nameWithSuffix;
    }
  }
};

const createAssetUploadHeaders = (authToken: undefined | string) => {
  const headers = new Headers();
  if (authToken !== undefined) {
    headers.set("x-auth-token", authToken);
  }
  return headers;
};

const submitAssetUpload = async ({
  authToken,
  uploadName,
  fileOrUrl,
  width,
  height,
  onCompleted,
  onError,
  request = fetch,
}: {
  authToken: undefined | string;
  uploadName: string;
  fileOrUrl: File | URL;
  width?: number;
  height?: number;
  onCompleted: (data: AssetUploadResult) => void;
  onError: (error: string) => void;
  request?: typeof fetch;
}) => {
  try {
    const mimeType = getMimeType(fileOrUrl);
    const authHeaders = createAssetUploadHeaders(authToken);

    const body =
      fileOrUrl instanceof File
        ? fileOrUrl
        : JSON.stringify({ url: fileOrUrl.href });

    const headers = new Headers(authHeaders);

    if (fileOrUrl instanceof URL) {
      headers.set("Content-Type", "application/json");
      headers.set("x-webstudio-asset-source", "url");
    }

    const dimensions =
      mimeType.startsWith("video/") && fileOrUrl instanceof File
        ? await getVideoDimensions(fileOrUrl)
        : { width, height };

    const uploadResponse = await request(
      restAssetsUploadPath({ name: uploadName, ...dimensions }),
      {
        method: "POST",
        body,
        headers,
      }
    );

    const uploadData: AssetActionResponse = await uploadResponse.json();

    if ("errors" in uploadData) {
      throw Error(uploadData.errors);
    }

    onCompleted(uploadData);
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error));
  }
};

const createUploadTicket = async ({
  authToken,
  projectId,
  folderId,
  fileOrUrl,
  contentHash,
  deduplicate = true,
  preserveFilename = false,
  assetType,
  request = fetch,
  onReserveFilename,
}: {
  authToken: undefined | string;
  projectId: string;
  folderId?: string;
  fileOrUrl: File | URL;
  contentHash?: string;
  deduplicate?: boolean;
  preserveFilename?: boolean;
  assetType: AssetType;
  request?: typeof fetch;
  onReserveFilename?: (release: () => void) => void;
}): Promise<UploadTicket> => {
  const fileName = getFileName(fileOrUrl);
  const metaFormData = new FormData();
  metaFormData.append("projectId", projectId);
  if (folderId !== undefined) {
    metaFormData.append("folderId", folderId);
  }
  metaFormData.append("type", assetType);
  if (contentHash !== undefined && deduplicate) {
    metaFormData.append("contentHash", contentHash);
  }
  if (fileOrUrl instanceof URL && deduplicate && preserveFilename) {
    metaFormData.append("sourceUrl", fileOrUrl.href);
  }
  const existingNames = new Set<string>(
    inFlightFilenamesByFolder.get(`${projectId}:${folderId ?? "root"}`)
  );
  for (const asset of $assets.get().values()) {
    if (asset.projectId === projectId && asset.folderId === folderId) {
      existingNames.add(formatAssetName(asset));
    }
  }
  const deduplicatedFilename = preserveFilename
    ? fileName
    : deduplicateAssetName(fileName, existingNames);
  const releaseReservedFilename = preserveFilename
    ? undefined
    : reserveInFlightFilename(projectId, folderId, deduplicatedFilename);
  if (
    releaseReservedFilename !== undefined &&
    onReserveFilename !== undefined
  ) {
    onReserveFilename(releaseReservedFilename);
  }
  try {
    // sanitizeS3Key here is just because of https://github.com/remix-run/remix/issues/4443
    // should be removed after fix
    metaFormData.append("filename", sanitizeS3Key(deduplicatedFilename));
    metaFormData.append(
      "displayFilename",
      getFileNameParts(deduplicatedFilename).basename
    );

    const authHeaders = createAssetUploadHeaders(authToken);

    const metaResponse = await request(assetsUploadsApiUrl, {
      method: "POST",
      body: metaFormData,
      headers: authHeaders,
    });

    const metaData: UploadTicket | { errors: string } =
      await metaResponse.json();

    if ("errors" in metaData) {
      throw Error(metaData.errors);
    }

    return metaData;
  } finally {
    if (onReserveFilename === undefined) {
      releaseReservedFilename?.();
    }
  }
};

const handleAfterSubmit = (
  assetId: string,
  data: AssetUploadResult,
  projectId: string,
  folderId?: string
): boolean => {
  warnOnce(
    data.uploadedAssets.length !== 1,
    "Expected exactly 1 uploaded asset"
  );

  const uploadedAsset = data.uploadedAssets[0];

  if (uploadedAsset === undefined) {
    warnOnce(true, "An uploaded asset is undefined");
    toast.error("Could not upload an asset");
    safeDeleteAssets([assetId], projectId);
    return false;
  }

  // update store with new asset and set current id
  return safeSetAsset(
    { ...uploadedAsset, id: uploadedAsset.id || assetId, folderId },
    projectId
  );
};

const imageWidth = css({
  maxWidth: "100%",
});

const ToastImageInfo = ({ objectURL }: { objectURL: string }) => {
  return (
    <Box css={{ width: theme.spacing[18] }}>
      <img
        className={imageWidth()}
        {...getImageAttributes({
          src: objectURL,
          optimize: false,
          width: 64,
          loader: wsImageLoader,
        })}
      />
    </Box>
  );
};

const processUploadFile = async (
  fileData: UploadingFileData,
  projectId: string,
  authToken: string | undefined,
  dimensions: UploadAssetsOptions["dimensions"],
  request: typeof fetch
): Promise<boolean> => {
  if ($project.get()?.id !== projectId) {
    toast.error("Project has been changed, files will not be uploaded");
    URL.revokeObjectURL(fileData.objectURL);
    deleteUploadingFileData(fileData.assetId);
    return false;
  }

  const assetId = fileData.assetId;
  if ($assets.get().has(assetId)) {
    const existingAsset = $assets.get().get(assetId);
    if (existingAsset !== undefined) {
      moveExistingAsset(existingAsset, fileData.folderId);
    }
    toast.info("Asset already exists", {
      icon: <ToastImageInfo objectURL={fileData.objectURL} />,
    });
    URL.revokeObjectURL(fileData.objectURL);
    deleteUploadingFileData(assetId);
    return true;
  }

  let succeeded = false;
  await submitAssetUpload({
    authToken,
    uploadName: fileData.uploadName,
    fileOrUrl:
      fileData.source === "file" ? fileData.file : new URL(fileData.url),
    request,
    ...dimensions,
    onCompleted: (data) => {
      URL.revokeObjectURL(fileData.objectURL);
      succeeded = handleAfterSubmit(
        assetId,
        data,
        projectId,
        fileData.folderId
      );
      deleteUploadingFileData(assetId);
    },
    onError: (error) => {
      URL.revokeObjectURL(fileData.objectURL);
      deleteUploadingFileData(assetId);
      toast.error(error);

      safeDeleteAssets([assetId], projectId);
    },
  });
  return succeeded;
};

export const uploadAssets = async <T extends File | URL>(
  type: AssetType,
  filesOrUrls: T[],
  options: UploadAssetsOptions = {},
  dependencies: {
    request?: typeof fetch;
    onProgress?: (value: number) => void;
  } = {}
): Promise<Map<T, string>> => {
  const projectId = options.projectId ?? $project.get()?.id;
  const authToken = $authToken.get();
  const request = dependencies.request ?? fetch;
  if (projectId === undefined || $project.get()?.id !== projectId) {
    return new Map();
  }

  const filesData = await getFilesData(
    type,
    filesOrUrls,
    options.folderId,
    URL.createObjectURL,
    projectId
  );
  if ($project.get()?.id !== projectId) {
    for (const fileData of filesData) {
      URL.revokeObjectURL(fileData.objectURL);
    }
    return new Map();
  }

  const shouldDeduplicate = options.deduplicate !== false;

  // Filter out duplicates inside filesData when deduplication is enabled
  const uniqueFilesDataByFingerprint = shouldDeduplicate
    ? getUniqueFilesData(filesData)
    : new Map<string, UploadingFileData>();

  // Filter out duplicates whose upload is already in flight
  const inFlightUploadPromises = new Map<string, Promise<string | undefined>>();
  if (shouldDeduplicate) {
    for (const [uploadKey, fileData] of uniqueFilesDataByFingerprint) {
      const inFlightPromise = inFlightUploadsByKey.get(uploadKey);
      if (inFlightPromise === undefined) {
        continue;
      }
      uniqueFilesDataByFingerprint.delete(uploadKey);
      URL.revokeObjectURL(fileData.objectURL);
      inFlightUploadPromises.set(uploadKey, inFlightPromise);
    }
  }

  // Filter out duplicates already tracked in the upload store for this project
  const matchedExistingUploadsByKey = new Map<string, UploadingFileData>();
  if (shouldDeduplicate) {
    const existingUploadsByFingerprint = new Map(
      $uploadingFilesDataStore
        .get()
        .filter((fileData) => {
          const existingAsset = $assets.get().get(fileData.assetId);
          if (existingAsset !== undefined) {
            return existingAsset.projectId === projectId;
          }
          return fileData.projectId === projectId;
        })
        .map((fileData) => [
          getUploadDeduplicationKey(fileData, projectId),
          fileData,
        ])
    );

    for (const [
      fingerprintId,
      existingFileData,
    ] of existingUploadsByFingerprint) {
      const fileData = uniqueFilesDataByFingerprint.get(fingerprintId);
      if (fileData === undefined) {
        continue;
      }
      uniqueFilesDataByFingerprint.delete(fingerprintId);
      matchedExistingUploadsByKey.set(fingerprintId, existingFileData);
      URL.revokeObjectURL(fileData.objectURL);
      const existingAsset = $assets.get().get(existingFileData.assetId);
      if (existingAsset !== undefined) {
        moveExistingAsset(existingAsset, fileData.folderId);
      }
      toast.info("Asset already exists", {
        icon: <ToastImageInfo objectURL={existingFileData.objectURL} />,
      });
    }
  }

  const uniqueFilesData = shouldDeduplicate
    ? [...uniqueFilesDataByFingerprint.values()]
    : filesData;

  type DeferredUpload = {
    promise: Promise<string | undefined>;
    resolve: (assetId: string | undefined) => void;
  };
  // Register every deduplicated item upfront so queued URL/File items cannot be
  // claimed and double-uploaded while waiting behind the concurrency/serial queue.
  const deferredUploads = new Map<string, DeferredUpload>();
  if (shouldDeduplicate) {
    for (const fileData of uniqueFilesData) {
      const uploadKey = getUploadDeduplicationKey(fileData, projectId);
      if (inFlightUploadsByKey.has(uploadKey)) {
        continue;
      }
      let resolve!: (assetId: string | undefined) => void;
      const promise = new Promise<string | undefined>((res) => {
        resolve = res;
      });
      deferredUploads.set(uploadKey, { promise, resolve });
      inFlightUploadsByKey.set(uploadKey, promise);
    }
  }

  const assetIdsByFileData = new Map<UploadingFileData, string>();
  const assetIdsByUploadKey = new Map<string, string>();
  const publishUploadedAssetId = (
    fileData: UploadingFileData,
    uploadKey: string,
    assetId: string
  ) => {
    assetIdsByFileData.set(fileData, assetId);
    if (shouldDeduplicate) {
      assetIdsByUploadKey.set(uploadKey, assetId);
    }
  };

  const uploadFileData = async (
    fileData: UploadingFileData
  ): Promise<{ assetId: string | undefined; succeeded: boolean }> => {
    if ($project.get()?.id !== projectId) {
      URL.revokeObjectURL(fileData.objectURL);
      return { assetId: undefined, succeeded: false };
    }
    const uploadKey = getUploadDeduplicationKey(fileData, projectId);
    let releaseReservedFilename: (() => void) | undefined;
    try {
      const ticket = await createUploadTicket({
        authToken,
        projectId,
        folderId: fileData.folderId,
        fileOrUrl:
          fileData.source === "file" ? fileData.file : new URL(fileData.url),
        contentHash:
          fileData.source === "file" ? fileData.contentHash : undefined,
        deduplicate: options.deduplicate,
        preserveFilename: options.preserveFilename,
        assetType: fileData.type,
        request,
        onReserveFilename: (release) => {
          releaseReservedFilename = release;
        },
      });
      if ($project.get()?.id !== projectId) {
        URL.revokeObjectURL(fileData.objectURL);
        return { assetId: undefined, succeeded: false };
      }
      fileData.assetId = ticket.assetId;
      fileData.uploadName = ticket.name;
      if (ticket.deduplicated) {
        publishUploadedAssetId(fileData, uploadKey, ticket.assetId);
        URL.revokeObjectURL(fileData.objectURL);
        if ($assets.get().has(ticket.asset.id) === false) {
          safeSetAsset(
            { ...ticket.asset, folderId: fileData.folderId },
            projectId
          );
        }
        moveExistingAsset(ticket.asset, fileData.folderId);
        toast.info("Asset already exists");
        return { assetId: ticket.assetId, succeeded: true };
      }
      addUploadingFilesData([fileData]);
      const succeeded = await processUploadFile(
        fileData,
        projectId,
        authToken,
        options.dimensions,
        request
      );
      if (succeeded === false) {
        return { assetId: undefined, succeeded: false };
      }
      publishUploadedAssetId(fileData, uploadKey, ticket.assetId);
      return { assetId: ticket.assetId, succeeded: true };
    } catch (error) {
      URL.revokeObjectURL(fileData.objectURL);
      toast.error(error instanceof Error ? error.message : String(error));
      return { assetId: undefined, succeeded: false };
    } finally {
      releaseReservedFilename?.();
    }
  };

  const ownedProgress =
    dependencies.onProgress === undefined && uniqueFilesData.length > 0
      ? globalProgress.start(10)
      : undefined;
  const reportProgress = dependencies.onProgress ?? ownedProgress?.set;
  let completedCount = 0;
  let successCount = 0;
  let didFail = false;

  const releaseDeferred = (uploadKey: string, assetId: string | undefined) => {
    const deferred = deferredUploads.get(uploadKey);
    if (deferred === undefined) {
      return;
    }
    deferredUploads.delete(uploadKey);
    if (inFlightUploadsByKey.get(uploadKey) === deferred.promise) {
      inFlightUploadsByKey.delete(uploadKey);
    }
    deferred.resolve(assetId);
  };

  const recordUploadStep = (succeeded: boolean) => {
    if (succeeded) {
      successCount += 1;
    }
    completedCount += 1;
    if (reportProgress !== undefined && uniqueFilesData.length > 0) {
      reportProgress(
        10 + Math.round((completedCount / uniqueFilesData.length) * 85)
      );
    }
  };

  const runTrackedUpload = async (fileData: UploadingFileData) => {
    const uploadKey = getUploadDeduplicationKey(fileData, projectId);
    const ownedDeferred = deferredUploads.get(uploadKey);

    const reuseOwnerPromise = async (
      ownerPromise: Promise<string | undefined>
    ) => {
      URL.revokeObjectURL(fileData.objectURL);
      const assetId = await ownerPromise;
      if (assetId !== undefined) {
        publishUploadedAssetId(fileData, uploadKey, assetId);
      }
      recordUploadStep(assetId !== undefined);
      return assetId;
    };

    const getConflictingOwnerPromise = () => {
      if (shouldDeduplicate === false) {
        return undefined;
      }
      const currentPromise = inFlightUploadsByKey.get(uploadKey);
      return currentPromise !== undefined &&
        currentPromise !== ownedDeferred?.promise
        ? currentPromise
        : undefined;
    };

    const existingOwner = getConflictingOwnerPromise();
    if (existingOwner !== undefined) {
      const assetId = await reuseOwnerPromise(existingOwner);
      releaseDeferred(uploadKey, assetId);
      return assetId;
    }

    const run = async () => {
      const ownerPromise = getConflictingOwnerPromise();
      if (ownerPromise !== undefined) {
        return reuseOwnerPromise(ownerPromise);
      }
      const { assetId, succeeded } = await uploadFileData(fileData);
      recordUploadStep(succeeded);
      return assetId;
    };

    try {
      const assetId = await (fileData.source === "url"
        ? runWithUrlUploadSlot(run)
        : enqueueSerialFileUpload(run));
      releaseDeferred(uploadKey, assetId);
      return assetId;
    } catch (error) {
      releaseDeferred(uploadKey, undefined);
      throw error;
    }
  };

  try {
    if (
      uniqueFilesData.length > 0 &&
      uniqueFilesData.every(({ source }) => source === "url")
    ) {
      await forEachConcurrent(
        uniqueFilesData,
        serverUrlUploadConcurrency,
        async (fileData) => {
          await runTrackedUpload(fileData);
        }
      );
    } else {
      for (const fileData of uniqueFilesData) {
        await runTrackedUpload(fileData);
      }
    }

    if (inFlightUploadPromises.size > 0) {
      await Promise.all(
        [...inFlightUploadPromises.entries()].map(
          async ([uploadKey, promise]) => {
            const assetId = await promise;
            if (assetId !== undefined) {
              assetIdsByUploadKey.set(uploadKey, assetId);
            }
          }
        )
      );
    }
  } catch (error) {
    didFail = true;
    throw error;
  } finally {
    for (const uploadKey of [...deferredUploads.keys()]) {
      releaseDeferred(uploadKey, undefined);
    }
    if (ownedProgress !== undefined) {
      if (didFail || successCount === 0) {
        ownedProgress.fail();
      } else {
        ownedProgress.complete();
      }
    }
  }

  const res = new Map();

  for (let i = 0; i < filesData.length; ++i) {
    const fileOrUrl = filesOrUrls[i];
    const fileData = filesData[i];

    invariant(
      fileOrUrl instanceof URL ||
        (fileOrUrl instanceof File &&
          fileData.source === "file" &&
          fileData.file === fileOrUrl)
    );
    invariant(
      fileOrUrl instanceof File ||
        (fileOrUrl instanceof URL &&
          fileData.source === "url" &&
          fileData.url === fileOrUrl.href)
    );

    const uploadKey = getUploadDeduplicationKey(filesData[i], projectId);
    const existingUploadAssetId =
      matchedExistingUploadsByKey.get(uploadKey)?.assetId;
    const uploadedAssetId =
      assetIdsByFileData.get(fileData) ??
      (shouldDeduplicate
        ? (assetIdsByUploadKey.get(uploadKey) ??
          (existingUploadAssetId === "" ? undefined : existingUploadAssetId))
        : undefined);
    if (uploadedAssetId !== undefined) {
      res.set(filesOrUrls[i], uploadedAssetId);
    }
  }

  return res;
};

export const importAssets = async (
  projectId: string,
  sources: { asset: Asset; url?: string }[],
  dependencies: {
    upload?: (
      type: AssetType,
      urls: URL[],
      options: Parameters<typeof uploadAssets>[2]
    ) => Promise<Map<URL, string>>;
    waitForUpload?: typeof waitForAssetUpload;
    onProgress?: (value: number) => void;
  } = {}
) => {
  const upload = dependencies.upload ?? uploadAssets;
  const waitForUpload = dependencies.waitForUpload ?? waitForAssetUpload;
  const importedAssets = new Map<Asset["id"], Asset>();
  const uploadGroups = new Map<
    string,
    {
      type: AssetType;
      options: UploadAssetsOptions;
      sources: { asset: Asset; url: URL }[];
    }
  >();

  for (const source of sources) {
    if ($project.get()?.id !== projectId) {
      throw new Error("Project changed while importing assets");
    }
    const url = source.url === undefined ? undefined : new URL(source.url);
    const existingAsset = $assets.get().get(source.asset.id);
    if (
      (url === undefined || url.origin === window.location.origin) &&
      existingAsset?.projectId === projectId &&
      existingAsset.name === source.asset.name &&
      existingAsset.type === source.asset.type
    ) {
      importedAssets.set(source.asset.id, existingAsset);
      continue;
    }
    if (url === undefined) {
      throw new Error("Asset source URL is missing");
    }
    let options: UploadAssetsOptions = {};
    if (source.asset.type === "video") {
      options = {
        dimensions: {
          width: source.asset.meta.width,
          height: source.asset.meta.height,
        },
      };
    }
    if (
      source.asset.type === "file" &&
      ["md", "mdx", "json"].includes(source.asset.format.toLowerCase())
    ) {
      // Copy mutable documents independently because reference rewriting must
      // never modify an existing target Asset that upload deduplication reused.
      options = { deduplicate: false };
    }
    if (source.asset.type === "image" || source.asset.type === "font") {
      options = { ...options, preserveFilename: true };
    }
    const key = JSON.stringify([source.asset.type, options]);
    let group = uploadGroups.get(key);
    if (group === undefined) {
      group = { type: source.asset.type, options, sources: [] };
      uploadGroups.set(key, group);
    }
    group.sources.push({ asset: source.asset, url });
  }

  const totalAssets = Array.from(uploadGroups.values()).reduce(
    (sum, group) => sum + group.sources.length,
    0
  );
  const ownedProgress =
    dependencies.onProgress === undefined && totalAssets > 0
      ? globalProgress.start(10)
      : undefined;
  const reportProgress = dependencies.onProgress ?? ownedProgress?.set;
  let completedAssets = 0;

  try {
    for (const {
      type,
      options,
      sources: groupSources,
    } of uploadGroups.values()) {
      if ($project.get()?.id !== projectId) {
        throw new Error("Project changed while importing assets");
      }
      const groupBase = 10 + Math.round((completedAssets / totalAssets) * 85);
      const groupSpan = Math.round((groupSources.length / totalAssets) * 85);
      const urls = groupSources.map(({ url }) => url);
      const uploadedAssetIds =
        dependencies.upload === undefined
          ? await uploadAssets(
              type,
              urls,
              { ...options, projectId },
              {
                onProgress: (groupValue) => {
                  reportProgress?.(
                    groupBase + Math.round((groupValue / 100) * groupSpan)
                  );
                },
              }
            )
          : await upload(type, urls, { ...options, projectId });
      if ($project.get()?.id !== projectId) {
        throw new Error("Project changed while importing assets");
      }
      await Promise.all(
        groupSources.map(async ({ asset, url }) => {
          const assetId = uploadedAssetIds.get(url);
          if (assetId === undefined) {
            throw new Error("Failed to import asset");
          }
          const importedAsset = await waitForUpload(assetId);
          if ($project.get()?.id !== projectId) {
            throw new Error("Project changed while importing assets");
          }
          if (importedAsset.type !== asset.type) {
            throw new Error("Imported asset type does not match its source");
          }
          importedAssets.set(asset.id, importedAsset);
          completedAssets += 1;
          if (reportProgress !== undefined && totalAssets > 0) {
            reportProgress(
              10 + Math.round((completedAssets / totalAssets) * 85)
            );
          }
        })
      );
    }
    ownedProgress?.complete();
  } catch (error) {
    ownedProgress?.fail();
    throw error;
  }

  return importedAssets;
};

export const uploadSingleAsset = async (
  type: AssetType,
  file: File,
  options: { folderId?: string; deduplicate?: boolean } = {}
): Promise<Asset | undefined> => {
  const assetId = (await uploadAssets(type, [file], options)).get(file);
  return assetId === undefined ? undefined : waitForAssetUpload(assetId);
};

export const __testing__ = {
  createSemaphore,
  createUploadTicket,
  deduplicateAssetName,
  getFilesData,
  getUniqueFilesData,
  safeSetAsset,
  submitAssetUpload,
  uploadAssets,
};
