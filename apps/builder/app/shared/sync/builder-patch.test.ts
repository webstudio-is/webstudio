import { describe, expect, test, vi } from "vitest";
import {
  ROOT_INSTANCE_ID,
  createEmptyStyleManagerSettings,
} from "@webstudio-is/sdk";
import {
  createRuntimeMutationAccumulator,
  createVariableGroup,
  updateVariableGroup,
  deleteVariableGroup,
} from "@webstudio-is/project-build/runtime";
import type { Instance, WebstudioData } from "@webstudio-is/sdk";
import { createDefaultPages } from "@webstudio-is/project-build";
import type {
  MarketplaceProduct,
  ProjectSettings,
} from "@webstudio-is/project-build";
import type { BuilderPatchChange } from "@webstudio-is/project-build/contracts";
import {
  commitGuardedPageCopy,
  createSyncChangesFromBuilderPatchPayload,
  createTransactionFromBuilderPatchPayload,
} from "./builder-patch";
import {
  guardedPageCopyRollbacks,
  pageCopyGuards,
  rejectGuardedPageCopy,
} from "./page-copy-guards";
import { reportTransactionCompletion } from "./project-queue";
import { registerContainers, serverSyncStore } from "./sync-stores";
import {
  $assets,
  $breakpoints,
  $dataSources,
  $instances,
  $marketplaceProduct,
  $pages,
  $styleManager,
  $projectSettings,
  $props,
  $resources,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "./data-stores";

registerContainers();

const createInstance = (
  id: Instance["id"],
  children: Instance["children"] = []
): Instance => ({
  type: "instance",
  id,
  component: "ws:element",
  tag: "div",
  children,
});

type TestData = WebstudioData & {
  marketplaceProduct?: MarketplaceProduct;
  styleManager: ReturnType<typeof createEmptyStyleManagerSettings>;
  projectSettings: ProjectSettings;
};

const createData = (): TestData => ({
  pages: createDefaultPages({ rootInstanceId: "body" }),
  instances: new Map([
    ["body", createInstance("body")],
    ["existing", createInstance("existing", [{ type: "id", value: "old" }])],
    ["removed", createInstance("removed")],
  ]),
  props: new Map(),
  dataSources: new Map(),
  resources: new Map(),
  breakpoints: new Map(),
  styleSourceSelections: new Map(),
  styleSources: new Map(),
  styles: new Map(),
  assets: new Map(),
  styleManager: createEmptyStyleManagerSettings(),
  projectSettings: { meta: {}, compiler: {} },
});

const setupStores = (data: TestData) => {
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  $pages.set(data.pages);
  $instances.set(data.instances);
  $props.set(data.props);
  $dataSources.set(data.dataSources);
  $resources.set(data.resources);
  $breakpoints.set(data.breakpoints);
  $styleSourceSelections.set(data.styleSourceSelections);
  $styleSources.set(data.styleSources);
  $styles.set(data.styles);
  $assets.set(data.assets);
  $marketplaceProduct.set(data.marketplaceProduct);
  $styleManager.set(data.styleManager);
  $projectSettings.set(data.projectSettings);
};

describe("builder patch sync adapter", () => {
  test("group edit undo and redo follow the group through a remote reorder and deletion", () => {
    const data = createData();
    const settings = {
      ...createEmptyStyleManagerSettings(),
      groups: ["a", "b", "c"].map((id) => ({
        id,
        name: id,
        styleSourceId: ROOT_INSTANCE_ID,
        properties: [],
      })),
    };
    data.styleManager = settings;
    setupStores(data);
    const local = updateVariableGroup(data, { groupId: "b", name: "Renamed" });
    createTransactionFromBuilderPatchPayload({ data, payload: local.payload });
    // These edits were made by a second editor from the same snapshot.
    const remote = [
      updateVariableGroup(data, { groupId: "b", index: 0 }),
      deleteVariableGroup(data, { groupId: "a" }),
    ];
    for (const mutation of remote) {
      const changes = createSyncChangesFromBuilderPatchPayload({
        data,
        payload: mutation.payload,
      });
      serverSyncStore.addTransaction("remote", changes, "remote");
    }
    // Remote edits normally share the history stack. Replay the local undo
    // transaction independently, as two editors do on the collaboration relay.
    const localChanges = createSyncChangesFromBuilderPatchPayload({
      data,
      payload: local.payload,
    });
    serverSyncStore.addTransaction(
      "remote-undo",
      localChanges.map((change) => ({
        ...change,
        patches: change.revisePatches,
        revisePatches: change.patches,
      })),
      "remote"
    );
    const groups = () =>
      $styleManager.get().groups.map(({ id, name }) => [id, name]);
    expect(groups()).toEqual([
      ["b", "b"],
      ["c", "c"],
    ]);
    serverSyncStore.undo();
    expect(groups()).toEqual([
      ["b", "Renamed"],
      ["c", "c"],
    ]);
    serverSyncStore.redo();
    expect(groups()).toEqual([
      ["b", "b"],
      ["c", "c"],
    ]);
    const current = { ...data, styleManager: $styleManager.get() };
    const created = createVariableGroup(
      current,
      {
        name: "New",
        variables: ["color", "--tone"],
        styleSourceId: ROOT_INSTANCE_ID,
      },
      { createId: () => "new" }
    );
    createTransactionFromBuilderPatchPayload({
      data: current,
      payload: created.payload,
    });
    expect(groups()?.at(-1)).toEqual(["new", "New"]);
    serverSyncStore.undo();
    expect(groups()).toEqual([
      ["b", "b"],
      ["c", "c"],
    ]);
  });

  test("undo and redo preserve the order of multiple group moves in one transaction", () => {
    const data = createData();
    data.styleManager = {
      ...createEmptyStyleManagerSettings(),
      groups: ["a", "b", "c"].map((id) => ({
        id,
        name: id,
        styleSourceId: ROOT_INSTANCE_ID,
        properties: [],
      })),
    };
    setupStores(data);
    const staged = createRuntimeMutationAccumulator(data);
    for (const groupId of ["b", "c"]) {
      staged.stage(updateVariableGroup(staged.state, { groupId, index: 0 }));
    }
    createTransactionFromBuilderPatchPayload({
      data,
      payload: staged.complete({}).payload,
    });
    const order = () => $styleManager.get().groups.map(({ id }) => id);
    expect(order()).toEqual(["c", "b", "a"]);
    serverSyncStore.undo();
    expect(order()).toEqual(["a", "b", "c"]);
    serverSyncStore.redo();
    expect(order()).toEqual(["c", "b", "a"]);
  });

  test("converts builder patches into sync changes with reverse patches", () => {
    const data = createData();
    const added = createInstance("added");
    const payload: BuilderPatchChange[] = [
      { namespace: "props", patches: [] },
      {
        namespace: "instances",
        patches: [
          { op: "add", path: ["added"], value: added },
          {
            op: "add",
            path: ["added", "children", 0],
            value: { type: "id", value: "child" },
          },
          {
            op: "replace",
            path: ["existing", "children", 0, "value"],
            value: "new",
          },
          { op: "remove", path: ["removed"] },
        ],
      },
    ];

    const changes = createSyncChangesFromBuilderPatchPayload({
      data,
      payload,
    });

    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change.namespace).toEqual("instances");
    expect(change.patches).toEqual([
      {
        op: "add",
        path: ["added"],
        value: createInstance("added"),
      },
      {
        op: "add",
        path: ["added", "children", 0],
        value: { type: "id", value: "child" },
      },
      {
        op: "replace",
        path: ["existing", "children", 0, "value"],
        value: "new",
      },
      { op: "remove", path: ["removed"] },
    ]);
    expect(change.revisePatches).toEqual(
      expect.arrayContaining([
        { op: "remove", path: ["added"] },
        {
          op: "replace",
          path: ["existing", "children", 0, "value"],
          value: "old",
        },
        { op: "add", path: ["removed"], value: createInstance("removed") },
      ])
    );

    added.children.push({ type: "id", value: "mutated-after-conversion" });
    expect(change.patches[0]).toEqual({
      op: "add",
      path: ["added"],
      value: createInstance("added"),
    });
  });

  test("compacts reverse patches for undo", () => {
    const data = createData();
    const added = createInstance("added");
    const payload: BuilderPatchChange[] = [
      {
        namespace: "instances",
        patches: [
          { op: "add", path: ["added"], value: added },
          {
            op: "add",
            path: ["added", "children", 0],
            value: { type: "id", value: "child" },
          },
        ],
      },
    ];

    const changes = createSyncChangesFromBuilderPatchPayload({
      data,
      payload,
    });

    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change.revisePatches).toEqual([
      {
        op: "remove",
        path: ["added"],
      },
    ]);
    expect(change.patches).toEqual([
      {
        op: "add",
        path: ["added"],
        value: createInstance("added"),
      },
      {
        op: "add",
        path: ["added", "children", 0],
        value: { type: "id", value: "child" },
      },
    ]);
  });

  test("preserves runtime add patches for undefined object fields", () => {
    const data = createData();
    const page = data.pages.pages.get(data.pages.homePageId);
    if (page === undefined) {
      throw Error("Expected fixture page");
    }
    page.marketplace = {
      include: true,
      category: undefined,
      thumbnailAssetId: undefined,
    };

    const changes = createSyncChangesFromBuilderPatchPayload({
      data,
      payload: [
        {
          namespace: "pages",
          patches: [
            {
              op: "add",
              path: ["pages", data.pages.homePageId, "marketplace", "category"],
              value: "Runtime Examples",
            },
          ],
        },
      ],
    });

    expect(changes).toEqual([
      {
        namespace: "pages",
        patches: [
          {
            op: "add",
            path: ["pages", data.pages.homePageId, "marketplace", "category"],
            value: "Runtime Examples",
          },
        ],
        revisePatches: [
          {
            op: "replace",
            path: ["pages", data.pages.homePageId, "marketplace", "category"],
            value: undefined,
          },
        ],
      },
    ]);
  });

  test("commits builder patch payloads through sync undo and redo", () => {
    const data = createData();
    setupStores(data);

    createTransactionFromBuilderPatchPayload({
      data,
      payload: [
        {
          namespace: "instances",
          patches: [
            {
              op: "replace",
              path: ["existing", "children", 0, "value"],
              value: "new",
            },
          ],
        },
      ],
    });

    expect($instances.get().get("existing")?.children).toEqual([
      { type: "id", value: "new" },
    ]);

    serverSyncStore.undo();
    expect($instances.get().get("existing")?.children).toEqual([
      { type: "id", value: "old" },
    ]);

    serverSyncStore.redo();
    expect($instances.get().get("existing")?.children).toEqual([
      { type: "id", value: "new" },
    ]);
  });

  test("commits project settings through sync undo and redo", () => {
    const data = createData();
    data.projectSettings.meta.siteName = "Before";
    setupStores(data);

    createTransactionFromBuilderPatchPayload({
      data,
      payload: [
        {
          namespace: "projectSettings",
          patches: [
            {
              op: "replace",
              path: ["meta", "siteName"],
              value: "After",
            },
          ],
        },
      ],
    });

    expect($projectSettings.get()?.meta.siteName).toBe("After");

    serverSyncStore.undo();
    expect($projectSettings.get()?.meta.siteName).toBe("Before");

    serverSyncStore.redo();
    expect($projectSettings.get()?.meta.siteName).toBe("After");
  });

  test("creates marketplace metadata through sync undo and redo", () => {
    const data = createData();
    const marketplaceProduct = {
      category: "pageTemplates" as const,
      name: "Acme Template",
      thumbnailAssetId: "asset-id",
      author: "Acme Studio",
      email: "hello@example.com",
      website: "https://example.com",
      issues: "",
      description: "Reusable template project for Acme landing pages.",
    };
    setupStores(data);

    createTransactionFromBuilderPatchPayload({
      data,
      payload: [
        {
          namespace: "marketplaceProduct",
          patches: [{ op: "replace", path: [], value: marketplaceProduct }],
        },
      ],
    });

    expect($marketplaceProduct.get()).toEqual(marketplaceProduct);
    serverSyncStore.undo();
    expect($marketplaceProduct.get()).toBeUndefined();
    serverSyncStore.redo();
    expect($marketplaceProduct.get()).toEqual(marketplaceProduct);
  });

  test("commits style source selection removals through sync undo and redo", () => {
    const data = createData();
    data.styleSourceSelections.set("card", {
      instanceId: "card",
      values: ["local"],
    });
    setupStores(data);

    createTransactionFromBuilderPatchPayload({
      data,
      payload: [
        {
          namespace: "styleSourceSelections",
          patches: [{ op: "remove", path: ["card"] }],
        },
      ],
    });

    expect($styleSourceSelections.get()).toEqual(new Map());

    serverSyncStore.undo();
    expect($styleSourceSelections.get()).toEqual(
      new Map([["card", { instanceId: "card", values: ["local"] }]])
    );

    serverSyncStore.redo();
    expect($styleSourceSelections.get()).toEqual(new Map());
  });
});

test("reverting a rejected optimistic copy removes the page and its undo entry", async () => {
  const data = createData();
  setupStores(data);
  const source = data.pages.pages.get(data.pages.homePageId)!;
  const saving = commitGuardedPageCopy({
    data,
    transactionId: "copy-test",
    guard: {
      buildId: "build",
      baseVersion: 1,
      assetCatalogRevision: "0".repeat(64),
    },
    payload: [
      {
        namespace: "pages",
        patches: [
          {
            op: "add",
            path: ["pages", "copied-page"],
            value: { ...source, id: "copied-page", path: "/copy" },
          },
        ],
      },
    ],
  });
  expect($pages.get()?.pages.has("copied-page")).toBe(true);
  expect(rejectGuardedPageCopy("copy-test")).toBe(true);
  reportTransactionCompletion("copy-test", false);
  await expect(saving).resolves.toBe(false);
  expect($pages.get()?.pages.has("copied-page")).toBe(false);
  expect(serverSyncStore.transactionManager.currentStack).toHaveLength(0);
});

test("commitGuardedPageCopy cleans up guard and rollback maps on timeout", async () => {
  vi.useFakeTimers();
  try {
    const data = createData();
    setupStores(data);
    const source = data.pages.pages.get(data.pages.homePageId)!;
    const saving = commitGuardedPageCopy({
      data,
      transactionId: "copy-timeout",
      guard: {
        buildId: "build",
        baseVersion: 1,
        assetCatalogRevision: "0".repeat(64),
      },
      payload: [
        {
          namespace: "pages",
          patches: [
            {
              op: "add",
              path: ["pages", "copied-timeout"],
              value: { ...source, id: "copied-timeout", path: "/timeout" },
            },
          ],
        },
      ],
    });
    expect(pageCopyGuards.has("copy-timeout")).toBe(true);
    expect(guardedPageCopyRollbacks.has("copy-timeout")).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(saving).resolves.toBeUndefined();
    expect(pageCopyGuards.has("copy-timeout")).toBe(false);
    expect(guardedPageCopyRollbacks.has("copy-timeout")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
