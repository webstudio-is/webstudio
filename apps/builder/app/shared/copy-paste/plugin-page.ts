import { parseBuilderUrl } from "@webstudio-is/protocol";
import { startGlobalProgress } from "../global-progress";
import {
  hasPageCopyAssetsQuery,
  transferBuilderPage,
} from "./transfer-page.client";
import {
  executeRuntimeMutation,
  getWebstudioData,
} from "../instance-utils/data";
import {
  type Asset,
  type WebstudioFragment,
  findPageByIdOrPath,
  findParentFolderByChildId,
  type Folder,
  type Page,
  type PageTemplate,
} from "@webstudio-is/sdk";
import {
  $assetFolders,
  $assets,
  $pages,
  $project,
} from "~/shared/sync/data-stores";
import {
  BuilderRuntimeError,
  breakpointPasteLimitWarning,
  createFolderCopyData,
  createPageCopyData,
  createTemplateCopyData,
  detectFragmentTokenConflicts,
} from "@webstudio-is/project-build/runtime";
import { resolveTokenConflicts } from "../resolve-token-conflicts";
import {
  resolveFragmentRootStyleConflictsSession,
  revalidateFragmentRootStyleConflictsBeforeInsert,
} from "./fragment-utils";
import {
  createClipboardAssetPaths,
  createPageTransferItem,
  createPageCopyArtifacts,
  getStaticAssetResourceDependencies,
  hasTransferableDynamicContentBlockSource,
  pageCopyFailure,
  includePageTransferMetaAssets,
  hasDynamicContentBlockSource,
  pageTransferDataVersion,
  parsePageTransferData,
  collectPageTransferItems,
  type FolderTransferData,
  type PageTransferData,
  type PageTransferItem,
  type TemplateTransferData,
} from "@webstudio-is/project-build/transfer";
import { $selectedPage } from "../nano-states";
import { getPageActionTarget } from "../page-action-target";
import { pasteHandled, pasteIgnored, type Plugin } from "./copy-paste";
import { transferFragmentAssets } from "./asset-transfer-utils";
import { mapUploadProgress } from "~/shared/upload-progress";
import { builderApi } from "../builder-api";
import { prepareConnectedContentBlockFragment } from "./content-block-fragment";

const invalidPasteDataMessage =
  "Could not paste Webstudio page data. The clipboard data appears to be incomplete or invalid.";
const dynamicDependencyUnsupported = "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED";

const getPageCopyErrorMessage = (code: string) => {
  switch (code) {
    case "PAGE_COPY_SOURCE_UNAUTHORIZED":
      return "Could not authorize access to the source project.";
    case "PAGE_COPY_RECOPY_REQUIRED":
      return "The copied page authorization expired or is missing. Copy it from the source project again.";
    case "PAGE_COPY_UNSUPPORTED":
      return "Cross-project copy is not enabled on the source deployment.";
    case "PAGE_COPY_SOURCE_UNSUPPORTED":
      return "This source project cannot be copied across projects over this connection.";
    case "PAGE_COPY_REQUEST_FAILED":
    case "PAGE_COPY_REQUEST_UNKNOWN":
      return "Could not issue cross-project copy authorization from the source server. Copy from the source project again.";
    case "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED":
      return "Dynamic MDX sources cannot be pasted without rendered content.";
    case "PAGE_COPY_SOURCE_STALE":
      return "The source project changed while pasting. Copy and paste again.";
    case "PAGE_COPY_STALE":
      return "The destination project changed while pasting. Try pasting again.";
    case "PAGE_COPY_COMMIT_UNKNOWN":
      return "Could not confirm whether the pasted page was saved. Reload before retrying to avoid duplicates.";
    case "PAGE_COPY_ASSET_CONFLICT":
      return "Could not paste because an asset with the same ID or name conflicted in the destination project.";
    case "PAGE_COPY_DOCUMENT_TOO_LARGE":
      return "The copied page or its content documents exceed the maximum transfer size.";
    case "PAGE_COPY_GRANT_EXPIRED":
      return "The copied page authorization expired. Copy it from the source project again.";
    case "PAGE_COPY_DESTINATION_UNSUPPORTED":
      return "This destination project cannot receive cross-project page pastes over this connection.";
    case "UNAUTHORIZED":
      return "Authentication is required for this page copy request. Sign in and try again.";
    case "FORBIDDEN":
      return "You do not have permission for this page copy request.";
    case "NOT_FOUND":
      return "The requested page copy resource was not found. Copy from the source project again.";
    case "CONFLICT":
      return "The page copy request conflicted with existing project state. Try pasting again.";
    case "PAYLOAD_TOO_LARGE":
      return "The copied page or its content documents exceed the maximum transfer size.";
    case "PRECONDITION_FAILED":
      return "A page copy precondition failed. Copy from the source project and try again.";
    case "TOO_MANY_REQUESTS":
      return "Too many page copy requests. Wait a moment and try again.";
    case "BAD_REQUEST":
      return "The page copy request was rejected as invalid. Copy from the source project again.";
    case "TIMEOUT":
      return "The page copy request timed out. Try pasting again.";
    case "CLIENT_CLOSED_REQUEST":
      return "The page copy request was canceled before completion. Try pasting again.";
    case "API_CONTRACT_MISMATCH":
      return "The server API version does not match this Builder client. Reload the page and try again.";
    default:
      return invalidPasteDataMessage;
  }
};

const toGrantIssueErrorCode = (error: unknown): string => {
  const { code } = pageCopyFailure(error, createPageCopyArtifacts());
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
    return "PAGE_COPY_SOURCE_UNAUTHORIZED";
  }
  if (code === "PAGE_COPY_REQUEST_FAILED") {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof error.status === "number"
        ? error.status
        : undefined;
    if (status === 401 || status === 403) {
      return "PAGE_COPY_SOURCE_UNAUTHORIZED";
    }
  }
  return code;
};

const hasUnsupportedDynamicContentSource = (
  pageItems: readonly {
    rootFragment: WebstudioFragment;
    bodyFragment: WebstudioFragment;
  }[],
  assets: ReturnType<typeof getWebstudioData>["assets"]
) => {
  try {
    const assetResourceDependencies = getStaticAssetResourceDependencies(
      pageItems.flatMap((entry) => [entry.rootFragment, entry.bodyFragment]),
      [...assets.values()]
    );
    return pageItems.some(
      (entry) =>
        (hasDynamicContentBlockSource(entry.rootFragment) &&
          hasTransferableDynamicContentBlockSource(
            entry.rootFragment,
            assetResourceDependencies
          ) === false) ||
        (hasDynamicContentBlockSource(entry.bodyFragment) &&
          hasTransferableDynamicContentBlockSource(
            entry.bodyFragment,
            assetResourceDependencies,
            entry.rootFragment
          ) === false)
    );
  } catch (error) {
    if (
      pageCopyFailure(error, createPageCopyArtifacts()).code ===
      dynamicDependencyUnsupported
    ) {
      return true;
    }
    throw error;
  }
};

const stringify = (
  data: PageTransferItem,
  assetFolders: ReturnType<typeof $assetFolders.get>,
  source?: {
    projectId: string;
    grant?: string;
    grantError?: string;
    revision?: { buildId: string; version?: number };
    hasRenderedScope?: boolean;
  }
) => {
  const assets = new Map(
    collectPageTransferItems(data).flatMap((item) =>
      [item.rootFragment, item.bodyFragment].flatMap((fragment) =>
        fragment.assets.map((asset) => [asset.id, asset] as const)
      )
    )
  );
  return JSON.stringify({
    [pageTransferDataVersion]: {
      ...data,
      sourceOrigin: window.location.origin,
      sourceProjectId: source?.projectId,
      sourceGrant: source?.grant,
      sourceGrantError: source?.grantError,
      sourceRevision: source?.revision,
      hasRenderedScope: source?.hasRenderedScope,
      assetPaths: createClipboardAssetPaths(
        Array.from(assets.values()),
        assetFolders
      ),
    },
  });
};

const preparePageTransferItemSyncRecursive = ({
  item,
  projectId,
  assets,
}: {
  item: PageTransferItem;
  projectId: string | undefined;
  assets: ReturnType<typeof $assets.get>;
}): PageTransferItem => {
  if (item.type === "folder") {
    return {
      ...item,
      children: item.children.map((child) =>
        preparePageTransferItemSyncRecursive({
          item: child,
          projectId,
          assets,
        })
      ) as FolderTransferData["children"],
    };
  }
  return {
    ...item,
    rootFragment: prepareConnectedContentBlockFragment({
      fragment: item.rootFragment,
      projectId,
      assets,
    }),
    bodyFragment: includePageTransferMetaAssets(
      prepareConnectedContentBlockFragment({
        fragment: item.bodyFragment,
        projectId,
        assets,
      }),
      item.type === "page"
        ? [
            item.page.meta.socialImageAssetId,
            item.page.marketplace?.thumbnailAssetId,
          ]
        : [item.template.meta.socialImageAssetId],
      assets
    ),
  };
};

const warnDynamicContentBlockSource = (item: PageTransferItem) => {
  if (
    collectPageTransferItems(item).some(({ rootFragment, bodyFragment }) =>
      [rootFragment, bodyFragment].some(hasDynamicContentBlockSource)
    )
  ) {
    builderApi.toast.warn(
      "Dynamic MDX sources are copied from the Collection items currently rendered on the canvas."
    );
  }
};

const hasRenderedPageScope = (
  item: PageTransferItem,
  selectedPageId: Page["id"] | undefined
): boolean => {
  if (item.type === "page") {
    return selectedPageId !== undefined && item.page.id === selectedPageId;
  }
  if (item.type === "template") {
    return false;
  }
  return collectPageTransferItems(item).every((entry) => {
    const hasDynamic = [entry.rootFragment, entry.bodyFragment].some(
      hasDynamicContentBlockSource
    );
    if (hasDynamic === false) {
      return true;
    }
    return entry.type === "page" && selectedPageId === entry.page.id;
  });
};

const preparePageTransferItemSync = ({
  item,
  projectId,
  assets,
}: {
  item: PageTransferItem;
  projectId: string | undefined;
  assets: ReturnType<typeof $assets.get>;
}) => {
  warnDynamicContentBlockSource(item);
  return preparePageTransferItemSyncRecursive({
    item,
    projectId,
    assets,
  });
};

const getDefaultTargetFolderId = () => {
  const pages = $pages.get();
  if (pages === undefined) {
    return;
  }
  const selectedPage = $selectedPage.get();
  if (selectedPage) {
    return (
      findParentFolderByChildId(selectedPage.id, pages.folders)?.id ??
      pages.rootFolderId
    );
  }
  return pages.rootFolderId;
};

const mergeWebstudioFragments = (
  ...fragments: WebstudioFragment[]
): WebstudioFragment => {
  return {
    children: fragments.flatMap((fragment) => fragment.children),
    instances: fragments.flatMap((fragment) => fragment.instances),
    assets: fragments.flatMap((fragment) => fragment.assets),
    dataSources: fragments.flatMap((fragment) => fragment.dataSources),
    resources: fragments.flatMap((fragment) => fragment.resources),
    props: fragments.flatMap((fragment) => fragment.props),
    breakpoints: fragments.flatMap((fragment) => fragment.breakpoints),
    styleSourceSelections: fragments.flatMap(
      (fragment) => fragment.styleSourceSelections
    ),
    styleSources: fragments.flatMap((fragment) => fragment.styleSources),
    styles: fragments.flatMap((fragment) => fragment.styles),
  } satisfies WebstudioFragment;
};

const addTemplateType = (
  data: ReturnType<typeof createTemplateCopyData>,
  assets: ReturnType<typeof getWebstudioData>["assets"]
): TemplateTransferData => ({
  ...data,
  bodyFragment: includePageTransferMetaAssets(
    data.bodyFragment,
    [data.template.meta.socialImageAssetId],
    assets
  ),
  type: "template",
});

const addFolderType = (
  data: NonNullable<ReturnType<typeof createFolderCopyData>>,
  assets: ReturnType<typeof getWebstudioData>["assets"]
): FolderTransferData => ({
  type: "folder",
  folder: data.folder,
  children: data.children.map((child) =>
    "folder" in child
      ? addFolderType(child, assets)
      : createPageTransferItem(child, assets)
  ),
});

const getPageCopyData = (
  data: ReturnType<typeof getWebstudioData>,
  pageId: Page["id"]
): PageTransferData | undefined => {
  const page = findPageByIdOrPath(pageId, data.pages);
  if (page === undefined) {
    return;
  }
  return createPageTransferItem(
    createPageCopyData({ data, page }),
    data.assets
  );
};

const remapPageTransferAssets = (
  item: PageTransferItem,
  fragments: Map<WebstudioFragment, WebstudioFragment>,
  assetIds: Map<string, string>
): PageTransferItem => {
  const remapAssetId = (assetId: string | undefined) => {
    return assetId === undefined
      ? undefined
      : (assetIds.get(assetId) ?? assetId);
  };
  if (item.type === "folder") {
    return {
      ...item,
      children: item.children.map((child) =>
        remapPageTransferAssets(child, fragments, assetIds)
      ) as FolderTransferData["children"],
    };
  }
  if (item.type === "page") {
    const socialImageAssetId = item.page.meta.socialImageAssetId;
    const thumbnailAssetId = item.page.marketplace?.thumbnailAssetId;
    return {
      ...item,
      rootFragment: fragments.get(item.rootFragment) ?? item.rootFragment,
      bodyFragment: fragments.get(item.bodyFragment) ?? item.bodyFragment,
      page: {
        ...item.page,
        marketplace:
          item.page.marketplace === undefined
            ? undefined
            : {
                ...item.page.marketplace,
                thumbnailAssetId: remapAssetId(thumbnailAssetId),
              },
        meta: {
          ...item.page.meta,
          socialImageAssetId: remapAssetId(socialImageAssetId),
        },
      },
    };
  }
  const socialImageAssetId = item.template.meta.socialImageAssetId;
  return {
    ...item,
    rootFragment: fragments.get(item.rootFragment) ?? item.rootFragment,
    bodyFragment: fragments.get(item.bodyFragment) ?? item.bodyFragment,
    template: {
      ...item.template,
      meta: {
        ...item.template.meta,
        socialImageAssetId: remapAssetId(socialImageAssetId),
      },
    },
  };
};

const handleCopyPage = () => {
  const target = getPageActionTarget();
  if (target?.type === "page") {
    return copyPageData(target.id);
  }
  if (target?.type === "folder") {
    return copyFolderData(target.id);
  }
  if (target?.type === "template") {
    return copyTemplateData(target.id);
  }
};

const hasWebstudioDataChanged = (
  before: ReturnType<typeof getWebstudioData>,
  after: ReturnType<typeof getWebstudioData>
) =>
  before.pages !== after.pages ||
  before.instances !== after.instances ||
  before.props !== after.props ||
  before.styles !== after.styles ||
  before.styleSources !== after.styleSources ||
  before.styleSourceSelections !== after.styleSourceSelections ||
  before.dataSources !== after.dataSources ||
  before.resources !== after.resources ||
  before.breakpoints !== after.breakpoints ||
  before.assets !== after.assets ||
  before.assetFolders !== after.assetFolders;

const copyTransferItem = (
  rawItem: PageTransferItem,
  data: ReturnType<typeof getWebstudioData>,
  refreshItem?: (
    latestData: ReturnType<typeof getWebstudioData>
  ) => PageTransferItem | undefined
): string | Promise<string | undefined> => {
  const projectId = $project.get()?.id;
  const hasAuthToken = Boolean(builderApi.hasPageCopyAuthToken());
  const hasRenderedScope = hasRenderedPageScope(
    rawItem,
    $selectedPage.get()?.id
  );
  const item = preparePageTransferItemSync({
    item: rawItem,
    projectId,
    assets: data.assets,
  });
  const sourcePageItems = collectPageTransferItems(item);
  const hasAssets = sourcePageItems.some(
    (entry) =>
      entry.rootFragment.assets.length > 0 ||
      entry.bodyFragment.assets.length > 0
  );
  const hasAssetsQuery = hasPageCopyAssetsQuery(item);
  const hasDynamicContentSource = sourcePageItems.some((entry) =>
    [entry.rootFragment, entry.bodyFragment].some(hasDynamicContentBlockSource)
  );
  if (
    projectId === undefined ||
    (!hasAuthToken &&
      hasAssets === false &&
      hasAssetsQuery === false &&
      hasDynamicContentSource === false)
  ) {
    return stringify(
      item,
      data.assetFolders,
      projectId === undefined ? undefined : { projectId, hasRenderedScope }
    );
  }
  if (
    hasDynamicContentSource &&
    hasRenderedScope === false &&
    hasUnsupportedDynamicContentSource(sourcePageItems, data.assets)
  ) {
    // Unrendered dynamic Content Blocks without a transferable static Assets
    // query cannot produce a complete grant; keep same-project paste working
    // and conservatively block cross-project transfer.
    return stringify(item, data.assetFolders, {
      projectId,
      grantError: dynamicDependencyUnsupported,
      hasRenderedScope,
    });
  }
  return (async () => {
    let currentRawItem = rawItem;
    let currentData = data;
    let currentItem = item;
    let currentHasRenderedScope = hasRenderedScope;
    let grantError: string | undefined;
    let authorized:
      | Awaited<ReturnType<typeof builderApi.issuePageClipboardGrant>>
      | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      authorized = await builderApi
        .issuePageClipboardGrant({
          projectId,
          item: currentItem,
          sourceCatalog: currentData,
        })
        .catch<undefined>((error: unknown) => {
          grantError = toGrantIssueErrorCode(error);
          return undefined;
        });
      if ($project.get()?.id !== projectId) {
        throw new Error("PAGE_COPY_SOURCE_STALE");
      }
      const latestData = getWebstudioData();
      if (hasWebstudioDataChanged(currentData, latestData) === false) {
        break;
      }
      const refreshed = refreshItem?.(latestData);
      if (refreshed === undefined || attempt === 1) {
        authorized = undefined;
        grantError = "PAGE_COPY_SOURCE_STALE";
        break;
      }
      currentRawItem = refreshed;
      currentData = latestData;
      currentHasRenderedScope = hasRenderedPageScope(
        currentRawItem,
        $selectedPage.get()?.id
      );
      currentItem = preparePageTransferItemSync({
        item: currentRawItem,
        projectId,
        assets: currentData.assets,
      });
      grantError = undefined;
    }
    return stringify(currentItem, currentData.assetFolders, {
      projectId,
      grant: authorized?.grant,
      grantError,
      hasRenderedScope: currentHasRenderedScope,
      revision:
        authorized === undefined
          ? undefined
          : {
              buildId: authorized.buildId,
              version: authorized.version,
            },
    });
  })();
};

export const copyPageData = (pageId: Page["id"]) => {
  const data = getWebstudioData();
  const pageData = getPageCopyData(data, pageId);
  if (pageData === undefined) {
    return;
  }
  return copyTransferItem(pageData, data, (latest) =>
    getPageCopyData(latest, pageId)
  );
};

export const copyTemplateData = (templateId: PageTemplate["id"]) => {
  const data = getWebstudioData();
  const template = data.pages.pageTemplates?.get(templateId);
  if (template === undefined) {
    return;
  }
  return copyTransferItem(
    addTemplateType(createTemplateCopyData({ data, template }), data.assets),
    data,
    (latest) => {
      const nextTemplate = latest.pages.pageTemplates?.get(templateId);
      return nextTemplate === undefined
        ? undefined
        : addTemplateType(
            createTemplateCopyData({ data: latest, template: nextTemplate }),
            latest.assets
          );
    }
  );
};

export const copyFolderData = (folderId: Folder["id"]) => {
  const data = getWebstudioData();
  const folderData = createFolderCopyData({ data, folderId });
  if (folderData === undefined) {
    return;
  }
  return copyTransferItem(
    addFolderType(folderData, data.assets),
    data,
    (latest) => {
      const nextFolder = createFolderCopyData({ data: latest, folderId });
      return nextFolder === undefined
        ? undefined
        : addFolderType(nextFolder, latest.assets);
    }
  );
};

export const handlePastePage = async (
  clipboardData: string,
  targetFolderId?: Folder["id"],
  transferPage = transferBuilderPage
) => {
  const transferData = parsePageTransferData(clipboardData);
  if (transferData.owned === false) {
    return pasteIgnored;
  }
  if (transferData.valid === false) {
    return {
      success: false,
      error:
        "error" in transferData ? transferData.error : invalidPasteDataMessage,
    } as const;
  }
  const {
    sourceOrigin,
    assetPaths,
    sourceProjectId,
    sourceGrant,
    sourceGrantError,
    sourceRevision,
    hasRenderedScope,
    ...transferItem
  } = transferData.data;
  let item: PageTransferItem = transferItem;

  const pages = $pages.get();
  const folderId = targetFolderId ?? getDefaultTargetFolderId();
  if (
    pages === undefined ||
    folderId === undefined ||
    pages.folders.has(folderId) === false
  ) {
    return pasteHandled;
  }

  try {
    const targetData = getWebstudioData();
    const projectId = $project.get()?.id;
    if (projectId === undefined) {
      return pasteHandled;
    }
    const isSameProject =
      sourceProjectId === projectId && sourceOrigin === window.location.origin;
    const sourcePageItems = collectPageTransferItems(item);
    if (sourceOrigin !== undefined) {
      const assetIds = new Set(
        sourcePageItems.flatMap((item) => [
          ...item.rootFragment.assets.map((asset) => asset.id),
          ...item.bodyFragment.assets.map((asset) => asset.id),
        ])
      );
      const hasMissingMetaAsset = sourcePageItems.some((item) => {
        const metaAssetIds =
          item.type === "page"
            ? [
                item.page.meta.socialImageAssetId,
                item.page.marketplace?.thumbnailAssetId,
              ]
            : [item.template.meta.socialImageAssetId];
        return metaAssetIds.some(
          (assetId) => assetId !== undefined && assetIds.has(assetId) === false
        );
      });
      if (hasMissingMetaAsset) {
        return { success: false, error: invalidPasteDataMessage } as const;
      }
    }
    const conflicts = sourcePageItems.flatMap((item) =>
      detectFragmentTokenConflicts({
        fragment: mergeWebstudioFragments(item.rootFragment, item.bodyFragment),
        targetData,
      })
    );
    const conflictResolution = await resolveTokenConflicts(conflicts);
    if (conflictResolution === "cancel") {
      return pasteHandled;
    }
    const firstPageLikeItem = sourcePageItems[0];
    const rootStyleSession =
      firstPageLikeItem === undefined
        ? undefined
        : await resolveFragmentRootStyleConflictsSession(
            firstPageLikeItem.rootFragment,
            {
              allowKeepBoth: false,
              requireSelectedPage: false,
              applyResolutionToFragment: false,
            }
          );
    if (firstPageLikeItem !== undefined && rootStyleSession === undefined) {
      return pasteHandled;
    }
    let rootStyleConflictResolution =
      rootStyleSession?.resolution === "keepBoth"
        ? "ours"
        : rootStyleSession?.resolution;
    const hasAssets = sourcePageItems.some(
      (entry) =>
        entry.rootFragment.assets.length > 0 ||
        entry.bodyFragment.assets.length > 0
    );
    const hasAssetsQuery = hasPageCopyAssetsQuery(item);
    const hasDynamicContentSource = sourcePageItems.some((entry) =>
      [entry.rootFragment, entry.bodyFragment].some(
        hasDynamicContentBlockSource
      )
    );
    const isSameCloud =
      sourceOrigin !== undefined &&
      parseBuilderUrl(sourceOrigin).sourceOrigin ===
        parseBuilderUrl(window.location.origin).sourceOrigin;
    if (
      isSameProject === false &&
      (sourceGrant !== undefined ||
        sourceGrantError !== undefined ||
        hasAssetsQuery ||
        hasDynamicContentSource ||
        (hasAssets && isSameCloud && sourceProjectId !== undefined))
    ) {
      const failTransfer = (failure: ReturnType<typeof pageCopyFailure>) =>
        ({
          success: false,
          error: getPageCopyErrorMessage(failure.code),
          transfer: failure,
        }) as const;
      // Production whole-page transfer owns global progress after preflight checks;
      // injected test callbacks keep plugin-level progress tracking.
      const progress =
        transferPage === transferBuilderPage
          ? undefined
          : startGlobalProgress(10);
      try {
        const executeTransfer =
          transferPage === transferBuilderPage
            ? builderApi.transferPage
            : transferPage;
        const result = await executeTransfer({
          item,
          sourceOrigin,
          sourceGrant,
          sourceGrantError,
          sourceProjectId,
          sourceRevision,
          hasRenderedScope,
          projectId,
          targetFolderId: folderId,
          conflictResolution,
          rootStyleConflictResolution,
          ...(progress === undefined ? {} : { onProgress: progress.set }),
        });
        if (result.status !== "committed") {
          return failTransfer(result);
        }
        if (result.didReachBreakpointLimit) {
          builderApi.toast.warn(breakpointPasteLimitWarning);
        }
        builderApi.toast.success(
          item.type === "page"
            ? "Page pasted"
            : item.type === "template"
              ? "Template pasted"
              : "Folder pasted"
        );
        progress?.complete();
        return pasteHandled;
      } catch (error) {
        return failTransfer(pageCopyFailure(error, createPageCopyArtifacts()));
      } finally {
        progress?.fail();
      }
    }
    const progress =
      isSameProject === false && hasAssets
        ? startGlobalProgress(10)
        : undefined;
    try {
      const transferred = isSameProject
        ? {
            success: true as const,
            fragments: new Map<WebstudioFragment, WebstudioFragment>(),
            assetIds: new Map<string, string>(),
            assets: new Map<string, Asset>(),
          }
        : await transferFragmentAssets({
            sourceOrigin: sourceOrigin ?? window.location.origin,
            projectId,
            fragments: sourcePageItems.flatMap((item) => [
              item.rootFragment,
              item.bodyFragment,
            ]),
            importAssets: builderApi.importAssets,
            onProgress: (value) =>
              progress?.set(mapUploadProgress(value, 10, 70)),
          });
      if (transferred.success === false) {
        return transferred;
      }
      if ($project.get()?.id !== projectId) {
        return {
          success: false,
          error: "Project changed while pasting.",
        } as const;
      }
      progress?.set(70);
      if (sourceOrigin !== undefined) {
        const sourceAssets = new Map(
          sourcePageItems.flatMap((item) =>
            [item.rootFragment, item.bodyFragment].flatMap((fragment) =>
              fragment.assets.map((asset) => [asset.id, asset] as const)
            )
          )
        );
        try {
          const { skippedInvalidAssetIds } =
            await builderApi.rewriteTransferredDocumentAssetReferences({
              sourceOrigin,
              projectId,
              sourceAssets: Array.from(sourceAssets.values()),
              sourceAssetPaths: assetPaths,
              importedAssets: transferred.assets,
            });
          if (skippedInvalidAssetIds.length > 0) {
            builderApi.toast.warn(
              "Some invalid content files were copied unchanged. Open them to review their diagnostics."
            );
          }
        } catch {
          return {
            success: false,
            error:
              "Could not update Asset references in the copied content files.",
          } as const;
        }
      }
      if ($project.get()?.id !== projectId) {
        return {
          success: false,
          error: "Project changed while pasting.",
        } as const;
      }
      progress?.set(90);
      item = remapPageTransferAssets(
        item,
        transferred.fragments,
        transferred.assetIds
      );
      const remappedFirstPageLikeItem = collectPageTransferItems(item)[0];
      if (
        remappedFirstPageLikeItem !== undefined &&
        rootStyleSession !== undefined
      ) {
        const revalidated =
          await revalidateFragmentRootStyleConflictsBeforeInsert({
            fragment: remappedFirstPageLikeItem.rootFragment,
            session: rootStyleSession,
            importedAssets: transferred.assets,
          });
        if (revalidated === undefined) {
          return pasteHandled;
        }
        rootStyleConflictResolution =
          revalidated.resolution === "keepBoth"
            ? "ours"
            : revalidated.resolution;
      }
      const result = executeRuntimeMutation({
        id: "pageTransfer.insert",
        input: {
          item,
          targetFolderId: folderId,
          projectId,
          conflictResolution,
          rootStyleConflictResolution,
        },
      });
      if (result?.result.didReachBreakpointLimit) {
        builderApi.toast.warn(breakpointPasteLimitWarning);
      }
      const newId = result?.result.id;
      if (newId) {
        builderApi.toast.success(
          item.type === "page"
            ? "Page pasted"
            : item.type === "template"
              ? "Template pasted"
              : "Folder pasted"
        );
        progress?.complete();
        return pasteHandled;
      }

      progress?.complete();
      return pasteHandled;
    } finally {
      progress?.fail();
    }
  } catch (error) {
    if (error instanceof BuilderRuntimeError) {
      return {
        success: false,
        error: error.message,
      } as const;
    }
    return pasteHandled;
  }
};

export const pageText: Plugin = {
  name: "page-text",
  mimeType: "text/plain",
  onCopy: handleCopyPage,
  onPaste: (clipboardData) => handlePastePage(clipboardData),
};
