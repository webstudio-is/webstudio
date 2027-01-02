import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { toast, treeMoveShortcuts } from "@webstudio-is/design-system";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  blockComponent,
  blockTemplateComponent,
  coreMetas,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type DataSource,
  type Instance,
  type PageTemplate,
  type Prop,
  type Resource,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import type { Project } from "@webstudio-is/project";
import {
  $allSelectedInstanceSelectors,
  $editingItemSelector,
  $editingPageId,
  $editingTemplateId,
  $folderIdToDelete,
  $builderMode,
  $isStyleManagerOpen,
  $pageIdToDelete,
  $registeredComponentMetas,
  $selectedPageId,
  $selectedInstanceSelector,
  $templateIdToDelete,
  selectInstance,
  selectInstances,
  selectPage,
} from "~/shared/nano-states";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import {
  $assets,
  $breakpoints,
  $dataSources,
  $instances,
  $pages,
  $project,
  $props,
  $resources,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import {
  getDeletablePageActionTarget,
  getPageActionTarget,
} from "~/shared/page-action-target";
import { expectSlotsShareFragment } from "~/shared/slot-test-utils";
import { $commandMetas } from "~/shared/commands-emitter";
import {
  __testing__,
  emitCommand,
  getInstanceMoveCommandName,
  instanceMoveCommandMetas,
  subscribeCommands,
} from "./commands";
import { $activeInspectorPanel } from "./nano-states";

const {
  canRunDesignModeCommand,
  canRunDesignOrContentModeCommand,
  guardDesignModeCommand,
  guardDesignOrContentModeCommand,
} = __testing__;

registerContainers();

afterEach(() => {
  vi.unstubAllGlobals();
});

const resetPageActionStores = () => {
  $editingPageId.set(undefined);
  $editingTemplateId.set(undefined);
  $folderIdToDelete.set(undefined);
  $pageIdToDelete.set(undefined);
  $selectedPageId.set(undefined);
  $templateIdToDelete.set(undefined);
  $instances.set(new Map());
  $pages.set(undefined);
};

const resetDataStores = () => {
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  $assets.set(new Map());
  $breakpoints.set(new Map());
  $dataSources.set(new Map());
  $instances.set(new Map());
  $pages.set(undefined);
  $project.set(undefined);
  $props.set(new Map());
  $resources.set(new Map());
  $styles.set(new Map());
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $builderMode.set("design");
};

const setupMoveInstanceProject = () => {
  resetDataStores();
  const instances = new Map<Instance["id"], Instance>([
    [
      "body",
      {
        type: "instance",
        id: "body",
        component: "Body",
        children: [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
          { type: "id", value: "paragraph" },
        ],
      },
    ],
    [
      "box",
      {
        type: "instance",
        id: "box",
        component: "Box",
        children: [{ type: "id", value: "nested" }],
      },
    ],
    [
      "nested",
      {
        type: "instance",
        id: "nested",
        component: "Box",
        children: [],
      },
    ],
    [
      "heading",
      {
        type: "instance",
        id: "heading",
        component: "Heading",
        children: [],
      },
    ],
    [
      "paragraph",
      {
        type: "instance",
        id: "paragraph",
        component: "Paragraph",
        children: [],
      },
    ],
  ]);
  const pages = createDefaultPages({
    homePageId: "page-id",
    rootInstanceId: "body",
  });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $project.set({ id: "project-id" } as Project);
  $instances.set(instances);
};

describe("canRunDesignModeCommand", () => {
  test("keeps design commands design-only", () => {
    expect(canRunDesignModeCommand({ isDesignMode: true })).toBe(true);
    expect(canRunDesignModeCommand({ isDesignMode: false })).toBe(false);
  });
});

describe("canRunDesignOrContentModeCommand", () => {
  test("allows commands in design and content modes only", () => {
    expect(
      canRunDesignOrContentModeCommand({
        isContentMode: false,
        isDesignMode: true,
      })
    ).toBe(true);
    expect(
      canRunDesignOrContentModeCommand({
        isContentMode: true,
        isDesignMode: false,
      })
    ).toBe(true);
    expect(
      canRunDesignOrContentModeCommand({
        isContentMode: false,
        isDesignMode: false,
      })
    ).toBe(false);
  });
});

describe("guardDesignModeCommand", () => {
  test("allows design mode commands without showing a message", () => {
    const messages: string[] = [];

    expect(
      guardDesignModeCommand({
        isDesignMode: true,
        message: "Blocked",
        toastInfo: (message) => messages.push(message),
      })
    ).toBe(true);
    expect(messages).toEqual([]);
  });

  test("blocks non-design mode commands and reports a message", () => {
    const messages: string[] = [];

    expect(
      guardDesignModeCommand({
        isDesignMode: false,
        message: "Blocked",
        toastInfo: (message) => messages.push(message),
      })
    ).toBe(false);
    expect(messages).toEqual(["Blocked"]);
  });
});

describe("guardDesignOrContentModeCommand", () => {
  test("allows content mode commands without showing a message", () => {
    const messages: string[] = [];

    expect(
      guardDesignOrContentModeCommand({
        isContentMode: true,
        isDesignMode: false,
        message: "Blocked",
        toastInfo: (message) => messages.push(message),
      })
    ).toBe(true);
    expect(messages).toEqual([]);
  });

  test("blocks commands outside design and content modes", () => {
    const messages: string[] = [];

    expect(
      guardDesignOrContentModeCommand({
        isContentMode: false,
        isDesignMode: false,
        message: "Blocked",
        toastInfo: (message) => messages.push(message),
      })
    ).toBe(false);
    expect(messages).toEqual(["Blocked"]);
  });
});

describe("single-instance-only commands", () => {
  const setupMultiSelectionProject = () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
        },
      ],
      [
        "box1",
        {
          type: "instance",
          id: "box1",
          component: "Box",
          children: [],
        },
      ],
      [
        "box2",
        {
          type: "instance",
          id: "box2",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["box1", "body"],
      ["box2", "body"],
    ]);
  };

  test("does not open settings or style source input for multi-selection", () => {
    setupMultiSelectionProject();
    $activeInspectorPanel.set("style");

    emitCommand("openSettingsPanel");
    emitCommand("focusStyleSources");

    expect($activeInspectorPanel.get()).toBe("style");
  });

  test("does not toggle visibility or edit label for multi-selection", () => {
    setupMultiSelectionProject();

    emitCommand("toggleShow");
    emitCommand("editInstanceLabel");

    expect($props.get()).toEqual(new Map());
    expect($editingItemSelector.get()).toBeUndefined();
  });
});

describe("cut", () => {
  test("cuts multiple selected sibling instances through command", async () => {
    resetDataStores();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText },
    });
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
        },
      ],
      [
        "box1",
        {
          type: "instance",
          id: "box1",
          component: "Box",
          children: [],
        },
      ],
      [
        "box2",
        {
          type: "instance",
          id: "box2",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["box1", "body"],
      ["box2", "body"],
    ]);

    emitCommand("cut");
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());

    expect(JSON.parse(writeText.mock.calls[0]?.[0] ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        sourceOrigin: window.location.origin,
        rootInstanceIds: ["box1", "box2"],
      },
    });
    expect($instances.get().get("body")?.children).toEqual([]);
    expect($instances.get().has("box1")).toBe(false);
    expect($instances.get().has("box2")).toBe(false);
  });
});

describe("duplicateInstance", () => {
  test("does nothing when no page item or instance is selected", () => {
    resetDataStores();
    $project.set({ id: "project-id" } as Project);
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [{ type: "id", value: "box" }],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]);
    $instances.set(instances);
    selectInstance(undefined);

    emitCommand("duplicateInstance");

    expect($instances.get()).toEqual(instances);
    expect($selectedInstanceSelector.get()).toBeUndefined();
  });

  test("duplicates shared slot child in shared slot content", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [{ type: "id", value: "div" }],
        },
      ],
      [
        "div",
        {
          type: "instance",
          id: "div",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["div", "fragment", "slot1", "body"]);

    emitCommand("duplicateInstance");

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "div" },
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("duplicates nested shared slot child in shared slot content", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [{ type: "id", value: "div" }],
        },
      ],
      [
        "div",
        {
          type: "instance",
          id: "div",
          component: "Box",
          children: [{ type: "id", value: "box" }],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["box", "div", "fragment", "slot1", "body"]);

    emitCommand("duplicateInstance");

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "div" },
    ]);
    expect($instances.get().get("div")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("duplicates shared slot child and preserves shared siblings", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["box", "fragment", "slot1", "body"]);

    emitCommand("duplicateInstance");

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "heading" },
    ]);
  });

  test("duplicates legacy shared slot child in shared slot content", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["box", "slot1", "body"]);

    emitCommand("duplicateInstance");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    const duplicateId = $instances.get().get(fragmentId ?? "")
      ?.children[1]?.value;
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "heading" },
    ]);
    expect(duplicateId).toEqual(expect.any(String));
    expect(duplicateId).not.toBe("box");
    expect($selectedInstanceSelector.get()).toEqual([
      duplicateId,
      fragmentId,
      "slot1",
      "body",
    ]);
  });

  test("duplicates multiple selected sibling instances", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
        },
      ],
      [
        "box1",
        {
          type: "instance",
          id: "box1",
          component: "Box",
          children: [],
        },
      ],
      [
        "box2",
        {
          type: "instance",
          id: "box2",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["box1", "body"],
      ["box2", "body"],
    ]);

    emitCommand("duplicateInstance");

    const bodyChildren = $instances.get().get("body")?.children;
    const duplicateIds = [bodyChildren?.[1]?.value, bodyChildren?.[3]?.value];
    expect(bodyChildren).toEqual([
      { type: "id", value: "box1" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
    ]);
    expect(duplicateIds[0]).not.toBe("box1");
    expect(duplicateIds[1]).not.toBe("box2");
    expect($allSelectedInstanceSelectors.get()).toEqual([
      [duplicateIds[0], "body"],
      [duplicateIds[1], "body"],
    ]);
  });

  test("duplicates multiple selected siblings with related props, styles, and data", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "card-a" },
            { type: "id", value: "card-b" },
          ],
        },
      ],
      [
        "card-a",
        {
          type: "instance",
          id: "card-a",
          component: "Box",
          children: [{ type: "id", value: "card-a-text" }],
        },
      ],
      [
        "card-a-text",
        {
          type: "instance",
          id: "card-a-text",
          component: "Text",
          children: [{ type: "text", value: "Card A" }],
        },
      ],
      [
        "card-b",
        {
          type: "instance",
          id: "card-b",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const prop = {
      id: "card-a-prop",
      instanceId: "card-a",
      name: "data-state",
      type: "string",
      value: "featured",
    } satisfies Prop;
    const styleSource = {
      type: "local",
      id: "card-a-style-source",
    } satisfies StyleSource;
    const styleSourceSelection = {
      instanceId: "card-a",
      values: ["card-a-style-source"],
    } satisfies StyleSourceSelection;
    const styleDecl = {
      breakpointId: "base",
      styleSourceId: "card-a-style-source",
      property: "color",
      value: { type: "keyword", value: "red" },
    } satisfies StyleDecl;
    const resource = {
      id: "card-resource",
      name: "cardResource",
      url: "https://example.com/cards.json",
      method: "get",
      headers: [],
      searchParams: [],
    } satisfies Resource;
    const dataSource = {
      id: "card-data-source",
      scopeInstanceId: "card-a",
      name: "cardData",
      type: "resource",
      resourceId: resource.id,
    } satisfies DataSource;
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    $props.set(new Map([[prop.id, prop]]));
    $styleSources.set(new Map([[styleSource.id, styleSource]]));
    $styleSourceSelections.set(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    $styles.set(new Map([["card-a-style-source:base:color:", styleDecl]]));
    $resources.set(new Map([[resource.id, resource]]));
    $dataSources.set(new Map([[dataSource.id, dataSource]]));
    selectInstances([
      ["card-a", "body"],
      ["card-b", "body"],
    ]);
    serverSyncStore.popAll();

    emitCommand("duplicateInstance");

    const bodyChildren = $instances.get().get("body")?.children;
    const duplicateIds = [bodyChildren?.[1]?.value, bodyChildren?.[3]?.value];
    expect(bodyChildren).toEqual([
      { type: "id", value: "card-a" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "card-b" },
      { type: "id", value: expect.any(String) },
    ]);
    expect(duplicateIds[0]).not.toBe("card-a");
    expect(duplicateIds[1]).not.toBe("card-b");
    expect(
      Array.from($props.get().values()).filter(
        (prop) => prop.name === "data-state"
      )
    ).toHaveLength(2);
    expect(
      Array.from($styleSourceSelections.get().values()).filter(
        (selection) => selection.values.length > 0
      )
    ).toHaveLength(2);
    expect(
      Array.from($dataSources.get().values()).filter(
        (dataSource) => dataSource.name === "cardData"
      )
    ).toHaveLength(2);
    expect(
      Array.from($resources.get().values()).filter(
        (resource) => resource.name === "cardResource"
      )
    ).toHaveLength(2);
    expect($allSelectedInstanceSelectors.get()).toEqual([
      [duplicateIds[0], "body"],
      [duplicateIds[1], "body"],
    ]);

    const namespaces = serverSyncStore
      .popAll()
      .flatMap((item) => item.changes)
      .map((change) => change.namespace);
    expect(new Set(namespaces)).toEqual(
      new Set([
        "instances",
        "props",
        "styleSourceSelections",
        "styleSources",
        "styles",
        "dataSources",
        "resources",
      ])
    );

    serverSyncStore.undo();
    serverSyncStore.undo();
    expect($instances.get()).toEqual(instances);
    expect($props.get()).toEqual(new Map([[prop.id, prop]]));
    expect($styleSources.get()).toEqual(
      new Map([[styleSource.id, styleSource]])
    );
    expect($styleSourceSelections.get()).toEqual(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    expect($dataSources.get()).toEqual(new Map([[dataSource.id, dataSource]]));
    expect($resources.get()).toEqual(new Map([[resource.id, resource]]));

    serverSyncStore.redo();
    serverSyncStore.redo();
    expect($instances.get().get("body")?.children).toEqual(bodyChildren);
    expect(
      Array.from($dataSources.get().values()).filter(
        (dataSource) => dataSource.name === "cardData"
      )
    ).toHaveLength(2);
    expect(
      Array.from($resources.get().values()).filter(
        (resource) => resource.name === "cardResource"
      )
    ).toHaveLength(2);
  });

  test("duplicates multiple selected sibling instances through keyboard shortcut", () => {
    resetDataStores();
    const unsubscribe = subscribeCommands();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
        },
      ],
      [
        "box1",
        {
          type: "instance",
          id: "box1",
          component: "Box",
          children: [],
        },
      ],
      [
        "box2",
        {
          type: "instance",
          id: "box2",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["box1", "body"],
      ["box2", "body"],
    ]);

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "d",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      })
    );

    const bodyChildren = $instances.get().get("body")?.children;
    const duplicateIds = [bodyChildren?.[1]?.value, bodyChildren?.[3]?.value];
    expect(bodyChildren).toEqual([
      { type: "id", value: "box1" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
    ]);
    expect(duplicateIds[0]).not.toBe("box1");
    expect(duplicateIds[1]).not.toBe("box2");
    unsubscribe();
  });

  test("duplicates only detachable roots when multi-selection includes non-detachable roots", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "template" },
            { type: "id", value: "box" },
          ],
        },
      ],
      [
        "template",
        {
          type: "instance",
          id: "template",
          component: blockTemplateComponent,
          children: [],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["template", "body"],
      ["box", "body"],
    ]);

    emitCommand("duplicateInstance");

    const bodyChildren = $instances.get().get("body")?.children;
    const duplicateId = bodyChildren?.[2]?.value;
    expect(bodyChildren).toEqual([
      { type: "id", value: "template" },
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
    ]);
    expect(duplicateId).not.toBe("template");
    expect(duplicateId).not.toBe("box");
    expect($instances.get().get("template")).toEqual(instances.get("template"));
    expect($selectedInstanceSelector.get()).toEqual([duplicateId, "body"]);
  });

  test("does not duplicate when no multi-selected root is detachable", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "template1" },
            { type: "id", value: "template2" },
          ],
        },
      ],
      [
        "template1",
        {
          type: "instance",
          id: "template1",
          component: blockTemplateComponent,
          children: [],
        },
      ],
      [
        "template2",
        {
          type: "instance",
          id: "template2",
          component: blockTemplateComponent,
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstances([
      ["template1", "body"],
      ["template2", "body"],
    ]);

    emitCommand("duplicateInstance");

    expect($instances.get()).toEqual(instances);
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["template1", "body"],
      ["template2", "body"],
    ]);
  });
});

describe("deleteInstanceBuilder", () => {
  test("does nothing when no page item or instance is selected", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [{ type: "id", value: "box" }],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]);
    $instances.set(instances);
    selectInstance(undefined);

    emitCommand("deleteInstanceBuilder");

    expect($instances.get()).toEqual(instances);
    expect($selectedInstanceSelector.get()).toBeUndefined();
  });

  test("deletes multiple selected sibling instances", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
        },
      ],
      [
        "box1",
        {
          type: "instance",
          id: "box1",
          component: "Box",
          children: [],
        },
      ],
      [
        "box2",
        {
          type: "instance",
          id: "box2",
          component: "Box",
          children: [],
        },
      ],
    ]);
    $pages.set(
      createDefaultPages({
        homePageId: "page-id",
        rootInstanceId: "body",
      })
    );
    $instances.set(instances);
    selectInstances([
      ["box1", "body"],
      ["box2", "body"],
    ]);

    emitCommand("deleteInstanceBuilder");

    expect($instances.get().get("body")?.children).toEqual([]);
    expect($instances.get().has("box1")).toBe(false);
    expect($instances.get().has("box2")).toBe(false);
    expect($allSelectedInstanceSelectors.get()).toEqual([]);
  });

  test("deletes multiple selected siblings with related props, styles, and data", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "card-a" },
            { type: "id", value: "card-b" },
          ],
        },
      ],
      [
        "card-a",
        {
          type: "instance",
          id: "card-a",
          component: "Box",
          children: [{ type: "id", value: "card-a-text" }],
        },
      ],
      [
        "card-a-text",
        {
          type: "instance",
          id: "card-a-text",
          component: "Text",
          children: [{ type: "text", value: "Card A" }],
        },
      ],
      [
        "card-b",
        {
          type: "instance",
          id: "card-b",
          component: "Box",
          children: [],
        },
      ],
    ]);
    const prop = {
      id: "card-a-prop",
      instanceId: "card-a",
      name: "data-state",
      type: "string",
      value: "featured",
    } satisfies Prop;
    const styleSource = {
      type: "local",
      id: "card-a-style-source",
    } satisfies StyleSource;
    const styleSourceSelection = {
      instanceId: "card-a",
      values: ["card-a-style-source"],
    } satisfies StyleSourceSelection;
    const styleDecl = {
      breakpointId: "base",
      styleSourceId: "card-a-style-source",
      property: "color",
      value: { type: "keyword", value: "red" },
    } satisfies StyleDecl;
    const resource = {
      id: "card-resource",
      name: "cardResource",
      url: "https://example.com/cards.json",
      method: "get",
      headers: [],
      searchParams: [],
    } satisfies Resource;
    const dataSource = {
      id: "card-data-source",
      scopeInstanceId: "card-a",
      name: "cardData",
      type: "resource",
      resourceId: resource.id,
    } satisfies DataSource;
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    $props.set(new Map([[prop.id, prop]]));
    $styleSources.set(new Map([[styleSource.id, styleSource]]));
    $styleSourceSelections.set(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    $styles.set(new Map([["card-a-style-source:base:color:", styleDecl]]));
    $resources.set(new Map([[resource.id, resource]]));
    $dataSources.set(new Map([[dataSource.id, dataSource]]));
    selectInstances([
      ["card-a", "body"],
      ["card-b", "body"],
    ]);
    serverSyncStore.popAll();

    emitCommand("deleteInstanceBuilder");

    expect($instances.get().get("body")?.children).toEqual([]);
    expect($instances.get().has("card-a")).toBe(false);
    expect($instances.get().has("card-a-text")).toBe(false);
    expect($instances.get().has("card-b")).toBe(false);
    expect($props.get()).toEqual(new Map());
    expect($styleSources.get()).toEqual(new Map());
    expect($styleSourceSelections.get()).toEqual(new Map());
    expect($styles.get()).toEqual(new Map());
    expect($dataSources.get()).toEqual(new Map());
    expect($resources.get()).toEqual(new Map());
    expect($allSelectedInstanceSelectors.get()).toEqual([]);

    const namespaces = serverSyncStore
      .popAll()
      .flatMap((item) => item.changes)
      .map((change) => change.namespace);
    expect(new Set(namespaces)).toEqual(
      new Set([
        "instances",
        "props",
        "styleSourceSelections",
        "styleSources",
        "styles",
        "dataSources",
        "resources",
      ])
    );

    serverSyncStore.undo();
    serverSyncStore.undo();
    expect($instances.get()).toEqual(instances);
    expect($props.get()).toEqual(new Map([[prop.id, prop]]));
    expect($styleSources.get()).toEqual(
      new Map([[styleSource.id, styleSource]])
    );
    expect($styleSourceSelections.get()).toEqual(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    expect($styles.get()).toEqual(
      new Map([["card-a-style-source:base:color:", styleDecl]])
    );
    expect($dataSources.get()).toEqual(new Map([[dataSource.id, dataSource]]));
    expect($resources.get()).toEqual(new Map([[resource.id, resource]]));

    serverSyncStore.redo();
    expect($instances.get().get("body")?.children).toEqual([]);
    expect($props.get()).toEqual(new Map());
    expect($styleSources.get()).toEqual(new Map());
    expect($styleSourceSelections.get()).toEqual(new Map());
    expect($styles.get()).toEqual(new Map());
    expect($dataSources.get()).toEqual(new Map());
    expect($resources.get()).toEqual(new Map());
  });

  test("deletes only detachable roots when multi-selection includes non-detachable roots", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "template" },
            { type: "id", value: "box" },
          ],
        },
      ],
      [
        "template",
        {
          type: "instance",
          id: "template",
          component: blockTemplateComponent,
          children: [],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]);
    $pages.set(
      createDefaultPages({
        homePageId: "page-id",
        rootInstanceId: "body",
      })
    );
    $instances.set(instances);
    selectInstances([
      ["template", "body"],
      ["box", "body"],
    ]);

    emitCommand("deleteInstanceBuilder");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "template" },
    ]);
    expect($instances.get().has("template")).toBe(true);
    expect($instances.get().has("box")).toBe(false);
    expect($allSelectedInstanceSelectors.get()).toEqual([]);
  });

  test("does not delete when no multi-selected root is detachable", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "template1" },
            { type: "id", value: "template2" },
          ],
        },
      ],
      [
        "template1",
        {
          type: "instance",
          id: "template1",
          component: blockTemplateComponent,
          children: [],
        },
      ],
      [
        "template2",
        {
          type: "instance",
          id: "template2",
          component: blockTemplateComponent,
          children: [],
        },
      ],
    ]);
    $instances.set(instances);
    selectInstances([
      ["template1", "body"],
      ["template2", "body"],
    ]);

    emitCommand("deleteInstanceBuilder");

    expect($instances.get()).toEqual(instances);
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["template1", "body"],
      ["template2", "body"],
    ]);
  });
});

describe("move instance commands", () => {
  test("extends instance selection with shift arrows when navigator is not focused", () => {
    setupMoveInstanceProject();
    const unsubscribe = subscribeCommands();
    selectInstance(["box", "body"]);

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["box", "body"],
      ["heading", "body"],
    ]);

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["box", "body"],
      ["heading", "body"],
      ["paragraph", "body"],
    ]);

    unsubscribe();
  });

  test("selects all siblings with command-a when navigator is not focused", () => {
    setupMoveInstanceProject();
    const unsubscribe = subscribeCommands();
    selectInstance(["heading", "body"]);

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "a",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      })
    );

    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["box", "body"],
      ["heading", "body"],
      ["paragraph", "body"],
    ]);
    unsubscribe();
  });

  test("moves the selected instance above the previous sibling", () => {
    setupMoveInstanceProject();
    selectInstance(["heading", "body"]);

    emitCommand("moveInstanceUp");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "heading" },
      { type: "id", value: "box" },
      { type: "id", value: "paragraph" },
    ]);
  });

  test("moves direct Content Block children in content mode", () => {
    setupMoveInstanceProject();
    $instances.set(
      new Map($instances.get()).set("body", {
        ...$instances.get().get("body")!,
        component: blockComponent,
      })
    );
    $builderMode.set("content");
    selectInstance(["heading", "body"]);

    emitCommand("moveInstanceUp");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "heading" },
      { type: "id", value: "box" },
      { type: "id", value: "paragraph" },
    ]);
  });

  test("does not move Content Block children outside it in content mode", () => {
    setupMoveInstanceProject();
    $instances.set(
      new Map($instances.get()).set("body", {
        ...$instances.get().get("body")!,
        component: blockComponent,
      })
    );
    $builderMode.set("content");
    selectInstance(["box", "body"]);

    emitCommand("moveInstanceUp");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "heading" },
      { type: "id", value: "paragraph" },
    ]);
  });

  test("moves Content Block descendants into siblings in content mode", () => {
    setupMoveInstanceProject();
    $instances.set(
      new Map($instances.get()).set("body", {
        ...$instances.get().get("body")!,
        component: blockComponent,
      })
    );
    $builderMode.set("content");
    selectInstance(["heading", "body"]);

    emitCommand("moveInstanceIntoPreviousSibling");

    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "nested" },
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the first child above its parent", () => {
    setupMoveInstanceProject();
    selectInstance(["nested", "box", "body"]);

    emitCommand("moveInstanceUp");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "nested" },
      { type: "id", value: "box" },
      { type: "id", value: "heading" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([]);
  });

  test("moves the selected instance below the next sibling", () => {
    setupMoveInstanceProject();
    selectInstance(["heading", "body"]);

    emitCommand("moveInstanceDown");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "paragraph" },
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the last child below its parent", () => {
    setupMoveInstanceProject();
    selectInstance(["nested", "box", "body"]);

    emitCommand("moveInstanceDown");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "nested" },
      { type: "id", value: "heading" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([]);
  });

  test("moves the selected instance into the previous sibling", () => {
    setupMoveInstanceProject();
    selectInstance(["heading", "body"]);

    emitCommand("moveInstanceIntoPreviousSibling");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "nested" },
      { type: "id", value: "heading" },
    ]);
  });

  test("moves a middle child out after its parent", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "paragraph" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [
            { type: "id", value: "nested" },
            { type: "id", value: "middle" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "nested",
        {
          type: "instance",
          id: "nested",
          component: "Box",
          children: [],
        },
      ],
      [
        "middle",
        {
          type: "instance",
          id: "middle",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
      [
        "paragraph",
        {
          type: "instance",
          id: "paragraph",
          component: "Paragraph",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["middle", "box", "body"]);

    emitCommand("moveInstanceOut");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "middle" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "nested" },
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the first child out above its parent", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "paragraph" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [
            { type: "id", value: "nested" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "nested",
        {
          type: "instance",
          id: "nested",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
      [
        "paragraph",
        {
          type: "instance",
          id: "paragraph",
          component: "Paragraph",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["nested", "box", "body"]);

    emitCommand("moveInstanceOut");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "nested" },
      { type: "id", value: "box" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the last child out below its parent", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "paragraph" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [
            { type: "id", value: "nested" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "nested",
        {
          type: "instance",
          id: "nested",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
      [
        "paragraph",
        {
          type: "instance",
          id: "paragraph",
          component: "Paragraph",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["heading", "box", "body"]);

    emitCommand("moveInstanceOut");

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "heading" },
      { type: "id", value: "paragraph" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "nested" },
    ]);
  });

  test("moves a shared slot child into the previous sibling in every slot occurrence", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["heading", "fragment", "slot1", "body"]);

    emitCommand("moveInstanceIntoPreviousSibling");

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
    expect($instances.get().get("box")?.children).toEqual([
      { type: "id", value: "heading" },
    ]);
  });

  test("moves a direct shared slot child out of all slot occurrences", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["heading", "fragment", "slot1", "body"]);

    emitCommand("moveInstanceOut");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    const bodyChildren = $instances.get().get("body")?.children;
    const movedHeadingId = bodyChildren?.[1]?.value;
    expect(bodyChildren).toEqual([
      { type: "id", value: "slot1" },
      { type: "id", value: "heading" },
      { type: "id", value: "slot2" },
    ]);
    expect(movedHeadingId).toBe("heading");
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
  });

  test("moves the first direct shared slot child out of all slot occurrences above the slot", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["box", "fragment", "slot1", "body"]);

    emitCommand("moveInstanceOut");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    const bodyChildren = $instances.get().get("body")?.children;
    const movedBoxId = bodyChildren?.[0]?.value;
    expect(bodyChildren).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "slot1" },
      { type: "id", value: "slot2" },
    ]);
    expect(movedBoxId).toBe("box");
    expect($instances.get().get(movedBoxId ?? "")?.component).toBe("Box");
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the first direct shared slot child above all slot occurrences", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["box", "fragment", "slot1", "body"]);

    emitCommand("moveInstanceUp");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    const bodyChildren = $instances.get().get("body")?.children;
    const movedBoxId = bodyChildren?.[0]?.value;
    expect(bodyChildren).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "slot1" },
      { type: "id", value: "slot2" },
    ]);
    expect(movedBoxId).toBe("box");
    expect($instances.get().get(movedBoxId ?? "")?.component).toBe("Box");
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "heading" },
    ]);
  });

  test("moves the last direct shared slot child below all slot occurrences", () => {
    resetDataStores();
    const instances = new Map<Instance["id"], Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "slot1" },
            { type: "id", value: "slot2" },
          ],
        },
      ],
      [
        "slot1",
        {
          type: "instance",
          id: "slot1",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "slot2",
        {
          type: "instance",
          id: "slot2",
          component: "Slot",
          children: [{ type: "id", value: "fragment" }],
        },
      ],
      [
        "fragment",
        {
          type: "instance",
          id: "fragment",
          component: "Fragment",
          children: [
            { type: "id", value: "box" },
            { type: "id", value: "heading" },
          ],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading",
        {
          type: "instance",
          id: "heading",
          component: "Heading",
          children: [],
        },
      ],
    ]);
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body",
    });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    $project.set({ id: "project-id" } as Project);
    $instances.set(instances);
    selectInstance(["heading", "fragment", "slot1", "body"]);

    emitCommand("moveInstanceDown");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    const bodyChildren = $instances.get().get("body")?.children;
    const movedHeadingId = bodyChildren?.[1]?.value;
    expect(bodyChildren).toEqual([
      { type: "id", value: "slot1" },
      { type: "id", value: "heading" },
      { type: "id", value: "slot2" },
    ]);
    expect(movedHeadingId).toBe("heading");
    expect($instances.get().get(movedHeadingId ?? "")?.component).toBe(
      "Heading"
    );
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
  });
});

describe("getPageActionTarget", () => {
  test("uses the open page settings target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body-id",
    });
    $pages.set(pages);
    $editingPageId.set("page-id");

    expect(getPageActionTarget()).toEqual({ type: "page", id: "page-id" });
  });

  test("uses the open folder settings target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body-id",
    });
    pages.folders.set("folder-id", {
      id: "folder-id",
      name: "Folder",
      slug: "folder",
      children: [],
    });
    $pages.set(pages);
    $editingPageId.set("folder-id");

    expect(getPageActionTarget()).toEqual({
      type: "folder",
      id: "folder-id",
    });
  });

  test("uses the open template settings target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body-id",
    });
    const template: PageTemplate = {
      id: "template-id",
      name: "Template",
      title: `"Template"`,
      rootInstanceId: "template-root",
      meta: {},
    };
    pages.pageTemplates = new Map([[template.id, template]]);
    $pages.set(pages);
    $editingTemplateId.set("template-id");

    expect(getPageActionTarget()).toEqual({
      type: "template",
      id: "template-id",
    });
  });

  test("uses open page settings over stale template settings", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body-id",
    });
    const template: PageTemplate = {
      id: "template-id",
      name: "Template",
      title: `"Template"`,
      rootInstanceId: "template-root",
      meta: {},
    };
    pages.pageTemplates = new Map([[template.id, template]]);
    $pages.set(pages);
    $editingTemplateId.set("template-id");
    $editingPageId.set("page-id");

    expect(getPageActionTarget()).toEqual({ type: "page", id: "page-id" });
  });

  test("uses the selected page root target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "page-id",
      rootInstanceId: "body-id",
    });
    const body: Instance = {
      type: "instance",
      id: "body-id",
      component: "Body",
      children: [],
    };
    $pages.set(pages);
    $instances.set(new Map([[body.id, body]]));
    selectPage("page-id");

    expect(getPageActionTarget()).toEqual({ type: "page", id: "page-id" });
  });
});

describe("getDeletablePageActionTarget", () => {
  test("returns selected non-home page root", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "home-page",
      rootInstanceId: "home-root",
    });
    pages.pages.set("page-id", {
      id: "page-id",
      name: "Page",
      path: "/page",
      title: `"Page"`,
      rootInstanceId: "body-id",
      meta: {},
    });
    const body: Instance = {
      type: "instance",
      id: "body-id",
      component: "Body",
      children: [],
    };
    $pages.set(pages);
    $instances.set(new Map([[body.id, body]]));
    selectPage("page-id");

    expect(getDeletablePageActionTarget()).toEqual({
      type: "page",
      id: "page-id",
    });
  });

  test("returns open folder settings target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "home-page",
      rootInstanceId: "home-root",
    });
    pages.folders.set("folder-id", {
      id: "folder-id",
      name: "Folder",
      slug: "folder",
      children: [],
    });
    $pages.set(pages);
    $editingPageId.set("folder-id");

    expect(getDeletablePageActionTarget()).toEqual({
      type: "folder",
      id: "folder-id",
    });
  });

  test("returns open template settings target", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "home-page",
      rootInstanceId: "home-root",
    });
    const template: PageTemplate = {
      id: "template-id",
      name: "Template",
      title: `"Template"`,
      rootInstanceId: "template-root",
      meta: {},
    };
    pages.pageTemplates = new Map([[template.id, template]]);
    $pages.set(pages);
    $editingTemplateId.set("template-id");

    expect(getDeletablePageActionTarget()).toEqual({
      type: "template",
      id: "template-id",
    });
  });

  test("does not return the home page", () => {
    resetPageActionStores();
    const pages = createDefaultPages({
      homePageId: "home-page",
      rootInstanceId: "home-root",
    });
    const body: Instance = {
      type: "instance",
      id: "home-root",
      component: "Body",
      children: [],
    };
    $pages.set(pages);
    $instances.set(new Map([[body.id, body]]));
    selectPage("home-page");

    expect(getDeletablePageActionTarget()).toBeUndefined();
  });
});

test("Option+S opens Style Manager in design mode and allows typing in inputs", () => {
  resetDataStores();
  const unsubscribe = subscribeCommands();
  const input = document.createElement("input");
  document.body.appendChild(input);
  const press = (key: string, target: HTMLElement = document.body) =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        code: "KeyS",
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
  try {
    expect(press("ß", input)).toBe(true);
    expect($isStyleManagerOpen.get()).toBe(false);
    for (const key of ["ß", "s"]) {
      expect(press(key)).toBe(false);
      expect($isStyleManagerOpen.get()).toBe(true);
      $isStyleManagerOpen.set(false);
    }
    $builderMode.set("content");
    press("s");
    expect($isStyleManagerOpen.get()).toBe(false);
  } finally {
    input.remove();
    unsubscribe();
    $builderMode.set("design");
    $isStyleManagerOpen.set(false);
  }
});

describe("instanceMoveCommandMetas", () => {
  test("derives Builder move command hotkeys from design-system treeMoveShortcuts with canvas scope", () => {
    const unsubscribe = subscribeCommands();
    try {
      const expectedCommandByDirection = {
        up: "moveInstanceUp",
        down: "moveInstanceDown",
        out: "moveInstanceOut",
        in: "moveInstanceIntoPreviousSibling",
      } as const;

      expect(
        instanceMoveCommandMetas.map(({ name, shortcut }) => ({
          name,
          shortcut,
        }))
      ).toEqual(
        treeMoveShortcuts.map(({ direction, key }) => ({
          name: expectedCommandByDirection[direction],
          shortcut: key.toLowerCase(),
        }))
      );

      const commandMetas = $commandMetas.get();
      for (const { direction, key } of treeMoveShortcuts) {
        const hotkey = key.toLowerCase();
        const commandName = expectedCommandByDirection[direction];
        expect(getInstanceMoveCommandName(direction)).toBe(commandName);
        const commandMeta = commandMetas.get(commandName);
        expect(commandMeta).toMatchObject({
          name: commandName,
          defaultHotkeys: [`meta+${hotkey}`, `ctrl+${hotkey}`],
          hotkeyScopes: ["canvas"],
        });
      }
    } finally {
      unsubscribe();
    }
  });
});

describe("copyInstanceLink command", () => {
  test("passes the target link as copyText when copying to clipboard fails", async () => {
    resetDataStores();
    const errorToast = vi.spyOn(toast, "error").mockImplementation(() => "");
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("Clipboard denied"));
    const unsubscribe = subscribeCommands();
    try {
      const pages = createDefaultPages({
        homePageId: "page-id",
        rootInstanceId: "body",
      });
      $pages.set(pages);
      $selectedPageId.set(pages.homePageId);
      $project.set({ id: "project-id" } as Project);
      $instances.set(
        new Map<Instance["id"], Instance>([
          [
            "body",
            {
              type: "instance",
              id: "body",
              component: "Body",
              children: [{ type: "id", value: "box" }],
            },
          ],
          [
            "box",
            {
              type: "instance",
              id: "box",
              component: "Box",
              children: [],
            },
          ],
        ])
      );
      selectInstance(["box", "body"]);

      emitCommand("copyInstanceLink");
      await vi.waitFor(() => {
        expect(errorToast).toHaveBeenCalledExactlyOnceWith(
          "Could not copy link",
          {
            copyText: expect.stringContaining(
              "pageId=page-id&instance=box%2Cbody"
            ),
          }
        );
      });
      expect(writeText).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
      errorToast.mockRestore();
      writeText.mockRestore();
    }
  });
});

describe("pasteTailwind command", () => {
  const { api: builderApi } = builderApiTesting;
  afterAll(builderApiTesting.useLocalApi());

  test("routes Convert Tailwind to CSS through root conflict resolution without silently overwriting root keyframes", async () => {
    const previousMetas = $registeredComponentMetas.get();
    $registeredComponentMetas.set(
      new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
    );

    const existingKeyframes: StyleDecl["value"] = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };

    const setupTailwindTarget = () => {
      resetDataStores();
      const pages = createDefaultPages({
        homePageId: "page-id",
        rootInstanceId: "body",
      });
      $pages.set(pages);
      $selectedPageId.set(pages.homePageId);
      $project.set({ id: "project-id" } as Project);
      $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
      $instances.set(
        new Map<Instance["id"], Instance>([
          [
            "body",
            {
              type: "instance",
              id: "body",
              component: "Body",
              children: [{ type: "id", value: "box" }],
            },
          ],
          [
            "box",
            {
              type: "instance",
              id: "box",
              component: "Box",
              children: [],
            },
          ],
        ])
      );
      $styleSources.set(
        new Map([["root-local", { type: "local", id: "root-local" }]])
      );
      $styleSourceSelections.set(
        new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
          ],
        ])
      );
      const existingDecl: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
        value: existingKeyframes,
      };
      $styles.set(new Map([[getStyleDeclKey(existingDecl), existingDecl]]));
      selectInstance(["box", "body"]);
    };

    const clipboardHtml = `
      <style>
        @keyframes fadeIn {
          from { opacity: 0.4; }
          to { opacity: 1; }
        }
      </style>
      <div class="p-4" style="animation: fadeIn 300ms ease">Tailwind box</div>
    `;
    const readTextSpy = vi
      .spyOn(navigator.clipboard, "readText")
      .mockResolvedValue(clipboardHtml);
    const unsubscribe = subscribeCommands();

    try {
      // 1. Cancel blocks insertion and preserves target root keyframes
      setupTailwindTarget();
      const cancelSpy = vi
        .spyOn(builderApi, "showRootStyleConflictDialog")
        .mockResolvedValue("cancel");

      emitCommand("pasteTailwind");
      await vi.waitFor(() => {
        expect(cancelSpy).toHaveBeenCalledTimes(1);
      });
      expect(cancelSpy.mock.calls[0]?.[1]).toEqual({ allowKeepBoth: true });
      expect($instances.get().size).toBe(2);
      expect(
        $styles.get().get("root-local:base:@keyframes fadeIn:")?.value
      ).toEqual(existingKeyframes);
      cancelSpy.mockRestore();

      // 2. Keep both preserves existing fadeIn, renames incoming to fadeIn-1, and inserts converted Tailwind element
      setupTailwindTarget();
      const keepBothSpy = vi
        .spyOn(builderApi, "showRootStyleConflictDialog")
        .mockResolvedValue("keepBoth");

      emitCommand("pasteTailwind");
      await vi.waitFor(() => {
        expect($instances.get().size).toBe(3);
      });
      expect(keepBothSpy).toHaveBeenCalledTimes(1);
      expect(
        $styles.get().get("root-local:base:@keyframes fadeIn:")?.value
      ).toEqual(existingKeyframes);
      expect($styles.get().has("root-local:base:@keyframes fadeIn-1:")).toBe(
        true
      );
      expect(
        Array.from($styles.get().values()).some(
          (decl) =>
            decl.property === "animationName" &&
            decl.value.type === "unparsed" &&
            decl.value.value === "fadeIn-1"
        )
      ).toBe(true);
      keepBothSpy.mockRestore();
    } finally {
      unsubscribe();
      readTextSpy.mockRestore();
      $registeredComponentMetas.set(previousMetas);
    }
  });
});
