import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import {
  findClosestInsertable,
  getComponentTemplateData,
  getImageAssetFragment,
  insertWebstudioComponentAt,
  insertWebstudioFragmentAt,
} from "./insert";
import { insertWebstudioElementAt } from "./insert";
import { enableMapSet } from "immer";
import { describe, test, expect, beforeEach, vi } from "vitest";
import { collectAnimationNamesInStyleValue } from "@webstudio-is/css-data";
import { lintExpression } from "@webstudio-is/expression";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  createTemplateComponentFixture,
  ws,
  css,
  expression,
  renderTemplate,
  renderData,
  token,
  type TemplateMeta,
} from "@webstudio-is/template";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import { coreTemplates } from "@webstudio-is/sdk-components-registry/core-templates";
import { componentIds } from "@webstudio-is/sdk-components-registry/components";
import type {
  Prop,
  StyleDecl,
  WebstudioData,
  WebstudioFragment,
} from "@webstudio-is/sdk";
import {
  blockBodyComponent,
  blockComponent,
  coreMetas,
  elementComponent,
  encodeDataSourceVariable,
  executeExpression,
  getStyleDeclKey,
  isFormSubmission,
  ROOT_INSTANCE_ID,
} from "@webstudio-is/sdk";
import { __testing__ as builderApiTesting } from "../builder-api";
import { RootStyleConflictDialog } from "../root-style-conflict-dialog";
import {
  $authPermit,
  $builderMode,
  $registeredComponentMetas,
  $registeredTemplates,
} from "../nano-states";
import { $assets } from "~/shared/sync/data-stores";
import {
  $breakpoints,
  $dataSources,
  $instances,
  $pages,
  $project,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
  $resources,
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "../sync/sync-stores";
import {
  findAvailableVariables,
  getEditableTextTarget,
  getInstancePath,
} from "@webstudio-is/project-build/runtime";
import { getInstanceKey, selectPage } from "../nano-states";
import { selectInstance } from "../nano-states";
import { $propValuesByInstanceSelector } from "../nano-states/props";
import { $dataSourceVariables } from "../nano-states/variables";
import { $selectedPageId } from "../nano-states/pages";
import { expectSlotsShareFragment } from "../slot-test-utils";
import { $selectedInstancePropsMetas } from "~/builder/features/settings-panel/shared";
import { $instanceTags } from "~/builder/features/style-panel/shared/model";

const Body = createTemplateComponentFixture("Body");
const Bold = createTemplateComponentFixture("Bold");
const Box = createTemplateComponentFixture("Box");
const Fragment = createTemplateComponentFixture("Fragment");
const Image = createTemplateComponentFixture("Image");
const ListItem = createTemplateComponentFixture("ListItem");
const Paragraph = createTemplateComponentFixture("Paragraph");
const Slot = createTemplateComponentFixture("Slot");

enableMapSet();
registerContainers();

$pages.set(createDefaultPages({ rootInstanceId: "" }));

const defaultMetasMap = new Map(
  Object.entries({ ...defaultMetas, ...coreMetas })
);
$registeredComponentMetas.set(defaultMetasMap);

const createFragment = (
  fragment: Partial<WebstudioFragment>
): WebstudioFragment => ({
  children: [],
  instances: [],
  styleSourceSelections: [],
  styleSources: [],
  breakpoints: [],
  styles: [],
  dataSources: [],
  resources: [],
  props: [],
  assets: [],
  ...fragment,
});

const setDataStores = (data: Omit<WebstudioData, "pages">) => {
  $instances.set(data.instances);
  $breakpoints.set(data.breakpoints);
  $styleSources.set(data.styleSources);
  $styles.set(data.styles);
  $styleSourceSelections.set(data.styleSourceSelections);
  $dataSources.set(data.dataSources);
  $props.set(data.props);
  $assets.set(data.assets);
  $resources.set(data.resources);
};

describe("insert webstudio element at", () => {
  beforeEach(() => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    selectPage("homePageId");
    $styleSourceSelections.set(new Map());
    $styleSources.set(new Map());
    $breakpoints.set(new Map());
    $styles.set(new Map());
    $dataSources.set(new Map());
    $resources.set(new Map());
    $props.set(new Map());
    $assets.set(new Map());
  });

  test("insert element with div tag into body", async () => {
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);
    await insertWebstudioElementAt({
      parentSelector: ["bodyId"],
      position: "end",
    });
    const [_bodyId, newInstanceId] = $instances.get().keys();
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id={newInstanceId} ws:tag="div" />
        </Body>
      ).instances
    );
  });

  test("keeps existing text editable when adding an element beside it", async () => {
    serverSyncStore.transactionManager.currentStack = [];
    serverSyncStore.transactionManager.undoneStack = [];
    serverSyncStore.popAll();
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="divId" ws:tag="div">
            test
          </ws.element>
        </Body>
      ).instances
    );
    await insertWebstudioElementAt({
      parentSelector: ["divId", "bodyId"],
      position: "end",
    });
    const instances = $instances.get();
    const [messageChild, insertedChild] =
      instances.get("divId")?.children ?? [];
    const wrapperId = messageChild?.value ?? "";
    expect(instances.get(messageChild?.value ?? "")).toMatchObject({
      tag: "span",
      children: [{ type: "text", value: "test" }],
    });
    expect(instances.get(insertedChild?.value ?? "")?.tag).toBe("div");

    serverSyncStore.undo();
    expect($instances.get().get("divId")?.children).toEqual([
      { type: "text", value: "test" },
    ]);
    expect($instances.get().has(wrapperId)).toBe(false);

    serverSyncStore.redo();
    expect($instances.get().get("divId")?.children).toEqual([
      messageChild,
      insertedChild,
    ]);
    expect($instances.get().has(wrapperId)).toBe(true);
  });

  test("insert element with li tag into ul", async () => {
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="listId" ws:tag="ul"></ws.element>
        </Body>
      ).instances
    );
    await insertWebstudioElementAt({
      parentSelector: ["listId", "bodyId"],
      position: "end",
    });
    const [_bodyId, _listId, newInstanceId] = $instances.get().keys();
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="listId" ws:tag="ul">
            <ws.element ws:id={newInstanceId} ws:tag="li" />
          </ws.element>
        </Body>
      ).instances
    );
  });

  test("insert element into selected instance", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="divId" ws:tag="div"></ws.element>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["divId", "bodyId"]);
    await insertWebstudioElementAt();
    const [_bodyId, _divId, newInstanceId] = $instances.get().keys();
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="divId" ws:tag="div">
            <ws.element ws:id={newInstanceId} ws:tag="div" />
          </ws.element>
        </Body>
      ).instances
    );
  });

  test("insert element into selected legacy slot with direct children", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slotId">
            <Box ws:id="boxId"></Box>
          </Slot>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["slotId", "bodyId"]);

    await insertWebstudioElementAt();

    const instances = $instances.get();
    const fragmentId = instances.get("slotId")?.children[0]?.value;
    const newInstanceId = Array.from(instances.keys()).find(
      (id) =>
        id !== "bodyId" &&
        id !== "slotId" &&
        id !== "boxId" &&
        id !== fragmentId
    );
    expect(instances).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slotId">
            <Fragment ws:id={fragmentId}>
              <Box ws:id="boxId"></Box>
              <ws.element ws:id={newInstanceId} ws:tag="div" />
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );
  });

  test("insert element into shared slot content", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["slot1", "bodyId"]);

    await insertWebstudioElementAt();

    const newInstanceId = $instances.get().get("fragment")?.children[1]?.value;
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: newInstanceId },
    ]);
    expect($instances.get().get(newInstanceId ?? "")?.component).toBe(
      elementComponent
    );
  });

  test("insert element at start of shared slot content", async () => {
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );

    await insertWebstudioElementAt({
      parentSelector: ["slot1", "bodyId"],
      position: 0,
    });

    const newInstanceId = $instances.get().get("fragment")?.children[0]?.value;
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: newInstanceId },
      { type: "id", value: "box" },
    ]);
    expect($instances.get().get(newInstanceId ?? "")?.component).toBe(
      elementComponent
    );
  });

  test("insert element into nested shared slot content", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <ws.element ws:id="div" ws:tag="div"></ws.element>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <ws.element ws:id="div" ws:tag="div"></ws.element>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["div", "fragment", "slot1", "bodyId"]);

    await insertWebstudioElementAt();

    const newInstanceId = $instances.get().get("div")?.children[0]?.value;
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
      { type: "id", value: newInstanceId },
    ]);
    expect($instances.get().get(newInstanceId ?? "")?.component).toBe(
      elementComponent
    );
  });

  test("insert element into closest non-textual container", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="divId" ws:tag="div">
            text
          </ws.element>
          <ws.element ws:id="spanId" ws:tag="span"></ws.element>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["divId", "bodyId"]);
    await insertWebstudioElementAt();
    const [_bodyId, _divId, _spanId, newInstanceId] = $instances.get().keys();
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="divId" ws:tag="div">
            text
          </ws.element>
          <ws.element ws:id={newInstanceId} ws:tag="div" />
          <ws.element ws:id="spanId" ws:tag="span"></ws.element>
        </Body>
      ).instances
    );
  });

  test("insert element into closest non-empty container", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="imgId" ws:tag="img"></ws.element>
          <ws.element ws:id="spanId" ws:tag="span"></ws.element>
        </Body>
      ).instances
    );
    selectPage("homePageId");
    selectInstance(["imgId", "bodyId"]);
    await insertWebstudioElementAt();
    const [_bodyId, _imgId, _spanId, newInstanceId] = $instances.get().keys();
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id="imgId" ws:tag="img"></ws.element>
          <ws.element ws:id={newInstanceId} ws:tag="div" />
          <ws.element ws:id="spanId" ws:tag="span"></ws.element>
        </Body>
      ).instances
    );
  });

  test("reports unresolved explicit element insert target", async () => {
    const restoreApi = builderApiTesting.useLocalApi();
    const toastError = vi
      .spyOn(builderApiTesting.api.toast, "error")
      .mockImplementation(() => "");
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);

    try {
      expect(
        await insertWebstudioElementAt({
          parentSelector: ["missingId"],
          position: "end",
        })
      ).toBe(false);

      expect(toastError).toHaveBeenCalledWith(
        "Cannot insert: the target no longer exists."
      );
      expect($instances.get()).toEqual(
        renderData(<Body ws:id="bodyId"></Body>).instances
      );
    } finally {
      toastError.mockRestore();
      restoreApi();
    }
  });
});

describe("insert webstudio fragment at", () => {
  beforeEach(() => {
    $project.set({ id: "current_project" } as Project);
    $styleSourceSelections.set(new Map());
    $styleSources.set(new Map());
    $breakpoints.set(new Map());
    $styles.set(new Map());
    $dataSources.set(new Map());
    $resources.set(new Map());
    $props.set(new Map());
    $assets.set(new Map());
  });

  test("insert multiple instances", async () => {
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);
    await insertWebstudioFragmentAt(
      renderTemplate(
        <>
          <ws.element ws:id="headingId" ws:tag="h1"></ws.element>
          <ws.element ws:id="paragraphId" ws:tag="p"></ws.element>
        </>
      ),
      {
        parentSelector: ["bodyId"],
        position: "end",
      }
    );
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id={expect.any(String)} ws:tag="h1"></ws.element>
          <ws.element ws:id={expect.any(String)} ws:tag="p"></ws.element>
        </Body>
      ).instances
    );
  });

  test("allows legacy fragment warnings through the internal paste context", async () => {
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    selectPage("homePageId");
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);
    const onContentModelWarnings = vi.fn();

    const inserted = insertWebstudioFragmentAt(
      renderTemplate(
        <ws.element ws:id="button" ws:tag="button">
          <ws.element ws:id="heading" ws:tag="h3" />
        </ws.element>
      ),
      { parentSelector: ["bodyId"], position: "end" },
      undefined,
      { allowContentModelWarnings: true, onContentModelWarnings }
    );

    expect(inserted).toBe(true);
    expect($instances.get().get("bodyId")?.children).toHaveLength(1);
    expect(onContentModelWarnings).toHaveBeenCalledWith([
      expect.objectContaining({
        message: "Placing <h3> element inside a <button> violates HTML spec.",
      }),
    ]);
  });

  test("returns false for empty fragments", async () => {
    expect(await insertWebstudioFragmentAt(createFragment({}))).toBe(false);
  });

  test("returns false for tokens-only fragments without a project", async () => {
    $project.set(undefined);

    expect(
      await insertWebstudioFragmentAt(
        createFragment({
          styleSources: [{ type: "token", id: "token", name: "Token" }],
        })
      )
    ).toBe(false);
  });

  test("inserts tokens-only fragments without an insert target", async () => {
    expect(
      await insertWebstudioFragmentAt(
        createFragment({
          styleSources: [{ type: "token", id: "token", name: "Token" }],
          styles: [
            {
              styleSourceId: "token",
              breakpointId: "base",
              property: "color",
              value: { type: "keyword", value: "red" },
            },
          ],
          breakpoints: [{ id: "base", label: "" }],
        })
      )
    ).toBe(true);

    expect(Array.from($styleSources.get().values())).toEqual([
      { type: "token", id: expect.any(String), name: "Token" },
    ]);
    expect(Array.from($styles.get().values())).toEqual([
      expect.objectContaining({
        property: "color",
        value: { type: "keyword", value: "red" },
      }),
    ]);
  });

  test("insert fragment after insertable", async () => {
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Box ws:id="boxId"></Box>
        </Body>
      ).instances
    );
    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="headingId" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["boxId", "bodyId"],
        position: "after",
      }
    );
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <Box ws:id="boxId"></Box>
          <ws.element ws:id={expect.any(String)} ws:tag="h1"></ws.element>
        </Body>
      ).instances
    );
  });

  test("insert fragment inside of body when configured to place after insertable", async () => {
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);
    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="headingId" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["bodyId"],
        position: "after",
      }
    );
    expect($instances.get()).toEqual(
      renderData(
        <Body ws:id="bodyId">
          <ws.element ws:id={expect.any(String)} ws:tag="h1"></ws.element>
        </Body>
      ).instances
    );
  });

  test("reports unresolved explicit insert target", async () => {
    const restoreApi = builderApiTesting.useLocalApi();
    const toastError = vi
      .spyOn(builderApiTesting.api.toast, "error")
      .mockImplementation(() => "");
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);

    try {
      expect(
        await insertWebstudioFragmentAt(
          renderTemplate(
            <ws.element ws:id="headingId" ws:tag="h1"></ws.element>
          ),
          {
            parentSelector: ["missingId"],
            position: "end",
          }
        )
      ).toBe(false);

      expect(toastError).toHaveBeenCalledWith(
        "Cannot insert: the target no longer exists."
      );
      expect($instances.get()).toEqual(
        renderData(<Body ws:id="bodyId"></Body>).instances
      );
    } finally {
      toastError.mockRestore();
      restoreApi();
    }
  });

  test("insert fragment into shared slot content", async () => {
    $project.set({ id: "current_project" } as Project);
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );

    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="heading" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["slot1", "bodyId"],
        position: "end",
      }
    );

    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("insert fragment into legacy shared slot content normalizes all occurrences", async () => {
    $project.set({ id: "current_project" } as Project);
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Box ws:id="box"></Box>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Box ws:id="box"></Box>
          </Slot>
        </Body>
      ).instances
    );

    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="heading" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["slot1", "bodyId"],
        position: "end",
      }
    );

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: fragmentId },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: fragmentId },
    ]);
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("insert fragment after shared slot child", async () => {
    $project.set({ id: "current_project" } as Project);
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <Box ws:id="box"></Box>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );

    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="heading" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["box", "fragment", "slot1", "bodyId"],
        position: "after",
      }
    );

    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("insert fragment after nested shared slot child", async () => {
    $project.set({ id: "current_project" } as Project);
    $instances.set(
      renderData(
        <Body ws:id="bodyId">
          <Slot ws:id="slot1">
            <Fragment ws:id="fragment">
              <ws.element ws:id="div" ws:tag="div">
                <Box ws:id="box"></Box>
              </ws.element>
            </Fragment>
          </Slot>
          <Slot ws:id="slot2">
            {/* same ids */}
            <Fragment ws:id="fragment">
              <ws.element ws:id="div" ws:tag="div">
                <Box ws:id="box"></Box>
              </ws.element>
            </Fragment>
          </Slot>
        </Body>
      ).instances
    );

    await insertWebstudioFragmentAt(
      renderTemplate(<ws.element ws:id="heading" ws:tag="h1"></ws.element>),
      {
        parentSelector: ["box", "div", "fragment", "slot1", "bodyId"],
        position: "after",
      }
    );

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
});

describe("insert webstudio component at", () => {
  beforeEach(() => {
    $project.set({ id: "current_project" } as Project);
    $pages.set(
      createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
    );
    selectPage("homePageId");
    $instances.set(renderData(<Body ws:id="bodyId"></Body>).instances);
    $styleSourceSelections.set(new Map());
    $styleSources.set(new Map());
    $breakpoints.set(new Map());
    $styles.set(new Map());
    $dataSources.set(new Map());
    $resources.set(new Map());
    $props.set(new Map());
    $assets.set(new Map());
  });

  test("inserts a File Input and keeps its upload controls after reopening saved props", async () => {
    const previousTemplates = $registeredTemplates.get();
    $registeredTemplates.set(
      new Map([
        [
          "file_input",
          {
            category: "forms",
            template: renderTemplate(
              (coreTemplates as Record<string, TemplateMeta>).file_input
                .template,
              undefined,
              [],
              {
                componentIds,
                componentMetas: defaultMetasMap,
              }
            ),
          },
        ],
      ])
    );
    try {
      expect(
        await insertWebstudioComponentAt("file_input", {
          parentSelector: ["bodyId"],
          position: "end",
        })
      ).toBe(true);
      const child = $instances.get().get("bodyId")?.children[0];
      const inputId = child?.type === "id" ? child.value : "";
      expect($instances.get().get(inputId)).toMatchObject({
        component: elementComponent,
        tag: "input",
        label: "File Input",
      });
      const configuredProps = new Map($props.get());
      const nameProp = Array.from(configuredProps.values()).find(
        ({ instanceId, name }) => instanceId === inputId && name === "name"
      );
      if (nameProp?.type !== "string") {
        throw new Error("Expected a named file input");
      }
      configuredProps.set(nameProp.id, { ...nameProp, value: "attachments" });
      for (const prop of [
        {
          id: "upload-accept",
          instanceId: inputId,
          name: "accept",
          type: "string" as const,
          value: "image/*,.pdf",
        },
        ...(["required", "multiple"] as const).map((name) => ({
          id: `upload-${name}`,
          instanceId: inputId,
          name,
          type: "boolean" as const,
          value: true,
        })),
      ]) {
        configuredProps.set(prop.id, prop);
      }
      $props.set(configuredProps);
      const savedProps = new Map(
        JSON.parse(JSON.stringify(Array.from($props.get()))) as Array<
          [string, Prop]
        >
      );
      $props.set(savedProps);
      expect(
        Array.from(savedProps.values())
          .filter(({ instanceId }) => instanceId === inputId)
          .map(({ name, value }) => [name, value])
      ).toEqual(
        expect.arrayContaining([
          ["type", "file"],
          ["name", "attachments"],
          ["accept", "image/*,.pdf"],
          ["required", true],
          ["multiple", true],
        ])
      );
      selectInstance([inputId, "bodyId"]);
      expect($instanceTags.get().get(inputId)).toBe("input");
      expect(Array.from($selectedInstancePropsMetas.get().keys())).toEqual(
        expect.arrayContaining([
          "type",
          "name",
          "required",
          "accept",
          "multiple",
        ])
      );
    } finally {
      $registeredTemplates.set(previousTemplates);
    }
  });

  test("inserts the Forms tile as a contact form with two Email actions", async () => {
    const previousTemplates = $registeredTemplates.get();
    $registeredTemplates.set(
      new Map([
        [
          "form",
          {
            category: "forms",
            template: renderTemplate(
              coreTemplates.form.template,
              undefined,
              [],
              {
                componentIds,
                componentMetas: defaultMetasMap,
              }
            ),
          },
        ],
      ])
    );

    try {
      expect(
        await insertWebstudioComponentAt("form", {
          parentSelector: ["bodyId"],
          position: "end",
        })
      ).toBe(true);

      const body = $instances.get().get("bodyId");
      const formId =
        body?.children[0]?.type === "id" ? body.children[0].value : "";
      expect($instances.get().get(formId)?.component).toBe("ResourceForm");
      const status = Array.from($instances.get().values()).find(
        (instance) => instance.label === "Progress"
      );
      expect(status).toBeDefined();
      expect(status?.children).toHaveLength(2);
      const messageId = status?.children[0]?.value;
      const message = $instances.get().get(messageId ?? "");
      expect(message?.tag).toBe("span");
      expect(message && getEditableTextTarget(message)?.child).toMatchObject({
        type: "text",
        value: "Submitting…",
      });
      expect(
        Array.from($props.get().values()).find(
          (prop) =>
            prop.instanceId === status?.id && prop.name === "data-ws-show"
        )
      ).toMatchObject({ type: "expression" });
      const summaryId = status?.children[1]?.value;
      const summary = $instances.get().get(summaryId ?? "");
      const summaryText = summary?.children.find(
        (child) => child.type === "expression"
      );
      if (summaryText?.type !== "expression") {
        throw new Error("Expected a bound Form upload summary");
      }
      expect(
        lintExpression({
          expression: summaryText.value,
          availableVariables: new Set(
            Array.from($dataSources.get().keys(), encodeDataSourceVariable)
          ),
        })
      ).toEqual([]);
      const formProps = Array.from($props.get().values()).filter(
        ({ instanceId }) => instanceId === formId
      );
      const action = formProps.find(({ name }) => name === "action");
      expect(action?.type).toBe("json");
      if (action?.type !== "json") {
        throw new Error("Expected configured Form actions");
      }
      if (!isFormSubmission(action.value)) {
        throw new Error("Expected valid Form actions");
      }
      expect(action.value).toEqual([
        { dataSourceId: expect.any(String) },
        { dataSourceId: expect.any(String) },
      ]);
      expect(action.value).toHaveLength(2);
      expect(
        action.value.map(
          ({ dataSourceId }: { dataSourceId: string }) =>
            $dataSources.get().get(dataSourceId)?.scopeInstanceId
        )
      ).toEqual([formId, formId]);
      const insertedEmailSubjects = action.value.map(({ dataSourceId }) => {
        const dataSource = $dataSources.get().get(dataSourceId);
        if (dataSource?.type !== "resource") {
          throw new Error("Expected an Email Resource on the new Form");
        }
        return $resources.get().get(dataSource.resourceId)?.email?.subject;
      });
      expect(insertedEmailSubjects).toHaveLength(2);
      for (const subject of insertedEmailSubjects) {
        expect(subject).toContain(".subject");
        expect(subject).not.toContain("?.");
      }
      const ownerDataSource = $dataSources
        .get()
        .get(action.value[0].dataSourceId);
      if (ownerDataSource?.type !== "resource") {
        throw new Error("Expected owner Email Resource");
      }
      const ownerBody = $resources.get().get(ownerDataSource.resourceId)
        ?.email?.body;
      const formDataProp = formProps.find(({ name }) => name === "formData");
      const browserInfoProp = formProps.find(
        ({ name }) => name === "browserInfo"
      );
      if (
        ownerBody === undefined ||
        formDataProp?.type !== "parameter" ||
        browserInfoProp?.type !== "parameter"
      ) {
        throw new Error("Expected owner Email body and Form parameters");
      }
      expect(ownerBody).not.toContain("Submitted fields:");
      expect(
        lintExpression({
          expression: ownerBody,
          availableVariables: new Set([
            encodeDataSourceVariable(formDataProp.value),
            encodeDataSourceVariable(browserInfoProp.value),
          ]),
        })
      ).toEqual([]);
      const evaluateOwnerBody = (pageUrl: string) =>
        executeExpression(
          ownerBody
            .replaceAll(
              encodeDataSourceVariable(browserInfoProp.value),
              JSON.stringify({ pageUrl })
            )
            .replaceAll(
              encodeDataSourceVariable(formDataProp.value),
              JSON.stringify("Name: Ada")
            )
        );
      expect(evaluateOwnerBody("https://example.com/contact")).toBe(
        "Page: https://example.com/contact\n\nName: Ada"
      );
      expect(evaluateOwnerBody("")).toBe("Name: Ada");
      expect(formProps.some(({ name }) => name === "onStateChange")).toBe(true);
      expect(formProps.some(({ name }) => name === "onProgressChange")).toBe(
        true
      );
      const resultProp = formProps.find(
        ({ name }) => name === "onResultChange"
      );
      expect(resultProp?.type).toBe("action");
      if (resultProp?.type !== "action") {
        throw new Error("Expected a Form result action");
      }
      const [resultAction] = resultProp.value;
      expect(resultAction?.type).toBe("execute");
      if (resultAction?.type !== "execute") {
        throw new Error("Expected an executable Form result action");
      }
      expect(
        lintExpression({
          expression: resultAction.code,
          allowAssignment: true,
          availableVariables: new Set([
            "result",
            ...Array.from($dataSources.get().keys()).map(
              encodeDataSourceVariable
            ),
          ]),
        })
      ).toEqual([]);
      for (const name of ["formProgress", "results", "errors"]) {
        expect(
          Array.from($dataSources.get().values()).some(
            (dataSource) =>
              dataSource.type === "variable" && dataSource.name === name
          )
        ).toBe(true);
      }
      const result = {
        success: false,
        status: 502,
        results: [{ resourceId: "first", status: 200, body: "ok" }],
        errors: [
          {
            resourceId: "second",
            status: 502,
            body: "failed",
            message: "failed",
          },
        ],
      };
      await vi.waitFor(() => {
        expect(
          $propValuesByInstanceSelector
            .get()
            .get(getInstanceKey([formId, "bodyId"]))
            ?.get("onResultChange")
        ).toBeTypeOf("function");
      });
      const onResultChange = $propValuesByInstanceSelector
        .get()
        .get(getInstanceKey([formId, "bodyId"]))
        ?.get("onResultChange") as (value: unknown) => void;
      onResultChange(result);
      const onStateChange = $propValuesByInstanceSelector
        .get()
        .get(getInstanceKey([formId, "bodyId"]))
        ?.get("onStateChange") as (state: string) => void;
      expect(onStateChange).toBeTypeOf("function");
      onStateChange("error");
      const onProgressChange = $propValuesByInstanceSelector
        .get()
        .get(getInstanceKey([formId, "bodyId"]))
        ?.get("onProgressChange") as (value: unknown) => void;
      expect(onProgressChange).toBeTypeOf("function");
      const progress = {
        status: "pending",
        loaded: 4,
        total: 12,
        files: [],
      };
      onProgressChange(progress);
      const variables = new Map(
        Array.from($dataSources.get().values())
          .filter((dataSource) => dataSource.type === "variable")
          .map((dataSource) => [
            dataSource.name,
            $dataSourceVariables.get().get(dataSource.id),
          ])
      );
      expect(variables.has("status")).toBe(false);
      expect(variables.get("formState")).toBe("error");
      expect(variables.get("formProgress")).toBe(progress);
      expect(variables.get("results")).toBe(result.results);
      expect(variables.get("errors")).toBe(result.errors);
      for (const child of $instances.get().get(formId)?.children ?? []) {
        if (child.type !== "id") {
          continue;
        }
        const availableNames = findAvailableVariables({
          startingInstanceId: child.value,
          instances: $instances.get(),
          dataSources: $dataSources.get(),
        }).map(({ name }) => name);
        expect(availableNames).toEqual(
          expect.arrayContaining(["formProgress", "results", "errors"])
        );
      }
      for (const name of ["formData", "browserInfo"]) {
        const prop = formProps.find((prop) => prop.name === name);
        expect(prop?.type).toBe("parameter");
        if (prop?.type === "parameter") {
          expect($dataSources.get().get(prop.value)).toMatchObject({
            type: "parameter",
            name,
            scopeInstanceId: formId,
          });
        }
      }
      const childIds = Array.from($instances.get().values())
        .filter(
          ({ component }) =>
            component === "Input" ||
            component === "Textarea" ||
            component === "Button"
        )
        .map(({ id }) => id);
      expect(
        Array.from($props.get().values())
          .filter(
            ({ instanceId, name }) =>
              childIds.includes(instanceId) && name === "name"
          )
          .map(({ value }) => value)
      ).toEqual(["name", "email", "subject", "message", "attachment"]);
      expect(
        Array.from($props.get().values()).some(
          ({ instanceId, name, value }) =>
            childIds.includes(instanceId) &&
            name === "type" &&
            value === "submit"
        )
      ).toBe(true);

      expect(
        await insertWebstudioComponentAt("form", {
          parentSelector: ["bodyId"],
          position: "end",
        })
      ).toBe(true);
      const secondFormChild = $instances.get().get("bodyId")?.children[1];
      const secondFormId =
        secondFormChild?.type === "id" ? secondFormChild.value : "";
      expect(secondFormId).not.toBe(formId);
      const secondAction = Array.from($props.get().values()).find(
        ({ instanceId, name }) =>
          instanceId === secondFormId && name === "action"
      );
      expect(secondAction?.type).toBe("json");
      if (secondAction?.type === "json") {
        if (!isFormSubmission(secondAction.value)) {
          throw new Error("Expected valid Form actions");
        }
        expect(secondAction.value).toHaveLength(2);
        expect(
          secondAction.value.map(
            ({ dataSourceId }: { dataSourceId: string }) =>
              $dataSources.get().get(dataSourceId)?.scopeInstanceId
          )
        ).toEqual([secondFormId, secondFormId]);
      }
    } finally {
      $registeredTemplates.set(previousTemplates);
    }
  });

  test("inserts component through runtime template application", async () => {
    expect(
      await insertWebstudioComponentAt("ResourceForm", {
        parentSelector: ["bodyId"],
        position: "end",
      })
    ).toBe(true);

    const body = $instances.get().get("bodyId");
    const formId =
      body?.children[0]?.type === "id" ? body.children[0].value : "";
    const form = $instances.get().get(formId);
    expect(form).toEqual({
      type: "instance",
      id: formId,
      component: "ResourceForm",
      children: expect.any(Array),
    });
  });

  test("reports rejected MDX insertion without changing instances", async () => {
    const instances = $instances.get();
    instances.get("bodyId")!.children = [{ type: "id", value: "block" }];
    instances.set("block", {
      type: "instance",
      id: "block",
      component: blockComponent,
      children: [{ type: "id", value: "mdx" }],
    });
    instances.set("mdx", {
      type: "instance",
      id: "mdx",
      component: blockBodyComponent,
      children: [],
    });
    $props.set(
      new Map([
        [
          "source",
          {
            id: "source",
            instanceId: "block",
            name: "src",
            type: "asset",
            value: "article",
          },
        ],
      ])
    );
    const original = structuredClone(instances);
    const restoreApi = builderApiTesting.useLocalApi();
    const notify = vi
      .spyOn(builderApiTesting.api.toast, "error")
      .mockImplementation(() => "");
    try {
      expect(
        await insertWebstudioComponentAt("ResourceForm", {
          parentSelector: ["mdx", "block", "bodyId"],
          position: "end",
        })
      ).toBe(false);
      expect(notify).toHaveBeenCalledOnce();
      expect($instances.get()).toEqual(original);
    } finally {
      notify.mockRestore();
      restoreApi();
    }
  });

  test("reuses identical Radix Global Root keyframes without opening the conflict dialog", async () => {
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    try {
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Sheet",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect(dialogSpy).not.toHaveBeenCalled();

      const keyframeProps = Array.from($styles.get().values())
        .filter((decl) => decl.property.startsWith("@keyframes "))
        .map((decl) => decl.property)
        .sort();
      expect(keyframeProps).toEqual([
        "@keyframes fade-in",
        "@keyframes fade-out",
        "@keyframes slide-in-left",
        "@keyframes slide-out-left",
      ]);
    } finally {
      dialogSpy.mockRestore();
      restoreApi();
    }
  });

  test("prompts on differing Radix Global Root keyframes and applies cancel, ours, theirs, and keepBoth", async () => {
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.25,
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
    const setupCustomFadeIn = () => {
      $instances.set(
        new Map([
          [
            "bodyId",
            { type: "instance", id: "bodyId", component: "Body", children: [] },
          ],
        ])
      );
      $props.set(new Map());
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
      serverSyncStore.transactionManager.currentStack = [];
      serverSyncStore.transactionManager.undoneStack = [];
      serverSyncStore.popAll();
    };

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    try {
      // 1. Cancel aborts insertion without modifying instances or styles
      setupCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("cancel");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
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
      expect($instances.get().get("bodyId")?.children).toEqual([]);
      expect($styles.get().size).toBe(1);

      // 2. Keep existing ("ours") preserves customized fade-in and adds fade-out
      setupCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("ours");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect($instances.get().get("bodyId")?.children).toHaveLength(1);
      expect($styles.get().get(getStyleDeclKey(customFadeIn))).toEqual(
        customFadeIn
      );
      expect(
        Array.from($styles.get().values()).some(
          (decl) => decl.property === "@keyframes fade-out"
        )
      ).toBe(true);

      // 3. Use incoming ("theirs") replaces existing fade-in with template definition
      setupCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("theirs");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect($styles.get().get(getStyleDeclKey(customFadeIn))?.value).toEqual({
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
      });

      // 4. Keep both renames incoming fade-in -> fade-in-1, rewrites Sheet references, and undoes atomically
      setupCustomFadeIn();
      dialogSpy.mockResolvedValueOnce("keepBoth");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Sheet",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect($styles.get().get(getStyleDeclKey(customFadeIn))).toEqual(
        customFadeIn
      );
      expect(
        Array.from($styles.get().values()).some(
          (decl) => decl.property === "@keyframes fade-in-1"
        )
      ).toBe(true);
      const openSheetAnimationNameLists = Array.from($styles.get().values())
        .filter(
          (decl) =>
            decl.property === "animationName" &&
            decl.state === '[data-state="open"]'
        )
        .map((decl) =>
          Array.from(
            collectAnimationNamesInStyleValue("animation-name", decl.value)
          )
        );
      expect(openSheetAnimationNameLists).toContainEqual(["fade-in-1"]);
      expect(openSheetAnimationNameLists).toContainEqual([
        "fade-in-1",
        "slide-in-left",
      ]);

      serverSyncStore.undo();
      expect($instances.get().get("bodyId")?.children).toEqual([]);
      expect($styles.get()).toEqual(
        new Map([[getStyleDeclKey(customFadeIn), customFadeIn]])
      );
    } finally {
      dialogSpy.mockRestore();
      restoreApi();
    }
  });

  test("rejects disallowed MDX insertion without opening the keyframe conflict dialog", async () => {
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
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.25,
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
    $styles.set(new Map([[getStyleDeclKey(customFadeIn), customFadeIn]]));
    const instances = $instances.get();
    instances.get("bodyId")!.children = [{ type: "id", value: "block" }];
    instances.set("block", {
      type: "instance",
      id: "block",
      component: blockComponent,
      children: [{ type: "id", value: "mdx" }],
    });
    instances.set("mdx", {
      type: "instance",
      id: "mdx",
      component: blockBodyComponent,
      children: [],
    });
    $props.set(
      new Map([
        [
          "source",
          {
            id: "source",
            instanceId: "block",
            name: "src",
            type: "asset",
            value: "article",
          },
        ],
      ])
    );

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    const notify = vi
      .spyOn(builderApiTesting.api.toast, "error")
      .mockImplementation(() => "");
    try {
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["mdx", "block", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(dialogSpy).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledOnce();
    } finally {
      dialogSpy.mockRestore();
      notify.mockRestore();
      restoreApi();
    }
  });

  test("renders incoming Base breakpoint label instead of raw base in component insertion conflict dialog", async () => {
    const customFadeInValue: StyleDecl["value"] = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: 0.25 },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: { type: "unit", unit: "number", value: 1 },
          },
        },
      ],
    };
    const restoreApi = builderApiTesting.useLocalApi();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const renderAndCancelConflict = async ({
      breakpoints,
      existingBreakpointId,
    }: {
      breakpoints: WebstudioData["breakpoints"];
      existingBreakpointId: string;
    }) => {
      const existingStyle: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: existingBreakpointId,
        property: "@keyframes fade-in",
        value: customFadeInValue,
      };
      $instances.set(
        new Map([
          [
            "bodyId",
            { type: "instance", id: "bodyId", component: "Body", children: [] },
          ],
        ])
      );
      $props.set(new Map());
      $breakpoints.set(breakpoints);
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
      $styles.set(new Map([[getStyleDeclKey(existingStyle), existingStyle]]));
      act(() => {
        root.render(createElement(RootStyleConflictDialog));
      });
      const insertion = insertWebstudioComponentAt(
        "@webstudio-is/sdk-components-react-radix:Dialog",
        { parentSelector: ["bodyId"], position: "end" }
      );
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("@keyframes fade-in");
      });
      const dialogText = document.body.textContent ?? "";
      const cancelButton = Array.from(document.querySelectorAll("button")).find(
        (button) => button.textContent === "Cancel"
      );
      expect(cancelButton).toBeDefined();
      act(() => {
        cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await expect(insertion).resolves.toBe(false);
      return dialogText;
    };

    try {
      // 1. Project Base breakpoint has a generated ID (not "base"): matches existing Base without showing "Base → base"
      const sameBaseText = await renderAndCancelConflict({
        breakpoints: new Map([
          ["project-base", { id: "project-base", label: "Base" }],
        ]),
        existingBreakpointId: "project-base",
      });
      expect(sameBaseText).toContain("@keyframes fade-in (Base):");
      expect(sameBaseText).not.toContain("(Base → base)");

      // 2. Existing conflict is on Mobile while project has generated Base ID: renders "Mobile → Base"
      const crossBreakpointText = await renderAndCancelConflict({
        breakpoints: new Map([
          ["project-base", { id: "project-base", label: "Base" }],
          ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ]),
        existingBreakpointId: "mobile",
      });
      expect(crossBreakpointText).toContain(
        "@keyframes fade-in (Mobile → Base):"
      );
      expect(crossBreakpointText).not.toContain("Mobile → base");

      // 3. Project has no Base breakpoint yet (only Mobile): incoming template's empty-label Base renders as "Base"
      const missingBaseText = await renderAndCancelConflict({
        breakpoints: new Map([
          ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ]),
        existingBreakpointId: "mobile",
      });
      expect(missingBaseText).toContain("@keyframes fade-in (Mobile → Base):");
      expect(missingBaseText).not.toContain("Mobile → base");
    } finally {
      act(() => root.unmount());
      container.remove();
      restoreApi();
    }
  });

  test("aborts Radix insertion when project, page, or target parent changes while dialog is open", async () => {
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.25,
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
    const setupScenario = () => {
      $project.set({ id: "project-1" } as Project);
      $pages.set(
        createDefaultPages({
          homePageId: "homePageId",
          rootInstanceId: "bodyId",
        })
      );
      selectPage("homePageId");
      $instances.set(
        new Map([
          [
            "bodyId",
            {
              type: "instance",
              id: "bodyId",
              component: "Body",
              children: [{ type: "id", value: "boxId" }],
            },
          ],
          [
            "boxId",
            { type: "instance", id: "boxId", component: "Box", children: [] },
          ],
        ])
      );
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
    };

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    const notify = vi
      .spyOn(builderApiTesting.api.toast, "error")
      .mockImplementation(() => "");
    try {
      // 1. Project switches while dialog is open
      setupScenario();
      dialogSpy.mockImplementationOnce(async () => {
        $project.set({ id: "project-2" } as Project);
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["boxId", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect($instances.get().get("boxId")?.children).toEqual([]);

      // 2. Selected page switches while dialog is open
      setupScenario();
      dialogSpy.mockImplementationOnce(async () => {
        $selectedPageId.set("otherPageId");
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["boxId", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect($instances.get().get("boxId")?.children).toEqual([]);

      // 3. Target parent is deleted while dialog is open
      setupScenario();
      dialogSpy.mockImplementationOnce(async () => {
        const nextInstances = new Map($instances.get());
        nextInstances.delete("boxId");
        $instances.set(nextInstances);
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["boxId", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(notify).toHaveBeenCalledWith(
        "Cannot insert: the target no longer exists."
      );

      // 4. Target parent is reparented under a different ancestor while dialog is open
      setupScenario();
      notify.mockClear();
      dialogSpy.mockImplementationOnce(async () => {
        const nextInstances = new Map($instances.get());
        nextInstances.set("otherSectionId", {
          type: "instance",
          id: "otherSectionId",
          component: "Box",
          children: [{ type: "id", value: "boxId" }],
        });
        nextInstances.set("bodyId", {
          type: "instance",
          id: "bodyId",
          component: "Body",
          children: [{ type: "id", value: "otherSectionId" }],
        });
        $instances.set(nextInstances);
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["boxId", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(notify).toHaveBeenCalledWith(
        "Cannot insert: the target no longer exists."
      );
      expect($instances.get().get("boxId")?.children).toEqual([]);

      // 5. Selected page root instance changes while dialog is open
      setupScenario();
      notify.mockClear();
      dialogSpy.mockImplementationOnce(async () => {
        $pages.set(
          createDefaultPages({
            homePageId: "homePageId",
            rootInstanceId: "otherBodyId",
          })
        );
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["boxId", "bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(notify).toHaveBeenCalledWith(
        "Cannot insert: the target no longer exists."
      );
      expect($instances.get().get("boxId")?.children).toEqual([]);
    } finally {
      dialogSpy.mockRestore();
      notify.mockRestore();
      restoreApi();
    }
  });

  test("preserves pre-existing component animation references when Keep both renames incoming Radix keyframes", async () => {
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.25,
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
    const existingAnimatedDecl = {
      styleSourceId: "existing-box-local",
      breakpointId: "base",
      property: "animationName" as const,
      value: { type: "unparsed" as const, value: "fade-in" },
    };

    $instances.set(
      new Map([
        [
          "bodyId",
          {
            type: "instance",
            id: "bodyId",
            component: "Body",
            children: [{ type: "id", value: "existingAnimatedBox" }],
          },
        ],
        [
          "existingAnimatedBox",
          {
            type: "instance",
            id: "existingAnimatedBox",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
    $styleSources.set(
      new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["existing-box-local", { type: "local", id: "existing-box-local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        [
          "existingAnimatedBox",
          {
            instanceId: "existingAnimatedBox",
            values: ["existing-box-local"],
          },
        ],
      ])
    );
    $styles.set(
      new Map<string, StyleDecl>([
        [getStyleDeclKey(customFadeIn), customFadeIn],
        [getStyleDeclKey(existingAnimatedDecl), existingAnimatedDecl],
      ])
    );

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi
      .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
      .mockResolvedValueOnce("keepBoth");
    try {
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);

      // Existing component continues referencing the original fade-in keyframe
      expect($styles.get().get(getStyleDeclKey(existingAnimatedDecl))).toEqual(
        existingAnimatedDecl
      );
      expect($styles.get().get(getStyleDeclKey(customFadeIn))).toEqual(
        customFadeIn
      );
      expect(
        Array.from($styles.get().values()).some(
          (decl) => decl.property === "@keyframes fade-in-1"
        )
      ).toBe(true);

      // Newly inserted component references the renamed fade-in-1 definition
      const insertedOpenAnimationNames = Array.from($styles.get().values())
        .filter(
          (decl) =>
            decl.styleSourceId !== "existing-box-local" &&
            decl.property === "animationName" &&
            decl.state === '[data-state="open"]'
        )
        .flatMap((decl) =>
          Array.from(
            collectAnimationNamesInStyleValue("animation-name", decl.value)
          )
        );
      expect(insertedOpenAnimationNames.length).toBeGreaterThan(0);
      expect(
        insertedOpenAnimationNames.every((name) => name === "fade-in-1")
      ).toBe(true);
    } finally {
      dialogSpy.mockRestore();
      restoreApi();
    }
  });

  test("does not open conflict dialog or commit on read-only page templates", async () => {
    const previousBuilderMode = $builderMode.get();
    const previousAuthPermit = $authPermit.get();
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.25,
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
    const pages = createDefaultPages({
      homePageId: "homePageId",
      rootInstanceId: "homeBodyId",
    });
    pages.pageTemplates = new Map([
      [
        "templatePageId",
        {
          id: "templatePageId",
          name: "Article Template",
          title: "Article Template",
          rootInstanceId: "bodyId",
          meta: {},
          pageTemplate: true,
        },
      ],
    ]);
    $pages.set(pages);
    selectPage("templatePageId");
    $instances.set(
      new Map([
        [
          "bodyId",
          { type: "instance", id: "bodyId", component: "Body", children: [] },
        ],
      ])
    );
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

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    try {
      // 1. Read-only page template before prompt: dialog never opens
      $builderMode.set("design");
      $authPermit.set("edit");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(dialogSpy).not.toHaveBeenCalled();
      expect($instances.get().get("bodyId")?.children).toEqual([]);

      // 2. Template becomes read-only while dialog is open: aborts cleanly without committing
      $authPermit.set("own");
      dialogSpy.mockImplementationOnce(async () => {
        $authPermit.set("edit");
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(dialogSpy).toHaveBeenCalledTimes(1);
      expect($instances.get().get("bodyId")?.children).toEqual([]);
      expect($styles.get().size).toBe(1);
    } finally {
      $builderMode.set(previousBuilderMode);
      $authPermit.set(previousAuthPermit);
      dialogSpy.mockRestore();
      restoreApi();
    }
  });

  test("re-prompts when conflicting Global Root keyframes change while dialog is open, ignores unrelated keyframes, and aborts when dialog is unavailable", async () => {
    const createFadeKeyframes = (from: number, to: number) => ({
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
    const customFadeIn = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: createFadeKeyframes(0.25, 1),
    };
    const customFadeOut = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-out" as const,
      value: createFadeKeyframes(0.8, 0),
    };
    const unrelatedSpin = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes spin" as const,
      value: createFadeKeyframes(0.1, 0.9),
    };
    const setupScenario = () => {
      $project.set({ id: "project-1" } as Project);
      $pages.set(
        createDefaultPages({
          homePageId: "homePageId",
          rootInstanceId: "bodyId",
        })
      );
      selectPage("homePageId");
      $instances.set(
        new Map([
          [
            "bodyId",
            {
              type: "instance",
              id: "bodyId",
              component: "Body",
              children: [],
            },
          ],
        ])
      );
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
    };

    const restoreApi = builderApiTesting.useLocalApi();
    const dialogSpy = vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    );
    try {
      // 1. A newly conflicting keyframe (fade-out) added while dialog is open re-prompts with both conflicts
      setupScenario();
      dialogSpy
        .mockImplementationOnce(async () => {
          const nextStyles = new Map($styles.get());
          nextStyles.set(getStyleDeclKey(customFadeOut), customFadeOut);
          $styles.set(nextStyles);
          return "theirs";
        })
        .mockResolvedValueOnce("ours");

      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect(dialogSpy).toHaveBeenCalledTimes(2);
      expect(
        dialogSpy.mock.calls[0]?.[0].map((c) => c.incomingStyle.property)
      ).toEqual(["@keyframes fade-in"]);
      expect(
        dialogSpy.mock.calls[1]?.[0].map((c) => c.incomingStyle.property)
      ).toEqual(["@keyframes fade-in", "@keyframes fade-out"]);
      // Second prompt chose "ours", so neither fade-in nor fade-out was overwritten by stale first choice ("theirs")
      expect($styles.get().get(getStyleDeclKey(customFadeIn))).toEqual(
        customFadeIn
      );
      expect($styles.get().get(getStyleDeclKey(customFadeOut))).toEqual(
        customFadeOut
      );

      // 2. Conflict resolved remotely while dialog is open proceeds without re-prompting or overwriting
      setupScenario();
      dialogSpy.mockClear();
      dialogSpy.mockImplementationOnce(async () => {
        const nextStyles = new Map($styles.get());
        nextStyles.delete(getStyleDeclKey(customFadeIn));
        $styles.set(nextStyles);
        return "ours";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect(dialogSpy).toHaveBeenCalledTimes(1);
      expect($styles.get().get(getStyleDeclKey(customFadeIn))?.value).toEqual(
        createFadeKeyframes(0, 1)
      );

      // 3. Unrelated keyframe change while dialog is open does not trigger a re-prompt
      setupScenario();
      dialogSpy.mockClear();
      dialogSpy.mockImplementationOnce(async () => {
        const nextStyles = new Map($styles.get());
        nextStyles.set(getStyleDeclKey(unrelatedSpin), unrelatedSpin);
        $styles.set(nextStyles);
        return "keepBoth";
      });
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(true);
      expect(dialogSpy).toHaveBeenCalledTimes(1);
      expect($styles.get().get(getStyleDeclKey(unrelatedSpin))).toEqual(
        unrelatedSpin
      );

      // 4. Adding a responsive variant to the conflicting keyframe while dialog is open re-prompts
      setupScenario();
      dialogSpy.mockClear();
      $breakpoints.set(
        new Map([
          ["base", { id: "base", label: "Base" }],
          ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ])
      );
      const mobileFadeIn = {
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes fade-in" as const,
        value: createFadeKeyframes(0.6, 1),
      };
      dialogSpy
        .mockImplementationOnce(async () => {
          const nextStyles = new Map($styles.get());
          nextStyles.set(getStyleDeclKey(mobileFadeIn), mobileFadeIn);
          $styles.set(nextStyles);
          return "theirs";
        })
        .mockResolvedValueOnce("cancel");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(false);
      expect(dialogSpy).toHaveBeenCalledTimes(2);
      expect($styles.get().get(getStyleDeclKey(mobileFadeIn))).toEqual(
        mobileFadeIn
      );

      // 5. Null result from unavailable builderApi aborts cleanly without mutating state
      setupScenario();
      dialogSpy.mockClear();
      dialogSpy.mockResolvedValueOnce(null as unknown as "cancel");
      expect(
        await insertWebstudioComponentAt(
          "@webstudio-is/sdk-components-react-radix:Dialog",
          { parentSelector: ["bodyId"], position: "end" }
        )
      ).toBe(false);
      expect($instances.get().get("bodyId")?.children).toEqual([]);
      expect($styles.get().size).toBe(1);
    } finally {
      dialogSpy.mockRestore();
      restoreApi();
    }
  });
});

describe("find closest insertable", () => {
  const newBoxFragment = createFragment({
    children: [{ type: "id", value: "newBoxId" }],
    instances: [
      { type: "instance", id: "newBoxId", component: "Box", children: [] },
    ],
  });

  beforeEach(() => {
    $pages.set(
      createDefaultPages({
        homePageId: "homePageId",
        rootInstanceId: "",
      })
    );
    $selectedPageId.set("homePageId");
    selectInstance(["collectionId[1]", "collectionId", "bodyId"]);
    $registeredComponentMetas.set(defaultMetasMap);
  });

  test("returns undefined without a selected page", () => {
    $selectedPageId.set(undefined);

    expect(findClosestInsertable(newBoxFragment)).toBeUndefined();
  });

  test("puts in the end if closest instance is container", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="boxId">
          <Paragraph ws:id="paragraphId">
            <Bold ws:id="boldId"></Bold>
          </Paragraph>
        </Box>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["boxId", "bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["boxId", "bodyId"],
      position: "end",
    });
  });

  test("puts in the end of root instance", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Paragraph ws:id="paragraphId"></Paragraph>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["bodyId"],
      position: "end",
    });
  });

  test("puts in the end of root instance when page root only has text", () => {
    const { instances } = renderData(<Body ws:id="bodyId">text</Body>);
    $instances.set(instances);
    selectInstance(["bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["bodyId"],
      position: "end",
    });
  });

  test("finds closest container and puts after its child within selection", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Paragraph ws:id="paragraphId">
          <Bold ws:id="boldId"></Bold>
        </Paragraph>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["boldId", "paragraphId", "bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["bodyId"],
      position: 1,
    });
  });

  test("finds closest container that doesn't have an expression as a child", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="box1Id"></Box>
        <Paragraph ws:id="paragraphId">{expression`"bla"`}</Paragraph>
        <Box ws:id="box2Id"></Box>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["paragraphId", "bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["bodyId"],
      position: 2,
    });
  });

  test("finds closest container without textual placeholder", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Paragraph ws:id="paragraphId"></Paragraph>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["paragraphId", "bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["bodyId"],
      position: 1,
    });
  });

  test("finds closest container even with when parent has placeholder", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <Paragraph ws:id="paragraphId">
          <Image ws:id="imageId"></Image>
        </Paragraph>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["imageId", "paragraphId", "bodyId"]);
    expect(
      findClosestInsertable(renderTemplate(<Box ws:tag="span"></Box>))
    ).toEqual({
      parentSelector: ["paragraphId", "bodyId"],
      position: 1,
    });
  });

  test("forbids inserting into :root", () => {
    const { instances } = renderData(<Body ws:id="bodyId"></Body>);
    $instances.set(instances);
    selectInstance([":root"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual(undefined);
  });

  test("allow inserting into collection item", () => {
    const { instances } = renderData(
      <Body ws:id="bodyId">
        <ws.collection ws:id="collectionId">
          <Box ws:id="boxId"></Box>
        </ws.collection>
      </Body>
    );
    $instances.set(instances);
    selectInstance(["collectionId[1]", "collectionId", "bodyId"]);
    expect(findClosestInsertable(newBoxFragment)).toEqual({
      parentSelector: ["collectionId", "bodyId"],
      position: "end",
    });
  });

  test("prevents inserting list item in body when validation fails", () => {
    const { instances } = renderData(<Body ws:id="bodyId"></Body>);
    $instances.set(instances);
    selectInstance(["bodyId"]);
    const newListItemFragment = renderTemplate(
      <ListItem ws:id="newListItemId"></ListItem>
    );
    expect(findClosestInsertable(newListItemFragment)).toBeUndefined();
  });
});

describe("getComponentTemplateData", () => {
  test("returns registered template data when available", () => {
    const template = createFragment({
      children: [{ type: "id", value: "template-root" }],
      instances: [
        {
          type: "instance",
          id: "template-root",
          component: "Box",
          children: [],
        },
      ],
    });
    $registeredTemplates.set(
      new Map([
        [
          "Template",
          {
            category: "general",
            order: 0,
            template,
          },
        ],
      ])
    );

    expect(getComponentTemplateData("Template")).toBe(template);
  });

  test("builds fallback fragment for component names", () => {
    $registeredTemplates.set(new Map());

    const fragment = getComponentTemplateData("Box");

    expect(fragment.children).toEqual([
      { type: "id", value: expect.any(String) },
    ]);
    expect(fragment.instances).toEqual([
      {
        type: "instance",
        id: fragment.children[0].value,
        component: "Box",
        children: [],
      },
    ]);
  });
});

test("binds an Image template source to an asset without mutating the template", () => {
  const template = createFragment({
    children: [{ type: "id", value: "image" }],
    instances: [
      { type: "instance", id: "image", component: "Image", children: [] },
    ],
    props: [
      {
        id: "source",
        instanceId: "image",
        name: "src",
        type: "string",
        value: "placeholder.png",
      },
      {
        id: "alt",
        instanceId: "image",
        name: "alt",
        type: "string",
        value: "Placeholder",
      },
    ],
  });
  $registeredTemplates.set(
    new Map([["Image", { category: "media", order: 0, template }]])
  );

  const fragment = getImageAssetFragment("asset-id");

  expect(fragment.props).toEqual([
    {
      id: "source",
      instanceId: "image",
      name: "src",
      type: "asset",
      value: "asset-id",
    },
    template.props[1],
  ]);
  expect(template.props[0]).toEqual(
    expect.objectContaining({ type: "string", value: "placeholder.png" })
  );
});

test("get undefined instead of instance path when no instances found", () => {
  expect(getInstancePath(["boxId"], new Map())).toEqual(undefined);
});

describe("insertWebstudioFragmentAt with conflictResolution", () => {
  beforeEach(() => {
    $project.set({ id: "project-id" } as Project);
  });

  test("uses conflictResolution='theirs' by default (creates new token with suffix)", async () => {
    // Existing project with a "primary" token (used by existing-box)
    const data = renderData(
      <Body ws:id="body">
        <Box
          ws:id="existing-box"
          ws:tokens={[
            token(
              "primary",
              css`
                color: blue;
              `
            ),
          ]}
        ></Box>
      </Body>
    );

    // Create fragment with token that has same name but different styles
    const fragment = renderTemplate(
      <ws.element
        ws:id="box"
        ws:tag="div"
        ws:tokens={[
          token(
            "primary",
            css`
              color: red;
            `
          ),
        ]}
      ></ws.element>
    );

    setDataStores(data);
    const pages = createDefaultPages({ rootInstanceId: "body" });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    selectInstance(["body"]);

    // Insert without explicit conflictResolution (defaults to "theirs")
    await insertWebstudioFragmentAt(fragment, {
      parentSelector: ["body"],
      position: "end",
    });

    // The existing token should still have blue color (unchanged)
    const styles = Array.from($styles.get().values());
    const styleSources = Array.from($styleSources.get().values());
    const existingToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary"
    );
    const existingTokenStyle = styles.find(
      (s) =>
        s.styleSourceId === existingToken?.id &&
        s.property === "color" &&
        s.breakpointId === "base"
    );
    expect(existingTokenStyle?.value).toEqual({
      type: "keyword",
      value: "blue",
    });

    // A new token "primary-1" should be created with red color
    const newToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary-1"
    );
    expect(newToken).toBeDefined();
    const newTokenStyle = styles.find(
      (s) =>
        s.styleSourceId === newToken?.id &&
        s.property === "color" &&
        s.breakpointId === "base"
    );
    expect(newTokenStyle?.value).toEqual({ type: "keyword", value: "red" });
  });

  test("uses conflictResolution='ours' to keep existing token styles", async () => {
    // Existing project with a "primary" token (used by existing-box)
    const data = renderData(
      <Body ws:id="body">
        <Box
          ws:id="existing-box"
          ws:tokens={[
            token(
              "primary",
              css`
                color: blue;
              `
            ),
          ]}
        ></Box>
      </Body>
    );

    const fragment = renderTemplate(
      <ws.element
        ws:id="box"
        ws:tag="div"
        ws:tokens={[
          token(
            "primary",
            css`
              color: red;
            `
          ),
        ]}
      ></ws.element>
    );

    setDataStores(data);
    const pages = createDefaultPages({ rootInstanceId: "body" });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    selectInstance(["body"]);

    // Insert with conflictResolution="ours" to keep existing styles
    await insertWebstudioFragmentAt(
      fragment,
      {
        parentSelector: ["body"],
        position: "end",
      },
      "ours"
    );

    // The existing token should still have blue color (kept original)
    const styles = Array.from($styles.get().values());
    const styleSources = Array.from($styleSources.get().values());
    const existingToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary"
    );
    const primaryTokenStyle = styles.find(
      (s) =>
        s.styleSourceId === existingToken?.id &&
        s.property === "color" &&
        s.breakpointId === "base"
    );
    expect(primaryTokenStyle?.value).toEqual({
      type: "keyword",
      value: "blue",
    });

    // No new token should be created
    const newToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary-1"
    );
    expect(newToken).toBeUndefined();
  });

  test("uses conflictResolution='merge' to merge styles (theirs overrides)", async () => {
    // Existing project with a "primary" token that has color and fontSize
    const data = renderData(
      <Body ws:id="body">
        <Box
          ws:id="existing-box"
          ws:tokens={[
            token(
              "primary",
              css`
                color: blue;
                font-size: 16px;
              `
            ),
          ]}
        ></Box>
      </Body>
    );

    // Fragment with same "primary" token but different color and new property
    const fragment = renderTemplate(
      <ws.element
        ws:id="box"
        ws:tag="div"
        ws:tokens={[
          token(
            "primary",
            css`
              color: red;
              font-weight: bold;
            `
          ),
        ]}
      ></ws.element>
    );

    setDataStores(data);
    const pages = createDefaultPages({ rootInstanceId: "body" });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    selectInstance(["body"]);

    // Insert with conflictResolution="merge"
    await insertWebstudioFragmentAt(
      fragment,
      {
        parentSelector: ["body"],
        position: "end",
      },
      "merge"
    );

    // The existing token should now have red color (overridden by fragment)
    const styles = Array.from($styles.get().values());
    const styleSources = Array.from($styleSources.get().values());
    const existingToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary"
    );
    const colorStyle = styles.find(
      (s) =>
        s.styleSourceId === existingToken?.id &&
        s.property === "color" &&
        s.breakpointId === "base"
    );
    expect(colorStyle?.value).toEqual({ type: "keyword", value: "red" });

    // fontSize should still be there (not in fragment, so kept)
    const fontSizeStyle = styles.find(
      (s) =>
        s.styleSourceId === existingToken?.id &&
        s.property === "fontSize" &&
        s.breakpointId === "base"
    );
    expect(fontSizeStyle?.value).toEqual({
      type: "unit",
      value: 16,
      unit: "px",
    });

    // fontWeight should be added from fragment
    const fontWeightStyle = styles.find(
      (s) =>
        s.styleSourceId === existingToken?.id &&
        s.property === "fontWeight" &&
        s.breakpointId === "base"
    );
    expect(fontWeightStyle?.value).toEqual({ type: "keyword", value: "bold" });

    // No new token should be created
    const newToken = styleSources.find(
      (s) => s.type === "token" && s.name === "primary-1"
    );
    expect(newToken).toBeUndefined();
  });

  test("does not hardcode rootStyleConflictResolution to 'theirs' for fragments with conflicting root styles", () => {
    const data = renderData(<Body ws:id="body" />);
    data.styleSources.set("root-local", { type: "local", id: "root-local" });
    data.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingBrand = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--brand" as const,
      value: { type: "keyword" as const, value: "blue" },
    };
    data.styles.set("root-local:base:--brand:", existingBrand);
    setDataStores(data);
    const pages = createDefaultPages({ rootInstanceId: "body" });
    $pages.set(pages);
    $selectedPageId.set(pages.homePageId);
    selectInstance(["body"]);

    const fragment: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        {
          type: "instance",
          id: "box",
          component: elementComponent,
          tag: "div",
          children: [],
        },
      ],
      props: [],
      assets: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: "base", label: "Base" }],
      styleSources: [{ type: "local", id: "incoming-root" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-root"] },
      ],
      styles: [
        {
          styleSourceId: "incoming-root",
          breakpointId: "base",
          property: "--brand",
          value: { type: "keyword", value: "red" },
        },
      ],
    };

    // Without explicit rootStyleConflictResolution, conflicting :root styles must not silently overwrite target
    expect(() =>
      insertWebstudioFragmentAt(fragment, {
        parentSelector: ["body"],
        position: "end",
      })
    ).toThrow(/rootStyleConflictResolution/);
    expect($styles.get().get("root-local:base:--brand:")?.value).toEqual({
      type: "keyword",
      value: "blue",
    });

    // Tokens-only fragment with conflicting :root styles must also require explicit resolution
    const tokensOnlyFragment: WebstudioFragment = {
      ...fragment,
      children: [],
      instances: [],
    };
    expect(() => insertWebstudioFragmentAt(tokensOnlyFragment)).toThrow(
      /rootStyleConflictResolution/
    );
    expect($styles.get().get("root-local:base:--brand:")?.value).toEqual({
      type: "keyword",
      value: "blue",
    });

    // Explicit rootStyleConflictResolution: "ours" preserves existing :root value
    expect(
      insertWebstudioFragmentAt(
        fragment,
        { parentSelector: ["body"], position: "end" },
        undefined,
        { rootStyleConflictResolution: "ours" }
      )
    ).toBe(true);
    expect($styles.get().get("root-local:base:--brand:")?.value).toEqual({
      type: "keyword",
      value: "blue",
    });

    // Explicit rootStyleConflictResolution: "theirs" applies incoming :root value
    expect(
      insertWebstudioFragmentAt(
        fragment,
        { parentSelector: ["body"], position: "end" },
        undefined,
        { rootStyleConflictResolution: "theirs" }
      )
    ).toBe(true);
    expect($styles.get().get("root-local:base:--brand:")?.value).toEqual({
      type: "keyword",
      value: "red",
    });
  });
});
