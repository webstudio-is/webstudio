import { enableMapSet } from "immer";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { toValue } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type DataSource,
  type Prop,
  type Resource,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import { coreMetas } from "@webstudio-is/sdk";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import {
  createTemplateComponentFixture,
  renderData,
} from "@webstudio-is/template";
import {
  $registeredComponentMetas,
  $registeredTemplates,
  $selectedInstanceSelector,
  selectPage,
  type ItemDropTarget,
} from "~/shared/nano-states";
import {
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
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { commitCanvasDragDrop } from "./use-drag-drop";

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const Text = createTemplateComponentFixture("Text");

enableMapSet();
registerContainers();

const defaultMetasMap = new Map(
  Object.entries({ ...defaultMetas, ...coreMetas })
);

const resetStores = () => {
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  $project.set({ id: "projectId" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "homePageId", rootInstanceId: "body" })
  );
  selectPage("homePageId");
  $registeredComponentMetas.set(defaultMetasMap);
  $registeredTemplates.set(new Map());
  $breakpoints.set(new Map());
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $styles.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $props.set(new Map());
  $assets.set(new Map());
};

const createDropTarget = (
  itemSelector: ItemDropTarget["itemSelector"]
): ItemDropTarget => ({
  itemSelector,
  placement: {
    closestChildIndex: 0,
    indexAdjustment: 0,
    childrenOrientation: { type: "vertical", reverse: false },
  },
  indexWithinChildren: 0,
});

describe("commitCanvasDragDrop", () => {
  beforeEach(() => {
    resetStores();
  });

  test("reparents existing subtree through runtime bridge and preserves related data", async () => {
    const data = renderData(
      <Body ws:id="body">
        <Box ws:id="source">
          <Text ws:id="child">Dynamic card</Text>
        </Box>
        <Box ws:id="target"></Box>
      </Body>
    );
    const prop = {
      id: "child-prop",
      instanceId: "child",
      name: "data-prop",
      type: "string",
      value: "kept",
    } satisfies Prop;
    const styleSource = {
      type: "local",
      id: "source-style-source",
    } satisfies StyleSource;
    const styleSourceSelection = {
      instanceId: "source",
      values: ["source-style-source"],
    } satisfies StyleSourceSelection;
    const styleDecl = {
      styleSourceId: "source-style-source",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    } satisfies StyleDecl;
    const dataSource = {
      id: "source-data-source",
      scopeInstanceId: "source",
      name: "card",
      type: "variable",
      value: { type: "string", value: "dynamic" },
    } satisfies DataSource;
    const resource = {
      id: "source-resource",
      name: "cardResource",
      url: "https://example.com/card.json",
      method: "get",
      headers: [],
      searchParams: [],
    } satisfies Resource;

    $instances.set(data.instances);
    $props.set(new Map([[prop.id, prop]]));
    $styleSources.set(new Map([[styleSource.id, styleSource]]));
    $styleSourceSelections.set(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    $styles.set(new Map([["source-style", styleDecl]]));
    $dataSources.set(new Map([[dataSource.id, dataSource]]));
    $resources.set(new Map([[resource.id, resource]]));
    serverSyncStore.popAll();

    expect(
      await commitCanvasDragDrop({
        dragPayload: {
          origin: "canvas",
          type: "reparent",
          dragInstanceSelector: ["source", "body"],
        },
        dropTarget: createDropTarget(["target", "body"]),
      })
    ).toBe(true);

    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "target" },
    ]);
    expect($instances.get().get("target")?.children).toEqual([
      { type: "id", value: "source" },
    ]);
    expect($instances.get().get("source")?.children).toEqual([
      { type: "id", value: "child" },
    ]);
    expect($props.get()).toEqual(new Map([[prop.id, prop]]));
    expect($styleSources.get()).toEqual(
      new Map([[styleSource.id, styleSource]])
    );
    expect($styleSourceSelections.get()).toEqual(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    expect($styles.get()).toEqual(new Map([["source-style", styleDecl]]));
    expect($dataSources.get()).toEqual(new Map([[dataSource.id, dataSource]]));
    expect($resources.get()).toEqual(new Map([[resource.id, resource]]));
    expect($selectedInstanceSelector.get()).toEqual([
      "source",
      "target",
      "body",
    ]);

    const changes = serverSyncStore.popAll().flatMap((item) => item.changes);
    expect(changes.map((change) => change.namespace).sort()).toEqual([
      "instances",
    ]);

    serverSyncStore.undo();
    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "source" },
      { type: "id", value: "target" },
    ]);
    expect($instances.get().get("target")?.children).toEqual([]);
    expect($props.get()).toEqual(new Map([[prop.id, prop]]));
    expect($styleSources.get()).toEqual(
      new Map([[styleSource.id, styleSource]])
    );
    expect($styleSourceSelections.get()).toEqual(
      new Map([[styleSourceSelection.instanceId, styleSourceSelection]])
    );
    expect($styles.get()).toEqual(new Map([["source-style", styleDecl]]));
    expect($dataSources.get()).toEqual(new Map([[dataSource.id, dataSource]]));
    expect($resources.get()).toEqual(new Map([[resource.id, resource]]));

    serverSyncStore.redo();
    expect($instances.get().get("body")?.children).toEqual([
      { type: "id", value: "target" },
    ]);
    expect($instances.get().get("target")?.children).toEqual([
      { type: "id", value: "source" },
    ]);
  });

  test("inserts dragged component through runtime bridge", async () => {
    const data = renderData(<Body ws:id="body"></Body>);
    $instances.set(data.instances);
    serverSyncStore.popAll();

    expect(
      await commitCanvasDragDrop({
        dragPayload: {
          origin: "panel",
          type: "insert",
          dragComponent: "Button",
        },
        dropTarget: createDropTarget(["body"]),
      })
    ).toBe(true);

    const buttonId = $instances.get().get("body")?.children[0]?.value;
    expect(buttonId).toEqual(expect.any(String));
    expect($instances.get().get(buttonId ?? "")).toMatchObject({
      component: "Button",
    });
    expect($selectedInstanceSelector.get()).toEqual([buttonId, "body"]);

    const changes = serverSyncStore.popAll().flatMap((item) => item.changes);
    expect(changes.map((change) => change.namespace).sort()).toEqual([
      "instances",
    ]);

    serverSyncStore.undo();
    expect($instances.get()).toEqual(data.instances);

    serverSyncStore.redo();
    expect($instances.get().get("body")?.children[0]?.value).toEqual(buttonId);
  });

  test("inserts an Image with its source bound to the dragged asset", async () => {
    const data = renderData(<Body ws:id="body"></Body>);
    $instances.set(data.instances);
    serverSyncStore.popAll();

    expect(
      await commitCanvasDragDrop({
        dragPayload: {
          origin: "panel",
          type: "insertImageAsset",
          assetId: "asset-id",
        },
        dropTarget: createDropTarget(["body"]),
      })
    ).toBe(true);

    const imageId = $instances.get().get("body")?.children[0]?.value;
    expect($instances.get().get(imageId ?? "")).toMatchObject({
      component: "Image",
    });
    expect(
      [...$props.get().values()].find(
        (prop) => prop.instanceId === imageId && prop.name === "src"
      )
    ).toMatchObject({ type: "asset", value: "asset-id" });

    serverSyncStore.undo();
    expect($instances.get()).toEqual(data.instances);
    expect($props.get()).toEqual(new Map());
  });

  test("does not commit incomplete drag state", async () => {
    const data = renderData(<Body ws:id="body"></Body>);
    $instances.set(data.instances);

    expect(
      await commitCanvasDragDrop({
        dragPayload: undefined,
        dropTarget: createDropTarget(["body"]),
      })
    ).toBe(false);
    expect($instances.get()).toEqual(data.instances);
  });

  test("resolves Global Root keyframe conflicts when dragging a Radix component onto the canvas", async () => {
    const customFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const setupCanvasWithCustomFadeIn = () => {
      const data = renderData(<Body ws:id="body"></Body>);
      $instances.set(data.instances);
      $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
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
      $styles.set(new Map([[getStyleDeclKey(customFadeIn), customFadeIn]]));
      serverSyncStore.popAll();
    };

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    try {
      setupCanvasWithCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("cancel");
      expect(
        await commitCanvasDragDrop({
          dragPayload: {
            origin: "panel",
            type: "insert",
            dragComponent: "@webstudio-is/sdk-components-react-radix:Dialog",
          },
          dropTarget: createDropTarget(["body"]),
        })
      ).toBe(false);
      expect(dialogSpy).toHaveBeenLastCalledWith(
        [
          expect.objectContaining({
            breakpointLabel: "Base",
            incomingStyle: expect.objectContaining({
              property: "@keyframes fade-in",
            }),
          }),
        ],
        { allowKeepBoth: true, source: "component" }
      );
      expect($instances.get().get("body")?.children).toEqual([]);

      setupCanvasWithCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("keepBoth");
      expect(
        await commitCanvasDragDrop({
          dragPayload: {
            origin: "panel",
            type: "insert",
            dragComponent: "@webstudio-is/sdk-components-react-radix:Dialog",
          },
          dropTarget: createDropTarget(["body"]),
        })
      ).toBe(true);
      expect($instances.get().get("body")?.children).toHaveLength(1);
      expect($styles.get().get(getStyleDeclKey(customFadeIn))).toEqual(
        customFadeIn
      );
      expect(
        Array.from($styles.get().values()).some(
          (decl) => decl.property === "@keyframes fade-in-1"
        )
      ).toBe(true);
      expect(
        Array.from($styles.get().values()).some(
          (decl) =>
            decl.property === "animationName" &&
            decl.state === '[data-state="open"]' &&
            toValue(decl.value) === "fade-in-1"
        )
      ).toBe(true);
    } finally {
      dialogSpy.mockRestore();
      restoreApi();
    }
  });
});
