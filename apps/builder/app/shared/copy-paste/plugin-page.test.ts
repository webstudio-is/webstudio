import { afterAll, afterEach, expect, test, vi } from "vitest";
import { globalProgress } from "@webstudio-is/design-system";
import { enableMapSet } from "immer";
import { createAssetContentSession } from "@webstudio-is/content-engine/asset-content-session";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  assetContentDescriptorHeader,
  serializeAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import {
  pageCopyError,
  pageTransferDataVersion,
  parsePageTransferData,
} from "@webstudio-is/project-build/transfer";
import { createPageCopyData } from "@webstudio-is/project-build/runtime";
import {
  blockComponent,
  blockTemplateComponent,
  createDefaultStructuredAssetQueryResourceConfiguration,
  createStructuredAssetQueryResourceBody,
  encodeDataSourceVariable,
  getStyleDeclKey,
  parseStructuredAssetQueryResourceBody,
  ROOT_FOLDER_ID,
  ROOT_INSTANCE_ID,
  type Asset,
  type AssetFolder,
  type DataSource,
  type Instance,
  type StyleDecl,
} from "@webstudio-is/sdk";
import { getWebstudioData } from "../instance-utils/data";
import type { Project } from "@webstudio-is/project";
import { registerContainers, serverSyncStore } from "../sync/sync-stores";
import { reportTransactionCompletion } from "../sync/project-queue";
import { draftPersistence } from "../sync/draft-persistence";
import {
  getPageClipboardGrant,
  transferBuilderPage,
} from "./transfer-page.client";
import {
  $assetFolders,
  $assets,
  $breakpoints,
  $dataSources,
  $instances,
  $pages,
  $project,
  $props,
  $resources,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "../sync/data-stores";
import {
  $authPermit,
  $authToken,
  $editingPageId,
  $editingTemplateId,
  selectInstance,
  $selectedPageId,
} from "../nano-states";
import { $externalContentRoots } from "../external-content-mutations";
import {
  copyFolderData as copyFolderDataImpl,
  copyPageData as copyPageDataImpl,
  copyTemplateData as copyTemplateDataImpl,
  handlePastePage,
  pageText,
} from "./plugin-page";
import { pasteHandled, pasteIgnored } from "./copy-paste";
import { __testing__ as builderApiTesting } from "../builder-api";
import {
  __testing__ as assetContentBridgeTesting,
  createAssetContentBridge,
} from "../asset-content-bridge.client";

enableMapSet();
registerContainers();
const previousAuthPermit = $authPermit.get();
$authPermit.set("own");
const restoreLocalApi = builderApiTesting.useLocalApi();
afterAll(() => {
  restoreLocalApi();
  $authPermit.set(previousAuthPermit);
});

afterEach(() => {
  $authPermit.set("own");
  $authToken.set(undefined);
  $externalContentRoots.set(new Map());
  globalProgress.reset();
  vi.restoreAllMocks();
});

const withGrantRequest = async <T>(
  request: typeof fetch,
  copy: () => T | Promise<T>
): Promise<T> => {
  const issueGrant = vi
    .spyOn(builderApiTesting.api, "issuePageClipboardGrant")
    .mockImplementation((input) => {
      expect(input).not.toHaveProperty("request");
      return (async () => {
        if (draftPersistence.isActive(input.projectId)) {
          try {
            await draftPersistence.wait(input.projectId, {
              signal: AbortSignal.timeout(30_000),
            });
          } catch {
            throw pageCopyError("PAGE_COPY_RECOPY_REQUIRED");
          }
        }
        return getPageClipboardGrant({
          ...input,
          request,
          authToken: $authToken.get(),
        });
      })();
    });
  try {
    return await copy();
  } finally {
    issueGrant.mockRestore();
  }
};

const copyPageData = (
  pageId: Parameters<typeof copyPageDataImpl>[0],
  request?: typeof fetch
) =>
  request === undefined
    ? copyPageDataImpl(pageId)
    : withGrantRequest(request, () => copyPageDataImpl(pageId));

const copyTemplateData = (
  templateId: Parameters<typeof copyTemplateDataImpl>[0],
  request?: typeof fetch
) =>
  request === undefined
    ? copyTemplateDataImpl(templateId)
    : withGrantRequest(request, () => copyTemplateDataImpl(templateId));

const copyFolderData = (
  folderId: Parameters<typeof copyFolderDataImpl>[0],
  request?: typeof fetch
) =>
  request === undefined
    ? copyFolderDataImpl(folderId)
    : withGrantRequest(request, () => copyFolderDataImpl(folderId));

const parseTrpcBatchInputs = (url: URL, init?: RequestInit) => {
  const names = url.pathname.slice("/trpc/".length).split(",");
  if (typeof init?.body === "string" && init.body.length > 0) {
    const parsed = JSON.parse(init.body) as Record<string, unknown>;
    return names.map((name, index) => [name, parsed[String(index)]] as const);
  }
  const inputParam = url.searchParams.get("input");
  const parsed =
    inputParam === null
      ? {}
      : (JSON.parse(inputParam) as Record<string, unknown>);
  return names.map((name, index) => [name, parsed[String(index)]] as const);
};

const trpcError = (
  trpcCode: string,
  httpStatus: number,
  webstudioCode?: string
) => ({
  error: {
    message: webstudioCode ?? trpcCode,
    code: -32000,
    data: {
      code: trpcCode,
      httpStatus,
      ...(webstudioCode === undefined ? {} : { webstudioCode }),
    },
  },
});

const respondTrpcBatch = async (
  url: URL,
  init: RequestInit | undefined,
  handler: (
    name: string,
    payload: Record<string, unknown>
  ) => Promise<unknown> | unknown
) => {
  const calls = parseTrpcBatchInputs(url, init);
  const results = [];
  for (const [name, input] of calls) {
    const result = await handler(
      name,
      (input ?? {}) as Record<string, unknown>
    );
    if (typeof result === "object" && result !== null && "error" in result) {
      results.push(result);
    } else {
      results.push({ result: { data: result } });
    }
  }
  return Response.json(results);
};

const mockCopyGrantRequest: typeof fetch = async (url, init) => {
  const parsed = new URL(String(url));
  if (parsed.pathname.startsWith("/trpc/")) {
    return respondTrpcBatch(parsed, init, (name) => {
      if (name === "build.issuePageCopySourceGrant") {
        return {
          grant: "source-grant",
          buildId: "source-build",
          version: 1,
          storageScope: "shared",
        };
      }
      throw new Error(`Unexpected copy tRPC call: ${name}`);
    });
  }
  throw new Error(`Unexpected copy request: ${parsed.pathname}`);
};

const resetBuildStores = () => {
  $instances.set(new Map());
  $props.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $breakpoints.set(new Map());
  $styleSourceSelections.set(new Map());
  $styleSources.set(new Map());
  $styles.set(new Map());
  $assets.set(new Map());
  $editingPageId.set(undefined);
  $editingTemplateId.set(undefined);
  selectInstance(undefined);
  $selectedPageId.set(undefined);
};

test("rejects historical Form page clipboard before importing or inserting", async () => {
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");
  const before = structuredClone($pages.get());
  const fragment = {
    children: [],
    instances: [],
    assets: [],
    dataSources: [],
    resources: [],
    props: [],
    breakpoints: [],
    styleSourceSelections: [],
    styleSources: [],
    styles: [],
  };
  const clipboardData = JSON.stringify({
    "@webstudio/page/v0.1": {
      type: "page",
      page: {
        id: "old-page",
        name: "Old page",
        path: "/old-page",
        title: '"Old page"',
        meta: {},
        rootInstanceId: "form",
      },
      rootFragment: fragment,
      bodyFragment: {
        ...fragment,
        instances: [
          { type: "instance", id: "form", component: "Form", children: [] },
        ],
      },
    },
  });

  expect(await handlePastePage(clipboardData, ROOT_FOLDER_ID)).toMatchObject({
    success: false,
    error: expect.stringMatching(/Copy it again/),
  });
  expect(importAssets).not.toHaveBeenCalled();
  expect($pages.get()).toEqual(before);
});

const setRootLocalStyle = ({
  styleSourceId,
  value,
}: {
  styleSourceId: string;
  value: string;
}) => {
  $instances.set(
    new Map([
      ...$instances.get(),
      [
        ROOT_INSTANCE_ID,
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "Box",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $styleSources.set(
    new Map([[styleSourceId, { id: styleSourceId, type: "local" }]])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [styleSourceId] },
      ],
    ])
  );
  $styles.set(
    new Map([
      [
        `${styleSourceId}:base:color:`,
        {
          styleSourceId,
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value },
        },
      ],
    ])
  );
};

const addRootTokenStyle = ({
  styleSourceId,
  value,
}: {
  styleSourceId: string;
  value: string;
}) => {
  const styleSources = new Map($styleSources.get());
  styleSources.set(styleSourceId, {
    id: styleSourceId,
    type: "token",
    name: "primary",
  });
  $styleSources.set(styleSources);

  const rootSelection = $styleSourceSelections.get().get(ROOT_INSTANCE_ID);
  const selections = new Map($styleSourceSelections.get());
  selections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: [...(rootSelection?.values ?? []), styleSourceId],
  });
  $styleSourceSelections.set(selections);

  const styles = new Map($styles.get());
  styles.set(`${styleSourceId}:base:color:`, {
    styleSourceId,
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value },
  });
  $styles.set(styles);
};

const updateRootLocalStyle = (value: string) => {
  const rootLocalStyle = Array.from($styles.get().values()).find(
    (style) =>
      $styleSources.get().get(style.styleSourceId)?.type === "local" &&
      style.property === "color"
  );
  if (rootLocalStyle === undefined) {
    throw new Error("Expected root local color style");
  }
  const styles = new Map($styles.get());
  styles.set(`${rootLocalStyle.styleSourceId}:base:color:`, {
    ...rootLocalStyle,
    value: { type: "keyword", value },
  });
  $styles.set(styles);
};

const setupProjectWithRootStyle = ({
  projectId,
  pageId,
  rootInstanceId,
  styleSourceId,
  color,
}: {
  projectId: string;
  pageId: string;
  rootInstanceId: string;
  styleSourceId: string;
  color: string;
}) => {
  $project.set({ id: projectId } as Project);
  resetBuildStores();
  const pages = createDefaultPages({ homePageId: pageId, rootInstanceId });
  $pages.set(pages);
  $instances.set(
    new Map([
      [
        rootInstanceId,
        {
          type: "instance",
          id: rootInstanceId,
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  setRootLocalStyle({ styleSourceId, value: color });
  return pages;
};

test("copies the selected page root from the copy plugin", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const pages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  const page = pages.pages.get("source-page");
  if (page === undefined) {
    throw new Error("Expected source page");
  }
  page.name = "Selected Page";
  $pages.set(pages);
  $selectedPageId.set("source-page");
  selectInstance(["source-root"]);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  expect(await pageText.onCopy?.()).toContain('"type":"page"');
  expect(await pageText.onCopy?.()).toContain('"name":"Selected Page"');
});

test("pastes a same-project page repeatedly without reusing its source grant", async () => {
  const pages = setupProjectWithRootStyle({
    projectId: "same-project",
    pageId: "source-page",
    rootInstanceId: "source-body",
    styleSourceId: "source-local",
    color: "red",
  });
  const clipboard = JSON.parse((await copyPageData("source-page")) ?? "");
  clipboard["@webstudio/page/v0.1"].sourceGrant = "expired-after-first-paste";
  clipboard["@webstudio/page/v0.1"].sourceRevision = {
    buildId: "source-build",
    version: 4,
  };
  const transferPage = vi.fn(transferBuilderPage);
  const initialPageCount = pages.pages.size;

  expect(
    await handlePastePage(
      JSON.stringify(clipboard),
      ROOT_FOLDER_ID,
      transferPage
    )
  ).toEqual(pasteHandled);
  expect(
    await handlePastePage(
      JSON.stringify(clipboard),
      ROOT_FOLDER_ID,
      transferPage
    )
  ).toEqual(pasteHandled);

  expect($pages.get()?.pages.size).toBe(initialPageCount + 2);
  expect(transferPage).not.toHaveBeenCalled();
  expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
});

test("reuses same-project image assets when pasting a page", async () => {
  const projectId = "same-project-assets";
  $project.set({ id: projectId } as Project);
  resetBuildStores();
  $pages.set(
    createDefaultPages({ homePageId: "source-page", rootInstanceId: "body" })
  );
  $selectedPageId.set("source-page");
  const sourceAsset = {
    id: "same-project-image",
    projectId,
    name: "image.svg",
    type: "image",
    size: 128,
    format: "svg",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 1200, height: 800 },
  } satisfies Asset;
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [{ type: "id", value: "image" }],
        },
      ],
      [
        "image",
        {
          type: "instance",
          id: "image",
          component: "Image",
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "image-src",
        {
          id: "image-src",
          instanceId: "image",
          name: "src",
          type: "asset",
          value: sourceAsset.id,
        },
      ],
    ])
  );
  const clipboard = await copyPageData("source-page", mockCopyGrantRequest);
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");

  await expect(
    handlePastePage(clipboard ?? "", ROOT_FOLDER_ID)
  ).resolves.toEqual(pasteHandled);

  expect($pages.get()?.pages.size).toBe(2);
  expect(importAssets).not.toHaveBeenCalled();
  expect(
    [...$props.get().values()].filter(
      (prop) => prop.name === "src" && prop.value === sourceAsset.id
    )
  ).toHaveLength(2);
});

test("copies local page data when draft persistence has failed, including asset-bearing pages", async () => {
  setupProjectWithRootStyle({
    projectId: "same-project",
    pageId: "source-page",
    rootInstanceId: "source-body",
    styleSourceId: "source-local",
    color: "red",
  });
  draftPersistence.reset("same-project");
  draftPersistence.begin("same-project", "failed-save");
  draftPersistence.complete("same-project", "failed-save", false);
  const request = vi.fn<typeof fetch>();

  try {
    const clipboardData = await copyPageData("source-page", request);
    expect(clipboardData).toBeDefined();
    const data = JSON.parse(clipboardData ?? "")["@webstudio/page/v0.1"];
    expect(data.sourceProjectId).toBe("same-project");
    expect(data.sourceGrant).toBeUndefined();
    expect(request).not.toHaveBeenCalled();

    // Asset-bearing page skips grant issuance on failed draft persistence while
    // serializing sourceGrantError so same-project paste works and cross-project fails.
    const heroAsset: Asset = {
      id: "hero-asset",
      projectId: "same-project",
      name: "hero.png",
      type: "image",
      format: "png",
      size: 64,
      createdAt: "2026-01-01T00:00:00.000Z",
      meta: { width: 100, height: 100 },
    };
    $assets.set(new Map([[heroAsset.id, heroAsset]]));
    const sourcePage = $pages.get()!.pages.get("source-page")!;
    $pages.set({
      ...$pages.get()!,
      pages: new Map([
        [
          sourcePage.id,
          {
            ...sourcePage,
            meta: { ...sourcePage.meta, socialImageAssetId: heroAsset.id },
          },
        ],
      ]),
    });

    const assetClipboard = await copyPageData("source-page", request);
    expect(typeof assetClipboard).toBe("string");
    expect(request).not.toHaveBeenCalled();
    const assetData = JSON.parse(assetClipboard ?? "")["@webstudio/page/v0.1"];
    expect(assetData.sourceProjectId).toBe("same-project");
    expect(assetData.sourceGrant).toBeUndefined();
    expect(assetData.sourceGrantError).toBe("PAGE_COPY_RECOPY_REQUIRED");

    // Same-project paste ignores sourceGrantError and succeeds locally.
    await expect(
      handlePastePage(assetClipboard as string, ROOT_FOLDER_ID)
    ).resolves.toEqual(pasteHandled);
    expect($pages.get()?.pages.size).toBe(2);

    // Cross-project paste fails clearly with the grant error.
    resetBuildStores();
    $project.set({ id: "other-project" } as Project);
    $pages.set(
      createDefaultPages({
        homePageId: "other-home",
        rootInstanceId: "other-body",
      })
    );
    $instances.set(
      new Map([
        [
          "other-body",
          {
            id: "other-body",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );
    const finishedProgress = globalProgress.start(10);
    finishedProgress.complete();
    await expect(
      handlePastePage(assetClipboard as string, ROOT_FOLDER_ID)
    ).resolves.toMatchObject({
      success: false,
      error:
        "The copied page authorization expired or is missing. Copy it from the source project again.",
      transfer: { code: "PAGE_COPY_RECOPY_REQUIRED" },
    });
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });

    // If the active project changes while waiting on draft persistence, reject as stale.
    resetBuildStores();
    $project.set({ id: "same-project" } as Project);
    $pages.set(
      createDefaultPages({
        homePageId: "source-page",
        rootInstanceId: "source-body",
      })
    );
    $assets.set(new Map([[heroAsset.id, heroAsset]]));
    const resetPage = $pages.get()!.pages.get("source-page")!;
    $pages.set({
      ...$pages.get()!,
      pages: new Map([
        [
          resetPage.id,
          {
            ...resetPage,
            meta: { ...resetPage.meta, socialImageAssetId: heroAsset.id },
          },
        ],
      ]),
    });
    draftPersistence.reset("same-project");
    draftPersistence.begin("same-project", "in-flight");
    const staleCopy = copyPageData("source-page", request);
    $project.set({ id: "switched-project" } as Project);
    draftPersistence.complete("same-project", "in-flight", false);
    await expect(staleCopy).rejects.toThrow("PAGE_COPY_SOURCE_STALE");
    expect(request).not.toHaveBeenCalled();
  } finally {
    draftPersistence.reset();
  }
});

test("copies the edited folder from the copy plugin", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const pages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  pages.folders.set("source-folder", {
    id: "source-folder",
    name: "Edited Folder",
    slug: "edited-folder",
    children: [],
  });
  $pages.set(pages);
  $editingPageId.set("source-folder");
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  expect(await pageText.onCopy?.()).toContain('"type":"folder"');
  expect(await pageText.onCopy?.()).toContain('"name":"Edited Folder"');
});

test("copies page data across projects", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  const variable: DataSource = {
    id: "source-variable",
    scopeInstanceId: "source-root",
    name: "title",
    type: "variable",
    value: { type: "string", value: "" },
  };
  const variableName = encodeDataSourceVariable(variable.id);
  const sourcePage = sourcePages.pages.get("source-page");
  if (sourcePage === undefined) {
    throw new Error("Expected source page");
  }
  sourcePage.name = "Landing";
  sourcePage.path = "/landing";
  sourcePage.title = `"Landing " + ${variableName}`;
  sourcePage.meta.description = `"Description " + ${variableName}`;

  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  $dataSources.set(new Map([[variable.id, variable]]));

  const clipboardData = await copyPageData("source-page");
  expect(clipboardData).toBeDefined();

  $project.set({ id: "target-project" } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-page",
    rootInstanceId: "target-root",
  });
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  const pastedPage = Array.from($pages.get()?.pages.values() ?? []).find(
    (page) => page.name === "Landing"
  );
  expect(pastedPage).toEqual({
    id: expect.any(String),
    name: "Landing",
    path: "/landing",
    title: expect.stringContaining("$ws$dataSource$"),
    rootInstanceId: expect.not.stringMatching("source-root"),
    meta: {
      description: expect.stringContaining("$ws$dataSource$"),
    },
  });
  expect($instances.get().has(pastedPage?.rootInstanceId ?? "")).toBe(true);
  expect($dataSources.get().has("source-variable")).toBe(false);
  expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
});

const checkCrossOriginPageAssets = async (targetProjectId: string) => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  const sourceAsset = {
    id: "source-asset",
    projectId: "source-project",
    name: "hero.png",
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 1200, height: 800 },
  } satisfies Asset;
  const importedAsset = {
    ...sourceAsset,
    id: "imported-asset",
    projectId: targetProjectId,
  } satisfies Asset;
  const sourcePage = sourcePages.pages.get("source-page");
  if (sourcePage === undefined) {
    throw new Error("Expected source page");
  }
  sourcePage.meta.socialImageAssetId = sourceAsset.id;
  sourcePage.marketplace = { thumbnailAssetId: sourceAsset.id };
  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  const clipboardData = JSON.parse(
    (await copyPageData("source-page", mockCopyGrantRequest)) ?? ""
  );
  expect(clipboardData["@webstudio/page/v0.1"].sourceOrigin).toBe(
    window.location.origin
  );
  expect(clipboardData["@webstudio/page/v0.1"].sourceGrant).toBe(
    "source-grant"
  );
  expect(clipboardData["@webstudio/page/v0.1"].assetPaths).toEqual({
    "source-asset": "hero.png",
  });
  clipboardData["@webstudio/page/v0.1"].sourceOrigin =
    "https://source.example.com";
  delete clipboardData["@webstudio/page/v0.1"].sourceGrant;
  delete clipboardData["@webstudio/page/v0.1"].sourceRevision;

  $project.set({ id: targetProjectId } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-page",
    rootInstanceId: "target-root",
  });
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");
  const incompleteClipboardData = structuredClone(clipboardData);
  incompleteClipboardData["@webstudio/page/v0.1"].bodyFragment.assets = [];
  expect(
    await handlePastePage(
      JSON.stringify(incompleteClipboardData),
      ROOT_FOLDER_ID
    )
  ).toEqual({
    success: false,
    error:
      "Could not paste Webstudio page data. The clipboard data appears to be incomplete or invalid.",
  });
  expect(importAssets).not.toHaveBeenCalled();

  const queryClipboardData = structuredClone(clipboardData);
  queryClipboardData["@webstudio/page/v0.1"].bodyFragment.resources = [
    {
      id: "query-1",
      name: "Query",
      method: "post",
      url: '"/$resources/assets"',
      control: "system",
      headers: [],
      body: createStructuredAssetQueryResourceBody({
        ...createDefaultStructuredAssetQueryResourceConfiguration(),
        result: "one",
        where: { field: ["name"], operator: "eq", value: '"hero.png"' },
      }),
    },
  ];
  expect(
    await handlePastePage(JSON.stringify(queryClipboardData), ROOT_FOLDER_ID)
  ).toMatchObject({
    success: false,
    transfer: { code: "PAGE_COPY_SOURCE_UNAUTHORIZED" },
  });
  expect(importAssets).not.toHaveBeenCalled();

  // Normal cross-cloud Copy (no grant) and legacy clipboards transfer public assets via importAssets.
  importAssets.mockImplementation(
    async (_projectId, inputs) =>
      new Map(inputs.map(({ asset }) => [asset.id, importedAsset]))
  );
  expect(
    await handlePastePage(JSON.stringify(clipboardData), ROOT_FOLDER_ID)
  ).toEqual(pasteHandled);
  expect(importAssets).toHaveBeenCalledTimes(1);

  resetBuildStores();
  $project.set({ id: targetProjectId } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-root",
    })
  );
  $selectedPageId.set("target-page");
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  importAssets.mockClear();

  const legacyClipboardData = structuredClone(clipboardData);
  delete legacyClipboardData["@webstudio/page/v0.1"].sourceProjectId;
  delete legacyClipboardData["@webstudio/page/v0.1"].sourceGrant;
  delete legacyClipboardData["@webstudio/page/v0.1"].sourceGrantError;
  delete legacyClipboardData["@webstudio/page/v0.1"].sourceRevision;

  expect(
    await handlePastePage(JSON.stringify(legacyClipboardData), ROOT_FOLDER_ID)
  ).toEqual(pasteHandled);
  expect(importAssets).toHaveBeenCalledWith(
    targetProjectId,
    expect.arrayContaining([
      expect.objectContaining({
        asset: sourceAsset,
        url: "https://source.example.com/cgi/image/hero.png?format=raw",
      }),
    ]),
    { onProgress: expect.any(Function) }
  );
  const legacyPastedPage = Array.from($pages.get()?.pages.values() ?? []).find(
    ({ id }) => id !== "target-page"
  );
  expect(legacyPastedPage?.meta.socialImageAssetId).toBe(importedAsset.id);
  expect(legacyPastedPage?.marketplace?.thumbnailAssetId).toBe(
    importedAsset.id
  );

  resetBuildStores();
  $project.set({ id: targetProjectId } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-root",
    })
  );
  $selectedPageId.set("target-page");
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  importAssets.mockClear();

  const sourceBuild = { buildId: "source-build", version: 4 };
  const targetBuild = {
    buildId: "target-build",
    version: 9,
    contractVersion: "copy-contract",
    storageScope: "target-storage",
  };
  const transferData = clipboardData["@webstudio/page/v0.1"];
  transferData.sourceGrant = "scoped-copy-grant";
  transferData.sourceRevision = sourceBuild;
  let uploaded: Asset | undefined;
  let reservedId = "";
  let reads = 0;
  const stepOrder: string[] = [];
  const readSourceRequest: typeof fetch = async (url, init) => {
    expect(new URL(String(url)).origin).toBe("https://source.example.com");
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
    const body = JSON.parse(String(init?.body));
    expect(body.grant).toBe("scoped-copy-grant");
    if (body.kind === "manifest") {
      return Response.json({
        source: {
          projectId: "source-project",
          pageId: "source-page",
          ...sourceBuild,
        },
        storageScope: "source-storage",
        assets: [sourceAsset],
        folders: [],
      });
    }
    expect(body.assetId).toBe(sourceAsset.id);
    expect(body.expectedName).toBe(sourceAsset.name);
    reads += 1;
    return new Response(new Uint8Array(sourceAsset.size));
  };
  const destinationOrigin =
    "https://p-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.apps.webstudio.is";
  const request: typeof fetch = async (url, init) => {
    const requested = new URL(String(url));
    expect(requested.origin).toBe(destinationOrigin);
    const path = requested.pathname;
    if (path.startsWith("/trpc/")) {
      return respondTrpcBatch(requested, init, (name, payload) => {
        if (name === "build.listProjectAssets") {
          return { assets: uploaded === undefined ? [] : [uploaded] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        if (name === "build.getPageCopyDestination") {
          return targetBuild;
        }
        if (name === "build.reservePageCopyAsset") {
          reservedId = String(payload.assetId);
          stepOrder.push("reserve");
          return {
            name: "reserved-hero.png",
            assetId: reservedId,
            deduplicated: false,
          };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    if (path === "/rest/assets/uploads/reserved-hero.png") {
      uploaded = { ...importedAsset, id: reservedId };
      stepOrder.push("upload");
      return Response.json({ uploadedAssets: [uploaded] });
    }
    throw new Error(`Unexpected transfer request: ${path}`);
  };

  draftPersistence.reset(targetProjectId);
  const unsubscribe = serverSyncStore.subscribe((id, payload) => {
    if (payload.some(({ namespace }) => namespace === "pages")) {
      stepOrder.push("commit");
      reportTransactionCompletion(id, true);
    }
  });
  try {
    const transfer = (input: Parameters<typeof transferBuilderPage>[0]) =>
      transferBuilderPage({
        ...input,
        request,
        readSourceRequest,
        destinationOrigin,
      });
    transferData.sourceRevision = { buildId: "stale-build", version: 4 };
    expect(
      await handlePastePage(
        JSON.stringify(clipboardData),
        ROOT_FOLDER_ID,
        transfer
      )
    ).toMatchObject({ success: false });
    expect(stepOrder).toEqual([]);
    transferData.sourceRevision = { ...sourceBuild, version: 3 };
    expect(
      await handlePastePage(
        JSON.stringify(clipboardData),
        ROOT_FOLDER_ID,
        transfer
      )
    ).toEqual(pasteHandled);
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
  const pastedPage = Array.from($pages.get()?.pages.values() ?? []).find(
    (page) => page.id !== "target-page"
  );
  expect(pastedPage?.meta.socialImageAssetId).toBe(reservedId);
  expect(pastedPage?.marketplace?.thumbnailAssetId).toBe(reservedId);
  expect(stepOrder).toEqual(["reserve", "upload", "commit"]);
  expect(reads).toBe(1);
  expect($assets.get().has(sourceAsset.id)).toBe(false);
};

test.each(["target-project", "source-project"])(
  "imports grantless legacy assets but requires grants for current page data to %s",
  checkCrossOriginPageAssets
);

test("copies the fixed Assets query results and their document dependencies", async () => {
  resetBuildStores();
  const sourceProjectId = "query-source";
  const targetProjectId = "query-target";
  $project.set({ id: sourceProjectId } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "source-page", rootInstanceId: "root" })
  );
  const query = {
    id: "query-data",
    type: "resource",
    name: "Article",
    resourceId: "article-query",
    scopeInstanceId: "root",
  } satisfies DataSource;
  $instances.set(
    new Map([
      [
        "root",
        {
          id: "root",
          type: "instance",
          component: "Body",
          children: [
            {
              type: "expression",
              value: `${encodeDataSourceVariable(query.id)}.data.title`,
            },
          ],
        },
      ],
    ])
  );
  $dataSources.set(new Map([[query.id, query]]));
  $resources.set(
    new Map([
      [
        query.resourceId,
        {
          id: query.resourceId,
          name: "Article",
          method: "post",
          url: '"/$resources/assets"',
          control: "system",
          headers: [],
          body: createStructuredAssetQueryResourceBody({
            ...createDefaultStructuredAssetQueryResourceConfiguration(),
            result: "one",
            where: { field: ["name"], operator: "eq", value: '"article.md"' },
          }),
        },
      ],
    ])
  );
  const documents = new Map([
    [
      "article",
      "---\ntitle: Article\nauthor:\n  $ref: ./author.md#frontmatter\n---\n",
    ],
    ["author", "---\navatar: ./hero.png\n---\n"],
  ]);
  const files = [...documents].map(
    ([id, contents]): Asset => ({
      id,
      projectId: sourceProjectId,
      name: `${id}.md`,
      format: "md",
      size: contents.length,
      type: "file",
      createdAt: "2026-01-01T00:00:00.000Z",
      meta: {},
    })
  );
  const hero: Asset = {
    ...files[0],
    id: "hero",
    name: "hero.png",
    format: "png",
    type: "image",
    meta: { width: 16, height: 16 },
  };
  const catalog = new Map([...files, hero].map((asset) => [asset.id, asset]));
  $assets.set(catalog);
  const session = createAssetContentSession({
    repository: {
      readContent: async ({ assetId }) => ({
        asset: catalog.get(assetId)!,
        data: (async function* () {
          yield new TextEncoder().encode(documents.get(assetId)!);
        })(),
      }),
      updateContent: async () => {
        throw new Error("Unexpected write to a source document");
      },
    },
    authorize: () => true,
  });
  assetContentBridgeTesting.initBridge(
    createAssetContentBridge({
      origin: window.location.origin,
      request: fetch,
      authorize: () => true,
      requireReload: () => {},
      getContentSession: () => session,
    })
  );

  const sourceRevision = { buildId: "source-build", version: 4 };
  const calls: string[] = [];
  const readAssets: string[] = [];
  let pastedAssets: Asset[] = [];
  const request: typeof fetch = async (url, init) => {
    const parsedUrl = new URL(String(url));
    if (parsedUrl.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsedUrl, init, (name, payload) => {
        calls.push(name);
        if (name === "build.issuePageCopySourceGrant") {
          expect(payload.assetIds).toEqual(["article"]);
          return {
            grant: "query-grant",
            ...sourceRevision,
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopySource") {
          expect(payload.projectId).toBe(sourceProjectId);
          return {
            ...sourceRevision,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "target-build",
            version: 5,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.listProjectAssets") {
          return {
            assets:
              payload.projectId === sourceProjectId
                ? [...catalog.values()]
                : pastedAssets,
          };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        if (name === "build.relinkPageCopyAssets") {
          expect(payload.sourceProjectId).toBe(sourceProjectId);
          expect(payload.grant).toBeUndefined();
          pastedAssets = (
            payload.assets as Array<{ sourceId: string; targetId: string }>
          ).map(({ sourceId, targetId }) => ({
            ...catalog.get(sourceId)!,
            id: targetId,
            projectId: targetProjectId,
          }));
          return { created: pastedAssets, reused: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    const contentMatch = parsedUrl.pathname.match(
      /^\/rest\/assets\/([^/]+)\/content$/
    );
    if (contentMatch !== null) {
      const assetId = decodeURIComponent(contentMatch[1]);
      const asset = catalog.get(assetId);
      if (asset === undefined) {
        return new Response(null, { status: 404 });
      }
      readAssets.push(assetId);
      return new Response(documents.get(assetId), {
        status: 200,
        headers: {
          [assetContentDescriptorHeader]:
            serializeAssetContentDescriptor(asset),
        },
      });
    }
    throw new Error(`Unexpected page copy request: ${url}`);
  };
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    const clipboard = await copyPageData("source-page", request);
    expect(typeof clipboard).toBe("string");
    expect(calls).toEqual(["build.issuePageCopySourceGrant"]);
    expect(readAssets).toEqual([]);
    const directPasteClipboard = JSON.parse(String(clipboard));
    delete directPasteClipboard["@webstudio/page/v0.1"].sourceGrant;
    calls.length = 0;

    resetBuildStores();
    $project.set({ id: targetProjectId } as Project);
    $pages.set(
      createDefaultPages({ homePageId: "target-page", rootInstanceId: "body" })
    );
    $instances.set(
      new Map([
        [
          "body",
          { id: "body", type: "instance", component: "Body", children: [] },
        ],
      ])
    );
    draftPersistence.reset(targetProjectId);

    const paste = (data: string) =>
      handlePastePage(data, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request, readSourceRequest: request })
      );
    await expect(paste(JSON.stringify(directPasteClipboard))).resolves.toEqual(
      pasteHandled
    );
    expect(calls).not.toContain("build.issuePageCopySourceGrant");
    expect(readAssets.sort()).toEqual(["article", "author"]);

    const [pastedQuery] = $resources.get().values();
    expect(
      parseStructuredAssetQueryResourceBody(pastedQuery?.body)?.where
    ).toEqual({
      field: ["id"],
      operator: "eq",
      value: '"article"',
    });
    expect([...$assets.get().keys()].sort()).toEqual([
      "article",
      "author",
      "hero",
    ]);

    const crossCloud = JSON.parse(String(clipboard));
    delete crossCloud["@webstudio/page/v0.1"].sourceGrant;
    crossCloud["@webstudio/page/v0.1"].sourceOrigin =
      "https://other-cloud.example";
    await expect(paste(JSON.stringify(crossCloud))).resolves.toMatchObject({
      success: false,
      error: "Could not authorize access to the source project.",
      transfer: { code: "PAGE_COPY_SOURCE_UNAUTHORIZED" },
    });
  } finally {
    unsubscribe();
    draftPersistence.reset();
    assetContentBridgeTesting.clearBridge();
    session.dispose();
  }
});

test("pastes a dynamic Assets query only in its source project and reports why", async () => {
  resetBuildStores();
  $project.set({ id: "query-source" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "source-page", rootInstanceId: "root" })
  );
  const articleName: DataSource = {
    id: "article-name",
    name: "Article name",
    scopeInstanceId: "root",
    type: "variable",
    value: { type: "string", value: "article.md" },
  };
  const article: DataSource = {
    id: "article",
    name: "Article",
    scopeInstanceId: "root",
    type: "resource",
    resourceId: "article-query",
  };
  const queryBody = createStructuredAssetQueryResourceBody({
    ...createDefaultStructuredAssetQueryResourceConfiguration(),
    result: "one",
    where: {
      field: ["name"],
      operator: "eq",
      value: encodeDataSourceVariable(articleName.id),
    },
  });
  $instances.set(
    new Map([
      [
        "root",
        {
          id: "root",
          type: "instance",
          component: "Body",
          children: [
            {
              type: "expression",
              value: `${encodeDataSourceVariable(article.id)}.data.title`,
            },
          ],
        },
      ],
    ])
  );
  $dataSources.set(
    new Map<string, DataSource>([
      [articleName.id, articleName],
      [article.id, article],
    ])
  );
  $resources.set(
    new Map([
      [
        article.resourceId,
        {
          id: article.resourceId,
          name: "Article",
          method: "post",
          url: '"/$resources/assets"',
          control: "system",
          headers: [],
          body: queryBody,
        },
      ],
    ])
  );
  const clipboard = (await copyPageData("source-page")) ?? "";

  await expect(handlePastePage(clipboard, ROOT_FOLDER_ID)).resolves.toEqual(
    pasteHandled
  );
  expect($pages.get()?.pages.size).toBe(2);
  expect($resources.get().size).toBe(2);

  resetBuildStores();
  $project.set({ id: "query-target" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "target-page", rootInstanceId: "body" })
  );
  await expect(
    handlePastePage(clipboard, ROOT_FOLDER_ID)
  ).resolves.toMatchObject({
    success: false,
    transfer: { code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" },
  });
  expect($pages.get()?.pages.size).toBe(1);
});

test("preserves legacy page metadata assets that exist in the destination", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();
  const sourcePages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  const sourcePage = sourcePages.pages.get("source-page");
  if (sourcePage === undefined) {
    throw new Error("Expected source page");
  }
  const sourceAsset = {
    id: "legacy-meta-asset",
    projectId: "source-project",
    name: "social.png",
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 1200, height: 630 },
  } satisfies Asset;
  sourcePage.meta.socialImageAssetId = sourceAsset.id;
  sourcePage.marketplace = { thumbnailAssetId: sourceAsset.id };
  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  const currentData = JSON.parse(
    (await copyPageData("source-page", mockCopyGrantRequest)) ?? ""
  )["@webstudio/page/v0.1"];
  delete currentData.sourceOrigin;
  delete currentData.sourceGrant;
  delete currentData.sourceRevision;
  currentData.bodyFragment.assets = [];
  const clipboardData = JSON.stringify({
    "@webstudio/page/v0.1": currentData,
  });

  $project.set({ id: "target-project" } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-page",
    rootInstanceId: "target-root",
  });
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  $assets.set(
    new Map([[sourceAsset.id, { ...sourceAsset, projectId: "target-project" }]])
  );
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");

  expect(await handlePastePage(clipboardData, ROOT_FOLDER_ID)).toEqual(
    pasteHandled
  );
  const pastedPage = Array.from($pages.get()?.pages.values() ?? []).find(
    (page) => page.id !== "target-page"
  );
  expect(pastedPage?.meta.socialImageAssetId).toBe(sourceAsset.id);
  expect(pastedPage?.marketplace?.thumbnailAssetId).toBe(sourceAsset.id);
  expect(importAssets).not.toHaveBeenCalled();
});

test.each([
  ["ours", "blue"],
  ["theirs", "red"],
] as const)(
  "resolves conflicting global root styles with %s",
  async (resolution, expectedColor) => {
    setupProjectWithRootStyle({
      projectId: "source-project",
      pageId: "source-page",
      rootInstanceId: "source-body",
      styleSourceId: "source-local",
      color: "red",
    });
    $styles.get().set("source-local:base:fontSize:", {
      styleSourceId: "source-local",
      breakpointId: "base",
      property: "fontSize",
      value: { type: "keyword", value: "medium" },
    });
    const clipboardData = await copyPageData("source-page");

    setupProjectWithRootStyle({
      projectId: "target-project",
      pageId: "target-page",
      rootInstanceId: "target-body",
      styleSourceId: "target-local",
      color: "blue",
    });
    const conflictDialog = vi
      .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
      .mockResolvedValue(resolution);

    await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

    expect(conflictDialog).toHaveBeenCalledWith([
      expect.objectContaining({
        incomingStyle: expect.objectContaining({
          property: "color",
          value: { type: "keyword", value: "red" },
        }),
      }),
    ]);
    expect($styles.get().get("target-local:base:color:")?.value).toEqual({
      type: "keyword",
      value: expectedColor,
    });
    expect($styles.get().get("target-local:base:fontSize:")?.value).toEqual({
      type: "keyword",
      value: "medium",
    });
  }
);

test("cancels page paste when global root style resolution is cancelled", async () => {
  setupProjectWithRootStyle({
    projectId: "source-project",
    pageId: "source-page",
    rootInstanceId: "source-body",
    styleSourceId: "source-local",
    color: "red",
  });
  const sourceAsset = {
    id: "source-asset",
    projectId: "source-project",
    name: "hero.png",
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 1200, height: 800 },
  } satisfies Asset;
  const sourcePage = $pages.get()?.pages.get("source-page");
  if (sourcePage === undefined) {
    throw new Error("Expected source page");
  }
  sourcePage.meta.socialImageAssetId = sourceAsset.id;
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  const clipboardData = await copyPageData("source-page", mockCopyGrantRequest);

  const targetPages = setupProjectWithRootStyle({
    projectId: "target-project",
    pageId: "target-page",
    rootInstanceId: "target-body",
    styleSourceId: "target-local",
    color: "blue",
  });
  const initialPageCount = targetPages.pages.size;
  vi.spyOn(
    builderApiTesting.api,
    "showRootStyleConflictDialog"
  ).mockResolvedValue("cancel");
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  expect($pages.get()?.pages.size).toBe(initialPageCount);
  expect(importAssets).not.toHaveBeenCalled();
  expect($styles.get().get("target-local:base:color:")?.value).toEqual({
    type: "keyword",
    value: "blue",
  });
});

test("checks current root styles after resolving token conflicts", async () => {
  setupProjectWithRootStyle({
    projectId: "source-project",
    pageId: "source-page",
    rootInstanceId: "source-body",
    styleSourceId: "source-local",
    color: "red",
  });
  addRootTokenStyle({ styleSourceId: "source-token", value: "red" });
  const clipboardData = await copyPageData("source-page");

  setupProjectWithRootStyle({
    projectId: "target-project",
    pageId: "target-page",
    rootInstanceId: "target-body",
    styleSourceId: "target-local",
    color: "red",
  });
  addRootTokenStyle({ styleSourceId: "target-token", value: "blue" });
  const tokenDialog = vi
    .spyOn(builderApiTesting.api, "showTokenConflictDialog")
    .mockImplementation(async () => {
      updateRootLocalStyle("blue");
      return "ours";
    });
  const rootConflictDialog = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("ours");

  tokenDialog.mockImplementationOnce(async () => {
    $project.set({ id: "other-project" } as Project);
    updateRootLocalStyle("blue");
    return "ours";
  });
  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);
  expect(tokenDialog).toHaveBeenCalledOnce();
  expect(rootConflictDialog).not.toHaveBeenCalled();
  $project.set({ id: "target-project" } as Project);
  updateRootLocalStyle("red");

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  expect(rootConflictDialog).toHaveBeenCalledOnce();
  expect($styles.get().get("target-local:base:color:")?.value).toEqual({
    type: "keyword",
    value: "blue",
  });
});

test("handles page paste data without falling through when insertion cannot complete", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-root",
  });
  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  const clipboardData = await copyPageData("source-page");
  expect(clipboardData).toBeDefined();

  resetBuildStores();
  $project.set(undefined);
  const targetPages = createDefaultPages({
    homePageId: "target-page",
    rootInstanceId: "target-root",
  });
  const initialPageCount = targetPages.pages.size;
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  await expect(
    handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID)
  ).resolves.toEqual(pasteHandled);
  expect($pages.get()?.pages.size).toBe(initialPageCount);
});

test("ignores non-page paste data", async () => {
  await expect(handlePastePage("plain text", ROOT_FOLDER_ID)).resolves.toEqual(
    pasteIgnored
  );
});

test("copies folder data with nested pages across projects", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-home",
    rootInstanceId: "source-home-root",
  });
  sourcePages.folders.set("source-folder", {
    id: "source-folder",
    name: "Docs",
    slug: "docs",
    children: ["source-page-a", "source-subfolder"],
  });
  sourcePages.folders.set("source-subfolder", {
    id: "source-subfolder",
    name: "Nested",
    slug: "nested",
    children: ["source-page-b"],
  });
  sourcePages.folders
    .get(sourcePages.rootFolderId)
    ?.children.push("source-folder");
  sourcePages.pages.set("source-page-a", {
    id: "source-page-a",
    name: "Overview",
    path: "/overview",
    title: `"Overview"`,
    rootInstanceId: "source-page-a-root",
    meta: {},
  });
  sourcePages.pages.set("source-page-b", {
    id: "source-page-b",
    name: "Details",
    path: "/details",
    title: `"Details"`,
    rootInstanceId: "source-page-b-root",
    meta: {},
  });

  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>(
      ["source-home-root", "source-page-a-root", "source-page-b-root"].map(
        (id) => [
          id,
          {
            type: "instance",
            id,
            component: "Body",
            children: [],
          },
        ]
      )
    )
  );
  setRootLocalStyle({ styleSourceId: "source-local", value: "red" });

  const clipboardData = await copyFolderData("source-folder");
  expect(clipboardData).toBeDefined();

  $project.set({ id: "target-project" } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-home",
    rootInstanceId: "target-home-root",
  });
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "target-home-root",
        {
          type: "instance",
          id: "target-home-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  setRootLocalStyle({ styleSourceId: "target-local", value: "blue" });
  const conflictDialog = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("ours");

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  expect(conflictDialog).toHaveBeenCalledOnce();
  expect($styles.get().get("target-local:base:color:")?.value).toEqual({
    type: "keyword",
    value: "blue",
  });
  const pastedFolder = Array.from($pages.get()?.folders.values() ?? []).find(
    (folder) => folder.name === "Docs"
  );
  expect(pastedFolder).toBeDefined();
  const pastedSubfolder = Array.from($pages.get()?.folders.values() ?? []).find(
    (folder) => folder.name === "Nested"
  );
  expect(pastedSubfolder).toBeDefined();
  const pastedPages = Array.from($pages.get()?.pages.values() ?? []).filter(
    (page) => page.name === "Overview" || page.name === "Details"
  );
  expect(pastedPages).toHaveLength(2);
  for (const page of pastedPages) {
    expect(page.rootInstanceId).not.toMatch(/^source-/);
    expect($instances.get().has(page.rootInstanceId)).toBe(true);
  }
});

test("preserves empty folder slugs when pasting folder data", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-home",
    rootInstanceId: "source-home-root",
  });
  sourcePages.folders.set("source-folder", {
    id: "source-folder",
    name: "Empty Slug Folder",
    slug: "",
    children: [],
  });
  sourcePages.folders
    .get(sourcePages.rootFolderId)
    ?.children.push("source-folder");
  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "source-home-root",
        {
          type: "instance",
          id: "source-home-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  const clipboardData = await copyFolderData("source-folder");
  expect(clipboardData).toBeDefined();

  $project.set({ id: "target-project" } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-home",
    rootInstanceId: "target-home-root",
  });
  targetPages.folders.set("existing-empty-slug-folder", {
    id: "existing-empty-slug-folder",
    name: "Existing Empty Slug Folder",
    slug: "",
    children: [],
  });
  targetPages.folders
    .get(targetPages.rootFolderId)
    ?.children.push("existing-empty-slug-folder");
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "target-home-root",
        {
          type: "instance",
          id: "target-home-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  const pastedFolder = Array.from($pages.get()?.folders.values() ?? []).find(
    (folder) => folder.name === "Empty Slug Folder"
  );
  expect(pastedFolder?.slug).toBe("");
});

test("copies template data as a template", async () => {
  $project.set({ id: "source-project" } as Project);
  resetBuildStores();

  const sourcePages = createDefaultPages({
    homePageId: "source-home",
    rootInstanceId: "source-home-root",
  });
  sourcePages.pageTemplates = new Map([
    [
      "template-id",
      {
        id: "template-id",
        name: "Landing Template",
        title: `"Landing title"`,
        rootInstanceId: "template-root",
        meta: { description: `"Template description"` },
      },
    ],
  ]);
  $pages.set(sourcePages);
  $selectedPageId.set(sourcePages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>(
      ["source-home-root", "template-root"].map((id) => [
        id,
        {
          type: "instance",
          id,
          component: "Body",
          children: [],
        },
      ])
    )
  );
  setRootLocalStyle({ styleSourceId: "source-local", value: "red" });

  const clipboardData = await copyTemplateData("template-id");
  expect(clipboardData).toBeDefined();

  $project.set({ id: "target-project" } as Project);
  resetBuildStores();
  const targetPages = createDefaultPages({
    homePageId: "target-home",
    rootInstanceId: "target-home-root",
  });
  $pages.set(targetPages);
  $selectedPageId.set(targetPages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "target-home-root",
        {
          type: "instance",
          id: "target-home-root",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  setRootLocalStyle({ styleSourceId: "target-local", value: "blue" });
  const conflictDialog = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("theirs");

  await handlePastePage(clipboardData ?? "", ROOT_FOLDER_ID);

  expect(conflictDialog).toHaveBeenCalledOnce();
  expect($styles.get().get("target-local:base:color:")?.value).toEqual({
    type: "keyword",
    value: "red",
  });
  const pastedTemplate = Array.from(
    $pages.get()?.pageTemplates?.values() ?? []
  ).find((template) => template.name === "Landing Template");
  expect(pastedTemplate).toEqual({
    id: expect.any(String),
    name: "Landing Template",
    title: `"Landing title"`,
    rootInstanceId: expect.any(String),
    meta: { description: `"Template description"` },
  });
  expect(pastedTemplate?.rootInstanceId).not.toBe("template-root");

  const pastedPage = Array.from($pages.get()?.pages.values() ?? []).find(
    (page) => page.name === "Landing Template"
  );
  expect(pastedPage).toBeUndefined();
});

test.each(["page", "template", "folder"] as const)(
  "prunes connected Content Block content and includes meta assets when copying a %s",
  async (type) => {
    resetBuildStores();
    $project.set({ id: "source-project" } as Project);
    const pages = createDefaultPages({
      homePageId: "page",
      rootInstanceId: "body",
    });
    const pageRecord = pages.pages.get("page")!;
    const sourceAsset = {
      id: "article",
      projectId: "source-project",
      name: "article.mdx",
      type: "file",
      format: "mdx",
      size: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: {},
    } satisfies Asset;
    const socialImage = {
      ...sourceAsset,
      id: "social-image",
      name: "social.png",
      type: "image" as const,
      format: "png",
      meta: { width: 100, height: 100 },
    } satisfies Asset;
    $assets.set(
      new Map<Asset["id"], Asset>([
        [sourceAsset.id, sourceAsset],
        [socialImage.id, socialImage],
      ])
    );
    pages.pages.set("page", {
      ...pageRecord,
      meta: { socialImageAssetId: socialImage.id },
    });
    pages.folders.set("folder", {
      id: "folder",
      name: "Folder",
      slug: "folder",
      children: ["page"],
    });
    pages.folders.set(ROOT_FOLDER_ID, {
      ...pages.folders.get(ROOT_FOLDER_ID)!,
      children: ["folder"],
    });
    pages.pageTemplates = new Map([
      [
        "template",
        {
          id: "template",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "body",
          meta: { socialImageAssetId: socialImage.id },
        },
      ],
    ]);
    $pages.set(pages);
    $selectedPageId.set("page");
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body",
          {
            type: "instance",
            id: "body",
            component: "Body",
            children: [{ type: "id", value: "block" }],
          },
        ],
        [
          "block",
          {
            type: "instance",
            id: "block",
            component: blockComponent,
            children: [
              { type: "id", value: "templates" },
              { type: "id", value: "authored" },
            ],
          },
        ],
        [
          "templates",
          {
            type: "instance",
            id: "templates",
            component: blockTemplateComponent,
            children: [],
          },
        ],
        [
          "authored",
          {
            type: "instance",
            id: "authored",
            component: "Paragraph",
            children: [{ type: "text", value: "Loaded" }],
          },
        ],
      ])
    );
    $props.set(
      new Map([
        [
          "source",
          {
            id: "source",
            instanceId: "block",
            name: "src",
            type: "asset",
            value: sourceAsset.id,
          },
        ],
      ])
    );

    const raw =
      type === "page"
        ? await copyPageData("page", mockCopyGrantRequest)
        : type === "template"
          ? await copyTemplateData("template", mockCopyGrantRequest)
          : await copyFolderData("folder", mockCopyGrantRequest);
    expect(typeof raw).toBe("string");
    const parsed = parsePageTransferData(raw as string);
    expect(parsed.owned && parsed.valid).toBe(true);
    if (!parsed.owned || !parsed.valid) {
      throw new Error("Expected valid clipboard envelope");
    }
    const preparedItem =
      parsed.data.type === "folder" ? parsed.data.children[0] : parsed.data;
    if (preparedItem === undefined || preparedItem.type === "folder") {
      throw new Error("Expected a prepared page-like item");
    }

    expect(preparedItem.bodyFragment.assets).toEqual([
      sourceAsset,
      socialImage,
    ]);
    expect(preparedItem.bodyFragment.instances).not.toContainEqual(
      expect.objectContaining({ id: "authored" })
    );
  }
);

test("renews an expired same-origin grant before pasting an unchanged assetless page", async () => {
  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  const pages = createDefaultPages({
    homePageId: "target-home",
    rootInstanceId: "body",
  });
  $pages.set(pages);
  $instances.set(
    new Map([
      [
        "body",
        { id: "body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  const copied = JSON.parse((await copyPageData("target-home")) ?? "");
  const item = copied["@webstudio/page/v0.1"];
  item.page.id = "source-home";
  item.sourceProjectId = "source";
  item.sourceGrant = "expired-grant";
  item.sourceRevision = { buildId: "source-build", version: 4 };
  const order: string[] = [];
  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (name === "build.issuePageCopySourceGrant") {
          expect(payload).not.toHaveProperty("assetIds");
          expect(payload).toMatchObject({
            projectId: "source",
            pageId: "source-home",
            renewGrant: "expired-grant",
          });
          order.push("renew");
          return {
            grant: "fresh-grant",
            ...item.sourceRevision,
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "target-build",
            version: 7,
            storageScope: "shared",
            contractVersion: "copy",
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: [] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    if (parsed.pathname === "/rest/page-copy/content") {
      const { grant } = JSON.parse(String(init?.body));
      if (grant === "expired-grant") {
        order.push("expired");
        return Response.json(
          { code: "PAGE_COPY_GRANT_EXPIRED" },
          { status: 403 }
        );
      }
      expect(grant).toBe("fresh-grant");
      return Response.json({
        source: {
          projectId: "source",
          pageId: "source-home",
          ...item.sourceRevision,
        },
        storageScope: "shared",
        assets: [],
        folders: [],
      });
    }
    throw new Error(`Unexpected copy request: ${parsed.pathname}`);
  };
  draftPersistence.reset("destination");
  const unsubscribe = serverSyncStore.subscribe((id, payload) => {
    if (payload.some(({ namespace }) => namespace === "pages")) {
      order.push("commit");
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(JSON.stringify(copied), ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request, readSourceRequest: request })
      )
    ).resolves.toEqual(pasteHandled);
    expect(order).toEqual(["expired", "renew", "commit"]);
    expect($pages.get()?.pages.size).toBe(2);
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
});

test("renews an expired same-origin grant while reading a page asset", async () => {
  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "target-home", rootInstanceId: "body" })
  );
  $instances.set(
    new Map([
      [
        "body",
        { id: "body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  const copied = JSON.parse((await copyPageData("target-home")) ?? "");
  const item = copied["@webstudio/page/v0.1"];
  const sourceAsset: Asset = {
    id: "source-image",
    projectId: "source",
    name: "hero.png",
    type: "image",
    size: 4,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 1, height: 1 },
  };
  item.page.id = "source-home";
  item.page.meta.socialImageAssetId = sourceAsset.id;
  item.bodyFragment.assets = [sourceAsset];
  item.assetPaths = { [sourceAsset.id]: sourceAsset.name };
  item.sourceProjectId = "source";
  item.sourceGrant = "old-grant";
  item.sourceRevision = { buildId: "source-build", version: 4 };
  const calls: string[] = [];
  let uploaded: Asset | undefined;
  let reservedId = "";
  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname;
    if (path.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (name === "build.issuePageCopySourceGrant") {
          expect(payload).toMatchObject({
            projectId: "source",
            pageId: "source-home",
            renewGrant: "old-grant",
          });
          calls.push("renew");
          return {
            grant: "new-grant",
            ...item.sourceRevision,
            storageScope: "source-storage",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "target-build",
            version: 7,
            storageScope: "destination-storage",
            contractVersion: "copy",
          };
        }
        if (name === "build.reservePageCopyAsset") {
          reservedId = String(payload.assetId);
          calls.push("reserve");
          return {
            name: "reserved-hero.png",
            assetId: reservedId,
            deduplicated: false,
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: uploaded === undefined ? [] : [uploaded] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    const body =
      init?.body === undefined || path.startsWith("/rest/assets/uploads/")
        ? undefined
        : JSON.parse(String(init.body));
    switch (path) {
      case "/rest/page-copy/content":
        if (body.kind === "manifest") {
          return Response.json({
            source: {
              projectId: "source",
              pageId: "source-home",
              ...item.sourceRevision,
            },
            storageScope: "source-storage",
            assets: [sourceAsset],
            folders: [],
          });
        }
        expect(body).toMatchObject({
          kind: "asset",
          assetId: sourceAsset.id,
          expectedName: sourceAsset.name,
        });
        calls.push(`read:${body.grant}`);
        if (body.grant === "old-grant") {
          return Response.json(
            { code: "PAGE_COPY_GRANT_EXPIRED" },
            { status: 403 }
          );
        }
        expect(body.grant).toBe("new-grant");
        return new Response(new Uint8Array(sourceAsset.size));
      case "/rest/assets/uploads/reserved-hero.png":
        uploaded = { ...sourceAsset, id: reservedId, projectId: "destination" };
        calls.push("upload");
        return Response.json({ uploadedAssets: [uploaded] });
      default:
        throw new Error(`Unexpected copy request: ${path}`);
    }
  };
  draftPersistence.reset("destination");
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(JSON.stringify(copied), ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request, readSourceRequest: request })
      )
    ).resolves.toEqual(pasteHandled);
    expect(calls).toEqual([
      "read:old-grant",
      "renew",
      "read:new-grant",
      "reserve",
      "upload",
    ]);
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
});

test("ordinary assetless Copy is synchronous and local even during pending draft saves, while assetful and share-link Copy issue lightweight grants", async () => {
  resetBuildStores();
  $project.set({ id: "source" } as Project);
  const sourcePages = createDefaultPages({
    homePageId: "source-home",
    rootInstanceId: "source-body",
  });
  sourcePages.pages.set("source-empty", {
    id: "source-empty",
    name: "Empty",
    path: "/empty",
    title: `"Empty"`,
    meta: {},
    rootInstanceId: "empty-body",
  });
  sourcePages.folders.get(ROOT_FOLDER_ID)?.children.push("source-empty");
  const sourceAsset: Asset = {
    id: "source-hero",
    projectId: "source",
    name: "hero.png",
    type: "image",
    size: 4,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 1, height: 1 },
  };
  sourcePages.pages.get("source-home")!.meta.socialImageAssetId =
    sourceAsset.id;
  $pages.set(sourcePages);
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  $instances.set(
    new Map([
      [
        "source-body",
        {
          id: "source-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
      [
        "empty-body",
        {
          id: "empty-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  const order: string[] = [];
  const sourceRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        order.push(name);
        if (name === "build.getPageCopySource") {
          return {
            buildId: "source-build",
            version: 4,
            contractVersion: "copy",
            storageScope: "source-scope",
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: [sourceAsset] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        if (name === "build.issuePageCopySourceGrant") {
          expect(payload.assetIds).toEqual([sourceAsset.id]);
          return {
            grant: "share-grant",
            buildId: "source-build",
            version: 4,
            storageScope: "source-scope",
          };
        }
        throw new Error(`Unexpected source tRPC: ${name}`);
      });
    }
    throw new Error(`Unexpected source request: ${parsed.pathname}`);
  };
  draftPersistence.reset("source");
  draftPersistence.begin("source", "pending-edit");

  // Ordinary assetless logged-in Copy returns synchronously with zero network calls.
  const ordinary = copyPageData("source-empty");
  expect(typeof ordinary).toBe("string");
  expect(order).toEqual([]);
  const ordinaryData = JSON.parse(ordinary as string)["@webstudio/page/v0.1"];
  expect(ordinaryData.sourceProjectId).toBe("source");
  expect(ordinaryData.sourceGrant).toBeUndefined();
  expect(ordinaryData.sourceRevision).toBeUndefined();

  // Assetful logged-in Copy waits for active source draft and issues an asset-scoped grant.
  const assetCopyPromise = copyPageData("source-home", sourceRequest);
  expect(order).toEqual([]);
  draftPersistence.complete("source", "pending-edit", true);
  const assetRaw = (await assetCopyPromise) ?? "";
  expect(order).toEqual(["build.issuePageCopySourceGrant"]);
  expect(JSON.parse(assetRaw)["@webstudio/page/v0.1"]).toMatchObject({
    sourceProjectId: "source",
    sourceGrant: "share-grant",
    sourceRevision: { buildId: "source-build", version: 4 },
    hasRenderedScope: false,
  });

  // Share-link Copy waits for active source draft and issues a lightweight source grant.
  order.length = 0;
  draftPersistence.begin("source", "pending-edit");
  $authToken.set("share-token");
  const shareCopyPromise = copyPageData("source-home", sourceRequest);
  expect(order).toEqual([]);
  draftPersistence.complete("source", "pending-edit", true);
  const shareRaw = (await shareCopyPromise) ?? "";
  expect(order).toEqual(["build.issuePageCopySourceGrant"]);
  const parsedShare = parsePageTransferData(shareRaw);
  expect(parsedShare.owned && parsedShare.valid).toBe(true);
  expect(JSON.parse(shareRaw)["@webstudio/page/v0.1"]).toMatchObject({
    sourceProjectId: "source",
    sourceGrant: "share-grant",
    sourceRevision: { buildId: "source-build", version: 4 },
    hasRenderedScope: false,
  });
  const grantlessAssetPayload = JSON.parse(shareRaw);
  delete grantlessAssetPayload["@webstudio/page/v0.1"].sourceGrant;
  delete grantlessAssetPayload["@webstudio/page/v0.1"].sourceRevision;
  const grantlessAssetRaw = JSON.stringify(grantlessAssetPayload);
  $authToken.set(undefined);
  draftPersistence.reset("source");
  draftPersistence.begin("source", "pending-edit");

  // Paste waits for active source draft before authorizing at Paste time.
  order.length = 0;
  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "destination-home",
      rootInstanceId: "destination-body",
    })
  );
  $instances.set(
    new Map([
      [
        "destination-body",
        {
          id: "destination-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  draftPersistence.reset("destination");
  let relinked: Asset | undefined;
  const destinationRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        order.push(name);
        if (name === "build.getPageCopySource") {
          return {
            buildId: "source-build",
            version: 4,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "destination-build",
            version: 8,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.listProjectAssets") {
          return {
            assets:
              payload.projectId === "source"
                ? [sourceAsset]
                : relinked === undefined
                  ? []
                  : [relinked],
          };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        if (name === "build.relinkPageCopyAssets") {
          expect(payload.sourceProjectId).toBe("source");
          expect(payload.grant).toBeUndefined();
          relinked = { ...sourceAsset, projectId: "destination" };
          return { created: [relinked], reused: [] };
        }
        throw new Error(`Unexpected destination tRPC: ${name}`);
      });
    }
    throw new Error(`Unexpected destination request: ${parsed.pathname}`);
  };
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    const pasting = handlePastePage(
      grantlessAssetRaw,
      ROOT_FOLDER_ID,
      (input) =>
        transferBuilderPage({
          ...input,
          request: destinationRequest,
        })
    );
    await Promise.resolve();
    expect(order).toEqual([]);
    draftPersistence.complete("source", "pending-edit", true);
    await expect(pasting).resolves.toEqual(pasteHandled);
    expect(order).toContain("build.relinkPageCopyAssets");
    expect(order).not.toContain("build.issuePageCopySourceGrant");
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
});

test("reports global progress during whole-page paste and cleans up on completion and failure", async () => {
  const sourceAsset: Asset = {
    id: "source-asset",
    projectId: "source-project",
    name: "hero.png",
    type: "image",
    format: "png",
    size: 100,
    createdAt: "2026-01-01",
    meta: { width: 100, height: 100 },
  };
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "source-page",
      rootInstanceId: "source-root",
    })
  );
  $selectedPageId.set("source-page");
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  $instances.set(
    new Map([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  const page = $pages.get()!.pages.get("source-page")!;
  $pages.set({
    ...$pages.get()!,
    pages: new Map([
      [
        page.id,
        {
          ...page,
          meta: {
            ...page.meta,
            socialImageAssetId: sourceAsset.id,
          },
        },
      ],
    ]),
  });
  const clipboard = JSON.parse(
    (await copyPageData("source-page", mockCopyGrantRequest)) ?? ""
  );
  clipboard["@webstudio/page/v0.1"].sourceOrigin = "https://source.example.com";
  clipboard["@webstudio/page/v0.1"].sourceGrant = "grant-1";
  clipboard["@webstudio/page/v0.1"].sourceRevision = {
    buildId: "source-build",
    version: 1,
  };

  resetBuildStores();
  $project.set({ id: "target-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-root",
    })
  );
  $selectedPageId.set("target-page");
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );

  let resolveTransfer!: (value: {
    status: "committed";
    pageId: string;
    didReachBreakpointLimit: boolean;
  }) => void;
  const transferPage = vi.fn(
    () =>
      new Promise<{
        status: "committed";
        pageId: string;
        didReachBreakpointLimit: boolean;
      }>((resolve) => {
        resolveTransfer = resolve;
      })
  );

  const pastePromise = handlePastePage(
    JSON.stringify(clipboard),
    ROOT_FOLDER_ID,
    transferPage as unknown as typeof transferBuilderPage
  );
  await vi.waitFor(() => {
    expect(transferPage).toHaveBeenCalledOnce();
  });
  expect(globalProgress.getSnapshot().activeCount).toBe(1);
  expect(globalProgress.getSnapshot().value).toBeGreaterThan(0);

  resolveTransfer({
    status: "committed",
    pageId: "pasted-page",
    didReachBreakpointLimit: false,
  });
  await expect(pastePromise).resolves.toEqual(pasteHandled);
  expect(globalProgress.getSnapshot()).toEqual({ value: 100, activeCount: 0 });

  globalProgress.reset();
  const failingTransferPage = vi.fn(async () => {
    throw new Error("Transfer failed");
  });
  const failedPaste = await handlePastePage(
    JSON.stringify(clipboard),
    ROOT_FOLDER_ID,
    failingTransferPage as unknown as typeof transferBuilderPage
  );
  expect(failedPaste).toMatchObject({ success: false });
  expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
});

test("uses a single global progress owner during whole-page transfer", async () => {
  const sourcePages = createDefaultPages({
    homePageId: "source-home",
    rootInstanceId: "source-body",
  });
  resetBuildStores();
  $project.set({ id: "source" } as Project);
  $pages.set(sourcePages);
  $instances.set(
    new Map([
      [
        "source-body",
        {
          id: "source-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  const sourceRequest: typeof fetch = async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === "/rest/page-copy/content") {
      return Response.json({
        source: {
          projectId: "source",
          pageId: "source-home",
          buildId: "source-build",
          version: 1,
        },
        storageScope: "source-scope",
        assets: [],
        folders: [],
      });
    }
    throw new Error(`Unexpected source request: ${path}`);
  };
  draftPersistence.reset("source");
  const clipboard = JSON.parse(
    (await copyPageData("source-home", sourceRequest)) ?? ""
  );
  clipboard["@webstudio/page/v0.1"].sourceOrigin = "https://source.example";
  clipboard["@webstudio/page/v0.1"].sourceProjectId = "source";
  clipboard["@webstudio/page/v0.1"].sourceGrant = "grant-1";
  clipboard["@webstudio/page/v0.1"].sourceRevision = {
    buildId: "source-build",
    version: 1,
  };

  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "destination-home",
      rootInstanceId: "destination-body",
    })
  );
  $instances.set(
    new Map([
      [
        "destination-body",
        {
          id: "destination-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  draftPersistence.reset("destination");
  const destinationRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name) => {
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "destination-build",
            version: 8,
            contractVersion: "copy",
            storageScope: "destination-scope",
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: [] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected destination tRPC: ${name}`);
      });
    }
    throw new Error(`Unexpected destination request: ${parsed.pathname}`);
  };

  let maxActiveCount = 0;
  const seenValues: number[] = [];
  const unsubscribeProgress = globalProgress.subscribe(() => {
    const snapshot = globalProgress.getSnapshot();
    maxActiveCount = Math.max(maxActiveCount, snapshot.activeCount);
    seenValues.push(snapshot.value);
  });
  const unsubscribeSync = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(JSON.stringify(clipboard), ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request: destinationRequest,
          readSourceRequest: sourceRequest,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(maxActiveCount).toBe(1);
    expect(seenValues).toContain(25);
    expect(seenValues).toContain(90);
    expect(seenValues).toContain(100);
    expect(globalProgress.getSnapshot().activeCount).toBe(0);
  } finally {
    unsubscribeProgress();
    unsubscribeSync();
    draftPersistence.reset();
  }
});

test("does not report 100% progress when a partial upload completes before legacy page paste fails", async () => {
  const docAsset: Asset = {
    id: "source-doc",
    projectId: "source-project",
    name: "post.md",
    type: "file",
    format: "md",
    size: 10,
    createdAt: "2026-01-01",
    meta: {},
  };
  const importedDocAsset: Asset = {
    ...docAsset,
    id: "imported-doc",
    projectId: "target-project",
  };
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "source-page",
      rootInstanceId: "source-root",
    })
  );
  $selectedPageId.set("source-page");
  $assets.set(new Map([[docAsset.id, docAsset]]));
  $instances.set(
    new Map([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "doc-prop",
        {
          id: "doc-prop",
          instanceId: "source-root",
          name: "content",
          type: "asset",
          value: docAsset.id,
        },
      ],
    ])
  );
  const clipboard = JSON.parse(
    (await copyPageData("source-page", mockCopyGrantRequest)) ?? ""
  );
  clipboard["@webstudio/page/v0.1"].sourceOrigin = "https://source.example.com";
  delete clipboard["@webstudio/page/v0.1"].sourceProjectId;
  delete clipboard["@webstudio/page/v0.1"].sourceGrant;
  delete clipboard["@webstudio/page/v0.1"].sourceGrantError;
  delete clipboard["@webstudio/page/v0.1"].sourceRevision;

  resetBuildStores();
  $project.set({ id: "target-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-root",
    })
  );
  $selectedPageId.set("target-page");
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );

  // Child upload completes normally, then document rewriting fails because the
  // remote document asset cannot be fetched in the test environment.
  const importAssets = vi
    .spyOn(builderApiTesting.api, "importAssets")
    .mockImplementation(async (_projectId, inputs) => {
      const childTask = globalProgress.start(10);
      childTask.set(90);
      childTask.complete();
      return new Map(inputs.map(({ asset }) => [asset.id, importedDocAsset]));
    });

  const seenValues: number[] = [];
  const unsubscribe = globalProgress.subscribe(() => {
    seenValues.push(globalProgress.getSnapshot().value);
  });

  try {
    const result = await handlePastePage(
      JSON.stringify(clipboard),
      ROOT_FOLDER_ID
    );
    expect(result).toEqual({
      success: false,
      error: "Could not update Asset references in the copied content files.",
    });
    expect(importAssets).toHaveBeenCalledOnce();
    expect(seenValues).not.toContain(100);
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  } finally {
    unsubscribe();
  }
});

test("uses a single forward-moving global progress owner for legacy page paste", async () => {
  const sourceAsset: Asset = {
    id: "source-asset",
    projectId: "source-project",
    name: "hero.png",
    type: "image",
    format: "png",
    size: 100,
    createdAt: "2026-01-01",
    meta: { width: 100, height: 100 },
  };
  const importedAsset: Asset = {
    ...sourceAsset,
    id: "imported-asset",
    projectId: "target-project",
  };
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "source-page",
      rootInstanceId: "source-root",
    })
  );
  $selectedPageId.set("source-page");
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  $instances.set(
    new Map([
      [
        "source-root",
        {
          type: "instance",
          id: "source-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );
  const page = $pages.get()!.pages.get("source-page")!;
  $pages.set({
    ...$pages.get()!,
    pages: new Map([
      [
        page.id,
        {
          ...page,
          meta: {
            ...page.meta,
            socialImageAssetId: sourceAsset.id,
          },
        },
      ],
    ]),
  });
  const clipboard = JSON.parse(
    (await copyPageData("source-page", mockCopyGrantRequest)) ?? ""
  );
  clipboard["@webstudio/page/v0.1"].sourceOrigin = "https://source.example.com";
  delete clipboard["@webstudio/page/v0.1"].sourceProjectId;
  delete clipboard["@webstudio/page/v0.1"].sourceGrant;
  delete clipboard["@webstudio/page/v0.1"].sourceGrantError;
  delete clipboard["@webstudio/page/v0.1"].sourceRevision;

  resetBuildStores();
  $project.set({ id: "target-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-root",
    })
  );
  $selectedPageId.set("target-page");
  $instances.set(
    new Map([
      [
        "target-root",
        {
          type: "instance",
          id: "target-root",
          component: "Body",
          children: [],
        } satisfies Instance,
      ],
    ])
  );

  const importAssets = vi
    .spyOn(builderApiTesting.api, "importAssets")
    .mockImplementation(async (_projectId, inputs, dependencies) => {
      dependencies?.onProgress?.(52.5);
      return new Map(inputs.map(({ asset }) => [asset.id, importedAsset]));
    });

  let maxActiveCount = 0;
  const seenValues: number[] = [];
  const unsubscribe = globalProgress.subscribe(() => {
    const snapshot = globalProgress.getSnapshot();
    maxActiveCount = Math.max(maxActiveCount, snapshot.activeCount);
    seenValues.push(snapshot.value);
  });

  try {
    await expect(
      handlePastePage(JSON.stringify(clipboard), ROOT_FOLDER_ID)
    ).resolves.toEqual(pasteHandled);
    expect(importAssets).toHaveBeenCalledWith(
      "target-project",
      expect.any(Array),
      { onProgress: expect.any(Function) }
    );
    expect(maxActiveCount).toBe(1);
    expect(seenValues).toEqual([10, 40, 70, 90, 100]);
    expect(globalProgress.getSnapshot().activeCount).toBe(0);
  } finally {
    unsubscribe();
  }
});

test("renews an expired same-storage source grant once during relink and clears unconfirmed target IDs before retry", async () => {
  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "target-home", rootInstanceId: "body" })
  );
  $instances.set(
    new Map([
      [
        "body",
        { id: "body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  const copied = JSON.parse((await copyPageData("target-home")) ?? "");
  const item = copied["@webstudio/page/v0.1"];
  const sourceAsset: Asset = {
    id: "source-image",
    projectId: "source",
    name: "hero.png",
    type: "image",
    size: 4,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 1, height: 1 },
  };
  item.page.id = "source-home";
  item.page.meta.socialImageAssetId = sourceAsset.id;
  item.bodyFragment.assets = [sourceAsset];
  item.assetPaths = { [sourceAsset.id]: sourceAsset.name };
  item.sourceProjectId = "source";
  item.sourceGrant = "old-grant";
  item.sourceRevision = { buildId: "source-build", version: 4 };

  const calls: string[] = [];
  let relinked: Asset[] = [];
  let failOnRetry = false;
  let renewCalls = 0;

  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname;
    if (path.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (name === "build.issuePageCopySourceGrant") {
          renewCalls += 1;
          expect(payload).toMatchObject({
            projectId: "source",
            pageId: "source-home",
            renewGrant: "old-grant",
          });
          calls.push("renew");
          return {
            grant: "new-grant",
            ...item.sourceRevision,
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "target-build",
            version: 7,
            storageScope: "shared",
            contractVersion: "copy",
          };
        }
        if (name === "build.relinkPageCopyAssets") {
          const grant = String(payload.grant);
          calls.push(`relink:${grant}`);
          if (grant === "old-grant" || failOnRetry) {
            return trpcError("FORBIDDEN", 403, "PAGE_COPY_GRANT_EXPIRED");
          }
          expect(grant).toBe("new-grant");
          relinked = (payload.assets as Array<{ targetId: string }>).map(
            ({ targetId }) => ({
              ...sourceAsset,
              id: targetId,
              projectId: "destination",
            })
          );
          return { created: relinked, reused: [] };
        }
        if (name === "build.listProjectAssets") {
          return { assets: relinked };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    const body =
      init?.body === undefined ? undefined : JSON.parse(String(init.body));
    if (path === "/rest/page-copy/content") {
      expect(body.kind).toBe("manifest");
      return Response.json({
        source: {
          projectId: "source",
          pageId: "source-home",
          ...item.sourceRevision,
        },
        storageScope: "shared",
        assets: [sourceAsset],
        folders: [],
      });
    }
    throw new Error(`Unexpected copy request: ${path}`);
  };

  draftPersistence.reset("destination");
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      calls.push("commit");
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(JSON.stringify(copied), ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request, readSourceRequest: request })
      )
    ).resolves.toEqual(pasteHandled);
    expect(calls).toEqual([
      "relink:old-grant",
      "renew",
      "relink:new-grant",
      "commit",
    ]);
    expect(renewCalls).toBe(1);

    // If the retried relink also receives 403 PAGE_COPY_GRANT_EXPIRED, renewal runs at most once
    // and unconfirmedAssetIds is cleared because no aliases were inserted.
    calls.length = 0;
    relinked = [];
    renewCalls = 0;
    failOnRetry = true;
    const failedResult = await transferBuilderPage({
      item,
      sourceOrigin: window.location.origin,
      sourceGrant: "old-grant",
      sourceProjectId: "source",
      sourceRevision: item.sourceRevision,
      targetFolderId: ROOT_FOLDER_ID,
      projectId: "destination",
      conflictResolution: undefined,
      rootStyleConflictResolution: undefined,
      request,
      readSourceRequest: request,
    });
    expect(renewCalls).toBe(1);
    expect(calls).toEqual(["relink:old-grant", "renew", "relink:new-grant"]);
    expect(failedResult).toMatchObject({
      status: "failed",
      code: "PAGE_COPY_GRANT_EXPIRED",
      artifacts: {
        assetIds: [],
        unconfirmedAssetIds: [],
      },
    });
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
});

const createCollidingFontPasteFixture = async ({
  supportsRelinkFilename,
  relinkResponseMode = "preserve",
}: {
  supportsRelinkFilename: boolean;
  relinkResponseMode?: "preserve" | "strip" | "wrong";
}) => {
  resetBuildStores();
  $project.set({ id: "destination" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "target-home", rootInstanceId: "body" })
  );
  $instances.set(
    new Map([
      [
        "body",
        { id: "body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  const copied = JSON.parse((await copyPageData("target-home")) ?? "");
  const item = copied["@webstudio/page/v0.1"];
  const displayBasename = "manrope_xYx48DNjIhcsBYeKDLY_v_vwn3T3IK21HqSFYice3Qv";
  const sourceAsset: Asset = {
    id: "pRaz3YYsLphShSe9wkWky",
    projectId: "source",
    name: `${displayBasename}_sourceStorage123456.woff2`,
    filename: displayBasename,
    type: "font",
    size: 42_128,
    format: "woff2",
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { family: "Manrope", style: "normal", weight: 400 },
  };
  const destinationAsset: Asset = {
    ...sourceAsset,
    id: "kE6tkV-xtVqEs97HKCD3j",
    projectId: "destination",
    name: `${displayBasename}_destStorage7890123.woff2`,
    filename: undefined,
  };
  item.page.id = "source-home";
  item.bodyFragment.assets = [sourceAsset];
  item.assetPaths = { [sourceAsset.id]: `${displayBasename}.woff2` };
  item.sourceProjectId = "source";
  item.sourceGrant = "grant-1";
  item.sourceRevision = { buildId: "source-build", version: 4 };

  const relinkRequests: unknown[] = [];
  let relinked: Asset | undefined;
  let commitCount = 0;
  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname;
    if (path.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "target-build",
            version: 7,
            storageScope: "shared",
            contractVersion: "copy",
            ...(supportsRelinkFilename ? { supportsRelinkFilename: true } : {}),
          };
        }
        if (name === "build.relinkPageCopyAssets") {
          const assets = payload.assets as Array<{
            targetId: string;
            filename?: string;
          }>;
          relinkRequests.push(assets);
          relinked = {
            ...sourceAsset,
            id: assets[0].targetId,
            projectId: "destination",
            filename:
              relinkResponseMode === "preserve"
                ? assets[0].filename
                : relinkResponseMode === "strip"
                  ? undefined
                  : `${displayBasename} wrong`,
          };
          return { created: [relinked], reused: [] };
        }
        if (name === "build.listProjectAssets") {
          return {
            assets:
              relinked === undefined
                ? [destinationAsset]
                : [destinationAsset, relinked],
          };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    if (path === "/rest/page-copy/content") {
      return Response.json({
        source: {
          projectId: "source",
          pageId: "source-home",
          ...item.sourceRevision,
        },
        storageScope: "shared",
        assets: [sourceAsset],
        folders: [],
      });
    }
    throw new Error(`Unexpected copy request: ${path}`);
  };

  draftPersistence.reset("destination");
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      commitCount += 1;
      reportTransactionCompletion(id, true);
    }
  });
  return {
    copiedJson: JSON.stringify(copied),
    displayBasename,
    sourceAsset,
    relinkRequests,
    getCommitCount: () => commitCount,
    request,
    cleanup: () => {
      unsubscribe();
      draftPersistence.reset();
    },
  };
};

test("same-storage Builder page paste relinks with a unique display filename on collision and reuses it on repeat paste", async () => {
  const fixture = await createCollidingFontPasteFixture({
    supportsRelinkFilename: true,
  });
  try {
    await expect(
      handlePastePage(fixture.copiedJson, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request: fixture.request,
          readSourceRequest: fixture.request,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(fixture.relinkRequests).toEqual([
      [
        {
          sourceId: fixture.sourceAsset.id,
          targetId: fixture.sourceAsset.id,
          expectedName: fixture.sourceAsset.name,
          folderId: undefined,
          filename: `${fixture.displayBasename} copy`,
        },
      ],
    ]);
    expect($assets.get().get(fixture.sourceAsset.id)).toMatchObject({
      id: fixture.sourceAsset.id,
      name: fixture.sourceAsset.name,
      filename: `${fixture.displayBasename} copy`,
    });
    expect(fixture.getCommitCount()).toBe(1);

    // Repeat paste reuses the already relinked alias without another relink or copy 2.
    await expect(
      handlePastePage(fixture.copiedJson, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request: fixture.request,
          readSourceRequest: fixture.request,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(fixture.relinkRequests).toHaveLength(1);
    expect(fixture.getCommitCount()).toBe(2);
  } finally {
    fixture.cleanup();
  }
});

test("Builder page paste fails safely with PAGE_COPY_ASSET_CONFLICT when older destination omits supportsRelinkFilename", async () => {
  const fixture = await createCollidingFontPasteFixture({
    supportsRelinkFilename: false,
  });
  try {
    const result = await handlePastePage(
      fixture.copiedJson,
      ROOT_FOLDER_ID,
      (input) =>
        transferBuilderPage({
          ...input,
          request: fixture.request,
          readSourceRequest: fixture.request,
        })
    );
    expect(result).toMatchObject({
      success: false,
      transfer: {
        status: "failed",
        code: "PAGE_COPY_ASSET_CONFLICT",
      },
    });
    expect(fixture.relinkRequests).toEqual([]);
    expect(fixture.getCommitCount()).toBe(0);
  } finally {
    fixture.cleanup();
  }
});

test.each(["strip", "wrong"] as const)(
  "Builder page paste rejects %s relink filename responses before committing",
  async (relinkResponseMode) => {
    const fixture = await createCollidingFontPasteFixture({
      supportsRelinkFilename: true,
      relinkResponseMode,
    });
    try {
      const result = await handlePastePage(
        fixture.copiedJson,
        ROOT_FOLDER_ID,
        (input) =>
          transferBuilderPage({
            ...input,
            request: fixture.request,
            readSourceRequest: fixture.request,
          })
      );
      expect(result).toMatchObject({
        success: false,
        transfer: {
          status: "failed",
          code: "PAGE_COPY_DESTINATION_ASSET_MISMATCH",
          artifacts: {
            assetIds: [],
            unconfirmedAssetIds: [fixture.sourceAsset.id],
          },
        },
      });
      expect(fixture.getCommitCount()).toBe(0);
      expect($assets.get().has(fixture.sourceAsset.id)).toBe(false);
    } finally {
      fixture.cleanup();
    }
  }
);

test("same-cloud folder and template pastes reuse assets and create asset folders through the transfer planner", async () => {
  for (const kind of ["folder", "template"] as const) {
    resetBuildStores();
    $project.set({ id: "source-project" } as Project);
    const sourcePages = createDefaultPages({
      homePageId: "source-home",
      rootInstanceId: "source-home-root",
    });
    const assetFolder = {
      id: "source-asset-folder",
      projectId: "source-project",
      name: "Media",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const asset: Asset = {
      id: "hero-asset",
      projectId: "source-project",
      folderId: assetFolder.id,
      name: "hero.png",
      type: "image",
      format: "png",
      size: 64,
      createdAt: "2026-01-01T00:00:00.000Z",
      meta: { width: 100, height: 100 },
    };
    $assetFolders.set(new Map([[assetFolder.id, assetFolder]]));
    $assets.set(new Map([[asset.id, asset]]));
    sourcePages.folders.set("source-folder", {
      id: "source-folder",
      name: "Campaign",
      slug: "campaign",
      children: ["source-home"],
    });
    sourcePages.folders
      .get(sourcePages.rootFolderId)
      ?.children.push("source-folder");
    sourcePages.pages.get("source-home")!.meta.socialImageAssetId = asset.id;
    sourcePages.pageTemplates = new Map([
      [
        "source-template",
        {
          id: "source-template",
          name: "Campaign Template",
          title: '"Campaign Template"',
          rootInstanceId: "source-home-root",
          meta: { socialImageAssetId: asset.id },
        },
      ],
    ]);
    $pages.set(sourcePages);
    $instances.set(
      new Map([
        [
          "source-home-root",
          {
            id: "source-home-root",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );

    const copyRequests: string[] = [];
    const copyRequest: typeof fetch = async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname.startsWith("/trpc/")) {
        return respondTrpcBatch(parsed, init, (name) => {
          copyRequests.push(name);
          if (name === "build.issuePageCopySourceGrant") {
            return {
              grant: "source-grant",
              buildId: "source-build",
              version: 2,
              storageScope: "shared",
            };
          }
          throw new Error(`Unexpected copy tRPC call: ${name}`);
        });
      }
      throw new Error(`Unexpected copy request: ${parsed.pathname}`);
    };
    const rawClipboard =
      kind === "folder"
        ? await copyFolderData("source-folder", copyRequest)
        : await copyTemplateData("source-template", copyRequest);
    expect(typeof rawClipboard).toBe("string");
    expect(copyRequests).toEqual(["build.issuePageCopySourceGrant"]);
    const clipboardPayload = JSON.parse(rawClipboard as string);
    delete clipboardPayload["@webstudio/page/v0.1"].sourceGrant;
    delete clipboardPayload["@webstudio/page/v0.1"].sourceRevision;
    const clipboard = JSON.stringify(clipboardPayload);

    resetBuildStores();
    $project.set({ id: "target-project" } as Project);
    $assetFolders.set(new Map());
    $pages.set(
      createDefaultPages({
        homePageId: "target-home",
        rootInstanceId: "target-home-root",
      })
    );
    $instances.set(
      new Map([
        [
          "target-home-root",
          {
            id: "target-home-root",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );
    draftPersistence.reset("target-project");
    let createdFolder:
      | { id: string; projectId: string; name: string; createdAt: string }
      | undefined;
    let relinkedAsset: Asset | undefined;
    const tRpcCalls: string[] = [];
    const request: typeof fetch = async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname.startsWith("/trpc/")) {
        return respondTrpcBatch(parsed, init, (name, payload) => {
          tRpcCalls.push(name);
          if (name === "build.getPageCopySource") {
            return {
              buildId: "source-build",
              version: 2,
              contractVersion: "copy",
              storageScope: "shared",
            };
          }
          if (name === "build.getPageCopyDestination") {
            return {
              buildId: "target-build",
              version: 5,
              contractVersion: "copy",
              storageScope: "shared",
              supportsRelinkFilename: true,
            };
          }
          if (name === "build.listProjectAssets") {
            return {
              assets:
                payload.projectId === "source-project"
                  ? [asset]
                  : relinkedAsset === undefined
                    ? []
                    : [relinkedAsset],
            };
          }
          if (name === "build.listProjectAssetFolders") {
            return {
              folders:
                payload.projectId === "source-project"
                  ? [assetFolder]
                  : createdFolder === undefined
                    ? []
                    : [createdFolder],
            };
          }
          if (name === "build.createProjectAssetFolder") {
            createdFolder = {
              id: "target-asset-folder",
              projectId: "target-project",
              name: String(payload.name),
              createdAt: "2026-01-01T00:00:00.000Z",
            };
            return { folder: createdFolder };
          }
          if (name === "build.relinkPageCopyAssets") {
            expect(payload.sourceProjectId).toBe("source-project");
            expect(payload.grant).toBeUndefined();
            const [item] = payload.assets as Array<{
              targetId: string;
              folderId?: string;
            }>;
            relinkedAsset = {
              ...asset,
              id: item.targetId,
              projectId: "target-project",
              folderId: item.folderId,
            };
            return { created: [relinkedAsset], reused: [] };
          }
          throw new Error(`Unexpected tRPC call: ${name}`);
        });
      }
      throw new Error(`Unexpected request: ${parsed.pathname}`);
    };
    const unsubscribe = serverSyncStore.subscribe((id, changes) => {
      if (changes.some(({ namespace }) => namespace === "pages")) {
        reportTransactionCompletion(id, true);
      }
    });
    try {
      await expect(
        handlePastePage(clipboard as string, ROOT_FOLDER_ID, (input) =>
          transferBuilderPage({ ...input, request })
        )
      ).resolves.toEqual(pasteHandled);
      expect(tRpcCalls).toContain("build.createProjectAssetFolder");
      expect(tRpcCalls).toContain("build.relinkPageCopyAssets");
      expect(tRpcCalls).not.toContain("build.issuePageCopySourceGrant");
      expect($assetFolders.get().get("target-asset-folder")?.name).toBe(
        "Media"
      );
      expect($assets.get().get(asset.id)?.folderId).toBe("target-asset-folder");
    } finally {
      unsubscribe();
      draftPersistence.reset();
    }
  }
});

test("supports same-cloud logged-in source to share-link destination via source grant, and rejects grantless or expired grants before calling fetchSession", async () => {
  const sourceAsset: Asset = {
    id: "source-asset",
    projectId: "source-project",
    name: "hero.png",
    type: "image",
    format: "png",
    size: 100,
    createdAt: "2026-01-01",
    meta: { width: 100, height: 100 },
  };
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "source-page",
      rootInstanceId: "source-root",
    })
  );
  $selectedPageId.set("source-page");
  $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
  $instances.set(
    new Map([
      [
        "source-root",
        {
          id: "source-root",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  const page = $pages.get()!.pages.get("source-page")!;
  $pages.set({
    ...$pages.get()!,
    pages: new Map([
      [
        page.id,
        {
          ...page,
          meta: { ...page.meta, socialImageAssetId: sourceAsset.id },
        },
      ],
    ]),
  });

  // Logged-in assetful Copy mints sourceGrant on source origin.
  const grantedClipboard = (await copyPageData(
    "source-page",
    mockCopyGrantRequest
  )) as string;
  expect(typeof grantedClipboard).toBe("string");
  expect(JSON.parse(grantedClipboard)["@webstudio/page/v0.1"].sourceGrant).toBe(
    "source-grant"
  );

  const grantlessPayload = JSON.parse(grantedClipboard);
  delete grantlessPayload["@webstudio/page/v0.1"].sourceGrant;
  delete grantlessPayload["@webstudio/page/v0.1"].sourceRevision;
  const grantlessClipboard = JSON.stringify(grantlessPayload);

  // Paste into a destination opened with a share-link $authToken.
  resetBuildStores();
  $project.set({ id: "dest-project" } as Project);
  $authToken.set("dest-share-token");
  $pages.set(
    createDefaultPages({
      homePageId: "dest-page",
      rootInstanceId: "dest-root",
    })
  );
  $instances.set(
    new Map([
      [
        "dest-root",
        {
          id: "dest-root",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  draftPersistence.reset("dest-project");

  // Grantless same-cloud paste in a share-link destination rejects immediately with zero network requests.
  const unusedRequest = vi.fn<typeof fetch>();
  await expect(
    handlePastePage(grantlessClipboard, ROOT_FOLDER_ID, (input) =>
      transferBuilderPage({ ...input, request: unusedRequest })
    )
  ).resolves.toMatchObject({
    success: false,
    transfer: { code: "PAGE_COPY_RECOPY_REQUIRED" },
  });
  expect(unusedRequest).not.toHaveBeenCalled();

  let relinkedAsset: Asset | undefined;
  let manifestExpired = false;
  const unexpectedSourceCalls: string[] = [];
  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/rest/page-copy/content") {
      if (manifestExpired) {
        return Response.json(
          { code: "PAGE_COPY_GRANT_EXPIRED" },
          { status: 403 }
        );
      }
      return Response.json({
        source: {
          projectId: "source-project",
          pageId: "source-page",
          buildId: "source-build",
          version: 2,
        },
        storageScope: "shared",
        assets: [sourceAsset],
        folders: [],
      });
    }
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (
          name === "build.getPageCopySource" ||
          name === "build.issuePageCopySourceGrant"
        ) {
          unexpectedSourceCalls.push(name);
          throw new Error(`Unexpected source session call: ${name}`);
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "dest-build",
            version: 5,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.listProjectAssets") {
          return {
            assets: relinkedAsset === undefined ? [] : [relinkedAsset],
          };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        if (name === "build.relinkPageCopyAssets") {
          expect(payload.grant).toBe("source-grant");
          expect(payload.sourceProjectId).toBeUndefined();
          const [item] = payload.assets as Array<{ targetId: string }>;
          relinkedAsset = {
            ...sourceAsset,
            id: item.targetId,
            projectId: "dest-project",
          };
          return { created: [relinkedAsset], reused: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    throw new Error(`Unexpected request: ${parsed.pathname}`);
  };
  const unsubscribe = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(grantedClipboard, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request,
          readSourceRequest: request,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(unexpectedSourceCalls).toEqual([]);

    // Expired grants in a share-link destination tab fail clearly with PAGE_COPY_RECOPY_REQUIRED
    // rather than attempting a session-only grant renewal.
    manifestExpired = true;
    await expect(
      handlePastePage(grantedClipboard, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request,
          readSourceRequest: request,
        })
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_RECOPY_REQUIRED" },
    });
    expect(unexpectedSourceCalls).toEqual([]);
  } finally {
    unsubscribe();
    draftPersistence.reset();
  }
});

test("rejects unrendered dynamic Content Block on folder paste using clipboard hasRenderedScope metadata", async () => {
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  const pages = createDefaultPages({
    homePageId: "rendered-home",
    rootInstanceId: "home-body",
  });
  pages.pages.set("unrendered-page", {
    id: "unrendered-page",
    name: "Unrendered",
    path: "/unrendered",
    title: `"Unrendered"`,
    meta: {},
    rootInstanceId: "unrendered-body",
  });
  pages.folders.set("copy-folder", {
    id: "copy-folder",
    name: "Copy Folder",
    slug: "copy-folder",
    children: ["unrendered-page"],
  });
  pages.folders.set(ROOT_FOLDER_ID, {
    ...pages.folders.get(ROOT_FOLDER_ID)!,
    children: ["rendered-home", "copy-folder"],
  });
  $pages.set(pages);
  $selectedPageId.set("rendered-home");
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "home-body",
        { id: "home-body", type: "instance", component: "Body", children: [] },
      ],
      [
        "unrendered-body",
        {
          id: "unrendered-body",
          type: "instance",
          component: "Body",
          children: [{ type: "id", value: "dynamic-block" }],
        },
      ],
      [
        "dynamic-block",
        {
          id: "dynamic-block",
          type: "instance",
          component: blockComponent,
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "dynamic-src",
        {
          id: "dynamic-src",
          instanceId: "dynamic-block",
          name: "src",
          type: "expression",
          value: "$ws$dataSource$dynamic",
        },
      ],
    ])
  );

  const clipboard = copyFolderData("copy-folder");
  expect(typeof clipboard).toBe("string");
  expect(
    JSON.parse(clipboard as string)["@webstudio/page/v0.1"].hasRenderedScope
  ).toBe(false);

  resetBuildStores();
  $project.set({ id: "dest-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "dest-home",
      rootInstanceId: "dest-body",
    })
  );
  $instances.set(
    new Map([
      [
        "dest-body",
        { id: "dest-body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  draftPersistence.reset("dest-project");

  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name) => {
        if (name === "build.getPageCopySource") {
          return {
            buildId: "source-build",
            version: 1,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "dest-build",
            version: 1,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: [] };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    throw new Error(`Unexpected request: ${parsed.pathname}`);
  };

  try {
    await expect(
      handlePastePage(clipboard as string, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request })
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" },
    });

    // Even when sourceGrantError is stripped, transferBuilderPage passes accurate
    // hasRenderedScope=false to planPageTransfer so unsupported dynamic sources still reject.
    const withoutGrantError = JSON.parse(clipboard as string);
    delete withoutGrantError["@webstudio/page/v0.1"].sourceGrantError;
    await expect(
      handlePastePage(
        JSON.stringify(withoutGrantError),
        ROOT_FOLDER_ID,
        (input) => transferBuilderPage({ ...input, request })
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_DYNAMIC_DEPENDENCY_UNSUPPORTED" },
    });
  } finally {
    draftPersistence.reset();
  }
});

test.each(["page", "template", "folder"] as const)(
  "transfers unrendered %s with Content Block backed by static Assets query using hasRenderedScope: false",
  async (kind) => {
    const sourceProjectId = "static-query-source";
    const targetProjectId = "static-query-dest";
    resetBuildStores();
    $project.set({ id: sourceProjectId } as Project);
    const pages = createDefaultPages({
      homePageId: "rendered-home",
      rootInstanceId: "home-body",
    });
    const docAsset: Asset = {
      id: "doc-asset",
      projectId: sourceProjectId,
      name: "guide.md",
      type: "file",
      format: "md",
      size: 16,
      createdAt: "2026-01-01T00:00:00.000Z",
      meta: {},
    };
    const queryResourceId = "static-doc-query-resource";
    const queryDataSource: DataSource = {
      id: "static-doc-query",
      name: "GuideQuery",
      scopeInstanceId: "unrendered-body",
      type: "resource",
      resourceId: queryResourceId,
    };
    $assets.set(new Map([[docAsset.id, docAsset]]));
    $dataSources.set(new Map([[queryDataSource.id, queryDataSource]]));
    $resources.set(
      new Map([
        [
          queryResourceId,
          {
            id: queryResourceId,
            name: "GuideQuery",
            method: "post",
            url: '"/$resources/assets"',
            control: "system",
            headers: [],
            body: createStructuredAssetQueryResourceBody({
              ...createDefaultStructuredAssetQueryResourceConfiguration(),
              result: "one",
              where: { field: ["name"], operator: "eq", value: '"guide.md"' },
            }),
          },
        ],
      ])
    );
    pages.pages.set("unrendered-page", {
      id: "unrendered-page",
      name: "Unrendered Query Page",
      path: "/unrendered-query",
      title: `"Unrendered Query"`,
      meta: {},
      rootInstanceId: "unrendered-body",
    });
    pages.folders.set("query-folder", {
      id: "query-folder",
      name: "Query Folder",
      slug: "query-folder",
      children: ["unrendered-page"],
    });
    pages.folders.set(ROOT_FOLDER_ID, {
      ...pages.folders.get(ROOT_FOLDER_ID)!,
      children: ["rendered-home", "query-folder"],
    });
    pages.pageTemplates = new Map([
      [
        "query-template",
        {
          id: "query-template",
          name: "Query Template",
          title: `"Query Template"`,
          rootInstanceId: "unrendered-body",
          meta: {},
        },
      ],
    ]);
    $pages.set(pages);
    $selectedPageId.set("rendered-home");
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "home-body",
          {
            id: "home-body",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
        [
          "unrendered-body",
          {
            id: "unrendered-body",
            type: "instance",
            component: "Body",
            children: [{ type: "id", value: "query-block" }],
          },
        ],
        [
          "query-block",
          {
            id: "query-block",
            type: "instance",
            component: blockComponent,
            children: [],
          },
        ],
      ])
    );
    $props.set(
      new Map([
        [
          "query-src",
          {
            id: "query-src",
            instanceId: "query-block",
            name: "src",
            type: "expression",
            value: `${encodeDataSourceVariable(queryDataSource.id)}.data.id`,
          },
        ],
      ])
    );

    const copyCalls: string[] = [];
    const copyRequest: typeof fetch = async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname.startsWith("/trpc/")) {
        return respondTrpcBatch(parsed, init, (name, payload) => {
          copyCalls.push(name);
          if (name === "build.issuePageCopySourceGrant") {
            expect(payload.assetIds).toEqual([docAsset.id]);
            return {
              grant: "static-query-grant",
              buildId: "source-build",
              version: 3,
              storageScope: "shared",
            };
          }
          throw new Error(`Unexpected copy tRPC call: ${name}`);
        });
      }
      throw new Error(`Unexpected copy request: ${parsed.pathname}`);
    };
    const rawClipboard =
      kind === "page"
        ? await copyPageData("unrendered-page", copyRequest)
        : kind === "template"
          ? await copyTemplateData("query-template", copyRequest)
          : await copyFolderData("query-folder", copyRequest);
    expect(typeof rawClipboard).toBe("string");
    expect(copyCalls).toEqual(["build.issuePageCopySourceGrant"]);
    expect(
      JSON.parse(rawClipboard as string)["@webstudio/page/v0.1"]
    ).toMatchObject({
      hasRenderedScope: false,
      sourceGrant: "static-query-grant",
    });
    expect(
      JSON.parse(rawClipboard as string)["@webstudio/page/v0.1"]
        .sourceGrantError
    ).toBeUndefined();

    // Verify transferBuilderPage succeeds across projects with hasRenderedScope: false.
    resetBuildStores();
    $project.set({ id: targetProjectId } as Project);
    $pages.set(
      createDefaultPages({
        homePageId: "dest-home",
        rootInstanceId: "dest-body",
      })
    );
    $instances.set(
      new Map([
        [
          "dest-body",
          {
            id: "dest-body",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );
    draftPersistence.reset(targetProjectId);

    let relinkedDoc: Asset | undefined;
    const pasteRequest: typeof fetch = async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname === "/rest/page-copy/content") {
        const body =
          typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        if (body?.kind === "manifest") {
          return Response.json({
            source: {
              projectId: sourceProjectId,
              ...(kind === "page" ? { pageId: "unrendered-page" } : {}),
              buildId: "source-build",
              version: 3,
            },
            storageScope: "shared",
            assets: [docAsset],
            folders: [],
          });
        }
        if (body?.kind === "asset" && body?.assetId === docAsset.id) {
          return new Response("# Guide\n", { status: 200 });
        }
      }
      if (parsed.pathname.startsWith("/trpc/")) {
        return respondTrpcBatch(parsed, init, (name, payload) => {
          if (name === "build.getPageCopyDestination") {
            return {
              buildId: "dest-build",
              version: 1,
              contractVersion: "copy",
              storageScope: "shared",
            };
          }
          if (name === "build.listProjectAssets") {
            return { assets: relinkedDoc === undefined ? [] : [relinkedDoc] };
          }
          if (name === "build.listProjectAssetFolders") {
            return { folders: [] };
          }
          if (name === "build.relinkPageCopyAssets") {
            const [entry] = payload.assets as Array<{ targetId: string }>;
            relinkedDoc = {
              ...docAsset,
              id: entry.targetId,
              projectId: targetProjectId,
            };
            return { created: [relinkedDoc], reused: [] };
          }
          throw new Error(`Unexpected paste tRPC: ${name}`);
        });
      }
      throw new Error(`Unexpected paste request: ${parsed.pathname}`);
    };
    const unsubscribe = serverSyncStore.subscribe((id, changes) => {
      if (changes.some(({ namespace }) => namespace === "pages")) {
        reportTransactionCompletion(id, true);
      }
    });
    try {
      await expect(
        handlePastePage(rawClipboard as string, ROOT_FOLDER_ID, (input) =>
          transferBuilderPage({
            ...input,
            request: pasteRequest,
            readSourceRequest: pasteRequest,
          })
        )
      ).resolves.toEqual(pasteHandled);
      expect($assets.get().has(docAsset.id)).toBe(true);
    } finally {
      unsubscribe();
      draftPersistence.reset();
    }
  }
);

test.each([
  {
    name: "missing AUTH_SECRET (501 PAGE_COPY_UNSUPPORTED)",
    authToken: undefined,
    withAsset: true,
    errorResponse: trpcError("NOT_IMPLEMENTED", 501, "PAGE_COPY_UNSUPPORTED"),
    expectedCode: "PAGE_COPY_UNSUPPORTED",
    expectedError:
      "Cross-project copy is not enabled on the source deployment.",
  },
  {
    name: "invalid MDX on server (409 PAGE_COPY_RECOPY_REQUIRED)",
    authToken: undefined,
    withAsset: true,
    errorResponse: trpcError("CONFLICT", 409, "PAGE_COPY_RECOPY_REQUIRED"),
    expectedCode: "PAGE_COPY_RECOPY_REQUIRED",
    expectedError:
      "The copied page authorization expired or is missing. Copy it from the source project again.",
  },
  {
    name: "server failure >= 500 (PAGE_COPY_REQUEST_FAILED)",
    authToken: undefined,
    withAsset: true,
    errorResponse: trpcError("INTERNAL_SERVER_ERROR", 500),
    expectedCode: "PAGE_COPY_REQUEST_FAILED",
    expectedError:
      "Could not issue cross-project copy authorization from the source server. Copy from the source project again.",
  },
  {
    name: "share-link auth failure on assetless copy (401 PAGE_COPY_SOURCE_UNAUTHORIZED)",
    authToken: "bad-share-token",
    withAsset: false,
    errorResponse: trpcError("UNAUTHORIZED", 401),
    expectedCode: "PAGE_COPY_SOURCE_UNAUTHORIZED",
    expectedError: "Could not authorize access to the source project.",
  },
  {
    name: "forbidden grant failure on assetful copy (403 PAGE_COPY_SOURCE_UNAUTHORIZED)",
    authToken: "bad-share-token",
    withAsset: true,
    errorResponse: trpcError("FORBIDDEN", 403),
    expectedCode: "PAGE_COPY_SOURCE_UNAUTHORIZED",
    expectedError: "Could not authorize access to the source project.",
  },
])(
  "serializes $name as recoverable sourceGrantError: same-project succeeds while cross-project blocks clearly",
  async ({
    authToken,
    withAsset,
    errorResponse,
    expectedCode,
    expectedError,
  }) => {
    resetBuildStores();
    $project.set({ id: "source-project" } as Project);
    $authToken.set(authToken);
    $pages.set(
      createDefaultPages({
        homePageId: "source-page",
        rootInstanceId: "source-root",
      })
    );
    $selectedPageId.set("source-page");
    $instances.set(
      new Map([
        [
          "source-root",
          {
            id: "source-root",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );
    if (withAsset) {
      const heroAsset: Asset = {
        id: "hero-1",
        projectId: "source-project",
        name: "hero.png",
        type: "image",
        format: "png",
        size: 100,
        createdAt: "2026-01-01T00:00:00.000Z",
        meta: { width: 100, height: 100 },
      };
      $assets.set(new Map([[heroAsset.id, heroAsset]]));
      const sourcePage = $pages.get()!.pages.get("source-page")!;
      $pages.set({
        ...$pages.get()!,
        pages: new Map([
          [
            sourcePage.id,
            {
              ...sourcePage,
              meta: { ...sourcePage.meta, socialImageAssetId: heroAsset.id },
            },
          ],
        ]),
      });
    }

    const failingGrantRequest: typeof fetch = async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname.startsWith("/trpc/")) {
        return respondTrpcBatch(parsed, init, (name) => {
          if (name === "build.issuePageCopySourceGrant") {
            return errorResponse;
          }
          throw new Error(`Unexpected tRPC call: ${name}`);
        });
      }
      throw new Error(`Unexpected request: ${parsed.pathname}`);
    };

    const clipboard = (await copyPageData(
      "source-page",
      failingGrantRequest
    )) as string;
    expect(typeof clipboard).toBe("string");
    const parsedClipboard = JSON.parse(clipboard)["@webstudio/page/v0.1"];
    expect(parsedClipboard.sourceGrant).toBeUndefined();
    expect(parsedClipboard.sourceGrantError).toBe(expectedCode);

    // Same-project paste ignores sourceGrantError and succeeds locally.
    await expect(handlePastePage(clipboard, ROOT_FOLDER_ID)).resolves.toEqual(
      pasteHandled
    );
    expect($pages.get()?.pages.size).toBe(2);

    // Cross-project paste fails with the exact actionable error and never falls through.
    resetBuildStores();
    $project.set({ id: "dest-project" } as Project);
    $pages.set(
      createDefaultPages({
        homePageId: "dest-page",
        rootInstanceId: "dest-root",
      })
    );
    $instances.set(
      new Map([
        [
          "dest-root",
          {
            id: "dest-root",
            type: "instance",
            component: "Body",
            children: [],
          },
        ],
      ])
    );
    await expect(
      handlePastePage(clipboard, ROOT_FOLDER_ID)
    ).resolves.toMatchObject({
      success: false,
      error: expectedError,
      transfer: { code: expectedCode },
    });
  }
);

test("rejects mismatched content descriptor when reading source documents via direct auth", async () => {
  const mdxAsset: Asset = {
    id: "mdx-1",
    projectId: "source-project",
    name: "post.mdx",
    type: "file",
    format: "mdx",
    size: 10,
    createdAt: "2026-01-01",
    meta: {},
  };
  resetBuildStores();
  $project.set({ id: "source-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "source-page",
      rootInstanceId: "source-root",
    })
  );
  $selectedPageId.set("source-page");
  $assets.set(new Map([[mdxAsset.id, mdxAsset]]));
  $instances.set(
    new Map([
      [
        "source-root",
        {
          id: "source-root",
          type: "instance",
          component: "Body",
          children: [{ type: "id", value: "block" }],
        },
      ],
      [
        "block",
        {
          id: "block",
          type: "instance",
          component: blockComponent,
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "src",
        {
          id: "src",
          instanceId: "block",
          name: "src",
          type: "asset",
          value: mdxAsset.id,
        },
      ],
    ])
  );
  const rawClipboard = (await copyPageData(
    "source-page",
    mockCopyGrantRequest
  )) as string;
  const clipboardPayload = JSON.parse(rawClipboard);
  delete clipboardPayload["@webstudio/page/v0.1"].sourceGrant;
  delete clipboardPayload["@webstudio/page/v0.1"].sourceRevision;
  const clipboard = JSON.stringify(clipboardPayload);

  resetBuildStores();
  $project.set({ id: "dest-project" } as Project);
  $pages.set(
    createDefaultPages({
      homePageId: "dest-home",
      rootInstanceId: "dest-body",
    })
  );
  $instances.set(
    new Map([
      [
        "dest-body",
        { id: "dest-body", type: "instance", component: "Body", children: [] },
      ],
    ])
  );
  draftPersistence.reset("dest-project");

  const request: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        if (name === "build.getPageCopySource") {
          return {
            buildId: "source-build",
            version: 1,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "dest-build",
            version: 1,
            contractVersion: "copy",
            storageScope: "shared",
          };
        }
        if (name === "build.listProjectAssets") {
          return {
            assets: payload.projectId === "source-project" ? [mdxAsset] : [],
          };
        }
        if (name === "build.listProjectAssetFolders") {
          return { folders: [] };
        }
        throw new Error(`Unexpected tRPC call: ${name}`);
      });
    }
    if (parsed.pathname === "/rest/assets/mdx-1/content") {
      return new Response("# Hello", {
        status: 200,
        headers: {
          [assetContentDescriptorHeader]: serializeAssetContentDescriptor({
            ...mdxAsset,
            name: "tampered.mdx",
          }),
        },
      });
    }
    throw new Error(`Unexpected request: ${parsed.pathname}`);
  };

  try {
    await expect(
      handlePastePage(clipboard, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({ ...input, request })
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_SOURCE_STALE" },
    });
  } finally {
    draftPersistence.reset();
  }
});

test("logged-in browser cross-cloud Copy mints a server-expanded transitive grant without browser byte fetches, transfers Cloud A -> Cloud B, and same-cloud Paste still reuses storage", async () => {
  const mediaFolder: AssetFolder = {
    id: "cloud-a-media-folder",
    projectId: "cloud-a-project",
    name: "Media",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const guideMdx: Asset = {
    id: "cloud-a-guide-mdx",
    projectId: "cloud-a-project",
    name: "guide.mdx",
    type: "file",
    format: "mdx",
    size: 48,
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: {},
  };
  const notesMd: Asset = {
    id: "cloud-a-notes-md",
    projectId: "cloud-a-project",
    folderId: mediaFolder.id,
    name: "notes.md",
    type: "file",
    format: "md",
    size: 32,
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: {},
  };
  const heroPng: Asset = {
    id: "cloud-a-hero-png",
    projectId: "cloud-a-project",
    folderId: mediaFolder.id,
    name: "hero.png",
    type: "image",
    format: "png",
    size: 4,
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 100, height: 100 },
  };
  const guideBody = "Read [notes](./Media/notes.md)\n";
  const notesBody = "Hero ![hero](./hero.png)\n";
  const heroBytes = new Uint8Array([1, 2, 3, 4]);

  resetBuildStores();
  $project.set({ id: "cloud-a-project" } as Project);
  $authToken.set(undefined);
  $assetFolders.set(new Map([[mediaFolder.id, mediaFolder]]));
  $assets.set(
    new Map<Asset["id"], Asset>([
      [guideMdx.id, guideMdx],
      [notesMd.id, notesMd],
      [heroPng.id, heroPng],
    ])
  );
  $pages.set(
    createDefaultPages({
      homePageId: "cloud-a-page",
      rootInstanceId: "cloud-a-root",
    })
  );
  $selectedPageId.set("cloud-a-page");
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "cloud-a-root",
        {
          id: "cloud-a-root",
          type: "instance",
          component: "Body",
          children: [{ type: "id", value: "guide-block" }],
        },
      ],
      [
        "guide-block",
        {
          id: "guide-block",
          type: "instance",
          component: blockComponent,
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "guide-src",
        {
          id: "guide-src",
          instanceId: "guide-block",
          name: "src",
          type: "asset",
          value: guideMdx.id,
        },
      ],
    ])
  );

  // Copy on Cloud A: only mints a grant; never lists assets or reads file bytes in the browser.
  const copyCalls: string[] = [];
  const cloudACopyRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        copyCalls.push(name);
        if (name === "build.issuePageCopySourceGrant") {
          expect(payload.projectId).toBe("cloud-a-project");
          expect(payload.assetIds).toEqual([guideMdx.id]);
          expect(payload.folderIds ?? []).toEqual([]);
          return {
            grant: "cloud-a-transitive-grant",
            buildId: "cloud-a-build",
            version: 7,
            storageScope: "cloud-a-scope",
            assetIds: [guideMdx.id, notesMd.id, heroPng.id],
            folderIds: [mediaFolder.id],
          };
        }
        throw new Error(`Unexpected Cloud A copy tRPC call: ${name}`);
      });
    }
    throw new Error(`Unexpected Cloud A copy HTTP request: ${parsed.pathname}`);
  };
  const copied = (await copyPageData(
    "cloud-a-page",
    cloudACopyRequest
  )) as string;
  expect(copyCalls).toEqual(["build.issuePageCopySourceGrant"]);
  const copiedPayload = JSON.parse(copied);
  expect(copiedPayload["@webstudio/page/v0.1"]).toMatchObject({
    sourceProjectId: "cloud-a-project",
    sourceGrant: "cloud-a-transitive-grant",
    sourceRevision: { buildId: "cloud-a-build", version: 7 },
  });
  copiedPayload["@webstudio/page/v0.1"].sourceOrigin =
    "https://cloud-a.example.com";
  const crossCloudClipboard = JSON.stringify(copiedPayload);

  // Paste on Cloud B (cross-origin, cross-cloud): reads transitive catalog + bytes via sourceGrant.
  resetBuildStores();
  $project.set({ id: "cloud-b-project" } as Project);
  $assetFolders.set(new Map());
  $assets.set(new Map());
  $pages.set(
    createDefaultPages({
      homePageId: "cloud-b-home",
      rootInstanceId: "cloud-b-body",
    })
  );
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "cloud-b-body",
        {
          id: "cloud-b-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  draftPersistence.reset("cloud-b-project");

  const cloudASourceReads: string[] = [];
  const sourceAssetList = [guideMdx, notesMd, heroPng];
  const cloudAReadSourceRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/rest/page-copy/content") {
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      expect(body?.grant).toBe("cloud-a-transitive-grant");
      if (body?.kind === "manifest") {
        cloudASourceReads.push("catalog");
        return Response.json(
          {
            source: {
              projectId: "cloud-a-project",
              pageId: "cloud-a-page",
              buildId: "cloud-a-build",
              version: 7,
            },
            storageScope: "cloud-a-scope",
            assets: sourceAssetList,
            folders: [mediaFolder],
          },
          { status: 200 }
        );
      }
      if (body?.kind === "asset") {
        cloudASourceReads.push(String(body.assetId));
        if (body.assetId === guideMdx.id) {
          return new Response(guideBody, { status: 200 });
        }
        if (body.assetId === notesMd.id) {
          return new Response(notesBody, { status: 200 });
        }
        if (body.assetId === heroPng.id) {
          return new Response(heroBytes, { status: 200 });
        }
      }
    }
    throw new Error(`Unexpected Cloud A source read: ${parsed.pathname}`);
  };

  let createdCloudBFolder: AssetFolder | undefined;
  const reservedCloudBAssets = new Map<
    string,
    { assetId: string; name: string; folderId?: string; size?: number }
  >();
  const uploadedCloudBByName = new Map<string, Asset>();
  const uploadedCloudBBodiesByName = new Map<string, string>();
  const cloudBDestCalls: string[] = [];
  const cloudBDestRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        cloudBDestCalls.push(name);
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "cloud-b-build",
            version: 1,
            contractVersion: "copy",
            storageScope: "cloud-b-scope",
            supportsRelinkFilename: true,
          };
        }
        if (name === "build.listProjectAssets") {
          return { assets: Array.from(uploadedCloudBByName.values()) };
        }
        if (name === "build.listProjectAssetFolders") {
          return {
            folders:
              createdCloudBFolder === undefined ? [] : [createdCloudBFolder],
          };
        }
        if (name === "build.createProjectAssetFolder") {
          createdCloudBFolder = {
            id: "cloud-b-media-folder",
            projectId: "cloud-b-project",
            name: String(payload.name),
            createdAt: "2026-01-01T00:00:00.000Z",
          };
          return { folder: createdCloudBFolder };
        }
        if (name === "build.reservePageCopyAsset") {
          const originalName = String(payload.filename);
          const reservedName = `reserved-${originalName}`;
          const reservedId = String(payload.assetId);
          reservedCloudBAssets.set(reservedName, {
            assetId: reservedId,
            name: originalName,
            folderId:
              typeof payload.folderId === "string"
                ? payload.folderId
                : undefined,
            size: typeof payload.size === "number" ? payload.size : undefined,
          });
          return {
            name: reservedName,
            assetId: reservedId,
            deduplicated: false,
          };
        }
        throw new Error(`Unexpected Cloud B destination tRPC: ${name}`);
      });
    }
    const uploadMatch = /^\/rest\/assets\/uploads\/([^/]+)$/.exec(
      parsed.pathname
    );
    if (uploadMatch) {
      const reserved = reservedCloudBAssets.get(uploadMatch[1]);
      if (reserved === undefined) {
        throw new Error(`Unexpected Cloud B upload: ${uploadMatch[1]}`);
      }
      cloudBDestCalls.push(`upload:${uploadMatch[1]}`);
      const baseUploaded = {
        id: reserved.assetId,
        projectId: "cloud-b-project",
        ...(reserved.folderId === undefined
          ? {}
          : { folderId: reserved.folderId }),
        name: reserved.name,
        size: reserved.size ?? 32,
        createdAt: "2026-01-01T00:00:00.000Z",
      };
      const uploaded: Asset = reserved.name.endsWith(".png")
        ? {
            ...baseUploaded,
            type: "image",
            format: "png",
            meta: { width: 100, height: 100 },
          }
        : {
            ...baseUploaded,
            type: "file",
            format: reserved.name.split(".").pop() ?? "txt",
            meta: {},
          };
      let uploadedText = "";
      if (init?.body instanceof FormData) {
        for (const value of init.body.values()) {
          if (value instanceof Blob) {
            uploadedText = await value.text();
            break;
          }
          if (typeof value === "string") {
            uploadedText = value;
            break;
          }
        }
      } else if (typeof init?.body === "string") {
        uploadedText = init.body;
      } else if (init?.body !== undefined && init?.body !== null) {
        uploadedText = await new Response(init.body).text();
      }
      uploadedCloudBByName.set(reserved.name, uploaded);
      uploadedCloudBBodiesByName.set(reserved.name, uploadedText);
      return Response.json({ uploadedAssets: [uploaded], deduplicated: false });
    }
    throw new Error(`Unexpected Cloud B request: ${parsed.pathname}`);
  };

  const unsubscribeCloudB = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(crossCloudClipboard, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request: cloudBDestRequest,
          readSourceRequest: cloudAReadSourceRequest,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(cloudASourceReads).toEqual(
      expect.arrayContaining(["catalog", guideMdx.id, notesMd.id, heroPng.id])
    );
    expect(createdCloudBFolder?.name).toBe("Media");
    const destHero = uploadedCloudBByName.get("hero.png");
    const destNotes = uploadedCloudBByName.get("notes.md");
    expect(destHero?.folderId).toBe("cloud-b-media-folder");
    expect(destNotes?.folderId).toBe("cloud-b-media-folder");
    expect(uploadedCloudBBodiesByName.get("notes.md")).toBe(notesBody);
    expect(uploadedCloudBBodiesByName.get("guide.mdx")).toBe(guideBody);
  } finally {
    unsubscribeCloudB();
    draftPersistence.reset();
  }

  // Same clipboard pasted into another project on Cloud A still reuses storage via grant-authenticated relink.
  resetBuildStores();
  $project.set({ id: "cloud-a-dest-project" } as Project);
  $assetFolders.set(new Map());
  $assets.set(new Map());
  $pages.set(
    createDefaultPages({
      homePageId: "cloud-a-dest-home",
      rootInstanceId: "cloud-a-dest-body",
    })
  );
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "cloud-a-dest-body",
        {
          id: "cloud-a-dest-body",
          type: "instance",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
  draftPersistence.reset("cloud-a-dest-project");

  const relinkedAssets: Asset[] = [];
  const relinkedSourceIds: string[] = [];
  const uploadedSameCloudNames: string[] = [];
  const reservedSameCloud = new Map<
    string,
    { assetId: string; name: string; folderId?: string }
  >();
  let createdSameCloudFolder: AssetFolder | undefined;
  const sameCloudCalls: string[] = [];
  const sameCloudRequest: typeof fetch = async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.startsWith("/trpc/")) {
      return respondTrpcBatch(parsed, init, (name, payload) => {
        sameCloudCalls.push(name);
        if (name === "build.getPageCopySource") {
          return {
            buildId: "cloud-a-build",
            version: 7,
            contractVersion: "copy",
            storageScope: "cloud-a-scope",
          };
        }
        if (name === "build.getPageCopyDestination") {
          return {
            buildId: "cloud-a-dest-build",
            version: 2,
            contractVersion: "copy",
            storageScope: "cloud-a-scope",
            supportsRelinkFilename: true,
          };
        }
        if (name === "build.listProjectAssets") {
          if (payload.grant === "cloud-a-transitive-grant") {
            return { assets: sourceAssetList };
          }
          return { assets: relinkedAssets };
        }
        if (name === "build.listProjectAssetFolders") {
          if (payload.grant === "cloud-a-transitive-grant") {
            return { folders: [mediaFolder] };
          }
          return {
            folders:
              createdSameCloudFolder === undefined
                ? []
                : [createdSameCloudFolder],
          };
        }
        if (name === "build.createProjectAssetFolder") {
          createdSameCloudFolder = {
            id: "cloud-a-dest-media-folder",
            projectId: "cloud-a-dest-project",
            name: String(payload.name),
            createdAt: "2026-01-01T00:00:00.000Z",
          };
          return { folder: createdSameCloudFolder };
        }
        if (name === "build.relinkPageCopyAssets") {
          expect(payload.grant).toBe("cloud-a-transitive-grant");
          const created = (
            payload.assets as Array<{
              sourceId: string;
              targetId?: string;
              folderId?: string;
            }>
          ).map((item) => {
            relinkedSourceIds.push(item.sourceId);
            const src = sourceAssetList.find(
              (asset) => asset.id === item.sourceId
            )!;
            const { folderId: _sourceFolderId, ...rest } = src;
            return {
              ...rest,
              id: item.targetId ?? src.id,
              projectId: "cloud-a-dest-project",
              ...(item.folderId === undefined
                ? {}
                : { folderId: item.folderId }),
            };
          });
          relinkedAssets.push(...created);
          return { created, reused: [] };
        }
        if (name === "build.reservePageCopyAsset") {
          const originalName = String(payload.filename);
          const reservedName = `same-reserved-${originalName}`;
          reservedSameCloud.set(reservedName, {
            assetId: String(payload.assetId),
            name: originalName,
            folderId:
              typeof payload.folderId === "string"
                ? payload.folderId
                : undefined,
          });
          return {
            name: reservedName,
            assetId: String(payload.assetId),
            deduplicated: false,
          };
        }
        throw new Error(`Unexpected same-cloud tRPC: ${name}`);
      });
    }
    if (parsed.pathname === "/rest/page-copy/content") {
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      expect(body?.grant).toBe("cloud-a-transitive-grant");
      if (body?.kind === "manifest") {
        sameCloudCalls.push("manifest");
        return Response.json(
          {
            source: {
              projectId: "cloud-a-project",
              pageId: "cloud-a-page",
              buildId: "cloud-a-build",
              version: 7,
            },
            storageScope: "cloud-a-scope",
            assets: sourceAssetList,
            folders: [mediaFolder],
          },
          { status: 200 }
        );
      }
      if (body?.kind === "asset") {
        sameCloudCalls.push(`read:${String(body.assetId)}`);
        if (body.assetId === guideMdx.id) {
          return new Response(guideBody, { status: 200 });
        }
        if (body.assetId === notesMd.id) {
          return new Response(notesBody, { status: 200 });
        }
      }
    }
    const uploadMatch = /^\/rest\/assets\/uploads\/([^/]+)$/.exec(
      parsed.pathname
    );
    if (uploadMatch) {
      const reserved = reservedSameCloud.get(uploadMatch[1]);
      if (reserved !== undefined) {
        uploadedSameCloudNames.push(reserved.name);
        const uploaded: Asset = {
          id: reserved.assetId,
          projectId: "cloud-a-dest-project",
          ...(reserved.folderId === undefined
            ? {}
            : { folderId: reserved.folderId }),
          name: reserved.name,
          type: "file",
          format: reserved.name.split(".").pop() ?? "mdx",
          size: 32,
          createdAt: "2026-01-01T00:00:00.000Z",
          meta: {},
        };
        relinkedAssets.push(uploaded);
        return Response.json({
          uploadedAssets: [uploaded],
          deduplicated: false,
        });
      }
    }
    throw new Error(`Unexpected same-cloud request: ${parsed.pathname}`);
  };
  const unsubscribeSameCloud = serverSyncStore.subscribe((id, changes) => {
    if (changes.some(({ namespace }) => namespace === "pages")) {
      reportTransactionCompletion(id, true);
    }
  });
  try {
    await expect(
      handlePastePage(copied, ROOT_FOLDER_ID, (input) =>
        transferBuilderPage({
          ...input,
          request: sameCloudRequest,
          readSourceRequest: sameCloudRequest,
        })
      )
    ).resolves.toEqual(pasteHandled);
    expect(sameCloudCalls).toContain("build.relinkPageCopyAssets");
    expect(relinkedSourceIds).toContain(heroPng.id);
    expect(uploadedSameCloudNames).not.toContain(heroPng.name);
  } finally {
    unsubscribeSameCloud();
    draftPersistence.reset();
  }
});

test("transferBuilderPage blocks view-only sessions and non-HTTP sourceOrigin without throwing TypeError", async () => {
  setupProjectWithRootStyle({
    projectId: "dest-project",
    pageId: "dest-page",
    rootInstanceId: "dest-root",
    styleSourceId: "dest-style",
    color: "black",
  });
  const baseInput = {
    item: {
      type: "page" as const,
      page: $pages.get()!.pages.get("dest-page")!,
      rootFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
      bodyFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
    },
    sourceOrigin: "javascript:alert(1)",
    sourceGrant: "grant",
    sourceProjectId: "src-project",
    sourceRevision: undefined,
    targetFolderId: ROOT_FOLDER_ID,
    projectId: "dest-project",
    conflictResolution: undefined,
    rootStyleConflictResolution: undefined,
  };
  await expect(transferBuilderPage(baseInput)).resolves.toMatchObject({
    status: "failed",
    code: "PAGE_COPY_SOURCE_UNSUPPORTED",
  });

  $authPermit.set("view");
  await expect(
    transferBuilderPage({
      ...baseInput,
      sourceOrigin: window.location.origin,
    })
  ).resolves.toMatchObject({
    status: "failed",
    code: "PAGE_COPY_REQUEST_FAILED",
  });
});

test("source preflight failures preserve a settling global progress bar across handlePastePage and transferBuilderPage", async () => {
  const previousPermit = $authPermit.get();
  const previousToken = $authToken.get();
  setupProjectWithRootStyle({
    projectId: "dest-project",
    pageId: "dest-page",
    rootInstanceId: "dest-root",
    styleSourceId: "dest-style",
    color: "black",
  });

  const makeClipboard = (overrides: Record<string, unknown>) =>
    JSON.stringify({
      "@webstudio/page/v0.1": {
        type: "page",
        page: {
          id: "src-page",
          name: "Source",
          path: "/source",
          title: "Source",
          meta: {},
          rootInstanceId: "body",
        },
        rootFragment: {
          children: [],
          instances: [],
          props: [],
          styles: [],
          styleSources: [],
          styleSourceSelections: [],
          dataSources: [],
          resources: [],
          breakpoints: [],
          assets: [],
        },
        bodyFragment: {
          children: [],
          instances: [],
          props: [],
          styles: [],
          styleSources: [],
          styleSourceSelections: [],
          dataSources: [],
          resources: [],
          breakpoints: [],
          assets: [
            {
              id: "src-asset",
              projectId: "src-project",
              name: "hero.png",
              type: "image",
              format: "png",
              size: 10,
              createdAt: "2026-01-01",
              meta: { width: 10, height: 10 },
            },
          ],
        },
        sourceProjectId: "src-project",
        ...overrides,
      },
    });

  const settling = globalProgress.start(10);
  settling.complete();
  const seenValues: number[] = [];
  const unsubscribe = globalProgress.subscribe(() => {
    seenValues.push(globalProgress.getSnapshot().value);
  });

  try {
    // 1. View-only preflight failure
    $authPermit.set("view");
    await expect(
      handlePastePage(
        makeClipboard({
          sourceOrigin: "https://other.example.com",
          sourceGrant: "grant-1",
        }),
        ROOT_FOLDER_ID
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_REQUEST_FAILED" },
    });
    $authPermit.set(previousPermit);

    // 2. Invalid sourceOrigin preflight failure
    await expect(
      handlePastePage(
        makeClipboard({
          sourceOrigin: "javascript:alert(1)",
          sourceGrant: "grant-1",
        }),
        ROOT_FOLDER_ID
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_SOURCE_UNSUPPORTED" },
    });

    // 3. Missing grant cross-deployment preflight failure
    await expect(
      handlePastePage(
        makeClipboard({
          sourceOrigin: "https://other.example.com",
          rootFragment: {
            children: [],
            instances: [],
            props: [],
            styles: [],
            styleSources: [],
            styleSourceSelections: [],
            dataSources: [],
            resources: [
              {
                id: "query-1",
                name: "Query",
                method: "post",
                url: '"/$resources/assets"',
                control: "system",
                headers: [],
                body: createStructuredAssetQueryResourceBody({
                  ...createDefaultStructuredAssetQueryResourceConfiguration(),
                  result: "one",
                  where: {
                    field: ["name"],
                    operator: "eq",
                    value: '"hero.png"',
                  },
                }),
              },
            ],
            breakpoints: [],
            assets: [],
          },
        }),
        ROOT_FOLDER_ID
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_SOURCE_UNAUTHORIZED" },
    });

    // 4. Missing grant same-deployment with auth token preflight failure
    $authToken.set("token-1");
    await expect(
      handlePastePage(
        makeClipboard({
          sourceOrigin: window.location.origin,
        }),
        ROOT_FOLDER_ID
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_RECOPY_REQUIRED" },
    });
    $authToken.set(previousToken);

    // 5. sourceGrantError preflight failure
    await expect(
      handlePastePage(
        makeClipboard({
          sourceOrigin: window.location.origin,
          sourceGrantError: "PAGE_COPY_RECOPY_REQUIRED",
        }),
        ROOT_FOLDER_ID
      )
    ).resolves.toMatchObject({
      success: false,
      transfer: { code: "PAGE_COPY_RECOPY_REQUIRED" },
    });

    // 6. Direct transferBuilderPage with injected onProgress is a no-op on globalProgress
    const onProgress = vi.fn();
    await expect(
      transferBuilderPage({
        item: JSON.parse(
          makeClipboard({
            sourceOrigin: "https://other.example.com",
          })
        )["@webstudio/page/v0.1"],
        sourceOrigin: "https://other.example.com",
        sourceGrant: undefined,
        sourceProjectId: "src-project",
        sourceRevision: undefined,
        targetFolderId: ROOT_FOLDER_ID,
        projectId: "dest-project",
        conflictResolution: undefined,
        rootStyleConflictResolution: undefined,
        onProgress,
      })
    ).resolves.toMatchObject({
      status: "failed",
      code: "PAGE_COPY_SOURCE_UNAUTHORIZED",
    });
    expect(onProgress).not.toHaveBeenCalled();

    expect(seenValues).toEqual([]);
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
  } finally {
    unsubscribe();
    $authPermit.set(previousPermit);
    $authToken.set(previousToken);
  }
});

test("handlePastePage surfaces specific error messages for PAGE_COPY_COMMIT_UNKNOWN and PAGE_COPY_ASSET_CONFLICT", async () => {
  setupProjectWithRootStyle({
    projectId: "dest-project",
    pageId: "dest-page",
    rootInstanceId: "dest-root",
    styleSourceId: "dest-style",
    color: "black",
  });
  const clipboard = JSON.stringify({
    "@webstudio/page/v0.1": {
      type: "page",
      page: {
        id: "src-page",
        name: "Source",
        path: "/source",
        title: "Source",
        meta: {},
        rootInstanceId: "body",
      },
      rootFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
      bodyFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
      sourceOrigin: "https://other.example.com",
      sourceProjectId: "src-project",
      sourceGrant: "grant",
    },
  });

  const unknownResult = await handlePastePage(
    clipboard,
    ROOT_FOLDER_ID,
    async () => ({
      status: "failed",
      code: "PAGE_COPY_COMMIT_UNKNOWN",
      artifacts: {
        assetIds: [],
        folderIds: [],
        reservations: [],
        unconfirmedAssetIds: [],
        unconfirmedFolders: [],
      },
    })
  );
  expect(unknownResult).toMatchObject({
    success: false,
    error: expect.stringContaining("Reload before retrying"),
  });

  const conflictResult = await handlePastePage(
    clipboard,
    ROOT_FOLDER_ID,
    async () => ({
      status: "failed",
      code: "PAGE_COPY_ASSET_CONFLICT",
      artifacts: {
        assetIds: [],
        folderIds: [],
        reservations: [],
        unconfirmedAssetIds: [],
        unconfirmedFolders: [],
      },
    })
  );
  expect(conflictResult).toMatchObject({
    success: false,
    error: expect.stringContaining("conflicted in the destination project"),
  });
});

test("handlePastePage maps recognized standard tRPC error codes to safe actionable messages without exposing server text", async () => {
  setupProjectWithRootStyle({
    projectId: "dest-project",
    pageId: "dest-page",
    rootInstanceId: "dest-root",
    styleSourceId: "dest-style",
    color: "black",
  });
  const clipboard = JSON.stringify({
    "@webstudio/page/v0.1": {
      type: "page",
      page: {
        id: "src-page",
        name: "Source",
        path: "/source",
        title: "Source",
        meta: {},
        rootInstanceId: "body",
      },
      rootFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
      bodyFragment: {
        children: [],
        instances: [],
        props: [],
        styles: [],
        styleSources: [],
        styleSourceSelections: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        assets: [],
      },
      sourceOrigin: "https://other.example.com",
      sourceProjectId: "src-project",
      sourceGrant: "grant",
    },
  });

  const cases = [
    {
      code: "UNAUTHORIZED",
      expectedError:
        "Authentication is required for this page copy request. Sign in and try again.",
    },
    {
      code: "FORBIDDEN",
      expectedError: "You do not have permission for this page copy request.",
    },
    {
      code: "TIMEOUT",
      expectedError: "The page copy request timed out. Try pasting again.",
    },
    {
      code: "TOO_MANY_REQUESTS",
      expectedError:
        "Too many page copy requests. Wait a moment and try again.",
    },
    {
      code: "PAYLOAD_TOO_LARGE",
      expectedError:
        "The copied page or its content documents exceed the maximum transfer size.",
    },
    {
      code: "API_CONTRACT_MISMATCH",
      expectedError:
        "The server API version does not match this Builder client. Reload the page and try again.",
    },
  ] as const;

  for (const { code, expectedError } of cases) {
    const result = await handlePastePage(
      clipboard,
      ROOT_FOLDER_ID,
      async () => {
        throw Object.assign(new Error("unsafe internal server stack trace"), {
          code,
        });
      }
    );
    expect(result).toMatchObject({
      success: false,
      error: expectedError,
      transfer: { code },
    });
  }
});

test("copyPageData preserves rendered dynamic Content Block assets from synced $externalContentRoots", async () => {
  setupProjectWithRootStyle({
    projectId: "top-window-project",
    pageId: "page-1",
    rootInstanceId: "root-1",
    styleSourceId: "style-1",
    color: "black",
  });
  const blockAsset: Asset = {
    id: "mdx-asset-1",
    projectId: "top-window-project",
    name: "post.mdx",
    format: "mdx",
    size: 100,
    type: "file",
    createdAt: new Date().toISOString(),
    meta: {},
  };
  const depAsset: Asset = {
    id: "dep-image-1",
    projectId: "top-window-project",
    name: "cover.png",
    format: "png",
    size: 200,
    type: "image",
    createdAt: new Date().toISOString(),
    meta: { width: 100, height: 100 },
  };
  $assets.set(
    new Map<string, Asset>([
      [blockAsset.id, blockAsset],
      [depAsset.id, depAsset],
    ])
  );
  const blockInstance: Instance = {
    type: "instance",
    id: "block-1",
    component: blockComponent,
    children: [],
  };
  const rootInstance: Instance = {
    type: "instance",
    id: "root-1",
    component: "ws:element",
    tag: "body",
    children: [{ type: "id", value: "block-1" }],
  };
  $instances.set(
    new Map([
      [rootInstance.id, rootInstance],
      [blockInstance.id, blockInstance],
    ])
  );
  $selectedPageId.set("page-1");
  $externalContentRoots.set(
    new Map([
      [
        "top-window-project:block-1:scope",
        {
          projectId: "top-window-project",
          sourceBlockInstanceId: "block-1",
          sourceRenderScope: "scope",
          blockInstanceId: "block-1",
          instanceIds: new Set(["block-1"]),
          mutationRevision: 0,
          assetId: blockAsset.id,
          dependencyAssetIds: new Set([blockAsset.id, depAsset.id]),
        },
      ],
    ])
  );

  const request = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      window.location.origin
    );
    if (url.pathname.startsWith("/trpc/")) {
      return new Response(
        JSON.stringify([
          {
            result: {
              data: {
                grant: "top-window-grant",
                buildId: "build-1",
                version: 1,
                storageScope: "s1",
              },
            },
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  }) as typeof fetch;

  const copied = await copyPageData("page-1", request);
  const parsed = parsePageTransferData(copied ?? "");
  expect(parsed.valid).toBe(true);
  if (parsed.valid && parsed.data.type === "page") {
    const assetIds = parsed.data.bodyFragment.assets.map((asset) => asset.id);
    expect(assetIds).toContain("mdx-asset-1");
    expect(assetIds).toContain("dep-image-1");
  }
});

test("copyPageData uses top-window fetch and normalizes timeout DOMException to PAGE_COPY_RECOPY_REQUIRED", async () => {
  setupProjectWithRootStyle({
    projectId: "top-window-project",
    pageId: "page-1",
    rootInstanceId: "root-1",
    styleSourceId: "style-1",
    color: "black",
  });
  const docAsset: Asset = {
    id: "doc-1",
    projectId: "top-window-project",
    name: "doc.mdx",
    format: "mdx",
    size: 10,
    type: "file",
    createdAt: new Date().toISOString(),
    meta: {},
  };
  $assets.set(new Map([[docAsset.id, docAsset]]));
  $instances.set(
    new Map([
      [
        "root-1",
        {
          type: "instance",
          id: "root-1",
          component: "ws:element",
          tag: "body",
          children: [{ type: "id", value: "block-1" }],
        },
      ],
      [
        "block-1",
        {
          type: "instance",
          id: "block-1",
          component: blockComponent,
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "prop-1",
        {
          id: "prop-1",
          instanceId: "block-1",
          name: "source",
          type: "asset",
          value: docAsset.id,
        },
      ],
    ])
  );

  vi.spyOn(draftPersistence, "isActive").mockReturnValue(true);
  vi.spyOn(draftPersistence, "wait").mockRejectedValueOnce(
    new DOMException("Timed out", "TimeoutError")
  );
  const issueSpy = vi.spyOn(builderApiTesting.api, "issuePageClipboardGrant");

  const copied = await copyPageData("page-1");
  expect(issueSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      projectId: "top-window-project",
    })
  );
  expect(issueSpy.mock.calls[0]?.[0]).not.toHaveProperty("request");
  const parsed = parsePageTransferData(copied ?? "");
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.sourceGrantError).toBe("PAGE_COPY_RECOPY_REQUIRED");
  }
});

test("copyPageData supports unrendered page with a root-scoped fixed Assets query in a Content Block", async () => {
  setupProjectWithRootStyle({
    projectId: "top-window-project",
    pageId: "page-1",
    rootInstanceId: "root-1",
    styleSourceId: "style-1",
    color: "black",
  });
  const docAsset: Asset = {
    id: "doc-1",
    projectId: "top-window-project",
    name: "post.mdx",
    format: "mdx",
    size: 10,
    type: "file",
    createdAt: new Date().toISOString(),
    meta: {},
  };
  $assets.set(new Map([[docAsset.id, docAsset]]));
  const configuration =
    createDefaultStructuredAssetQueryResourceConfiguration();
  $resources.set(
    new Map([
      [
        "root-query-res",
        {
          id: "root-query-res",
          name: "Root Query",
          control: "system",
          method: "post",
          url: '"/$resources/assets"',
          headers: [],
          body: createStructuredAssetQueryResourceBody({
            ...configuration,
            result: "one",
            where: {
              field: ["id"],
              operator: "eq",
              value: JSON.stringify(docAsset.id),
            },
          }),
        },
      ],
    ])
  );
  $dataSources.set(
    new Map([
      [
        "rootQueryDs",
        {
          id: "rootQueryDs",
          scopeInstanceId: ROOT_INSTANCE_ID,
          type: "resource",
          name: "Root Posts",
          resourceId: "root-query-res",
        },
      ],
    ])
  );
  $instances.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "ws:element",
          tag: "div",
          children: [],
        },
      ],
      [
        "root-1",
        {
          type: "instance",
          id: "root-1",
          component: "ws:element",
          tag: "body",
          children: [{ type: "id", value: "block-1" }],
        },
      ],
      [
        "block-1",
        {
          type: "instance",
          id: "block-1",
          component: blockComponent,
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "prop-1",
        {
          id: "prop-1",
          instanceId: "block-1",
          name: "source",
          type: "expression",
          value: "$ws$dataSource$rootQueryDs.data.id",
        },
      ],
    ])
  );
  // Copy while a different page is selected (unrendered page copy: hasRenderedScope === false).
  $selectedPageId.set("other-page");

  const request = vi.fn(async () =>
    Response.json([
      {
        result: {
          data: {
            grant: "root-query-grant",
            buildId: "build-1",
            version: 1,
            storageScope: "s1",
          },
        },
      },
    ])
  ) as unknown as typeof fetch;

  const copied = await copyPageData("page-1", request);
  const parsed = parsePageTransferData(copied ?? "");
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.sourceGrant).toBe("root-query-grant");
    expect(parsed.data.sourceGrantError).toBeUndefined();
  }
});

test("copyPageData queries builderApi.hasPageCopyAuthToken so assetless share-link copies in iframe issue source grant", async () => {
  const hasAuthSpy = vi
    .spyOn(builderApiTesting.api, "hasPageCopyAuthToken")
    .mockReturnValue(true);
  const grantSpy = vi
    .spyOn(builderApiTesting.api, "issuePageClipboardGrant")
    .mockResolvedValue({
      grant: "iframe-share-grant",
      buildId: "build-1",
      version: 1,
      storageScope: "s1",
    });
  try {
    setupProjectWithRootStyle({
      projectId: "source-project",
      pageId: "page-1",
      rootInstanceId: "root",
      styleSourceId: "style-1",
      color: "black",
    });
    $authToken.set(undefined);
    $props.set(new Map());

    const copied = await copyPageData("page-1");
    expect(hasAuthSpy).toHaveBeenCalled();
    expect(grantSpy).toHaveBeenCalled();
    const parsed = parsePageTransferData(copied ?? "");
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.data.sourceGrant).toBe("iframe-share-grant");
    }
  } finally {
    hasAuthSpy.mockRestore();
    grantSpy.mockRestore();
  }
});

test("cross-project page paste revalidates root style conflicts after async asset transfer remaps asset IDs", async () => {
  const sharedAssetId = "shared-bg-asset";
  const makeAsset = (projectId: string, id: string): Asset => ({
    id,
    projectId,
    name: "bg.png",
    type: "image",
    format: "png",
    size: 64,
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: { width: 100, height: 100 },
  });
  const bgKf = (assetId: string): StyleDecl["value"] => ({
    type: "keyframes",
    value: [
      {
        offset: 0,
        styles: {
          "background-image": {
            type: "image",
            value: { type: "asset", value: assetId },
          },
        },
      },
    ],
  });

  // Set up source project with :root @keyframes bgSwap using sharedAssetId
  setupProjectWithRootStyle({
    projectId: "source-project",
    pageId: "source-page",
    rootInstanceId: "source-body",
    styleSourceId: "source-root-local",
    color: "black",
  });
  $assets.set(
    new Map([[sharedAssetId, makeAsset("source-project", sharedAssetId)]])
  );
  const sourceKf: StyleDecl = {
    styleSourceId: "source-root-local",
    breakpointId: "base",
    property: "@keyframes bgSwap",
    value: bgKf(sharedAssetId),
  };
  $styles.set(new Map([[getStyleDeclKey(sourceKf), sourceKf]]));

  // Build clipboard payload from another origin so the client asset-transfer path runs
  const sourceCopy = createPageCopyData({
    data: getWebstudioData(),
    page: $pages.get()!.pages.get("source-page")!,
  });
  expect(sourceCopy).toBeDefined();
  const clipboard = JSON.stringify({
    [pageTransferDataVersion]: {
      type: "page",
      ...sourceCopy!,
      sourceOrigin: "https://other.example.com",
      sourceProjectId: "source-project",
    },
  });

  // Set up target project with identical initial :root @keyframes bgSwap (same asset ID)
  setupProjectWithRootStyle({
    projectId: "target-project",
    pageId: "target-home",
    rootInstanceId: "target-body",
    styleSourceId: "target-root-local",
    color: "black",
  });
  $assets.set(
    new Map([[sharedAssetId, makeAsset("target-project", sharedAssetId)]])
  );
  const targetKf: StyleDecl = {
    styleSourceId: "target-root-local",
    breakpointId: "base",
    property: "@keyframes bgSwap",
    value: bgKf(sharedAssetId),
  };
  $styles.set(new Map([[getStyleDeclKey(targetKf), targetKf]]));

  const importedAsset = makeAsset("target-project", "remapped-bg-asset");
  const importAssetsSpy = vi
    .spyOn(builderApiTesting.api, "importAssets")
    .mockResolvedValue(new Map([[sharedAssetId, importedAsset]]));
  const rewriteDocsSpy = vi
    .spyOn(builderApiTesting.api, "rewriteTransferredDocumentAssetReferences")
    .mockResolvedValue({ skippedInvalidAssetIds: [] });
  const conflictDialogSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("ours");

  try {
    await expect(handlePastePage(clipboard, ROOT_FOLDER_ID)).resolves.toEqual(
      pasteHandled
    );
    // Must prompt after asset ID remap introduces a conflict and complete the paste
    expect(conflictDialogSpy).toHaveBeenCalledTimes(1);
    expect($pages.get()?.pages.size).toBe(2);
    expect($styles.get().get(getStyleDeclKey(targetKf))?.value).toEqual(
      bgKf(sharedAssetId)
    );
  } finally {
    importAssetsSpy.mockRestore();
    rewriteDocsSpy.mockRestore();
    conflictDialogSpy.mockRestore();
  }
});
