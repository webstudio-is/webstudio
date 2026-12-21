import { describe, expect, test } from "vitest";
import {
  createId,
  ROOT_FOLDER_ID,
  ROOT_INSTANCE_ID,
  encodeDataVariableId,
  elementComponent,
  getHomePage,
  pageTemplate,
  type Asset,
  type DataSource,
  type Instance,
  type PageTemplate,
  type Prop,
  type WebstudioData,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import { migratePages } from "@webstudio-is/project-migrations/pages";
import {
  createDefaultPages,
  createRootFolder,
} from "@webstudio-is/project-build";
import {
  pageCopyTesting,
  pageDuplicateInput,
  createPageTemplate,
  createPageCopyData,
  copyPage,
  createPageFromTemplate,
  createPageDuplicatePayload,
  createTemplateCopyData,
  deletePageTemplate,
  duplicateFolder,
  duplicatePage,
  duplicatePageTemplate,
  insertPageCopyMutable,
  insertPageTransferItem,
  insertFolderCopyFromDataMutable,
  insertPageFromTemplateMutable,
  insertTemplateCopyFromFragmentsMutable,
  listPageTemplates,
  reorderPageTemplates,
  updatePageTemplate,
} from "./page-copy";
import type { FolderCopyData } from "./data-formats/page-transfer";
import {
  createTemplateComponentFixture,
  css,
  expression,
  Parameter,
  renderData,
  Variable,
  ws,
} from "@webstudio-is/template";
import { applyBuilderPatchTransactions } from "../state/patch";

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const Fragment = createTemplateComponentFixture("Fragment");
const Slot = createTemplateComponentFixture("Slot");

const createNanoId = () => createId("nano");

const { deduplicateName, deduplicatePath, joinPath } = pageCopyTesting;

const toMap = <T extends { id: string }>(list: T[]) =>
  new Map(list.map((item) => [item.id, item]));

const getCopiedPages = (data: WebstudioData) =>
  Array.from(data.pages.pages.values()).filter(
    (page) => page.id !== data.pages.homePageId
  );

test("requires an explicit resolution for conflicting transferred root styles", () => {
  const { sourcePages, source, target } = createConflictingRootStyleProjects();

  expect(() =>
    insertPageTransferItem(
      target,
      {
        projectId: "target-project",
        targetFolderId: ROOT_FOLDER_ID,
        item: {
          type: "page",
          ...createPageCopyData({
            data: source,
            page: getHomePage(sourcePages),
          }),
        },
      },
      { createId: createNanoId }
    )
  ).toThrow(/root style conflicts require an explicit/i);
});

test("rejects a nested historical Form before creating any folder or page", () => {
  const { sourcePages, source, target } = createConflictingRootStyleProjects();
  const page = createPageCopyData({
    data: source,
    page: getHomePage(sourcePages),
  });
  page.bodyFragment.instances[0].component = "Form";
  const folder: FolderCopyData = {
    folder: { id: "outer", name: "Outer", slug: "outer", children: [] },
    children: [
      {
        folder: { id: "inner", name: "Inner", slug: "inner", children: [] },
        children: [page],
      },
    ],
  };
  const before = structuredClone(target);

  expect(() =>
    insertFolderCopyFromDataMutable({
      source: folder,
      target: { data: target, parentFolderId: ROOT_FOLDER_ID },
      projectId: "target-project",
    })
  ).toThrow(/Copy it again/);
  expect(target).toEqual(before);
});

test("requires an explicit resolution for conflicting copied root styles", () => {
  const { source, target } = createConflictingRootStyleProjects();

  expect(() =>
    copyPage(
      target,
      {
        projectId: "target-project",
        sourceData: source,
        pageId: "source-page",
      },
      { createId: createNanoId }
    )
  ).toThrow(/root style conflicts require an explicit/i);
});

test.each([
  ["ours", "blue"],
  ["theirs", "red"],
] as const)(
  "resolves copied root style conflicts with %s",
  (rootStyleConflictResolution, expectedColor) => {
    const { source, target } = createConflictingRootStyleProjects();
    const mutation = copyPage(
      target,
      {
        projectId: "target-project",
        sourceData: source,
        pageId: "source-page",
        rootStyleConflictResolution,
      },
      { createId: createNanoId }
    );
    const updated = applyBuilderPatchTransactions(target, [
      { id: "copy-page", payload: mutation.payload },
    ]).state as WebstudioData;

    expect(getRootColor(updated)).toBe(expectedColor);
  }
);

test("validates duplicate page substitutions", () => {
  expect(
    pageDuplicateInput.parse({
      projectId: "projectId",
      pageId: "pageId",
      substitutions: {
        text: { London: "Paris" },
        variables: { city: { type: "string", value: "Paris" } },
      },
    })
  ).toMatchObject({ substitutions: { text: { London: "Paris" } } });
  expect(
    pageDuplicateInput.safeParse({
      projectId: "projectId",
      pageId: "pageId",
      substitutions: {
        variables: { city: { type: "number", value: "not a number" } },
      },
    }).success
  ).toBe(false);
});

const getWebstudioDataStub = (
  data?: Partial<WebstudioData>
): WebstudioData => ({
  pages: createDefaultPages({ rootInstanceId: "" }),
  assets: new Map(),
  dataSources: new Map(),
  resources: new Map(),
  instances: new Map(),
  props: new Map(),
  breakpoints: new Map(),
  styleSourceSelections: new Map(),
  styleSources: new Map(),
  styles: new Map(),
  ...data,
});

const createConflictingRootStyleProjects = () => {
  const sourcePages = createDefaultPages({
    homePageId: "source-page",
    rootInstanceId: "source-body",
  });
  const source = getWebstudioDataStub({
    ...renderData(
      <ws.root
        ws:id={ROOT_INSTANCE_ID}
        ws:style={css`
          color: red;
        `}
      >
        <Body ws:id="source-body"></Body>
      </ws.root>
    ),
    pages: sourcePages,
  });
  const target = getWebstudioDataStub({
    ...renderData(
      <ws.root
        ws:id={ROOT_INSTANCE_ID}
        ws:style={css`
          color: blue;
        `}
      >
        <Body ws:id="target-body"></Body>
      </ws.root>
    ),
    pages: createDefaultPages({
      homePageId: "target-page",
      rootInstanceId: "target-body",
    }),
  });
  return { sourcePages, source, target };
};

const getRootColor = (data: WebstudioData) => {
  const rootStyleSourceIds = new Set(
    data.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values
  );
  const color = Array.from(data.styles.values()).find(
    (style) =>
      rootStyleSourceIds.has(style.styleSourceId) && style.property === "color"
  )?.value;
  return color?.type === "keyword" ? color.value : undefined;
};

const getPagesWithSiblings = () =>
  migratePages({
    meta: {},
    homePage: {
      id: "home",
      name: "Home",
      path: "",
      title: `"Home"`,
      meta: {},
      rootInstanceId: "homeBody",
    },
    pages: [
      {
        id: "about",
        name: "About",
        path: "/about",
        title: `"About"`,
        meta: {},
        rootInstanceId: "aboutBody",
      },
      {
        id: "about-copy",
        name: "About (1)",
        path: "/copy-1/about",
        title: `"About"`,
        meta: {},
        rootInstanceId: "aboutCopyBody",
      },
    ],
    folders: [createRootFolder(["home", "about", "about-copy"])],
  });

describe("page utility helpers", () => {
  test("deduplicates names within the target folder", () => {
    const pages = getPagesWithSiblings();

    expect(deduplicateName(pages, ROOT_FOLDER_ID, "Contact")).toEqual(
      "Contact"
    );
    expect(deduplicateName(pages, ROOT_FOLDER_ID, "About")).toEqual(
      "About (2)"
    );
    expect(deduplicateName(pages, ROOT_FOLDER_ID, "About (1)")).toEqual(
      "About (2)"
    );
  });

  test("deduplicates paths within the target folder", () => {
    const pages = getPagesWithSiblings();

    expect(deduplicatePath(pages, ROOT_FOLDER_ID, "/contact")).toEqual(
      "/contact"
    );
    expect(deduplicatePath(pages, ROOT_FOLDER_ID, "/about")).toEqual(
      "/copy-2/about"
    );
    expect(deduplicatePath(pages, ROOT_FOLDER_ID, "/")).toEqual("/copy-1");
  });

  test("joins path parts without duplicate slashes", () => {
    expect(joinPath("/", "/blog", "/post")).toEqual("/blog/post");
    expect(joinPath("/docs/", "/guide")).toEqual("/docs/guide");
  });
});

describe("insert page copy", () => {
  test("insert home page copy with new path and ids", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          name: "Name",
          path: "",
          title: `"Title"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [],
        folders: [createRootFolder(["pageId"])],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(1);
    const newPage = copiedPages[0];
    expect(newPage).toEqual({
      id: expect.not.stringMatching("pageId"),
      name: "Name (1)",
      path: "/copy-1",
      title: `"Title"`,
      meta: {},
      rootInstanceId: expect.not.stringMatching("bodyId"),
    });
    expect(data.instances.size).toEqual(2);
    expect(Array.from(data.instances.values())[1]).toEqual({
      type: "instance",
      id: newPage.rootInstanceId,
      component: "Body",
      children: [],
    });
  });

  test("creates duplicate page patch payload from shared copy semantics", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          name: "Name",
          path: "",
          title: `"Title"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [],
        folders: [createRootFolder(["pageId"])],
      }),
    });

    const result = createPageDuplicatePayload({
      build: {
        pages: data.pages,
        instances: Array.from(data.instances.values()),
        props: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        styleSources: [],
        styleSourceSelections: [],
        styles: [],
      },
      projectId: "projectId",
      pageId: "pageId",
      parentFolderId: ROOT_FOLDER_ID,
      name: "Custom",
      path: "/custom",
    });

    expect(result?.pageId).toEqual(expect.any(String));
    expect(result?.pageId).not.toEqual("pageId");
    const pagesPayload = result?.payload.find(
      (item) => item.namespace === "pages"
    );
    expect(pagesPayload?.patches).toEqual([
      {
        op: "add",
        path: ["pages", result?.pageId],
        value: expect.objectContaining({
          id: result?.pageId,
          name: "Custom",
          path: "/custom",
          title: `"Title"`,
          rootInstanceId: expect.not.stringMatching("bodyId"),
        }),
      },
      {
        op: "add",
        path: ["folders", ROOT_FOLDER_ID, "children", 1],
        value: result?.pageId,
      },
    ]);
    expect(result?.payload).toContainEqual({
      namespace: "instances",
      patches: [
        {
          op: "add",
          path: [expect.not.stringMatching("bodyId")],
          value: expect.objectContaining({ component: "Body" }),
        },
      ],
    });
  });

  test("does not rewrite existing same-project font assets", () => {
    const pages = createDefaultPages({ rootInstanceId: "bodyId" });
    const fontAsset: Asset = {
      id: "font-asset",
      projectId: "projectId",
      name: "TokenFont.woff2",
      type: "font",
      createdAt: "2024-01-01T00:00:00.000Z",
      format: "woff2",
      size: 100,
      meta: { family: "TokenFont", style: "normal", weight: 400 },
    };

    const result = createPageDuplicatePayload({
      build: {
        pages,
        instances: [
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: elementComponent,
            children: [{ type: "id", value: "bodyId" }],
          },
          {
            type: "instance",
            id: "bodyId",
            component: elementComponent,
            children: [],
          },
        ],
        props: [],
        dataSources: [],
        resources: [],
        breakpoints: [],
        styleSources: [{ type: "token", id: "font-token", name: "Font" }],
        styleSourceSelections: [],
        styles: [
          {
            styleSourceId: "font-token",
            breakpointId: "base",
            property: "fontFamily",
            value: { type: "fontFamily", value: ["TokenFont"] },
          },
        ],
      },
      assets: [fontAsset],
      projectId: "projectId",
      pageId: pages.homePageId,
      parentFolderId: pages.rootFolderId,
      createId: () => "generated-id",
    });

    expect(result).toBeDefined();
    expect(
      result?.payload.find((change) => change.namespace === "assets")
    ).toBeUndefined();
  });

  test("runtime duplicate infers the source page parent folder", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "Name",
            path: "/nested",
            title: `"Title"`,
            meta: {},
            rootInstanceId: "bodyId",
            isDraft: true,
          },
        ],
        folders: [
          createRootFolder(["homePageId", "folderId"]),
          {
            id: "folderId",
            name: "Folder",
            slug: "folder",
            children: ["pageId"],
          },
        ],
      }),
    });

    const result = duplicatePage(
      data,
      {
        projectId: "projectId",
        pageId: "pageId",
        name: "Copy",
        path: "/copy",
      },
      { createId: createNanoId }
    );

    expect(result.result.pageId).toEqual(expect.any(String));
    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: expect.arrayContaining([
        {
          op: "add",
          path: ["pages", result.result.pageId],
          value: expect.objectContaining({
            id: result.result.pageId,
            name: "Copy",
            path: "/copy",
            isDraft: true,
          }),
        },
        {
          op: "add",
          path: ["folders", "folderId", "children", 1],
          value: result.result.pageId,
        },
      ]),
    });
  });

  test("preserves legacy HtmlEmbed code when duplicating a page", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        {
          type: "instance",
          id: "bodyId",
          component: "Body",
          children: [{ type: "id", value: "embedId" }],
        },
        {
          type: "instance",
          id: "embedId",
          component: "HtmlEmbed",
          children: [],
        },
      ]),
      props: toMap<Prop>([
        {
          id: "legacy-code",
          instanceId: "embedId",
          name: "code",
          type: "string",
          value: "<div><span></div>",
        },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [],
        folders: [createRootFolder(["pageId"])],
      }),
    });

    const mutation = duplicatePage(
      data,
      {
        projectId: "projectId",
        pageId: "pageId",
        name: "Copy",
        path: "/copy",
      },
      { createId: createNanoId }
    );

    expect(mutation.payload).toContainEqual({
      namespace: "props",
      patches: expect.arrayContaining([
        expect.objectContaining({
          op: "add",
          value: expect.objectContaining({
            name: "code",
            type: "string",
            value: "<div><span></div>",
          }),
        }),
      ]),
    });
  });

  test("runtime duplicate atomically substitutes copied page text and variables", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "Slot",
          children: [],
        },
        {
          type: "instance",
          id: "bodyId",
          component: "Body",
          children: [
            { type: "text", value: "Old city" },
            { type: "text", value: "toString" },
          ],
        },
      ]),
      props: toMap<Prop>([
        {
          id: "rootLabelProp",
          instanceId: ROOT_INSTANCE_ID,
          name: "aria-label",
          type: "string",
          value: "Old city",
        },
        {
          id: "labelProp",
          instanceId: "bodyId",
          name: "aria-label",
          type: "string",
          value: "Old city",
        },
      ]),
      dataSources: toMap<DataSource>([
        {
          id: "cityVariable",
          scopeInstanceId: "bodyId",
          name: "city",
          type: "variable",
          value: { type: "string", value: "Old city" },
        },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "City",
            path: "/old-city",
            title: `"Old city"`,
            meta: { description: `"Visit Old city"` },
            rootInstanceId: "bodyId",
          },
        ],
        folders: [createRootFolder(["homePageId", "pageId"])],
      }),
    });
    let nextId = 0;
    const mutation = duplicatePage(
      data,
      {
        projectId: "projectId",
        pageId: "pageId",
        path: "/new-city",
        substitutions: {
          text: {
            "Old city": "New city",
            "Visit Old city": "Visit New city",
          },
          variables: {
            city: { type: "string", value: "New city" },
          },
        },
      },
      { createId: () => `copy-${nextId++}` }
    );
    const updated = applyBuilderPatchTransactions(data, [
      { id: "duplicate-page", payload: mutation.payload },
    ]).state as WebstudioData;
    const copiedPage = updated.pages.pages.get(mutation.result.pageId);
    const copiedRootId = copiedPage?.rootInstanceId;

    expect(copiedPage).toMatchObject({
      path: "/new-city",
      title: `"New city"`,
      meta: { description: `"Visit New city"` },
    });
    expect(updated.instances.get(copiedRootId ?? "")?.children).toEqual([
      { type: "text", value: "New city" },
      { type: "text", value: "toString" },
    ]);
    expect(
      Array.from(updated.props.values()).find(
        (prop) => prop.instanceId === copiedRootId && prop.name === "aria-label"
      )
    ).toMatchObject({ type: "string", value: "New city" });
    expect(
      Array.from(updated.dataSources.values()).find(
        (dataSource) =>
          dataSource.scopeInstanceId === copiedRootId &&
          dataSource.name === "city"
      )
    ).toMatchObject({
      type: "variable",
      value: { type: "string", value: "New city" },
    });
    expect(data.instances.get("bodyId")?.children).toEqual([
      { type: "text", value: "Old city" },
      { type: "text", value: "toString" },
    ]);
    expect(data.dataSources.get("cityVariable")).toMatchObject({
      value: { type: "string", value: "Old city" },
    });
    expect(updated.props.get("rootLabelProp")).toMatchObject({
      value: "Old city",
    });
    expect(() =>
      duplicatePage(
        data,
        {
          projectId: "projectId",
          pageId: "pageId",
          substitutions: {
            variables: {
              missing: { type: "string", value: "No match" },
            },
          },
        },
        { createId: createNanoId }
      )
    ).toThrow('Copied variable "missing" was not found');
    expect(data.pages.pages.size).toBe(2);
  });

  test("runtime duplicate rejects explicit path conflicts", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "Name",
            path: "/nested",
            title: `"Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
          {
            id: "conflictId",
            name: "Conflict",
            path: "/copy",
            title: `"Conflict"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [createRootFolder(["homePageId", "pageId", "conflictId"])],
      }),
    });

    expect(() =>
      duplicatePage(
        data,
        {
          projectId: "projectId",
          pageId: "pageId",
          path: "/copy",
        },
        { createId: createNanoId }
      )
    ).toThrow('Page path "/copy" is already in use');
  });

  test("runtime folder duplicate infers the source folder parent folder", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "Page",
            path: "/folder/page",
            title: `"Page"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [
          createRootFolder(["homePageId", "folderId"]),
          {
            id: "folderId",
            name: "Folder",
            slug: "folder",
            children: ["pageId"],
          },
        ],
      }),
    });

    const result = duplicateFolder(
      data,
      {
        projectId: "projectId",
        folderId: "folderId",
      },
      { createId: createNanoId }
    );

    expect(result.result.folderId).toEqual(expect.any(String));
    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: expect.arrayContaining([
        {
          op: "add",
          path: ["folders", result.result.folderId],
          value: expect.objectContaining({
            id: result.result.folderId,
            name: "Folder (1)",
            slug: "folder-1",
          }),
        },
        {
          op: "add",
          path: ["folders", ROOT_FOLDER_ID, "children", 2],
          value: result.result.folderId,
        },
      ]),
    });
  });

  test("runtime folder duplicate rejects unknown folders", () => {
    const data = getWebstudioDataStub();

    expect(() =>
      duplicateFolder(
        data,
        {
          projectId: "projectId",
          folderId: "missing",
        },
        { createId: createNanoId }
      )
    ).toThrow("Folder parent folder was not found");
  });

  test("preserves slot content ids when duplicating page", () => {
    const dataWithoutPages = renderData(
      <Body ws:id="bodyId">
        <Slot ws:id="slotId">
          <Fragment ws:id="fragmentId">
            <Box ws:id="boxId"></Box>
          </Fragment>
        </Slot>
      </Body>
    );
    const data = getWebstudioDataStub({
      ...dataWithoutPages,
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          name: "Name",
          path: "",
          title: `"Title"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [],
        folders: [createRootFolder(["pageId"])],
      }),
    });

    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });

    const copiedPage = getCopiedPages(data)[0];
    expect(copiedPage.rootInstanceId).not.toBe("bodyId");
    const copiedBody = data.instances.get(copiedPage.rootInstanceId);
    const copiedSlotId = copiedBody?.children[0]?.value;
    if (copiedSlotId === undefined) {
      throw Error("Expected copied slot id");
    }
    expect(copiedSlotId).not.toBe("slotId");
    expect(data.instances.get(copiedSlotId)?.children).toEqual([
      { type: "id", value: "fragmentId" },
    ]);
    expect(
      Array.from(data.instances.values()).filter(
        (instance) => instance.id === "fragmentId"
      )
    ).toHaveLength(1);
    expect(data.instances.get("fragmentId")?.children).toEqual([
      { type: "id", value: "boxId" },
    ]);
  });

  test("deduplicate path for non-home page copy", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "Name",
            path: "/my-path",
            title: `"Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [createRootFolder(["homePageId", "pageId"])],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(2);
    const newPage = copiedPages[1];
    expect(newPage.path).toEqual("/copy-1/my-path");
  });

  test("deduplicate wildcards in page copy", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "page1Id",
            name: "My Name 1",
            // unnamed wildcard
            path: "/my-path/*",
            title: `"My Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
          {
            id: "page2Id",
            name: "My Name 2",
            // Named wildcard
            path: "/my-path/name*",
            title: `"My Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [createRootFolder(["homePageId", "page1Id", "page2Id"])],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "page1Id" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    insertPageCopyMutable({
      source: { data, pageId: "page2Id" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(4);
    const newPage1 = copiedPages[2];
    const newPage2 = copiedPages[3];
    expect(newPage1.path).toEqual("/copy-1/my-path/*");
    expect(newPage2.path).toEqual("/copy-1/my-path/name*");
  });

  test("check full page path when duplicate inside a folder", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "My Name",
            path: "/my-path",
            title: `"My Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [
          createRootFolder(["folderId"]),
          {
            id: "folderId",
            name: "Folder",
            slug: "folder",
            children: ["pageId"],
          },
        ],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: "folderId" },
      projectId: "projectId",
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(3);
    const nestedPage = copiedPages[1];
    const rootPage = copiedPages[2];
    expect(nestedPage.path).toEqual("/copy-1/my-path");
    expect(rootPage.path).toEqual("/my-path");
  });

  test("deduplicate path when duplicating inside a folder with empty slug", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "homePageId",
          name: "Home",
          path: "",
          title: `"Home"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [
          {
            id: "pageId",
            name: "My Name",
            path: "/my-path",
            title: `"My Title"`,
            meta: {},
            rootInstanceId: "bodyId",
          },
        ],
        folders: [
          createRootFolder(["folderId"]),
          {
            id: "folderId",
            name: "Folder",
            slug: "",
            children: ["pageId"],
          },
        ],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: "folderId" },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(2);
    const newPage = copiedPages.find((page) => page.id !== "pageId")!;
    expect(newPage).toBeDefined();
    expect(newPage.path).toEqual("/copy-1/my-path");
  });

  test("replace variables in page copy meta", () => {
    const bodyVariable = new Variable("bodyVariable", "");
    const dataWithoutPage = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}></Body>
    );
    const [variableId] = dataWithoutPage.dataSources.keys();
    const variableIdentifier = encodeDataVariableId(variableId);
    const data = getWebstudioDataStub({
      ...dataWithoutPage,
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          rootInstanceId: "bodyId",
          name: "Name",
          path: "",
          title: `"Title: " + ${variableIdentifier}`,
          meta: {
            title: `"Meta title: " + ${variableIdentifier}`,
            description: `"Description: " + ${variableIdentifier}`,
            excludePageFromSearch: `"Exclude: " + ${variableIdentifier}`,
            socialImageUrl: `"Image: " + ${variableIdentifier}`,
            language: `"Language: " + ${variableIdentifier}`,
            status: `"Status: " + ${variableIdentifier}`,
            redirect: `"Redirect: " + ${variableIdentifier}`,
            custom: [
              {
                property: "Property",
                content: `"Value: " + ${variableIdentifier}`,
              },
            ],
          },
        },
        pages: [],
        folders: [createRootFolder(["pageId"])],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(1);
    const newPage = copiedPages[0];
    const [_oldVariableId, newVariableId] = data.dataSources.keys();
    const newVariableIdentifier = encodeDataVariableId(newVariableId);
    expect(newPage).toEqual({
      id: expect.not.stringMatching("pageId"),
      name: "Name (1)",
      path: "/copy-1",
      title: `"Title: " + ${newVariableIdentifier}`,
      meta: {
        title: `"Meta title: " + ${newVariableIdentifier}`,
        description: `"Description: " + ${newVariableIdentifier}`,
        excludePageFromSearch: `"Exclude: " + ${newVariableIdentifier}`,
        socialImageUrl: `"Image: " + ${newVariableIdentifier}`,
        language: `"Language: " + ${newVariableIdentifier}`,
        status: `"Status: " + ${newVariableIdentifier}`,
        redirect: `"Redirect: " + ${newVariableIdentifier}`,
        custom: [
          {
            property: "Property",
            content: `"Value: " + ${newVariableIdentifier}`,
          },
        ],
      },
      rootInstanceId: expect.not.stringMatching("bodyId"),
    });
  });

  test("append number to name only when conflict is found", () => {
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ]),
      pages: migratePages({
        meta: {},
        homePage: {
          id: "pageId",
          name: "Name",
          path: "",
          title: `"Title"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
        pages: [],
        folders: [
          createRootFolder(["pageId", "folderId"]),
          {
            id: "folderId",
            name: "Folder",
            slug: "folder",
            children: [],
          },
        ],
      }),
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: "folderId" },
      projectId: "projectId",
    });
    insertPageCopyMutable({
      source: { data, pageId: "pageId" },
      target: { data, folderId: "folderId" },
      projectId: "projectId",
    });
    const copiedPages = getCopiedPages(data);
    expect(copiedPages.length).toEqual(4);
    // inside folder with conflict
    expect(copiedPages[0].name).toEqual(`Name (1)`);
    expect(copiedPages[1].name).toEqual(`Name (2)`);
    // inside folder without conflict
    expect(copiedPages[2].name).toEqual(`Name`);
    expect(copiedPages[3].name).toEqual(`Name (1)`);
  });

  test("preserve global variables when duplicate page", () => {
    const globalVariable = new Variable("globalVariable", "global value");
    const data = {
      pages: createDefaultPages({
        rootInstanceId: "bodyId",
      }),
      ...renderData(
        <ws.root ws:id={ROOT_INSTANCE_ID} vars={expression`${globalVariable}`}>
          <Body ws:id="bodyId">
            <Box ws:id="boxId">{expression`${globalVariable}`}</Box>
          </Body>
        </ws.root>
      ),
    };
    data.instances.delete(ROOT_INSTANCE_ID);
    insertPageCopyMutable({
      source: { data, pageId: data.pages.homePageId },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    expect(data.dataSources.size).toEqual(1);
    const [globalVariableId] = data.dataSources.keys();
    expect(Array.from(data.instances.values())).toEqual([
      expect.objectContaining({ component: "Body", id: "bodyId" }),
      expect.objectContaining({ component: "Box", id: "boxId" }),
      expect.objectContaining({ component: "Body" }),
      expect.objectContaining({ component: "Box" }),
    ]);
    const newBox = Array.from(data.instances.values()).at(-1);
    expect(newBox?.children).toEqual([
      {
        type: "expression",
        value: encodeDataVariableId(globalVariableId),
        mode: "read",
      },
    ]);
  });

  test("preserve existing global variables by name", () => {
    const globalVariable = new Variable("globalVariable", "global value");
    const sourceData = {
      pages: createDefaultPages({
        rootInstanceId: "bodyId",
      }),
      ...renderData(
        <ws.root ws:id={ROOT_INSTANCE_ID} vars={expression`${globalVariable}`}>
          <Body ws:id="bodyId">
            <Box ws:id="boxId">{expression`${globalVariable}`}</Box>
          </Body>
        </ws.root>,
        // generate different ids in source and data projects
        createNanoId
      ),
    };
    sourceData.instances.delete(ROOT_INSTANCE_ID);
    const targetData = {
      pages: createDefaultPages({
        rootInstanceId: "anotherBodyId",
      }),
      ...renderData(
        <ws.root ws:id={ROOT_INSTANCE_ID} vars={expression`${globalVariable}`}>
          <Body ws:id="anotherBodyId"></Body>
        </ws.root>,
        // generate different ids in source and data projects
        createNanoId
      ),
    };
    targetData.instances.delete(ROOT_INSTANCE_ID);
    insertPageCopyMutable({
      source: { data: sourceData, pageId: sourceData.pages.homePageId },
      target: { data: targetData, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    expect(targetData.dataSources.size).toEqual(1);
    const [globalVariableId] = targetData.dataSources.keys();
    expect(Array.from(targetData.instances.values())).toEqual([
      expect.objectContaining({ component: "Body", id: "anotherBodyId" }),
      expect.objectContaining({ component: "Body" }),
      expect.objectContaining({ component: "Box" }),
    ]);
    const newBox = Array.from(targetData.instances.values()).at(-1);
    expect(newBox?.children).toEqual([
      {
        type: "expression",
        value: encodeDataVariableId(globalVariableId),
        mode: "read",
      },
    ]);
  });

  test("restore newly added global variable by name", () => {
    const globalVariable = new Variable("globalVariable", "global value");
    const sourceData = {
      pages: createDefaultPages({
        rootInstanceId: "bodyId",
      }),
      ...renderData(
        <ws.root ws:id={ROOT_INSTANCE_ID} vars={expression`${globalVariable}`}>
          <Body ws:id="bodyId">
            <Box ws:id="boxId">{expression`${globalVariable}`}</Box>
          </Body>
        </ws.root>,
        // generate different ids in source and data projects
        createNanoId
      ),
    };
    sourceData.instances.delete(ROOT_INSTANCE_ID);
    const targetData = {
      pages: createDefaultPages({
        rootInstanceId: "anotherBodyId",
      }),
      // generate different ids in source and data projects
      ...renderData(<Body ws:id="anotherBodyId"></Body>, createNanoId),
    };
    insertPageCopyMutable({
      source: { data: sourceData, pageId: sourceData.pages.homePageId },
      target: { data: targetData, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    expect(targetData.dataSources.size).toEqual(1);
    const [globalVariableId] = targetData.dataSources.keys();
    expect(Array.from(targetData.instances.values())).toEqual([
      expect.objectContaining({ component: "Body", id: "anotherBodyId" }),
      expect.objectContaining({ component: "Body" }),
      expect.objectContaining({ component: "Box" }),
    ]);
    const newBox = Array.from(targetData.instances.values()).at(-1);
    expect(newBox?.children).toEqual([
      {
        type: "expression",
        value: encodeDataVariableId(globalVariableId),
        mode: "read",
      },
    ]);
  });

  test("delete page system in favor of global one", () => {
    const pageSystemVariable = new Parameter("system");
    const dataWithoutPages = renderData(
      <Body ws:id="bodyId" vars={expression`${pageSystemVariable}`}>
        <Box ws:id="boxId">{expression`${pageSystemVariable}`}</Box>
      </Body>
    );
    const [pageSystemVariableId] = dataWithoutPages.dataSources.keys();
    const data = {
      pages: createDefaultPages({
        rootInstanceId: "bodyId",
        systemDataSourceId: pageSystemVariableId,
      }),
      ...dataWithoutPages,
    };
    const homePage = getHomePage(data.pages);
    homePage.title = `${encodeDataVariableId(pageSystemVariableId)}`;
    homePage.meta.description = `${encodeDataVariableId(pageSystemVariableId)}`;
    insertPageCopyMutable({
      source: { data, pageId: data.pages.homePageId },
      target: { data, folderId: ROOT_FOLDER_ID },
      projectId: "projectId",
    });
    expect(data.dataSources.size).toEqual(1);
    expect(Array.from(data.instances.values())).toEqual([
      expect.objectContaining({ component: "Body", id: "bodyId" }),
      expect.objectContaining({ component: "Box", id: "boxId" }),
      expect.objectContaining({ component: "Body" }),
      expect.objectContaining({ component: "Box" }),
    ]);
    const newBox = Array.from(data.instances.values()).at(-1);
    expect(newBox?.children).toEqual([
      { type: "expression", value: "$ws$system", mode: "read" },
    ]);
    const copiedPage = getCopiedPages(data)[0];
    expect(copiedPage.title).toEqual(`$ws$system`);
    expect(copiedPage.meta.description).toEqual(`$ws$system`);
  });

  test("insert page from template with transformed metadata", () => {
    const templateVariable = new Variable("templateVariable", "");
    const dataWithoutPages = renderData(
      <Body ws:id="templateBodyId" vars={expression`${templateVariable}`}>
        <Box ws:id="boxId">{expression`${templateVariable}`}</Box>
      </Body>
    );
    const [templateVariableId] = dataWithoutPages.dataSources.keys();
    const templateVariableIdentifier = encodeDataVariableId(templateVariableId);
    const data = getWebstudioDataStub({
      ...dataWithoutPages,
      pages: migratePages({
        homePageId: "homePageId",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "homePageId",
            name: "Home",
            path: "",
            title: `"Home"`,
            meta: {},
            rootInstanceId: "homeBodyId",
          },
        ],
        pageTemplates: [
          {
            id: "templateId",
            name: "Template",
            title: `"Title: " + ${templateVariableIdentifier}`,
            rootInstanceId: "templateBodyId",
            meta: {
              title: `"Meta title: " + ${templateVariableIdentifier}`,
              description: `"Description: " + ${templateVariableIdentifier}`,
              custom: [
                {
                  property: "Property",
                  content: `"Value: " + ${templateVariableIdentifier}`,
                },
              ],
            },
          },
        ],
        folders: [createRootFolder(["homePageId"])],
      }),
    });

    const pageId = insertPageFromTemplateMutable({
      templateId: "templateId",
      source: { data },
      target: { data, folderId: ROOT_FOLDER_ID },
      overrides: { name: "Template", path: "/template" },
      projectId: "projectId",
    });

    expect(pageId).toBeDefined();
    const newPage = data.pages.pages.get(pageId ?? "");
    const [_oldVariableId, newVariableId] = data.dataSources.keys();
    const newVariableIdentifier = encodeDataVariableId(newVariableId);
    expect(newPage).toEqual({
      id: pageId,
      name: "Template",
      path: "/template",
      title: `"Title: " + ${newVariableIdentifier}`,
      rootInstanceId: expect.not.stringMatching("templateBodyId"),
      meta: {
        title: `"Meta title: " + ${newVariableIdentifier}`,
        description: `"Description: " + ${newVariableIdentifier}`,
        custom: [
          {
            property: "Property",
            content: `"Value: " + ${newVariableIdentifier}`,
          },
        ],
      },
    });
    expect(data.pages.folders.get(ROOT_FOLDER_ID)?.children).toContain(pageId);
  });

  test("lists page templates", () => {
    const pages = migratePages({
      homePage: {
        id: "homePageId",
        name: "Home",
        path: "",
        title: `"Home"`,
        rootInstanceId: "homeBodyId",
        meta: {},
      },
      pages: [],
      folders: [createRootFolder(["homePageId"])],
    });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: { description: `"Description"` },
        },
      ],
    ]);
    const data = getWebstudioDataStub({
      pages,
    });

    expect(listPageTemplates(data)).toEqual({
      templates: [
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          systemDataSourceId: undefined,
          meta: { description: `"Description"` },
        },
      ],
      detail: "compact",
      total: 1,
      returnedCount: 1,
      nextCursor: null,
      filters: {},
    });
  });

  test("creates page templates with runtime-generated ids", () => {
    const data = getWebstudioDataStub();
    const ids = ["templateId", "templateBodyId"];

    const result = createPageTemplate(
      data,
      {
        name: "Template",
        title: `"Template"`,
        meta: { description: `"Description"` },
      },
      { createId: () => ids.shift() ?? "extraId" }
    );

    expect(result.result).toEqual({
      templateId: "templateId",
      rootInstanceId: "templateBodyId",
    });
    const pagesChange = result.payload.find(
      (change) => change.namespace === "pages"
    );
    const templatePatch = pagesChange?.patches.find(
      (patch) => patch.op === "add" && patch.path[0] === "pageTemplates"
    );
    if (
      templatePatch?.op !== "add" ||
      templatePatch.value instanceof Map === false
    ) {
      throw new Error("Expected pageTemplates add patch");
    }
    expect(templatePatch.value.get("templateId")).toEqual(
      expect.objectContaining({
        id: "templateId",
        name: "Template",
        rootInstanceId: "templateBodyId",
      })
    );
    expect(result.payload).toContainEqual({
      namespace: "instances",
      patches: expect.arrayContaining([
        {
          op: "add",
          path: ["templateBodyId"],
          value: expect.objectContaining({
            id: "templateBodyId",
            component: elementComponent,
            tag: "body",
          }),
        },
      ]),
    });
  });

  test("creates a valid page template when title is omitted", () => {
    const data = getWebstudioDataStub();
    const ids = ["templateId", "templateBodyId"];

    const result = createPageTemplate(
      data,
      { name: "Landing Template" },
      { createId: () => ids.shift() ?? "extraId" }
    );
    const updated = applyBuilderPatchTransactions(data, [
      { id: "create-page-template", payload: result.payload },
    ]).state as WebstudioData;

    expect(
      pageTemplate.parse(updated.pages.pageTemplates?.get("templateId"))
    ).toEqual(
      expect.objectContaining({
        name: "Landing Template",
        title: '"Landing Template"',
      })
    );
  });

  test("updates page templates through page field validation semantics", () => {
    const pages = createDefaultPages({ rootInstanceId: "homeBodyId" });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: {},
        },
      ],
    ]);
    const data = getWebstudioDataStub({ pages });

    const result = updatePageTemplate(data, {
      templateId: "templateId",
      values: {
        name: "Updated",
        title: `"Updated"`,
        meta: { description: `"Updated description"` },
      },
    });

    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: expect.arrayContaining([
        {
          op: "add",
          path: ["pageTemplates", "templateId", "meta", "description"],
          value: `"Updated description"`,
        },
        {
          op: "replace",
          path: ["pageTemplates", "templateId", "name"],
          value: "Updated",
        },
        {
          op: "replace",
          path: ["pageTemplates", "templateId", "title"],
          value: `"Updated"`,
        },
      ]),
    });
  });

  test("deletes page templates and cleans up their root subtree", () => {
    const pages = createDefaultPages({ rootInstanceId: "homeBodyId" });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: {},
        },
      ],
    ]);
    const data = getWebstudioDataStub({
      pages,
      instances: toMap<Instance>([
        {
          type: "instance",
          id: "templateBodyId",
          component: "Body",
          children: [],
        },
      ]),
    });

    const result = deletePageTemplate(data, { templateId: "templateId" });

    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: [{ op: "remove", path: ["pageTemplates", "templateId"] }],
    });
    expect(result.payload).toContainEqual({
      namespace: "instances",
      patches: [{ op: "remove", path: ["templateBodyId"] }],
    });
  });

  test("duplicates page templates through shared copy semantics", () => {
    const pages = createDefaultPages({ rootInstanceId: "homeBodyId" });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: {},
        },
      ],
    ]);
    const data = getWebstudioDataStub({
      pages,
      instances: toMap<Instance>([
        {
          type: "instance",
          id: "templateBodyId",
          component: "Body",
          tag: "body",
          children: [],
        },
      ]),
    });

    const result = duplicatePageTemplate(
      data,
      { projectId: "projectId", templateId: "templateId" },
      { createId: createNanoId }
    );

    expect(result.result.templateId).toEqual(expect.any(String));
    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: expect.arrayContaining([
        {
          op: "add",
          path: ["pageTemplates", result.result.templateId],
          value: expect.objectContaining({
            id: result.result.templateId,
            name: "Template (1)",
          }),
        },
      ]),
    });
  });

  test("reorders page templates", () => {
    const pages = createDefaultPages({ rootInstanceId: "homeBodyId" });
    pages.pageTemplates = new Map(
      ["first", "second", "third"].map((id) => [
        id,
        {
          id,
          name: id,
          title: `"${id}"`,
          rootInstanceId: `${id}BodyId`,
          meta: {},
        },
      ])
    );
    const data = getWebstudioDataStub({ pages });

    const result = reorderPageTemplates(data, {
      sourceTemplateId: "third",
      targetTemplateId: "first",
      position: "before",
    });

    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: [
        {
          op: "replace",
          path: ["pageTemplates"],
          value: expect.any(Map),
        },
      ],
    });
    const reorderPatch = result.payload
      .find((change) => change.namespace === "pages")
      ?.patches.find((patch) => patch.path[0] === "pageTemplates");
    expect(reorderPatch?.op).toEqual("replace");
    const reordered =
      reorderPatch !== undefined && "value" in reorderPatch
        ? reorderPatch.value
        : undefined;
    expect(Array.from((reordered as Map<string, PageTemplate>).keys())).toEqual(
      ["third", "first", "second"]
    );
  });

  test("creates page from template patch payload from shared copy semantics", () => {
    const pages = migratePages({
      homePage: {
        id: "homePageId",
        name: "Home",
        path: "",
        title: `"Home"`,
        rootInstanceId: "homeBodyId",
        meta: {},
      },
      pages: [],
      folders: [createRootFolder(["homePageId"])],
    });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: {},
        },
      ],
    ]);
    const data = getWebstudioDataStub({
      pages,
      instances: toMap<Instance>([
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "Root",
          children: [{ type: "id", value: "templateBodyId" }],
        },
        {
          type: "instance",
          id: "templateBodyId",
          component: "Body",
          tag: "body",
          children: [],
        },
      ]),
    });
    let index = 0;

    const result = createPageFromTemplate(
      data,
      {
        projectId: "projectId",
        templateId: "templateId",
        name: "Landing",
        path: "/landing",
      },
      { createId: () => `id-${index++}` }
    );
    const { pageId } = result.result;

    expect(pageId).toBeDefined();
    expect(result.payload).toContainEqual({
      namespace: "pages",
      patches: expect.arrayContaining([
        expect.objectContaining({
          op: "add",
          path: ["pages", pageId],
          value: expect.objectContaining({
            id: pageId,
            name: "Landing",
            path: "/landing",
          }),
        }),
      ]),
    });
    expect(result.payload).toContainEqual({
      namespace: "instances",
      patches: expect.arrayContaining([expect.objectContaining({ op: "add" })]),
    });
  });

  test("create page from template rejects path conflicts", () => {
    const pages = migratePages({
      homePage: {
        id: "homePageId",
        name: "Home",
        path: "",
        title: `"Home"`,
        rootInstanceId: "homeBodyId",
        meta: {},
      },
      pages: [
        {
          id: "landingId",
          name: "Landing",
          path: "/landing",
          title: `"Landing"`,
          rootInstanceId: "homeBodyId",
          meta: {},
        },
      ],
      folders: [createRootFolder(["homePageId", "landingId"])],
    });
    pages.pageTemplates = new Map([
      [
        "templateId",
        {
          id: "templateId",
          name: "Template",
          title: `"Template"`,
          rootInstanceId: "templateBodyId",
          meta: {},
        },
      ],
    ]);
    const data = getWebstudioDataStub({
      pages,
      instances: toMap<Instance>([
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "Root",
          children: [{ type: "id", value: "templateBodyId" }],
        },
        {
          type: "instance",
          id: "templateBodyId",
          component: "Body",
          tag: "body",
          children: [],
        },
      ]),
    });

    expect(() =>
      createPageFromTemplate(
        data,
        {
          projectId: "projectId",
          templateId: "templateId",
          name: "Landing",
          path: "/landing",
        },
        { createId: createNanoId }
      )
    ).toThrow('Page path "/landing" is already in use');
  });

  test("insert template copy preserves and remaps system data source", () => {
    const systemDataSource: DataSource = {
      id: "templateSystemId",
      scopeInstanceId: "templateBodyId",
      name: "system",
      type: "parameter",
    };
    const systemIdentifier = encodeDataVariableId(systemDataSource.id);
    const data = getWebstudioDataStub({
      instances: toMap<Instance>([
        {
          type: "instance",
          id: "templateBodyId",
          component: "Body",
          children: [],
        },
      ]),
      dataSources: toMap([systemDataSource]),
      pages: migratePages({
        homePageId: "homePageId",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "homePageId",
            name: "Home",
            path: "",
            title: `"Home"`,
            meta: {},
            rootInstanceId: "homeBodyId",
          },
        ],
        pageTemplates: [
          {
            id: "templateId",
            name: "Template",
            title: `"Title: " + ${systemIdentifier}`,
            rootInstanceId: "templateBodyId",
            systemDataSourceId: systemDataSource.id,
            meta: {
              description: `"Description: " + ${systemIdentifier}`,
            },
          },
        ],
        folders: [createRootFolder(["homePageId"])],
      }),
    });
    const template = data.pages.pageTemplates?.get("templateId");
    expect(template).toBeDefined();

    const templateId = insertTemplateCopyFromFragmentsMutable({
      source: createTemplateCopyData({ data, template: template! }),
      target: { data },
      projectId: "projectId",
    });

    const copiedTemplate = data.pages.pageTemplates?.get(templateId ?? "");
    expect(copiedTemplate?.systemDataSourceId).toBeDefined();
    expect(copiedTemplate?.systemDataSourceId).not.toEqual(systemDataSource.id);
    expect(
      data.dataSources.has(copiedTemplate?.systemDataSourceId ?? "")
    ).toEqual(true);
    const copiedSystemIdentifier = encodeDataVariableId(
      copiedTemplate?.systemDataSourceId ?? ""
    );
    expect(copiedTemplate?.title).toEqual(
      `"Title: " + ${copiedSystemIdentifier}`
    );
    expect(copiedTemplate?.meta.description).toEqual(
      `"Description: " + ${copiedSystemIdentifier}`
    );
  });

  test("preserves target :root @keyframes when copying a page with rootStyleConflictResolution 'ours' even when page body references that keyframe", () => {
    const sourceData = getWebstudioDataStub({
      breakpoints: toMap([{ id: "base", label: "Base" }]),
      instances: toMap([
        {
          type: "instance",
          id: "sourceBody",
          component: "Body",
          children: [{ type: "id", value: "sourceBox" }],
        },
        {
          type: "instance",
          id: "sourceBox",
          component: "Box",
          children: [],
        },
      ]),
      styleSources: toMap([
        { type: "local", id: "source-root-local" },
        { type: "local", id: "source-box-local" },
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root-local"] },
        ],
        [
          "sourceBox",
          { instanceId: "sourceBox", values: ["source-box-local"] },
        ],
      ]),
      styles: new Map([
        [
          "source-root-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "source-root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 0.5 },
                  },
                },
                {
                  offset: 1,
                  styles: {
                    opacity: { type: "unit", unit: "number", value: 1 },
                  },
                },
              ],
            },
          },
        ],
        [
          "source-box-local:base:animationName:",
          {
            styleSourceId: "source-box-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fadeIn" },
          },
        ],
      ]),
      pages: migratePages({
        homePageId: "sourceHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "sourceHome",
            name: "Source",
            path: "/source",
            title: `"Source"`,
            meta: {},
            rootInstanceId: "sourceBody",
          },
        ],
        folders: [createRootFolder(["sourceHome"])],
      }),
    });

    const targetExistingFade = {
      styleSourceId: "target-root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0,
              },
            },
          },
          {
            offset: 1,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 1,
              },
            },
          },
        ],
      },
    };
    const targetData = getWebstudioDataStub({
      breakpoints: toMap([{ id: "base", label: "Base" }]),
      instances: toMap([
        {
          type: "instance",
          id: "targetBody",
          component: "Body",
          children: [],
        },
      ]),
      styleSources: toMap([{ type: "local", id: "target-root-local" }]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["target-root-local"] },
        ],
      ]),
      styles: new Map([
        ["target-root-local:base:@keyframes fadeIn:", targetExistingFade],
      ]),
      pages: migratePages({
        homePageId: "targetHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "targetHome",
            name: "Home",
            path: "",
            title: `"Home"`,
            meta: {},
            rootInstanceId: "targetBody",
          },
        ],
        folders: [createRootFolder(["targetHome"])],
      }),
    });

    insertPageCopyMutable({
      source: { data: sourceData, pageId: "sourceHome" },
      target: { data: targetData, folderId: ROOT_FOLDER_ID },
      projectId: "targetProject",
      rootStyleConflictResolution: "ours",
    });

    expect(
      targetData.styles.get("target-root-local:base:@keyframes fadeIn:")
    ).toEqual(targetExistingFade);
  });

  test("rejects non-root and shared root/non-root keyframes in insertPageTransferItem and copyPage", () => {
    const targetData = getWebstudioDataStub({
      breakpoints: toMap([{ id: "base", label: "Base" }]),
      instances: toMap([
        { type: "instance", id: "targetBody", component: "Body", children: [] },
      ]),
      styleSources: toMap([{ type: "local", id: "target-root-local" }]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["target-root-local"] },
        ],
      ]),
      pages: migratePages({
        homePageId: "targetHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "targetHome",
            name: "Home",
            path: "",
            title: `"Home"`,
            meta: {},
            rootInstanceId: "targetBody",
          },
        ],
        folders: [createRootFolder(["targetHome"])],
      }),
    });

    const kfValue = {
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 0,
            },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 1,
            },
          },
        },
      ],
    };

    const emptyFragment: WebstudioFragment = {
      children: [],
      instances: [],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: "base", label: "Base" }],
      assets: [],
      styleSources: [],
      styleSourceSelections: [],
      styles: [],
    };

    const makeTransferItem = (bodyFragment: WebstudioFragment) => ({
      type: "page" as const,
      page: {
        id: "sourcePage",
        name: "Source",
        path: "/source",
        title: `"Source"`,
        meta: {},
        rootInstanceId: "sourceBody",
      },
      rootFragment: emptyFragment,
      bodyFragment,
    });

    const nonRootTransferItem = makeTransferItem({
      ...emptyFragment,
      children: [{ type: "id" as const, value: "sourceBody" }],
      instances: [
        {
          type: "instance" as const,
          id: "sourceBody",
          component: "Body",
          children: [],
        },
      ],
      styleSources: [{ type: "local" as const, id: "body-local" }],
      styleSourceSelections: [
        { instanceId: "sourceBody", values: ["body-local"] },
      ],
      styles: [
        {
          styleSourceId: "body-local",
          breakpointId: "base",
          property: "@keyframes fadeIn" as const,
          value: kfValue,
        },
      ],
    });

    expect(() =>
      insertPageTransferItem(
        targetData,
        {
          projectId: "targetProject",
          targetFolderId: ROOT_FOLDER_ID,
          item: nonRootTransferItem,
        },
        { createId: () => "generated-id" }
      )
    ).toThrow("Global keyframes can only be defined on Global Root");

    const sharedSourceTransferItem = makeTransferItem({
      ...emptyFragment,
      children: [{ type: "id" as const, value: "sourceBody" }],
      instances: [
        {
          type: "instance" as const,
          id: "sourceBody",
          component: "Body",
          children: [],
        },
      ],
      styleSources: [{ type: "local" as const, id: "shared-local" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["shared-local"] },
        { instanceId: "sourceBody", values: ["shared-local"] },
      ],
      styles: [
        {
          styleSourceId: "shared-local",
          breakpointId: "base",
          property: "@keyframes fadeIn" as const,
          value: kfValue,
        },
      ],
    });

    expect(() =>
      insertPageTransferItem(
        targetData,
        {
          projectId: "targetProject",
          targetFolderId: ROOT_FOLDER_ID,
          item: sharedSourceTransferItem,
        },
        { createId: () => "generated-id" }
      )
    ).toThrow("Global keyframes can only be defined on Global Root");

    // copyPage rejects sourceData where a styleSourceId with @keyframes is shared between :root and a non-root instance
    const sharedSourceData = getWebstudioDataStub({
      breakpoints: toMap([{ id: "base", label: "Base" }]),
      instances: toMap([
        { type: "instance", id: "sourceBody", component: "Body", children: [] },
      ]),
      styleSources: toMap([{ type: "local", id: "shared-local" }]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["shared-local"] },
        ],
        ["sourceBody", { instanceId: "sourceBody", values: ["shared-local"] }],
      ]),
      styles: new Map([
        [
          "shared-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "shared-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfValue,
          },
        ],
      ]),
      pages: migratePages({
        homePageId: "sourceHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "sourceHome",
            name: "Source",
            path: "/source",
            title: `"Source"`,
            meta: {},
            rootInstanceId: "sourceBody",
          },
        ],
        folders: [createRootFolder(["sourceHome"])],
      }),
    });

    expect(() =>
      copyPage(
        targetData,
        {
          projectId: "targetProject",
          sourceData: sharedSourceData,
          pageId: "sourceHome",
        },
        { createId: () => "generated-id" }
      )
    ).toThrow("Global keyframes can only be defined on Global Root");
  });

  test("copyPage detects cross-breakpoint @keyframes family conflict and removes stale target variants on 'theirs'", () => {
    const mobileBp = { id: "mobile", label: "Mobile", maxWidth: 767 };
    const makeKf = (from: number, to: number) => ({
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: from,
            },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: to,
            },
          },
        },
      ],
    });

    const sourceData = getWebstudioDataStub({
      breakpoints: toMap([{ id: "base", label: "Base" }, mobileBp]),
      instances: toMap([
        { type: "instance", id: "sourceBody", component: "Body", children: [] },
      ]),
      styleSources: toMap([{ type: "local", id: "source-root-local" }]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root-local"] },
        ],
      ]),
      styles: new Map([
        [
          "source-root-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "source-root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: makeKf(0.2, 1),
          },
        ],
      ]),
      pages: migratePages({
        homePageId: "sourceHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "sourceHome",
            name: "Source",
            path: "/source",
            title: `"Source"`,
            meta: {},
            rootInstanceId: "sourceBody",
          },
        ],
        folders: [createRootFolder(["sourceHome"])],
      }),
    });

    const makeTargetData = () =>
      getWebstudioDataStub({
        breakpoints: toMap([{ id: "base", label: "Base" }, mobileBp]),
        instances: toMap([
          {
            type: "instance",
            id: "targetBody",
            component: "Body",
            children: [],
          },
        ]),
        styleSources: toMap([{ type: "local", id: "target-root-local" }]),
        styleSourceSelections: new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["target-root-local"] },
          ],
        ]),
        styles: new Map([
          [
            "target-root-local:mobile:@keyframes fadeIn:",
            {
              styleSourceId: "target-root-local",
              breakpointId: "mobile",
              property: "@keyframes fadeIn",
              value: makeKf(0, 1),
            },
          ],
        ]),
        pages: migratePages({
          homePageId: "targetHome",
          rootFolderId: ROOT_FOLDER_ID,
          pages: [
            {
              id: "targetHome",
              name: "Home",
              path: "",
              title: `"Home"`,
              meta: {},
              rootInstanceId: "targetBody",
            },
          ],
          folders: [createRootFolder(["targetHome"])],
        }),
      });

    // Requires explicit resolution even though source defines fadeIn on base and target defines it on mobile
    expect(() =>
      copyPage(
        makeTargetData(),
        {
          projectId: "targetProject",
          sourceData,
          pageId: "sourceHome",
        },
        { createId: () => "generated-id" }
      )
    ).toThrow(/rootStyleConflictResolution/);

    // "theirs" removes stale target mobile variant and writes incoming base variant
    const targetTheirs = makeTargetData();
    insertPageCopyMutable({
      source: { data: sourceData, pageId: "sourceHome" },
      target: { data: targetTheirs, folderId: ROOT_FOLDER_ID },
      projectId: "targetProject",
      rootStyleConflictResolution: "theirs",
    });
    expect(
      targetTheirs.styles.has("target-root-local:mobile:@keyframes fadeIn:")
    ).toBe(false);
    expect(
      targetTheirs.styles.get("target-root-local:base:@keyframes fadeIn:")
        ?.value
    ).toEqual(makeKf(0.2, 1));
  });

  test("strips duplicated root styles from subsequent pages in multi-page folder transfers", () => {
    const mobileBp = { id: "mobile", label: "Mobile", maxWidth: 767 };
    const makeKf = (from: number) => ({
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: from,
            },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 1,
            },
          },
        },
      ],
    });
    const makeFragment = (
      id: string,
      component: string,
      styles: WebstudioFragment["styles"] = [],
      breakpoints = [{ id: "base", label: "Base" }]
    ): WebstudioFragment => ({
      children: [{ type: "id", value: id }],
      instances: [{ type: "instance", id, component, children: [] }],
      styleSourceSelections:
        styles.length > 0
          ? [{ instanceId: ROOT_INSTANCE_ID, values: ["src-root-local"] }]
          : [],
      styleSources:
        styles.length > 0 ? [{ type: "local", id: "src-root-local" }] : [],
      breakpoints,
      styles,
      dataSources: [],
      resources: [],
      props: [],
      assets: [],
    });
    const makePage = (id: string, bodyId: string) => ({
      id,
      name: id,
      path: `/${id}`,
      title: JSON.stringify(id),
      meta: {},
      rootInstanceId: bodyId,
    });
    const makeTargetData = () =>
      getWebstudioDataStub({
        breakpoints: toMap([{ id: "base", label: "Base" }, mobileBp]),
        instances: toMap([
          {
            type: "instance",
            id: "targetBody",
            component: "Body",
            children: [],
          },
        ]),
        styleSources: toMap([{ type: "local", id: "target-root-local" }]),
        styleSourceSelections: new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["target-root-local"] },
          ],
        ]),
        styles: new Map([
          [
            "target-root-local:base:@keyframes fadeIn:",
            {
              styleSourceId: "target-root-local",
              breakpointId: "base",
              property: "@keyframes fadeIn",
              value: makeKf(0),
            },
          ],
        ]),
        pages: createDefaultPages({
          homePageId: "targetHome",
          rootInstanceId: "targetBody",
        }),
      });

    // 1. Page 2 bodyFragment cannot silently overwrite target :root when page 1 rootFragment had no conflicts.
    const emptyRoot = makeFragment(ROOT_INSTANCE_ID, elementComponent);
    const target1 = makeTargetData();
    const mutation = insertPageTransferItem(
      target1,
      {
        projectId: "targetProject",
        targetFolderId: ROOT_FOLDER_ID,
        item: {
          type: "folder",
          folder: { id: "f1", name: "Folder", slug: "folder", children: [] },
          children: [
            {
              type: "page",
              page: makePage("p1", "b1"),
              rootFragment: emptyRoot,
              bodyFragment: makeFragment("b1", "Body"),
            },
            {
              type: "page",
              page: makePage("p2", "b2"),
              rootFragment: emptyRoot,
              bodyFragment: makeFragment("b2", "Body", [
                {
                  styleSourceId: "src-root-local",
                  breakpointId: "base",
                  property: "@keyframes fadeIn",
                  value: makeKf(0.5),
                },
              ]),
            },
          ],
        },
      },
      { createId: createNanoId }
    );
    const updated1 = applyBuilderPatchTransactions(target1, [
      { id: "transfer", payload: mutation.payload },
    ]).state as WebstudioData;
    expect(
      updated1.styles.get("target-root-local:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0));

    // 2. Page 2 bodyFragment subset does not clobber multi-breakpoint :root @keyframes copied by page 1.
    const multiBpRoot = makeFragment(
      ROOT_INSTANCE_ID,
      elementComponent,
      [
        {
          styleSourceId: "src-root-local",
          breakpointId: "base",
          property: "@keyframes slideIn",
          value: makeKf(0),
        },
        {
          styleSourceId: "src-root-local",
          breakpointId: "mobile",
          property: "@keyframes slideIn",
          value: makeKf(0.3),
        },
      ],
      [{ id: "base", label: "Base" }, mobileBp]
    );
    const target2 = makeTargetData();
    insertFolderCopyFromDataMutable({
      source: {
        folder: { id: "f2", name: "Folder 2", slug: "folder-2", children: [] },
        children: [
          {
            page: makePage("p1", "b1"),
            rootFragment: multiBpRoot,
            bodyFragment: makeFragment("b1", "Body"),
          },
          {
            page: makePage("p2", "b2"),
            rootFragment: multiBpRoot,
            bodyFragment: makeFragment("b2", "Body", [
              {
                styleSourceId: "src-root-local",
                breakpointId: "base",
                property: "@keyframes slideIn",
                value: makeKf(0),
              },
            ]),
          },
        ],
      },
      target: { data: target2, parentFolderId: ROOT_FOLDER_ID },
      projectId: "targetProject",
      createId: createNanoId,
    });
    expect(
      target2.styles.get("target-root-local:base:@keyframes slideIn:")?.value
    ).toEqual(makeKf(0));
    expect(
      target2.styles.get("target-root-local:mobile:@keyframes slideIn:")?.value
    ).toEqual(makeKf(0.3));
  });

  test("preserves winning :root cascade order across multi-local copy and does not mutate :root on same-project duplicatePage or duplicatePageTemplate", () => {
    const makeKf = (from: number) => ({
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: from,
            },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 1,
            },
          },
        },
      ],
    });
    const baseBreakpoints = toMap([{ id: "base", label: "Base" }]);
    const makeMultiRootLocalData = (): WebstudioData =>
      getWebstudioDataStub({
        breakpoints: new Map(baseBreakpoints),
        instances: toMap([
          { type: "instance", id: "body", component: "Body", children: [] },
        ]),
        pages: {
          ...migratePages({
            homePageId: "home",
            rootFolderId: ROOT_FOLDER_ID,
            pages: [
              {
                id: "home",
                name: "Home",
                path: "",
                title: '"Home"',
                meta: {},
                rootInstanceId: "body",
              },
            ],
            folders: [createRootFolder(["home"])],
          }),
          pageTemplates: new Map([
            [
              "tpl-1",
              {
                id: "tpl-1",
                name: "Template 1",
                title: '"Template 1"',
                rootInstanceId: "body",
                meta: {},
              },
            ],
          ]),
        },
        styleSources: toMap([
          { type: "local", id: "root-local-1" },
          { type: "local", id: "root-local-2" },
          { type: "local", id: "body-local" },
        ]),
        styleSourceSelections: new Map([
          [
            ROOT_INSTANCE_ID,
            {
              instanceId: ROOT_INSTANCE_ID,
              values: ["root-local-1", "root-local-2"],
            },
          ],
          ["body", { instanceId: "body", values: ["body-local"] }],
        ]),
        // Note: root-local-2 (winning in cascade order) appears BEFORE root-local-1 in Map order!
        styles: new Map([
          [
            "root-local-2:base:@keyframes fadeIn:",
            {
              styleSourceId: "root-local-2",
              breakpointId: "base",
              property: "@keyframes fadeIn",
              value: makeKf(0.9),
            },
          ],
          [
            "root-local-1:base:@keyframes fadeIn:",
            {
              styleSourceId: "root-local-1",
              breakpointId: "base",
              property: "@keyframes fadeIn",
              value: makeKf(0.1),
            },
          ],
          [
            "body-local:base:animationName:",
            {
              styleSourceId: "body-local",
              breakpointId: "base",
              property: "animationName",
              value: { type: "unparsed", value: "fadeIn" },
            },
          ],
        ]),
      });

    // 1. Cross-project page copy collapses multi-local :root sources in cascade order (root-local-2 wins!)
    const sourceData = makeMultiRootLocalData();
    const targetData = getWebstudioDataStub({
      breakpoints: new Map(baseBreakpoints),
      instances: toMap([
        {
          type: "instance",
          id: "targetBody",
          component: "Body",
          children: [],
        },
      ]),
      pages: migratePages({
        homePageId: "targetHome",
        rootFolderId: ROOT_FOLDER_ID,
        pages: [
          {
            id: "targetHome",
            name: "Target",
            path: "",
            title: '"Target"',
            meta: {},
            rootInstanceId: "targetBody",
          },
        ],
        folders: [createRootFolder(["targetHome"])],
      }),
      styleSources: toMap([{ type: "local", id: "target-root-local" }]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["target-root-local"] },
        ],
      ]),
    });
    insertPageCopyMutable({
      source: { data: sourceData, pageId: "home" },
      target: { data: targetData, folderId: ROOT_FOLDER_ID },
      projectId: "targetProject",
    });
    expect(
      targetData.styles.get("target-root-local:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.9));

    // 2. Same-project duplicatePage does not touch :root styles or invert winning keyframes
    const dupSource = makeMultiRootLocalData();
    const duplicated = createPageDuplicatePayload({
      build: dupSource,
      projectId: "sameProject",
      pageId: "home",
      parentFolderId: ROOT_FOLDER_ID,
    });
    expect(duplicated).toBeDefined();
    const afterDupPage = applyBuilderPatchTransactions(dupSource, [
      { id: "dup-page", payload: duplicated!.payload },
    ]).state as WebstudioData;
    expect(
      afterDupPage.styles.get("root-local-2:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.9));
    expect(
      afterDupPage.styles.get("root-local-1:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.1));

    // 3. Same-project duplicatePageTemplate does not touch :root styles or invert winning keyframes
    const dupTemplateSource = makeMultiRootLocalData();
    const dupTemplateMutation = duplicatePageTemplate(
      dupTemplateSource,
      { projectId: "sameProject", templateId: "tpl-1" },
      { createId: createNanoId }
    );
    const afterDupTemplate = applyBuilderPatchTransactions(dupTemplateSource, [
      { id: "dup-tpl", payload: dupTemplateMutation.payload },
    ]).state as WebstudioData;
    expect(
      afterDupTemplate.styles.get("root-local-2:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.9));
    expect(
      afterDupTemplate.styles.get("root-local-1:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.1));

    // 4. Same-project duplicateFolder does not touch :root styles or invert winning keyframes
    const dupFolderSource = makeMultiRootLocalData();
    dupFolderSource.pages.folders.set("sub-folder", {
      id: "sub-folder",
      name: "Section",
      slug: "section",
      children: ["home"],
    });
    dupFolderSource.pages.folders.set(ROOT_FOLDER_ID, {
      id: ROOT_FOLDER_ID,
      name: "Root",
      slug: "",
      children: ["sub-folder"],
    });
    const dupFolderMutation = duplicateFolder(
      dupFolderSource,
      { projectId: "sameProject", folderId: "sub-folder" },
      { createId: createNanoId }
    );
    const afterDupFolder = applyBuilderPatchTransactions(dupFolderSource, [
      { id: "dup-folder", payload: dupFolderMutation.payload },
    ]).state as WebstudioData;
    expect(
      afterDupFolder.styles.get("root-local-2:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.9));
    expect(
      afterDupFolder.styles.get("root-local-1:base:@keyframes fadeIn:")?.value
    ).toEqual(makeKf(0.1));
  });
});
