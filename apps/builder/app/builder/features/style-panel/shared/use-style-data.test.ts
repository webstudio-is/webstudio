import { $ephemeralStyles } from "~/canvas/stores";
import { enableMapSet } from "immer";
import { describe, expect, test } from "vitest";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import {
  $selectedModeIds,
  clearSelectedModes,
  $selectedBreakpointId,
  $selectedStyleState,
  $selectedStyleSources,
} from "~/shared/nano-states";
import { createDefaultPages } from "@webstudio-is/project-build";
import { $breakpoints, $pages } from "~/shared/sync/data-stores";
import {
  $projectSettings,
  $assets,
  $dataSources,
  $instances,
  $props,
  $resources,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { $selectedPageId, selectInstance } from "~/shared/nano-states";
import {
  updateProperties,
  createBatchUpdate,
  deleteProperty,
  setProperty,
} from "./use-style-data";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  rootComponent,
  type StyleDecl,
} from "@webstudio-is/sdk";

enableMapSet();
registerContainers();

const setupBaseStores = () => {
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  const pages = createDefaultPages({ rootInstanceId: "body" });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(
    new Map([
      [
        "body",
        { type: "instance", id: "body", component: "Body", children: [] },
      ],
    ])
  );
  $props.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $assets.set(new Map());
  selectInstance(["body"]);
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $selectedBreakpointId.set("base");
  $selectedStyleState.set(undefined);
  $styles.set(new Map());
};

const setupSelection = (styleSource: {
  id: string;
  type: "token";
  name: string;
  locked?: true;
}) => {
  setupBaseStores();
  $styleSources.set(new Map([[styleSource.id, styleSource]]));
  $styleSourceSelections.set(
    new Map([
      [
        "body",
        {
          instanceId: "body",
          values: [styleSource.id],
        },
      ],
    ])
  );
  $selectedStyleSources.set(new Map([["body", styleSource.id]]));
};

const invalidState = "::-webkit-search-cancel-button";
const createInvalidStyleDecl = (styleSourceId: string): StyleDecl => ({
  breakpointId: "base",
  styleSourceId,
  property: "color",
  state: invalidState,
  value: { type: "keyword", value: "red" },
});

describe("use-style-data", () => {
  test("does not write styles for locked tokens", () => {
    setupSelection({
      id: "token1",
      type: "token",
      name: "Primary",
      locked: true,
    });

    setProperty("color")({ type: "keyword", value: "red" });

    expect($styles.get().size).toBe(0);
  });

  test("does not delete styles for locked tokens", () => {
    setupSelection({
      id: "token1",
      type: "token",
      name: "Primary",
      locked: true,
    });

    const styleDecl: StyleDecl = {
      breakpointId: "base",
      styleSourceId: "token1",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    $styles.set(new Map([[getStyleDeclKey(styleDecl), styleDecl]]));

    deleteProperty("color");

    expect(Array.from($styles.get().values())).toEqual([styleDecl]);
  });

  test("writes styles for unlocked tokens", () => {
    setupSelection({
      id: "token1",
      type: "token",
      name: "Primary",
    });

    setProperty("color")({ type: "keyword", value: "red" });

    expect(Array.from($styles.get().values())).toEqual([
      {
        breakpointId: "base",
        styleSourceId: "token1",
        property: "color",
        value: { type: "keyword", value: "red" },
        listed: undefined,
        state: undefined,
      },
    ]);
  });

  test("deletes an existing token declaration with an invalid state", () => {
    setupSelection({ id: "token1", type: "token", name: "Primary" });
    const styleDecl = createInvalidStyleDecl("token1");
    $styles.set(new Map([[getStyleDeclKey(styleDecl), styleDecl]]));
    $selectedStyleState.set(invalidState);

    deleteProperty("color");

    expect($styles.get().size).toBe(0);
  });

  test("deletes an existing local declaration with an invalid state", () => {
    setupBaseStores();
    const styleDecl = createInvalidStyleDecl("local1");
    $styleSources.set(
      new Map([["local1", { id: "local1", type: "local" as const }]])
    );
    $styleSourceSelections.set(
      new Map([["body", { instanceId: "body", values: ["local1"] }]])
    );
    $selectedStyleSources.set(new Map());
    $styles.set(new Map([[getStyleDeclKey(styleDecl), styleDecl]]));
    $selectedStyleState.set(invalidState);

    deleteProperty("color");

    expect($styles.get().size).toBe(0);
  });

  test("the first local style is scoped in preview and on save and undoes with its source", () => {
    setupBaseStores();
    $styleSources.set(new Map());
    $styleSourceSelections.set(new Map());
    $selectedStyleSources.set(new Map());
    $styles.set(new Map());
    const previous = $projectSettings.get();
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        modes: [{ id: "dark", name: "theme", value: "dark" }],
        collections: [],
        variableGroups: [],
        siteModeIds: [],
      },
    });
    $selectedModeIds.set(["dark"]);
    const batch = createBatchUpdate();
    batch.setProperty("color")({ type: "keyword", value: "white" });
    batch.publish({ isEphemeral: true });
    expect($ephemeralStyles.get()[0]?.modes).toEqual(["dark"]);
    batch.setProperty("color")({ type: "keyword", value: "white" });
    batch.publish();
    clearSelectedModes();
    $projectSettings.set(previous);
    const [styleSourceId] = $styleSourceSelections.get().get("body")!.values;
    const key = {
      styleSourceId,
      breakpointId: "base",
      property: "color",
    } as const;
    expect($styles.get().has(getStyleDeclKey(key))).toBe(false);
    expect(
      $styles.get().get(getStyleDeclKey({ ...key, modes: ["dark"] }))?.value
    ).toEqual({ type: "keyword", value: "white" });
    serverSyncStore.undo();
    expect($styles.get().size).toBe(0);
    expect($styleSources.get().size).toBe(0);
    expect($styleSourceSelections.get().size).toBe(0);
  });

  test("writes styles for implicit local source through runtime generated ids", () => {
    setupBaseStores();
    $styleSources.set(new Map());
    $styleSourceSelections.set(new Map());
    $selectedStyleSources.set(new Map());

    setProperty("color")({ type: "keyword", value: "red" });

    const styleSources = Array.from($styleSources.get().values());
    expect(styleSources).toEqual([
      expect.objectContaining({
        type: "local",
        id: expect.any(String),
      }),
    ]);
    const localStyleSourceId = styleSources[0]?.id;
    expect($styleSourceSelections.get().get("body")).toEqual({
      instanceId: "body",
      values: [localStyleSourceId],
    });
    expect(Array.from($styles.get().values())).toEqual([
      {
        breakpointId: "base",
        styleSourceId: localStyleSourceId,
        property: "color",
        value: { type: "keyword", value: "red" },
        listed: undefined,
        state: undefined,
      },
    ]);
  });

  test("previews, saves and resets a group of sides together", () => {
    setupSelection({ id: "token1", type: "token", name: "Primary" });
    const sides = ["left", "right"] as const;
    const value = { type: "unit", value: 12, unit: "px" } as const;
    updateProperties(sides, value, { isEphemeral: true });
    expect($ephemeralStyles.get().map((style) => style.property)).toEqual(
      sides
    );
    expect($styles.get().size).toBe(0);
    updateProperties(sides, value);
    expect($ephemeralStyles.get()).toEqual([]);
    const saved = Array.from($styles.get().values());
    expect(saved.map((style) => style.property)).toEqual(sides);
    updateProperties(sides, undefined);
    expect($styles.get().size).toBe(0);
    serverSyncStore.undo();
    expect(Array.from($styles.get().values())).toEqual(saved);
  });

  test("commits mixed batch updates in one undoable transaction", () => {
    setupSelection({ id: "token1", type: "token", name: "Primary" });
    const color: StyleDecl = {
      breakpointId: "base",
      styleSourceId: "token1",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    $styles.set(new Map([[getStyleDeclKey(color), color]]));

    const batch = createBatchUpdate();
    batch.deleteProperty("color");
    batch.setProperty("display")({ type: "keyword", value: "grid" });
    batch.publish();

    expect(Array.from($styles.get().values())).toEqual([
      expect.objectContaining({
        property: "display",
        value: { type: "keyword", value: "grid" },
      }),
    ]);
    serverSyncStore.undo();
    expect(Array.from($styles.get().values())).toEqual([color]);
  });

  test("routes Global Root updates and deletions to the selected local style source when multiple local sources exist", () => {
    setupBaseStores();
    $instances.set(
      new Map([
        ...$instances.get(),
        [
          ROOT_INSTANCE_ID,
          {
            type: "instance",
            id: ROOT_INSTANCE_ID,
            component: rootComponent,
            children: [{ type: "id", value: "body" }],
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([
        ["root-local-1", { id: "root-local-1", type: "local" as const }],
        ["root-local-2", { id: "root-local-2", type: "local" as const }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local-1", "root-local-2"],
          },
        ],
      ])
    );
    const existingOnFirst: StyleDecl = {
      breakpointId: "base",
      styleSourceId: "root-local-1",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
        ],
      },
    };
    const existingOnSecond: StyleDecl = {
      breakpointId: "base",
      styleSourceId: "root-local-2",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
          },
        ],
      },
    };
    $styles.set(
      new Map([
        [getStyleDeclKey(existingOnFirst), existingOnFirst],
        [getStyleDeclKey(existingOnSecond), existingOnSecond],
      ])
    );
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local-2"]]));

    const updatedValue = {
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
      ],
    };
    setProperty("@keyframes fadeIn")(updatedValue, { stateless: true });

    expect($styles.get().get(getStyleDeclKey(existingOnFirst))?.value).toEqual(
      existingOnFirst.value
    );
    expect($styles.get().get(getStyleDeclKey(existingOnSecond))?.value).toEqual(
      updatedValue
    );

    deleteProperty("@keyframes fadeIn", { stateless: true });

    expect($styles.get().has(getStyleDeclKey(existingOnFirst))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(existingOnSecond))).toBe(false);
  });
});
