/**
 * Manages the live lifecycle between connected Asset documents and canvas
 * instances: materialization, persistence, template refresh, and cleanup.
 */
import {
  $externalContentHistory,
  recordExternalContentHistory,
} from "./external-content-history";
import {
  createCanonicalAssetPath,
  createMarkdownFrontmatterDiagnostics,
  parseMdxDocumentRecovering,
  replaceMdxFrontmatter,
  serializeMdxDocument,
  type MdxDocument,
} from "@webstudio-is/content-engine/mdx";
import {
  compileDocumentSourceGraph,
  extractMarkdownFrontmatter,
  createDocumentSourceUrl,
  createUniqueAssetIdsByPath,
  discoverAssetValueReferences,
  DocumentGraphError,
  DocumentSourceCompilationError,
  getDocumentGraphClosure,
  resolveDocumentGraphProperties,
  type AssetValueReference,
  type DocumentFormat,
} from "@webstudio-is/content-engine";
import {
  extractWebstudioFragment,
  adoptMdxAuthoredContentFragment,
  createEmptyWebstudioFragment,
  assertMdxTemplateContainerCount,
  materializeMdxSource,
  mergeWebstudioFragments,
  MdxAuthoredContentConflictError,
  omitTransientEmptyMarkdownDrafts,
  rebaseMdxAuthoredContent,
  createMdxScopeIdGenerator,
  type MaterializedMdxAuthoredContentRoot,
  type MdxTemplateInsertion,
} from "@webstudio-is/project-build/runtime";
import {
  blockTemplateComponent,
  ROOT_INSTANCE_ID,
  createAssetContentRevision,
  createAssetFolderHierarchy,
  formatAssetName,
  findContentBlockBodyContainerPaths,
  findContentBlockTemplateContainers,
  createContentBlockExternalContentIdentity,
  toAssetReferenceRuntimeData,
  type ContentBlockDiagnostic,
  type Instance,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import type {
  AssetContentSession,
  AssetContentSessionState,
} from "@webstudio-is/content-engine/asset-content-session";
import { getAssetContentBridge } from "./asset-content-bridge.client";
import {
  $externalContentRoots,
  $externalContentAssetStatuses,
  clearExternalContentTemplateInsertions,
  getAffectedExternalContentTemplateRootKeys,
  getExternalContentRoots,
  publishExternalContentTemplateMutation,
  registerExternalContentRoot,
  subscribeExternalContentMutations,
  subscribeExternalContentTemplateMutations,
  updateExternalContentTemplateMaterializationError,
} from "./external-content-mutations";
import {
  getExternalContentFragmentOwnership,
  getExternalContentFragmentRecords,
} from "./external-content-persistence";
import type { BuilderPatchChange } from "@webstudio-is/project-build/contracts";
import { getWebstudioData } from "./instance-utils/data";
import {
  externalContentSyncStore,
  serverSyncStore,
  subscribeServerSyncReverts,
} from "./sync/sync-stores";
import { createSyncChangesFromBuilderPatchPayload } from "./sync/builder-patch";
import { $project } from "./sync/data-stores";
import {
  isRepeatedContentBlockOccurrence,
  parseContentBlockRenderScope,
} from "./content-block-source-utils";
import {
  getFrontmatterWriteTarget,
  setObjectPathValue,
  type FrontmatterSource,
} from "./content-block-document";

type RootEntry = {
  key: string;
  projectId: string;
  assetId: string;
  sourceBlockInstanceId: string;
  blockInstanceId: string;
  sourceContentInstanceId: string;
  contentInstanceId: string;
  renderScope: string;
  root: MaterializedMdxAuthoredContentRoot;
  installedFragment: WebstudioFragment;
  transientInstanceIds: ReadonlySet<string>;
  diagnostics: readonly ContentBlockDiagnostic[];
  includeUnresolvedTemplatePlaceholders: boolean;
  unregisterMutationRoot: () => void;
  references: number;
  openVersion: number;
  templateVersion: number;
  templateRematerialization?: Promise<void>;
  saveRevision: number;
  dependencyAssetIds: ReadonlySet<string>;
  frontmatterSources?: readonly FrontmatterSource[];
};

type AssetQueue = {
  projectId: string;
  assetId: string;
  pendingSnapshots: number;
  serialization: Promise<void>;
  failedUpdate?: AssetUpdate;
  failedPreservedRootKey?: string;
  latestDocument?: Readonly<{ source: string; document: MdxDocument }>;
  parsed?: Readonly<{
    source: string;
    result: ReturnType<typeof parseMdxDocumentRecovering>;
  }>;
  preservedRootKey?: string;
  error?: Error;
  listeners: Set<(error: Error | undefined) => void>;
};

type PreparedAssetUpdate =
  | string
  | Readonly<{
      source: string;
      document?: MdxDocument;
      afterSave?: () => void;
    }>
  | undefined;
type AssetUpdate = (
  state: AssetContentSessionState,
  latestDocument: MdxDocument | undefined
) => PreparedAssetUpdate | Promise<PreparedAssetUpdate>;

type MarkdownFrontmatterDiagnostic = Awaited<
  ReturnType<typeof createMarkdownFrontmatterDiagnostics>
>[number];

class ExternalContentFrontmatterDiagnosticsError extends Error {
  readonly assetId: string;
  readonly path: string;
  readonly diagnostics: readonly MarkdownFrontmatterDiagnostic[];

  constructor({
    assetId,
    path,
    diagnostics,
  }: {
    assetId: string;
    path: string;
    diagnostics: readonly MarkdownFrontmatterDiagnostic[];
  }) {
    super(`Frontmatter validation failed for ${path}`);
    this.name = "ExternalContentFrontmatterDiagnosticsError";
    this.assetId = assetId;
    this.path = path;
    this.diagnostics = diagnostics;
  }
}

const findExternalContentFrontmatterDiagnostics = (error: unknown) => {
  const visited = new Set<unknown>();
  let cause = error;
  while (cause !== undefined && visited.has(cause) === false) {
    if (cause instanceof ExternalContentFrontmatterDiagnosticsError) {
      return cause;
    }
    visited.add(cause);
    cause = cause instanceof Error ? cause.cause : undefined;
  }
};

const roots = new Map<string, RootEntry>();
const rootOpenGenerations = new Map<
  string,
  Readonly<{ projectId: string; value: number }>
>();
const assetQueues = new Map<string, AssetQueue>();
const subscribedSessions = new WeakSet<AssetContentSession>();
const getAssetQueueKey = (projectId: string, assetId: string) =>
  JSON.stringify([projectId, assetId]);
const publishAssetSaveStatus = ({
  projectId,
  assetId,
  status,
  queue,
}: {
  projectId: string;
  assetId: string;
  status: AssetContentSessionState["status"] | undefined;
  queue?: AssetQueue;
}) => {
  const key = getAssetQueueKey(projectId, assetId);
  const next = new Map($externalContentAssetStatuses.get());
  const visibleStatus = queue?.error
    ? "failed"
    : status === "failed" || status === "conflicting"
      ? status
      : (queue?.pendingSnapshots ?? 0) > 0
        ? "pending"
        : status;
  if (
    (visibleStatus === "saved" || visibleStatus === undefined
      ? undefined
      : visibleStatus) === next.get(key)
  ) {
    return;
  }
  if (visibleStatus === "saved" || visibleStatus === undefined) {
    next.delete(key);
  } else {
    next.set(key, visibleStatus);
  }
  $externalContentAssetStatuses.set(next);
};
const getRootKey = (
  projectId: string,
  sourceBlockInstanceId: string,
  renderScope: string
) => JSON.stringify([projectId, sourceBlockInstanceId, renderScope]);

const settleProjectAssetQueues = async (projectId: string) => {
  while (true) {
    const queues = Array.from(assetQueues.values()).filter(
      (queue) => queue.projectId === projectId
    );
    const serializations = queues.map((queue) => queue.serialization);
    await Promise.all(serializations);
    await waitForTemplateRematerialization(projectId);
    const currentQueues = Array.from(assetQueues.values()).filter(
      (queue) => queue.projectId === projectId
    );
    if (
      currentQueues.length === queues.length &&
      currentQueues.every(
        (queue, index) =>
          queue === queues[index] &&
          queue.serialization === serializations[index]
      )
    ) {
      const failed = currentQueues.find((queue) => queue.error !== undefined);
      if (failed?.error !== undefined) {
        throw failed.error;
      }
      const templateMaterializationError =
        getTemplateMaterializationError(projectId);
      if (templateMaterializationError !== undefined) {
        throw templateMaterializationError;
      }
      return currentQueues;
    }
  }
};

const getAssetQueue = (projectId: string, assetId: string) => {
  const key = getAssetQueueKey(projectId, assetId);
  let queue = assetQueues.get(key);
  if (queue === undefined) {
    queue = {
      projectId,
      assetId,
      pendingSnapshots: 0,
      serialization: Promise.resolve(),
      listeners: new Set(),
    };
    assetQueues.set(key, queue);
  }
  return queue;
};

const parseAssetSource = (
  projectId: string,
  assetId: string,
  source: string
) => {
  const queue = getAssetQueue(projectId, assetId);
  if (queue.parsed?.source === source) {
    return queue.parsed.result;
  }
  const result = parseMdxDocumentRecovering({ source });
  queue.parsed = { source, result };
  return result;
};

const publishAssetQueueError = (queue: AssetQueue) => {
  const current = getExternalContentRoots();
  const next = new Map(current);
  const persistenceError = queue.error?.message;
  let changed = false;
  for (const [key, root] of current) {
    if (
      root.projectId === queue.projectId &&
      root.assetId === queue.assetId &&
      root.persistenceError !== persistenceError
    ) {
      next.set(key, { ...root, persistenceError });
      changed = true;
    }
  }
  if (changed) {
    $externalContentRoots.set(next);
  }
  for (const listener of queue.listeners) {
    listener(queue.error);
  }
};

const getTemplateMaterializationError = (
  projectId: string,
  assetId?: string
) => {
  for (const root of getExternalContentRoots().values()) {
    if (
      root.projectId === projectId &&
      (assetId === undefined || root.assetId === assetId) &&
      root.templateMaterializationError !== undefined
    ) {
      return new Error(root.templateMaterializationError);
    }
  }
};

const getTemplateMaterializationRootKeys = (
  projectId: string,
  assetId: string
) =>
  Array.from(getExternalContentRoots())
    .filter(
      ([, root]) =>
        root.projectId === projectId &&
        root.assetId === assetId &&
        root.templateMaterializationError !== undefined
    )
    .map(([key]) => key);

const getPreservedRootKey = (
  queue: AssetQueue | undefined,
  state: AssetContentSessionState
) => {
  if (
    queue?.latestDocument !== undefined &&
    queue.latestDocument.source === state.source
  ) {
    return queue.preservedRootKey;
  }
  if (queue !== undefined) {
    queue.preservedRootKey = undefined;
    queue.latestDocument = undefined;
  }
};

const getAuthoredChildren = (entry: RootEntry) => {
  const data = getWebstudioData();
  const content = data.instances.get(entry.contentInstanceId);
  if (entry.contentInstanceId !== entry.blockInstanceId) {
    return content?.children ?? [];
  }
  return (content?.children ?? []).filter(
    (child) =>
      child.type !== "id" ||
      data.instances.get(child.value)?.component !== blockTemplateComponent
  );
};

const getMutationRootChildren = (
  entry: RootEntry,
  authoredChildren = getAuthoredChildren(entry)
) => {
  if (entry.contentInstanceId !== entry.blockInstanceId) {
    return authoredChildren;
  }
  const data = getWebstudioData();
  const block =
    data.instances.get(entry.blockInstanceId) ??
    data.instances.get(entry.sourceBlockInstanceId);
  const templateChildren =
    block === undefined
      ? []
      : findContentBlockTemplateContainers({
          blockInstance: block,
          instances: data.instances,
        }).map(({ id }) => ({ type: "id" as const, value: id }));
  return [...templateChildren, ...authoredChildren];
};

const getTemplateSnapshot = (entry: RootEntry) => {
  const data = getWebstudioData();
  const sourceBlock = data.instances.get(entry.sourceBlockInstanceId);
  const templateContainers =
    sourceBlock === undefined
      ? []
      : findContentBlockTemplateContainers({
          blockInstance: sourceBlock,
          instances: data.instances,
        });
  const templateFragment = mergeWebstudioFragments(
    templateContainers.map(({ id }) => id),
    templateContainers.map(({ id }) => extractWebstudioFragment(data, id)),
    data.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values
  );
  return {
    containerIds: templateContainers.map(({ id }) => id),
    ownership: getExternalContentFragmentOwnership(templateFragment),
  };
};

const registerMutationRoot = (
  entry: RootEntry,
  fragment: WebstudioFragment
) => {
  const owned = getExternalContentFragmentOwnership(fragment);
  const templateSnapshot = getTemplateSnapshot(entry);
  const instanceSelector = parseContentBlockRenderScope(entry.renderScope);
  const unregisterRoot = registerExternalContentRoot(entry.key, {
    sourceBlockInstanceId: entry.sourceBlockInstanceId,
    sourceRenderScope: entry.renderScope,
    blockInstanceId: entry.blockInstanceId,
    sourceContentInstanceId: entry.sourceContentInstanceId,
    contentInstanceId: entry.contentInstanceId,
    renderScope:
      entry.blockInstanceId === entry.sourceBlockInstanceId ||
      instanceSelector === undefined
        ? entry.renderScope
        : JSON.stringify([entry.blockInstanceId, ...instanceSelector.slice(1)]),
    instanceIds: owned.instances,
    propIds: owned.props,
    ownership: owned,
    templateContainerIds: templateSnapshot.containerIds,
    templateOwnership: templateSnapshot.ownership,
    mutationRevision: 0,
    projectId: entry.projectId,
    assetId: entry.assetId,
    dependencyAssetIds: new Set(entry.dependencyAssetIds),
    identity: entry.root.identity,
    diagnostics: entry.diagnostics,
    document: entry.root.document,
    frontmatter:
      entry.root.resolvedFrontmatter ??
      entry.root.document.frontmatter.properties,
    transientInstanceIds: entry.transientInstanceIds,
    frontmatterSources: entry.frontmatterSources,
  });
  const unregisterWriter = getAssetContentBridge().registerFrontmatterWriter({
    rootKey: entry.key,
    projectId: entry.projectId,
    assetId: entry.assetId,
    update: updateExternalContentFrontmatter,
  });
  entry.unregisterMutationRoot = () => {
    unregisterRoot();
    unregisterWriter();
  };
};

const installRoot = ({
  entry,
  root,
  diagnostics,
}: {
  entry: RootEntry;
  root: MaterializedMdxAuthoredContentRoot;
  diagnostics: readonly ContentBlockDiagnostic[];
}) => {
  const data = getWebstudioData();
  const sourceBlock = data.instances.get(entry.sourceBlockInstanceId);
  if (sourceBlock === undefined) {
    return false;
  }
  const installedFragment = root.fragment;
  const transientInstanceIds = new Set(
    entry.includeUnresolvedTemplatePlaceholders
      ? root.provenance.unresolvedTemplates.map(({ markerId }) => markerId)
      : []
  );
  const nextOwned = getExternalContentFragmentOwnership(installedFragment);
  const payload: BuilderPatchChange[] = [];

  if (entry.blockInstanceId !== entry.sourceBlockInstanceId) {
    const scopedBlock = {
      ...sourceBlock,
      id: entry.blockInstanceId,
      children:
        entry.contentInstanceId === entry.blockInstanceId
          ? getMutationRootChildren(entry, [])
          : sourceBlock.children,
    };
    payload.push({
      namespace: "instances",
      patches: [
        {
          op: data.instances.has(entry.blockInstanceId) ? "replace" : "add",
          path: [entry.blockInstanceId],
          value: scopedBlock,
        },
      ],
    });
    if (entry.contentInstanceId !== entry.blockInstanceId) {
      const sourceContent = data.instances.get(entry.sourceContentInstanceId);
      if (sourceContent === undefined) {
        return false;
      }
      payload.push({
        namespace: "instances",
        patches: [
          {
            op: data.instances.has(entry.contentInstanceId) ? "replace" : "add",
            path: [entry.contentInstanceId],
            value: {
              ...sourceContent,
              id: entry.contentInstanceId,
              children: [],
            },
          },
        ],
      });
    }
  }

  for (const [namespace, records] of getExternalContentFragmentRecords(
    entry.installedFragment
  )) {
    const nextIds = nextOwned[namespace] ?? new Set();
    const patches = records
      .filter(({ key }) => nextIds.has(key) === false)
      .map(({ key }) => ({ op: "remove" as const, path: [key] }));
    if (patches.length > 0) {
      payload.push({ namespace, patches });
    }
  }

  for (const [namespace, records] of getExternalContentFragmentRecords(
    installedFragment
  )) {
    const current = data[namespace] as ReadonlyMap<string, unknown>;
    const patches = records.map(({ key, value }) => ({
      op: current.has(key) ? ("replace" as const) : ("add" as const),
      path: [key],
      value,
    }));
    if (patches.length > 0) {
      payload.push({ namespace, patches });
    }
  }

  payload.push({
    namespace: "instances",
    patches: [
      {
        op: "replace",
        path: [entry.contentInstanceId, "children"],
        value: getMutationRootChildren(entry, installedFragment.children),
      },
    ],
  });

  externalContentSyncStore.createTransactionFromChanges(
    createSyncChangesFromBuilderPatchPayload({ data, payload })
  );
  entry.root = root;
  entry.installedFragment = installedFragment;
  entry.transientInstanceIds = transientInstanceIds;
  entry.diagnostics = diagnostics;
  registerMutationRoot(entry, installedFragment);
  updateExternalContentTemplateMaterializationError({
    key: entry.key,
    error: undefined,
  });
  return true;
};

const uninstallRoot = (entry: RootEntry) => {
  const data = getWebstudioData();
  const payload: BuilderPatchChange[] = [];
  const content = data.instances.get(entry.contentInstanceId);
  const owned = getExternalContentFragmentOwnership(entry.installedFragment);
  if (
    content !== undefined &&
    entry.blockInstanceId === entry.sourceBlockInstanceId
  ) {
    const retainedChildren = content.children.filter(
      (child) =>
        child.type !== "id" || owned.instances.has(child.value) === false
    );
    if (retainedChildren.length !== content.children.length) {
      payload.push({
        namespace: "instances",
        patches: [
          {
            op: "replace",
            path: [entry.contentInstanceId, "children"],
            value: retainedChildren,
          },
        ],
      });
    }
  }
  for (const [namespace, records] of getExternalContentFragmentRecords(
    entry.installedFragment
  )) {
    const current = data[namespace] as ReadonlyMap<string, unknown>;
    const patches = records
      .filter(({ key }) => current.has(key))
      .map(({ key }) => ({ op: "remove" as const, path: [key] }));
    if (patches.length > 0) {
      payload.push({ namespace, patches });
    }
  }
  if (entry.blockInstanceId !== entry.sourceBlockInstanceId) {
    if (entry.contentInstanceId !== entry.blockInstanceId) {
      payload.push({
        namespace: "instances",
        patches: [{ op: "remove", path: [entry.contentInstanceId] }],
      });
    }
    payload.push({
      namespace: "instances",
      patches: [{ op: "remove", path: [entry.blockInstanceId] }],
    });
  }
  if (payload.length > 0) {
    externalContentSyncStore.createTransactionFromChanges(
      createSyncChangesFromBuilderPatchPayload({ data, payload })
    );
  }
};

const createExternalContentIdentity = (
  entry: RootEntry,
  sourceState: AssetContentSessionState
) =>
  createContentBlockExternalContentIdentity({
    blockInstanceId: entry.sourceBlockInstanceId,
    asset: sourceState.asset,
    renderScope: entry.renderScope,
  });

const getDocumentFormat = (format: string): DocumentFormat | undefined => {
  const normalized = format.toLowerCase();
  if (normalized === "md") {
    return "markdown";
  }
  if (normalized === "mdx" || normalized === "json") {
    return normalized;
  }
};

const resolveExternalContentFrontmatter = async (
  entry: RootEntry,
  sourceState: AssetContentSessionState
) => {
  entry.frontmatterSources = undefined;
  const data = getWebstudioData();
  const hierarchy = createAssetFolderHierarchy(data.assetFolders ?? new Map());
  const assets = Array.from(data.assets.values());
  const getPath = (asset: (typeof assets)[number]) =>
    createCanonicalAssetPath({
      name: formatAssetName(asset),
      folderNames: hierarchy.getPath(asset.folderId).map(({ name }) => name),
    });
  const assetPaths = assets.map((asset) => ({
    id: asset.id,
    path: getPath(asset),
  }));
  const assetPathsById = new Map(
    assetPaths.map(({ id, path }) => [id, path] as const)
  );
  const assetIdsByPath = createUniqueAssetIdsByPath(assetPaths);
  const documentAssets = assets.flatMap((asset) => {
    const format = getDocumentFormat(asset.format);
    return asset.type === "file" && format !== undefined
      ? [{ asset, format, path: getPath(asset) }]
      : [];
  });
  if (
    documentAssets.some(({ asset }) => asset.id === entry.assetId) === false
  ) {
    return;
  }
  const documentAssetIds = new Set(documentAssets.map(({ asset }) => asset.id));
  const structuredAssetIds = new Set(
    assets
      .filter(({ id }) => documentAssetIds.has(id) === false)
      .map(({ id }) => id)
  );
  const session = getSession(entry.projectId);
  const referencesByDocumentId = new Map<string, AssetValueReference[]>();
  const frontmatterSources: FrontmatterSource[] = [];
  const getReferencedAssetIds = (documentIds: Iterable<string>) =>
    Array.from(documentIds).flatMap((id) =>
      (referencesByDocumentId.get(id) ?? []).map(({ assetId }) => assetId)
    );
  const encoder = new TextEncoder();
  let graph: Awaited<ReturnType<typeof compileDocumentSourceGraph>>;
  try {
    graph = await compileDocumentSourceGraph({
      documents: documentAssets.map(({ asset, format, path }) => ({
        id: asset.id,
        documentUrl: createDocumentSourceUrl(path),
        revision: createAssetContentRevision({
          storageName: asset.name,
          updatedAt: asset.updatedAt ?? asset.createdAt,
          size: asset.size,
        }),
        contentRef: asset.name,
        format,
        source: {
          async *[Symbol.asyncIterator]() {
            const source =
              asset.id === entry.assetId
                ? sourceState.source
                : (await session.open(asset.id)).source;
            const diagnostics =
              await createMarkdownFrontmatterDiagnostics(source);
            if (diagnostics.length > 0) {
              throw new ExternalContentFrontmatterDiagnosticsError({
                assetId: asset.id,
                path,
                diagnostics,
              });
            }
            yield encoder.encode(source);
          },
        },
      })),
      rootIds: [entry.assetId],
      ignoredReferenceUrls: new Set(
        assets
          .filter(({ id }) => documentAssetIds.has(id) === false)
          .map((asset) => createDocumentSourceUrl(getPath(asset)))
      ),
      onDocumentProperties: ({ id, properties }) => {
        const sourcePath = assetPathsById.get(id);
        if (sourcePath !== undefined) {
          const document = documentAssets.find(({ asset }) => asset.id === id);
          if (document?.format === "markdown" || document?.format === "mdx") {
            frontmatterSources.push({
              assetId: id,
              documentUrl: createDocumentSourceUrl(sourcePath),
              properties,
            });
          }
          referencesByDocumentId.set(
            id,
            discoverAssetValueReferences({
              properties,
              sourcePath,
              assetIdsByPath,
              structuredAssetIds,
            })
          );
        }
      },
    });
  } catch (error) {
    let failedDocumentIds: readonly string[] = [];
    if (
      error instanceof DocumentSourceCompilationError &&
      error.documentId !== undefined
    ) {
      failedDocumentIds = [error.documentId];
    } else if (error instanceof DocumentGraphError) {
      failedDocumentIds = error.documentIds;
    }
    entry.dependencyAssetIds = new Set([
      entry.assetId,
      ...failedDocumentIds.filter((id) => documentAssetIds.has(id)),
      ...referencesByDocumentId.keys(),
      ...getReferencedAssetIds(referencesByDocumentId.keys()),
    ]);
    throw error;
  }
  const graphNodes = getDocumentGraphClosure({
    graph,
    rootIds: [entry.assetId],
  });
  entry.dependencyAssetIds = new Set([
    ...graphNodes.map(({ id }) => id),
    ...getReferencedAssetIds(graphNodes.map(({ id }) => id)),
  ]);
  const runtimeAssets = Object.fromEntries(
    assets.map((asset) => [
      asset.id,
      toAssetReferenceRuntimeData(asset, window.location.origin),
    ])
  );
  const properties = await resolveDocumentGraphProperties({
    graph,
    rootId: entry.assetId,
    assetValueReferences: Object.fromEntries(referencesByDocumentId),
    runtimeAssets,
    load: async (node) => {
      if (node.format === undefined) {
        throw new Error(`Document ${node.id} has no format`);
      }
      return {
        format: node.format,
        revision: node.revision,
        source:
          node.id === entry.assetId
            ? sourceState.source
            : (await session.open(node.id)).source,
      };
    },
  });
  entry.frontmatterSources = frontmatterSources;
  return properties;
};

const createBuilderUnresolvedTemplateInstance = ({
  markerId,
  templateName,
}: {
  markerId: string;
  templateName: string;
}) => ({
  type: "instance" as const,
  id: markerId,
  component: "ws:element",
  tag: "div",
  label: `Missing template: ${templateName}`,
  children: [
    {
      type: "text" as const,
      value: `Missing template: ${templateName}`,
    },
  ],
});

const materialize = async ({
  entry,
  sourceState,
}: {
  entry: RootEntry;
  sourceState: AssetContentSessionState;
}) => {
  const data = getWebstudioData();
  const parsed = await parseAssetSource(
    entry.projectId,
    entry.assetId,
    sourceState.source
  );
  const result = await materializeMdxSource({
    source: sourceState.source,
    identity: createExternalContentIdentity(entry, sourceState),
    data,
    metas: componentMetas,
    projectId: entry.projectId,
    parsed: { source: sourceState.source, result: parsed },
    createUnresolvedTemplateInstance:
      entry.includeUnresolvedTemplatePlaceholders
        ? createBuilderUnresolvedTemplateInstance
        : undefined,
  });
  try {
    const resolved = await resolveExternalContentFrontmatter(
      entry,
      sourceState
    );
    if (resolved !== undefined) {
      return {
        ...result,
        root: { ...result.root, resolvedFrontmatter: resolved },
      };
    }
  } catch (error) {
    const frontmatterError = findExternalContentFrontmatterDiagnostics(error);
    if (frontmatterError !== undefined) {
      return {
        ...result,
        diagnostics: [
          ...result.diagnostics,
          ...frontmatterError.diagnostics.map(
            (diagnostic): ContentBlockDiagnostic => ({
              code: "invalid-mdx",
              severity: "error",
              blockInstanceId: entry.sourceBlockInstanceId,
              assetId: frontmatterError.assetId,
              renderScope: entry.renderScope,
              message: `${frontmatterError.path}: ${diagnostic.message}`,
              ...(diagnostic.line === undefined ||
              diagnostic.column === undefined
                ? {}
                : {
                    sourceRange: {
                      start: {
                        line: diagnostic.line,
                        column: diagnostic.column,
                      },
                      end: {
                        line: diagnostic.line,
                        column: diagnostic.column,
                      },
                    },
                  }),
            })
          ),
        ],
      };
    }
    const diagnostic: ContentBlockDiagnostic = {
      code: "invalid-mdx",
      severity: "error",
      blockInstanceId: entry.sourceBlockInstanceId,
      assetId: entry.assetId,
      renderScope: entry.renderScope,
      message:
        error instanceof Error
          ? `Unable to resolve frontmatter references: ${error.message}`
          : "Unable to resolve frontmatter references",
    };
    return {
      ...result,
      diagnostics: [...result.diagnostics, diagnostic],
    };
  }
  return result;
};

const rematerializeAsset = async (
  projectId: string,
  assetId: string,
  sourceState: AssetContentSessionState,
  preservedRootKey?: string
) => {
  const preservedEntry =
    preservedRootKey === undefined ? undefined : roots.get(preservedRootKey);
  if (
    preservedEntry?.projectId === projectId &&
    preservedEntry.assetId === assetId
  ) {
    // This is our own document's save acknowledgment. Advance its revision
    // before async parsing so the next local edit does not look like a conflict.
    const version = ++preservedEntry.openVersion;
    preservedEntry.root = {
      ...preservedEntry.root,
      identity: createExternalContentIdentity(preservedEntry, sourceState),
    };
    registerMutationRoot(preservedEntry, preservedEntry.installedFragment);
    const result = await materialize({ entry: preservedEntry, sourceState });
    if (
      roots.get(preservedEntry.key) === preservedEntry &&
      preservedEntry.openVersion === version
    ) {
      // Preserve the synchronously edited fragment and refresh only the
      // source-owned state that does not participate in the current selection.
      preservedEntry.diagnostics = result.diagnostics;
      registerMutationRoot(preservedEntry, preservedEntry.installedFragment);
    }
  }
  await Promise.all(
    Array.from(roots.values())
      .filter(
        (entry) =>
          entry.projectId === projectId &&
          (entry.assetId === assetId ||
            entry.dependencyAssetIds.has(assetId)) &&
          entry.key !== preservedRootKey
      )
      .map(async (entry) => {
        const version = ++entry.openVersion;
        const entrySourceState =
          entry.assetId === assetId
            ? sourceState
            : await getSession(projectId).open(entry.assetId);
        const result = await materialize({
          entry,
          sourceState: entrySourceState,
        });
        if (roots.get(entry.key) === entry && entry.openVersion === version) {
          installRoot({ entry, ...result });
        }
      })
  );
};

const getSession = (projectId: string) => {
  const session = getAssetContentBridge().getContentSession?.(projectId);
  if (session === undefined) {
    throw new Error("Builder Asset content session is not available");
  }
  if (subscribedSessions.has(session) === false) {
    subscribedSessions.add(session);
    session.subscribe((assetId, state) => {
      const queueKey = getAssetQueueKey(projectId, assetId);
      const queue = assetQueues.get(queueKey);
      publishAssetSaveStatus({
        projectId,
        assetId,
        status: state.status,
        queue,
      });
      if (state.status === "conflicting") {
        getAssetContentBridge().requireReload(
          state.error?.message ??
            "The MDX content source changed before the edit was saved."
        );
        return;
      }
      if ((queue?.pendingSnapshots ?? 0) === 0 && queue?.error === undefined) {
        void rematerializeAsset(
          projectId,
          assetId,
          state,
          getPreservedRootKey(queue, state)
        );
      }
    });
  }
  return session;
};

const extractRootFragment = ({
  contentInstanceId,
  children,
}: {
  contentInstanceId: string;
  children: WebstudioFragment["children"];
}) => {
  const data = getWebstudioData();
  if (data.instances.has(contentInstanceId) === false) {
    throw new Error("Connected Content Block no longer exists");
  }
  const rootIds = children.flatMap((child) =>
    child.type === "id" ? [child.value] : []
  );
  const fragment = mergeWebstudioFragments(
    rootIds,
    rootIds.map((id) => extractWebstudioFragment(data, id)),
    data.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values
  );
  return {
    ...fragment,
    children,
  };
};

const extractCurrentFragment = (entry: RootEntry) =>
  extractRootFragment({
    contentInstanceId: entry.contentInstanceId,
    children: getAuthoredChildren(entry),
  });

const getInsertedTemplates = (
  entry: RootEntry,
  fragment: WebstudioFragment
) => {
  const insertions = getExternalContentRoots().get(
    entry.key
  )?.insertedTemplates;
  if (insertions === undefined) {
    return new Map<Instance["id"], MdxTemplateInsertion>();
  }
  const authoredIds = new Set(
    entry.root.fragment.instances.map(({ id }) => id)
  );
  return new Map(
    fragment.children.flatMap((child) => {
      if (child.type !== "id" || authoredIds.has(child.value)) {
        return [];
      }
      const insertion = insertions.get(child.value);
      return insertion === undefined
        ? []
        : ([[child.value, insertion]] as const);
    })
  );
};

const enqueueAssetUpdate = ({
  projectId,
  assetId,
  update,
  preservedRootKey,
  recordHistory = true,
}: {
  projectId: string;
  assetId: string;
  update: AssetUpdate;
  preservedRootKey?: string;
  recordHistory?: boolean;
}) => {
  const queue = getAssetQueue(projectId, assetId);
  const session = getSession(projectId);
  queue.preservedRootKey = preservedRootKey;
  queue.pendingSnapshots += 1;
  queue.error = undefined;
  publishAssetQueueError(queue);
  publishAssetSaveStatus({
    projectId,
    assetId,
    status: session.get(assetId)?.status,
    queue,
  });
  const saving = queue.serialization.then(async () => {
    const state = session.get(assetId);
    if (state === undefined) {
      throw new Error(`Asset content session "${assetId}" is not open`);
    }
    const prepared = await update(
      state,
      queue.latestDocument?.source === state.source
        ? queue.latestDocument.document
        : undefined
    );
    if (prepared === undefined) {
      return;
    }
    const source = typeof prepared === "string" ? prepared : prepared.source;
    queue.latestDocument =
      typeof prepared === "string" || prepared.document === undefined
        ? undefined
        : { source, document: prepared.document };
    session.save(assetId, source);
    if (recordHistory) {
      recordExternalContentHistory({
        projectId,
        assetId,
        before: state.source,
        after: source,
      });
    }
    if (typeof prepared !== "string") {
      prepared.afterSave?.();
    }
  });
  let succeeded = false;
  const tracked = saving.then(
    () => {
      succeeded = true;
      queue.failedUpdate = undefined;
      queue.failedPreservedRootKey = undefined;
      queue.error = undefined;
      publishAssetQueueError(queue);
      publishAssetSaveStatus({
        projectId,
        assetId,
        status: session.get(assetId)?.status,
        queue,
      });
    },
    (error) => {
      queue.failedUpdate = update;
      queue.failedPreservedRootKey = preservedRootKey;
      queue.error =
        error instanceof Error
          ? error
          : new Error("Unable to prepare MDX save");
      if (queue.error instanceof MdxAuthoredContentConflictError) {
        getAssetContentBridge().requireReload(queue.error.message);
      }
      publishAssetQueueError(queue);
      publishAssetSaveStatus({
        projectId,
        assetId,
        status: session.get(assetId)?.status,
        queue,
      });
      throw queue.error;
    }
  );
  queue.serialization = tracked
    .catch(() => {})
    .then(async () => {
      queue.pendingSnapshots -= 1;
      publishAssetSaveStatus({
        projectId,
        assetId,
        status: session.get(assetId)?.status,
        queue,
      });
      if (queue.pendingSnapshots === 0 && succeeded) {
        const state = session.get(assetId);
        if (state !== undefined) {
          await rematerializeAsset(
            projectId,
            assetId,
            state,
            getPreservedRootKey(queue, state)
          );
        }
      }
    });
  return tracked;
};

const applyExternalContentHistory = async ({
  projectId,
  direction,
}: {
  projectId: string;
  direction: "undo" | "redo";
}) => {
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      unsubscribe();
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    };
    const check = () => {
      const pending = Array.from(getExternalContentRoots().values()).filter(
        (root) =>
          root.projectId === projectId &&
          root.mutationRevision > (root.savedMutationRevision ?? 0)
      );
      const failed = pending.find(
        (root) => root.persistenceError !== undefined
      );
      if (failed !== undefined) {
        finish(new Error(failed.persistenceError));
      } else if (pending.length === 0) {
        finish();
      }
    };
    const timeout = setTimeout(
      () =>
        finish(
          new Error(
            "Wait for the article changes to finish saving, then try again."
          )
        ),
      10000
    );
    const unsubscribe = $externalContentRoots.listen(check);
    check();
  });
  const history = $externalContentHistory.get().get(projectId);
  if (history === undefined) {
    return;
  }
  const editIndex = direction === "undo" ? history.index - 1 : history.index;
  const edit = history.edits[editIndex];
  if (edit === undefined) {
    return;
  }
  const { assetId } = edit;
  await getSession(projectId).open(assetId);
  return enqueueAssetUpdate({
    projectId,
    assetId,
    recordHistory: false,
    update: (state) => {
      const current = $externalContentHistory.get().get(projectId);
      if (
        current?.index !== history.index ||
        current.edits[editIndex]?.id !== edit.id ||
        (direction === "undo" ? edit.after : edit.before) !== state.source
      ) {
        throw new MdxAuthoredContentConflictError(
          "The article changed since this edit. Reload it before continuing."
        );
      }
      return {
        source: direction === "undo" ? edit.before : edit.after,
        afterSave: () => {
          $externalContentHistory.set(
            new Map($externalContentHistory.get()).set(projectId, {
              ...history,
              index: history.index + (direction === "undo" ? -1 : 1),
            })
          );
        },
      };
    },
  });
};

const contentHistoryTraversals = new Map<string, Promise<void>>();

export const traverseExternalContentHistory = (
  input: Parameters<typeof applyExternalContentHistory>[0]
) => {
  const pending =
    contentHistoryTraversals.get(input.projectId) ?? Promise.resolve();
  const next = pending
    .catch(() => {})
    .then(() => applyExternalContentHistory(input));
  contentHistoryTraversals.set(input.projectId, next);
  void next
    .finally(() => {
      if (contentHistoryTraversals.get(input.projectId) === next) {
        contentHistoryTraversals.delete(input.projectId);
      }
    })
    .catch(() => {});
  return next;
};

subscribeExternalContentMutations((rootKeys) => {
  for (const key of rootKeys) {
    const entry = roots.get(key);
    if (entry === undefined) {
      continue;
    }
    // A local mutation supersedes any materialization that started from an
    // older session snapshot. The queued save will rematerialize the Asset
    // after the newest local document is installed in the session.
    entry.openVersion += 1;
    const fragment = extractCurrentFragment(entry);
    const persistedFragment = omitTransientEmptyMarkdownDrafts({
      root: entry.root,
      fragment,
    });
    const insertedTemplates = getInsertedTemplates(entry, fragment);
    const authoredRoot = entry.root;
    const mutationRevision =
      getExternalContentRoots().get(key)?.mutationRevision ?? 0;
    const saveRevision = ++entry.saveRevision;
    entry.installedFragment = fragment;
    registerMutationRoot(entry, entry.installedFragment);
    void enqueueAssetUpdate({
      projectId: entry.projectId,
      assetId: entry.assetId,
      preservedRootKey: entry.key,
      update: async (state, queuedDocument) => {
        if (
          roots.get(entry.key) === entry &&
          entry.saveRevision !== saveRevision
        ) {
          return;
        }
        const latestIsLocal = queuedDocument !== undefined;
        let latestDocument = queuedDocument;
        if (latestDocument === undefined) {
          const latest = await parseAssetSource(
            entry.projectId,
            entry.assetId,
            state.source
          );
          if (latest.status !== "parsed") {
            throw new Error(
              "The MDX content source must be structurally valid before canvas edits can be saved."
            );
          }
          latestDocument = latest.document;
        }
        let saveRoot = authoredRoot;
        let saveFragment = persistedFragment;
        let saveInsertedTemplates = insertedTemplates;
        if (roots.get(entry.key) === entry) {
          const currentFragment = extractCurrentFragment(entry);
          saveRoot = entry.root;
          saveFragment = omitTransientEmptyMarkdownDrafts({
            root: saveRoot,
            fragment: currentFragment,
          });
          saveInsertedTemplates = getInsertedTemplates(entry, currentFragment);
        } else if (entry.saveRevision !== saveRevision) {
          return;
        }
        const document = await rebaseMdxAuthoredContent({
          root: saveRoot,
          fragment: saveFragment,
          latest: latestDocument,
          latestRevision: createExternalContentIdentity(entry, state).revision,
          latestIsLocal,
          insertedTemplates: saveInsertedTemplates,
        });
        if (
          roots.get(entry.key) === entry &&
          entry.saveRevision !== saveRevision
        ) {
          return;
        }
        const source = serializeMdxDocument(document);
        if (roots.get(entry.key) !== entry) {
          return { source, document };
        }
        const materialized = await materialize({
          entry,
          sourceState: { ...state, source },
        });
        if (roots.get(entry.key) !== entry) {
          return { source, document };
        }
        if (entry.saveRevision !== saveRevision) {
          return;
        }
        try {
          entry.root = adoptMdxAuthoredContentFragment({
            root: materialized.root,
            fragment: saveFragment,
          });
        } catch {
          // A concurrent file edit can add content that is absent from this
          // occurrence. Keep the live tree after saving the merged document so
          // a recovery write never replaces the user's local IDs or selection.
          // Other occurrences still rematerialize from the merged source.
        }
        const insertionIdsToClear = Array.from(
          getExternalContentRoots().get(entry.key)?.insertedTemplates?.keys() ??
            []
        );
        return {
          source,
          document,
          afterSave: () =>
            clearExternalContentTemplateInsertions({
              key: entry.key,
              instanceIds: insertionIdsToClear,
            }),
        };
      },
    })
      .then(() => {
        const current = getExternalContentRoots();
        const root = current.get(key);
        if (root !== undefined && roots.get(key) === entry) {
          $externalContentRoots.set(
            new Map(current).set(key, {
              ...root,
              savedMutationRevision: Math.max(
                root.savedMutationRevision ?? 0,
                mutationRevision
              ),
            })
          );
        }
      })
      .catch(() => {});
  }
});

const rematerializeTemplateRoot = async (entry: RootEntry) => {
  const key = entry.key;
  updateExternalContentTemplateMaterializationError({
    key,
    error: undefined,
  });
  const templateVersion = ++entry.templateVersion;
  const queue = getAssetQueue(entry.projectId, entry.assetId);
  try {
    while (
      roots.get(key) === entry &&
      entry.templateVersion === templateVersion
    ) {
      const serialization = queue.serialization;
      await serialization;
      if (queue.serialization !== serialization) {
        continue;
      }
      if (queue.error !== undefined) {
        return;
      }
      const sourceState = getSession(entry.projectId).get(entry.assetId);
      if (sourceState === undefined) {
        throw new Error(`Asset content session "${entry.assetId}" is not open`);
      }
      const data = getWebstudioData();
      const sourceBlock = data.instances.get(entry.sourceBlockInstanceId);
      if (sourceBlock === undefined) {
        throw new Error("Connected Content Block no longer exists");
      }
      const templateContainers = findContentBlockTemplateContainers({
        blockInstance: sourceBlock,
        instances: data.instances,
      });
      if (templateContainers.length !== 1) {
        // Keep observing the invalid structure so removing the extra container
        // triggers recovery without replacing the last valid materialization.
        registerMutationRoot(entry, entry.installedFragment);
      }
      assertMdxTemplateContainerCount(templateContainers.length);
      const openVersion = ++entry.openVersion;
      const result = await materialize({ entry, sourceState });
      if (
        roots.get(key) !== entry ||
        entry.templateVersion !== templateVersion
      ) {
        return;
      }
      if (entry.openVersion !== openVersion) {
        continue;
      }
      if (installRoot({ entry, ...result }) === false) {
        throw new Error("Connected Content Block no longer exists");
      }
      return;
    }
  } catch (error) {
    if (roots.get(key) === entry && entry.templateVersion === templateVersion) {
      updateExternalContentTemplateMaterializationError({
        key,
        error:
          error instanceof Error
            ? error.message
            : "Unable to apply Content Block templates",
      });
    }
  }
};

const startTemplateRematerialization = (entry: RootEntry) => {
  const rematerialization = rematerializeTemplateRoot(entry);
  entry.templateRematerialization = rematerialization;
  void rematerialization.finally(() => {
    if (entry.templateRematerialization === rematerialization) {
      entry.templateRematerialization = undefined;
    }
  });
  return rematerialization;
};

const waitForTemplateRematerialization = async (
  projectId: string,
  assetId?: string
) => {
  while (true) {
    const pending = Array.from(roots.values()).flatMap((entry) =>
      entry.projectId === projectId &&
      (assetId === undefined || entry.assetId === assetId) &&
      entry.templateRematerialization !== undefined
        ? [entry.templateRematerialization]
        : []
    );
    if (pending.length === 0) {
      return;
    }
    await Promise.all(pending);
    await Promise.resolve();
  }
};

subscribeExternalContentTemplateMutations((rootKeys) => {
  for (const key of rootKeys) {
    const entry = roots.get(key);
    if (entry !== undefined) {
      void startTemplateRematerialization(entry);
    }
  }
});

const publishAffectedExternalContentTemplateMutations = (
  payload: readonly BuilderPatchChange[]
) => {
  // The canvas owns materialized roots. Builder-side copies receive the
  // resulting revision through the shared Nanostore and must not publish a
  // duplicate invalidation for the same server transaction.
  if (roots.size === 0) {
    return;
  }
  const registeredRoots = getExternalContentRoots();
  publishExternalContentTemplateMutation(
    getAffectedExternalContentTemplateRootKeys({
      state: getWebstudioData(),
      roots: registeredRoots,
      payload,
    })
  );
};

serverSyncStore.subscribe((_transactionId, payload) => {
  publishAffectedExternalContentTemplateMutations(
    payload as BuilderPatchChange[]
  );
});

subscribeServerSyncReverts((payload) => {
  publishAffectedExternalContentTemplateMutations([
    ...payload,
  ] as BuilderPatchChange[]);
});

export const updateExternalContentAssetSource = ({
  projectId,
  assetId,
  update,
}: {
  projectId: string;
  assetId: string;
  update: (source: string) => string | Promise<string>;
}) =>
  enqueueAssetUpdate({
    projectId,
    assetId,
    update: ({ source }) => update(source),
  });

export const updateExternalContentFrontmatter = ({
  rootKey,
  path,
  value,
  resolvedValue = value,
}: {
  rootKey: string;
  path: readonly string[];
  value: unknown;
  resolvedValue?: unknown;
}) => {
  const entry = roots.get(rootKey);
  if (entry === undefined) {
    // Settings run in the Builder frame; mounted documents and their save
    // queues belong to the canvas. Route the write to that same owner.
    return getAssetContentBridge().updateFrontmatter({
      rootKey,
      path,
      value,
      resolvedValue,
    });
  }
  const target = getFrontmatterWriteTarget({
    assetId: entry.assetId,
    value: entry.root.document.frontmatter.properties,
    path,
    sources: entry.frontmatterSources,
  });
  if (target === undefined) {
    return Promise.reject(
      new Error("This frontmatter value cannot be edited.")
    );
  }
  if (target.assetId !== entry.assetId) {
    const sources = entry.frontmatterSources ?? [];
    const session = getSession(entry.projectId);
    return enqueueAssetUpdate({
      projectId: entry.projectId,
      assetId: target.assetId,
      update: async (state, queuedDocument) => {
        if (roots.get(rootKey) !== entry) {
          throw new Error("Connected Content Block is no longer open.");
        }
        if (
          !getAssetContentBridge().authorize({
            projectId: entry.projectId,
            assetId: target.assetId,
            operation: "write",
          })
        ) {
          throw new Error(
            "You do not have permission to edit the referenced file."
          );
        }
        const data = getWebstudioData();
        const hierarchy = createAssetFolderHierarchy(
          data.assetFolders ?? new Map()
        );
        const currentSources = await Promise.all(
          sources.map(async (source) => {
            const asset = data.assets.get(source.assetId);
            const content = session.get(source.assetId);
            if (asset === undefined || content === undefined) {
              throw new Error(
                "A referenced file is no longer available. Reload before editing."
              );
            }
            return {
              ...source,
              documentUrl: createDocumentSourceUrl(
                createCanonicalAssetPath({
                  name: formatAssetName(asset),
                  folderNames: hierarchy
                    .getPath(asset.folderId)
                    .map(({ name }) => name),
                })
              ),
              properties: (
                await extractMarkdownFrontmatter(
                  new TextEncoder().encode(content.source)
                )
              ).properties,
            };
          })
        );
        const rootSource = currentSources.find(
          (source) => source.assetId === entry.assetId
        );
        const currentTarget =
          rootSource === undefined
            ? undefined
            : getFrontmatterWriteTarget({
                assetId: entry.assetId,
                value: rootSource.properties,
                path,
                sources: currentSources,
              });
        if (
          currentTarget === undefined ||
          currentTarget.assetId !== target.assetId ||
          JSON.stringify(currentTarget.path) !== JSON.stringify(target.path) ||
          JSON.stringify(currentTarget.via) !== JSON.stringify(target.via)
        ) {
          throw new Error(
            "The authoring reference changed. Reload before editing."
          );
        }
        const properties =
          queuedDocument?.frontmatter.properties ??
          (
            await extractMarkdownFrontmatter(
              new TextEncoder().encode(state.source)
            )
          ).properties;
        const updatedProperties = setObjectPathValue({
          value: properties,
          path: target.path,
          nextValue: value,
        });
        // Keep a concurrently edited MDX body in the shared queue. Markdown
        // dependencies need only a frontmatter replacement, never MDX parsing.
        if (queuedDocument !== undefined) {
          const document = {
            ...queuedDocument,
            frontmatter: { properties: updatedProperties },
          };
          return { source: serializeMdxDocument(document), document };
        }
        return replaceMdxFrontmatter({
          source: state.source,
          properties: updatedProperties,
        });
      },
    });
  }
  const properties = setObjectPathValue({
    value: entry.root.document.frontmatter.properties,
    path,
    nextValue: value,
  });
  entry.root = {
    ...entry.root,
    document: {
      ...entry.root.document,
      frontmatter: { properties },
    },
    resolvedFrontmatter: setObjectPathValue({
      value:
        entry.root.resolvedFrontmatter ??
        entry.root.document.frontmatter.properties,
      path,
      nextValue: resolvedValue,
    }),
  };
  registerMutationRoot(entry, entry.installedFragment);
  return enqueueAssetUpdate({
    projectId: entry.projectId,
    assetId: entry.assetId,
    preservedRootKey: entry.key,
    update: async (state, queuedDocument) => {
      if (queuedDocument !== undefined) {
        const latestProperties = setObjectPathValue({
          value: queuedDocument.frontmatter.properties,
          path,
          nextValue: value,
        });
        const document = {
          ...queuedDocument,
          frontmatter: { properties: latestProperties },
        };
        return { source: serializeMdxDocument(document), document };
      }
      const parsed = await parseAssetSource(
        entry.projectId,
        entry.assetId,
        state.source
      );
      if (parsed.status !== "parsed") {
        throw new Error(
          "The MDX content source must be structurally valid before frontmatter can be saved."
        );
      }
      const latestProperties = setObjectPathValue({
        value: parsed.document.frontmatter.properties,
        path,
        nextValue: value,
      });
      const source = await replaceMdxFrontmatter({
        source: state.source,
        properties: latestProperties,
      });
      const updated = await parseAssetSource(
        entry.projectId,
        entry.assetId,
        source
      );
      return updated.status === "parsed"
        ? { source, document: updated.document }
        : source;
    },
  });
};

export const replaceExternalContentAssetSource = ({
  projectId,
  assetId,
  expectedSource,
  source,
}: {
  projectId: string;
  assetId: string;
  expectedSource: string;
  source: string;
}) =>
  enqueueAssetUpdate({
    projectId,
    assetId,
    update: ({ source: currentSource }) => {
      if (currentSource !== expectedSource) {
        throw new MdxAuthoredContentConflictError(
          "The MDX content source changed before the file edit was saved."
        );
      }
      return source;
    },
  });

export const acquireExternalContentRoot = async ({
  projectId,
  assetId,
  blockInstanceId,
  renderScope,
  includeUnresolvedTemplatePlaceholders = true,
  signal,
}: {
  projectId: string;
  assetId: string;
  blockInstanceId: string;
  renderScope: string;
  includeUnresolvedTemplatePlaceholders?: boolean;
  signal?: AbortSignal;
}) => {
  const key = getRootKey(projectId, blockInstanceId, renderScope);
  const existing = roots.get(key);
  if (
    existing?.assetId === assetId &&
    existing.includeUnresolvedTemplatePlaceholders ===
      includeUnresolvedTemplatePlaceholders
  ) {
    existing.references += 1;
    return () => releaseExternalContentRoot(key, existing);
  }
  if (existing !== undefined) {
    roots.delete(key);
    existing.unregisterMutationRoot();
    uninstallRoot(existing);
  }
  const openGeneration = (rootOpenGenerations.get(key)?.value ?? 0) + 1;
  rootOpenGenerations.set(key, { projectId, value: openGeneration });
  const session = getSession(projectId);
  const sourceState = await session.open(assetId);
  if (
    signal?.aborted ||
    rootOpenGenerations.get(key)?.value !== openGeneration
  ) {
    return () => {};
  }
  const placeholderRoot: MaterializedMdxAuthoredContentRoot = {
    identity: {
      blockInstanceId,
      assetId,
      revision: "loading",
      contentRef: sourceState.asset.name,
      format: "mdx",
      renderScope,
    },
    fragment: createEmptyWebstudioFragment(),
    document: { frontmatter: { properties: {} }, children: [] },
    provenance: { nodes: [], unresolvedTemplates: [] },
    diagnostics: [],
  };
  const instanceSelector = parseContentBlockRenderScope(renderScope);
  const sourceBlock = getWebstudioData().instances.get(blockInstanceId);
  if (sourceBlock === undefined) {
    throw new Error("Connected Content Block no longer exists");
  }
  assertMdxTemplateContainerCount(
    findContentBlockTemplateContainers({
      blockInstance: sourceBlock,
      instances: getWebstudioData().instances,
    }).length
  );
  const bodyPaths = findContentBlockBodyContainerPaths({
    blockInstance: sourceBlock,
    instances: getWebstudioData().instances,
  });
  if (bodyPaths.length > 1) {
    throw new Error("Content Block must contain at most one Body outlet");
  }
  const sourceContentInstanceId = bodyPaths[0]?.at(-1)?.id ?? blockInstanceId;
  const runtimeBlockInstanceId =
    instanceSelector !== undefined &&
    isRepeatedContentBlockOccurrence({
      instanceSelector,
      instances: getWebstudioData().instances,
    })
      ? createMdxScopeIdGenerator({
          identity: placeholderRoot.identity,
          path: [-1],
        })()
      : blockInstanceId;
  const runtimeContentInstanceId =
    runtimeBlockInstanceId === blockInstanceId ||
    sourceContentInstanceId === blockInstanceId
      ? sourceContentInstanceId === blockInstanceId
        ? runtimeBlockInstanceId
        : sourceContentInstanceId
      : createMdxScopeIdGenerator({
          identity: placeholderRoot.identity,
          path: [-2],
        })();
  const entry: RootEntry = {
    key,
    projectId,
    assetId,
    sourceBlockInstanceId: blockInstanceId,
    blockInstanceId: runtimeBlockInstanceId,
    sourceContentInstanceId,
    contentInstanceId: runtimeContentInstanceId,
    renderScope,
    root: placeholderRoot,
    installedFragment: placeholderRoot.fragment,
    transientInstanceIds: new Set(),
    diagnostics: [],
    includeUnresolvedTemplatePlaceholders,
    unregisterMutationRoot: () => {},
    references: 1,
    openVersion: 0,
    templateVersion: 0,
    saveRevision: 0,
    dependencyAssetIds: new Set([assetId]),
  };
  roots.set(key, entry);
  registerMutationRoot(entry, placeholderRoot.fragment);
  const openVersion = ++entry.openVersion;
  const result = await materialize({ entry, sourceState });
  if (roots.get(key) === entry && entry.openVersion === openVersion) {
    installRoot({ entry, ...result });
  }
  return () => releaseExternalContentRoot(key, entry);
};

export const flushExternalContentAsset = async ({
  projectId,
  assetId,
}: {
  projectId: string;
  assetId: string;
}) => {
  await assetQueues.get(getAssetQueueKey(projectId, assetId))?.serialization;
  const state = await getSession(projectId).flush(assetId);
  await rematerializeAsset(
    projectId,
    assetId,
    state,
    getPreservedRootKey(
      assetQueues.get(getAssetQueueKey(projectId, assetId)),
      state
    )
  );
  await waitForTemplateRematerialization(projectId, assetId);
  const templateMaterializationError = getTemplateMaterializationError(
    projectId,
    assetId
  );
  if (templateMaterializationError !== undefined) {
    throw templateMaterializationError;
  }
  return state;
};

export const flushExternalContentProject = async ({
  projectId,
  session = getSession(projectId),
}: {
  projectId: string;
  session?: AssetContentSession;
}) => {
  while (true) {
    const queues = await settleProjectAssetQueues(projectId);
    const serializations = queues.map((queue) => queue.serialization);
    await session.flushAll();
    const currentQueues = Array.from(assetQueues.values()).filter(
      (queue) => queue.projectId === projectId
    );
    if (
      currentQueues.length === queues.length &&
      currentQueues.every(
        (queue, index) =>
          queue === queues[index] &&
          queue.serialization === serializations[index]
      )
    ) {
      return;
    }
  }
};

export const openExternalContentAsset = ({
  projectId,
  assetId,
}: {
  projectId: string;
  assetId: string;
}) => getSession(projectId).open(assetId);

export const reloadExternalContentAsset = ({
  projectId,
  assetId,
  expectedName,
}: {
  projectId: string;
  assetId: string;
  expectedName: string;
}) => getSession(projectId).reload(assetId, { expectedName });

export const retryExternalContentAsset = async ({
  projectId,
  assetId,
}: {
  projectId: string;
  assetId: string;
}) => {
  const queue = getAssetQueue(projectId, assetId);
  if (queue.failedUpdate !== undefined) {
    await enqueueAssetUpdate({
      projectId,
      assetId,
      update: queue.failedUpdate,
      preservedRootKey: queue.failedPreservedRootKey,
    });
    return getSession(projectId).get(assetId);
  }
  const templateRootKeys = getTemplateMaterializationRootKeys(
    projectId,
    assetId
  );
  if (templateRootKeys.length > 0) {
    for (const key of templateRootKeys) {
      updateExternalContentTemplateMaterializationError({
        key,
        error: undefined,
      });
    }
    publishExternalContentTemplateMutation(templateRootKeys);
    await waitForTemplateRematerialization(projectId, assetId);
    const error = getTemplateMaterializationError(projectId, assetId);
    if (error !== undefined) {
      throw error;
    }
    return getSession(projectId).get(assetId);
  }
  return await getSession(projectId).retry(assetId);
};

export const subscribeExternalContentAsset = ({
  projectId,
  assetId,
  listener,
}: {
  projectId: string;
  assetId: string;
  listener: (state: AssetContentSessionState) => void;
}) => {
  const session = getSession(projectId);
  const queue = getAssetQueue(projectId, assetId);
  const publish = (state: AssetContentSessionState) => {
    const persistenceError = Array.from(
      getExternalContentRoots().values()
    ).find(
      (root) =>
        root.projectId === projectId &&
        root.assetId === assetId &&
        root.persistenceError !== undefined
    )?.persistenceError;
    const error =
      queue.error ??
      (persistenceError === undefined
        ? undefined
        : new Error(persistenceError)) ??
      getTemplateMaterializationError(projectId, assetId);
    listener(
      error === undefined ? state : { ...state, status: "failed", error }
    );
  };
  const current = session.get(assetId);
  if (current !== undefined) {
    publish(current);
  }
  const unsubscribe = session.subscribe((changedAssetId, state) => {
    if (changedAssetId === assetId) {
      publish(state);
    }
  });
  const queueListener = () => {
    const state = session.get(assetId);
    if (state !== undefined) {
      publish(state);
    }
  };
  queue.listeners.add(queueListener);
  const unsubscribeRoots = $externalContentRoots.listen(() => {
    const state = session.get(assetId);
    if (state !== undefined) {
      publish(state);
    }
  });
  return () => {
    unsubscribe();
    unsubscribeRoots();
    queue.listeners.delete(queueListener);
  };
};

export const getExternalContentRootSnapshot = ({
  projectId,
  blockInstanceId,
  renderScope,
}: {
  projectId: string;
  blockInstanceId: string;
  renderScope: string;
}) => {
  const key = getRootKey(projectId, blockInstanceId, renderScope);
  const entry = roots.get(key);
  if (entry !== undefined) {
    return {
      assetId: entry.assetId,
      diagnostics: entry.diagnostics,
      fragment: extractCurrentFragment(entry),
      identity: entry.root.identity,
    };
  }
  const root = getExternalContentRoots().get(key);
  if (
    root?.projectId !== projectId ||
    root.identity === undefined ||
    root.identity.assetId === ""
  ) {
    return;
  }
  return {
    assetId: root.identity.assetId,
    diagnostics: root.diagnostics ?? [],
    fragment: extractRootFragment({
      contentInstanceId: root.contentInstanceId ?? root.blockInstanceId,
      children:
        getWebstudioData().instances.get(
          root.contentInstanceId ?? root.blockInstanceId
        )?.children ?? [],
    }),
    identity: root.identity,
  };
};

export const getExternalContentRootChildren = ({
  projectId,
  blockInstanceId,
  renderScope,
}: {
  projectId: string;
  blockInstanceId: string;
  renderScope: string;
}) => {
  if (
    roots.has(getRootKey(projectId, blockInstanceId, renderScope)) === false
  ) {
    return;
  }
  const data = getWebstudioData();
  const root = getExternalContentRoots().get(
    getRootKey(projectId, blockInstanceId, renderScope)
  );
  if (root === undefined) {
    return;
  }
  const contentInstanceId = root.contentInstanceId ?? root.blockInstanceId;
  return (data.instances.get(contentInstanceId)?.children ?? []).filter(
    (child) =>
      child.type !== "id" ||
      data.instances.get(child.value)?.component !== blockTemplateComponent
  );
};

export const getExternalContentRootAssets = ({
  projectId,
  blockInstanceIds,
  renderScopes,
}: {
  projectId: string;
  blockInstanceIds: ReadonlySet<string>;
  renderScopes?: ReadonlySet<string>;
}) => {
  const assets = new Map<string, WebstudioFragment["assets"][number]>();
  const projectAssets = getWebstudioData().assets;
  const sourceRoots =
    roots.size > 0 ? roots.values() : getExternalContentRoots().values();
  for (const entry of sourceRoots) {
    const renderScope =
      "sourceRenderScope" in entry
        ? entry.sourceRenderScope
        : entry.renderScope;
    if (
      entry.projectId !== projectId ||
      entry.sourceBlockInstanceId === undefined ||
      blockInstanceIds.has(entry.sourceBlockInstanceId) === false ||
      (renderScopes !== undefined &&
        (renderScope === undefined || renderScopes.has(renderScope) === false))
    ) {
      continue;
    }
    if (entry.assetId !== undefined) {
      const sourceAsset = projectAssets.get(entry.assetId);
      if (sourceAsset !== undefined) {
        assets.set(sourceAsset.id, sourceAsset);
      }
    }
    for (const assetId of entry.dependencyAssetIds ?? []) {
      const asset = projectAssets.get(assetId);
      if (asset !== undefined) {
        assets.set(asset.id, asset);
      }
    }
    if ("root" in entry) {
      for (const asset of entry.root.fragment.assets) {
        assets.set(asset.id, asset);
      }
    }
  }
  return Array.from(assets.values());
};

export const disposeExternalContentProject = async ({
  projectId,
  session,
  shouldCleanup = () => true,
}: {
  projectId: string;
  session: AssetContentSession;
  shouldCleanup?: () => boolean;
}) => {
  const uninstall = $project.get()?.id === projectId;
  for (const [key, entry] of roots) {
    if (entry.projectId !== projectId) {
      continue;
    }
    roots.delete(key);
    rootOpenGenerations.set(key, {
      projectId,
      value: (rootOpenGenerations.get(key)?.value ?? 0) + 1,
    });
    entry.unregisterMutationRoot();
    if (uninstall) {
      uninstallRoot(entry);
    }
  }
  for (const [key, generation] of rootOpenGenerations) {
    if (generation.projectId === projectId) {
      rootOpenGenerations.set(key, {
        projectId,
        value: generation.value + 1,
      });
    }
  }
  const queues = Array.from(assetQueues.entries()).filter(
    ([, queue]) => queue.projectId === projectId
  );
  await settleProjectAssetQueues(projectId);
  await session.flushAll();
  if (shouldCleanup() === false) {
    return false;
  }
  for (const [key, queue] of queues) {
    if (assetQueues.get(key) === queue) {
      assetQueues.delete(key);
    }
  }
  for (const [key, generation] of rootOpenGenerations) {
    if (generation.projectId === projectId) {
      rootOpenGenerations.delete(key);
    }
  }
  subscribedSessions.delete(session);
  const assetStatuses = new Map($externalContentAssetStatuses.get());
  for (const key of assetStatuses.keys()) {
    if ((JSON.parse(key) as [string, string])[0] === projectId) {
      assetStatuses.delete(key);
    }
  }
  $externalContentAssetStatuses.set(assetStatuses);
  const history = new Map($externalContentHistory.get());
  history.delete(projectId);
  $externalContentHistory.set(history);
  return true;
};

const releaseExternalContentRoot = (key: string, entry: RootEntry) => {
  entry.references -= 1;
  if (entry.references > 0 || roots.get(key) !== entry) {
    return;
  }
  roots.delete(key);
  rootOpenGenerations.set(key, {
    projectId: entry.projectId,
    value: (rootOpenGenerations.get(key)?.value ?? 0) + 1,
  });
  entry.unregisterMutationRoot();
  uninstallRoot(entry);
};
