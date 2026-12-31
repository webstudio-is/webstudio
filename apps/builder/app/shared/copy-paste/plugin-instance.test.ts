import { afterAll, afterEach, describe, test, expect, vi } from "vitest";
import { enableMapSet } from "immer";
import { globalProgress, toast } from "@webstudio-is/design-system";
import type {
  Asset,
  Instance,
  Instances,
  Prop,
  Props,
  DataSource,
  DataSources,
  Resource,
  Resources,
  StyleDecl,
} from "@webstudio-is/sdk";
import {
  animationVariableId,
  encodeDataSourceVariable,
  collectionComponent,
  coreMetas,
  elementComponent,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  blockTemplateComponent,
  blockComponent,
  portalComponent,
} from "@webstudio-is/sdk";
import type { Project } from "@webstudio-is/project";
import * as baseComponentMetas from "@webstudio-is/sdk-components-react/metas";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import { registerContainers } from "../sync/sync-stores";
import { $registeredComponentMetas } from "../nano-states";
import {
  $breakpoints,
  $dataSources,
  $assets,
  $instances,
  $pages,
  $project,
  $props,
  $resources,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { instanceText } from "./plugin-instance";
import { createDefaultPages } from "@webstudio-is/project-build";
import { selectInstance, selectInstances } from "~/shared/nano-states";
import { $allSelectedInstanceSelectors } from "~/shared/nano-states";
import { $selectedPageId } from "../nano-states/pages";
import * as instanceMutationUtils from "../instance-utils/mutation";
import {
  expectSlotTreeIntegrity,
  expectSlotsShareFragment,
} from "../slot-test-utils";
import { pasteHandled } from "./copy-paste";
import { __testing__ as builderApiTesting } from "../builder-api";
import { $externalContentRoots } from "../external-content-mutations";

afterAll(builderApiTesting.useLocalApi());
afterEach(() => vi.restoreAllMocks());
const expectString = expect.any(String) as unknown as string;

enableMapSet();
registerContainers();

$registeredComponentMetas.set(
  new Map(Object.entries({ ...baseComponentMetas, ...coreMetas }))
);
$project.set({ id: "my-project" } as Project);
$pages.set(
  createDefaultPages({
    homePageId: "home-page",
    rootInstanceId: "body0",
  })
);
$selectedPageId.set("home-page");

const setPageRoot = (rootInstanceId: Instance["id"]) => {
  $pages.set(
    createDefaultPages({
      homePageId: "home-page",
      rootInstanceId,
    })
  );
  $selectedPageId.set("home-page");
};

const createInstance = (
  id: Instance["id"],
  component: string,
  children: Instance["children"]
): Instance => {
  return { type: "instance", id, component, children };
};

const getIdValuePair = <T extends { id: string }>(item: T) =>
  [item.id, item] as const;

const toMap = <T extends { id: string }>(list: T[]) =>
  new Map(list.map(getIdValuePair));

test("rejects historical Form clipboard data before importing or inserting", async () => {
  const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");
  const before = structuredClone($instances.get());
  const clipboardData = JSON.stringify({
    "@webstudio/instance/v0.1": {
      instanceSelector: ["form", "body0"],
      children: [{ type: "id", value: "form" }],
      instances: [createInstance("form", "Form", [])],
      assets: [],
      dataSources: [],
      resources: [],
      props: [],
      breakpoints: [],
      styleSourceSelections: [],
      styleSources: [],
      styles: [],
    },
  });

  expect(await instanceText.onPaste?.(clipboardData)).toMatchObject({
    success: false,
    error: expect.stringMatching(/Copy it again/),
  });
  expect(importAssets).not.toHaveBeenCalled();
  expect($instances.get()).toEqual(before);
});

const getMapDifference = <Type extends Map<unknown, unknown>>(
  left: Type,
  right: Type
): Type => {
  const leftSet = new Set(left.keys());
  const rightSet = new Set(right.keys());
  const difference = new Map() as Type;
  for (const [key, value] of left) {
    if (rightSet.has(key) === false) {
      difference.set(key, value);
    }
  }
  for (const [key, value] of right) {
    if (leftSet.has(key) === false) {
      difference.set(key, value);
    }
  }
  return difference;
};

describe("copy and cut guards", () => {
  test.each([false, true])(
    "does not delete an edit queued during clipboard completion (multiple: %s)",
    async (multiple) => {
      setPageRoot("body0");
      const roots = multiple ? ["box1", "box2"] : ["box1"];
      $instances.set(
        toMap([
          createInstance(
            "body0",
            "Body",
            roots.map((value) => ({ type: "id", value }))
          ),
          ...roots.map((id) =>
            createInstance(id, "Box", [{ type: "text", value: "Before" }])
          ),
        ])
      );
      selectInstances(roots.map((id) => [id, "body0"]));
      const notify = vi
        .spyOn(builderApiTesting.api.toast, "info")
        .mockImplementation(() => {});
      let edited = false;
      await instanceText.onCut(async () => {
        queueMicrotask(() =>
          queueMicrotask(() => {
            // Like an instance mutation, an edit cannot target a deleted instance.
            if ($instances.get().has("box1") === false) {
              return;
            }
            const instances = new Map($instances.get());
            instances.set(
              "box1",
              createInstance("box1", "Box", [
                { type: "text", value: "New edit" },
              ])
            );
            $instances.set(instances);
            edited = true;
          })
        );
        return true;
      });
      // Either cut finished first, or the edit must cancel the whole deletion.
      expect($instances.get().get("body0")?.children).toEqual(
        edited ? roots.map((value) => ({ type: "id", value })) : []
      );
      expect(notify).toHaveBeenCalledTimes(edited ? 1 : 0);
      if (edited) {
        expect($instances.get().get("box1")?.children).toEqual([
          { type: "text", value: "New edit" },
        ]);
      }
    }
  );

  test.each(
    [false, true].flatMap((multiple) =>
      ["content", "property", "project"].map((change) => ({ multiple, change }))
    )
  )(
    "preserves pending cut after $change change (multiple: $multiple)",
    async ({ multiple, change }) => {
      setPageRoot("body0");
      const project = $project.get();
      const roots = multiple ? ["box1", "box2"] : ["box1"];
      $instances.set(
        toMap([
          createInstance(
            "body0",
            "Body",
            roots.map((value) => ({ type: "id", value }))
          ),
          ...roots.map((id) =>
            createInstance(id, "Box", [{ type: "text", value: "Before" }])
          ),
        ])
      );
      $props.set(new Map());
      selectInstances(roots.map((id) => [id, "body0"]));
      const notify = vi
        .spyOn(builderApiTesting.api.toast, "info")
        .mockImplementation(() => {});
      let copied: string | undefined;
      try {
        await instanceText.onCut(async (data) => {
          copied = data;
          if (change === "content") {
            const instances = new Map($instances.get());
            instances.set(
              "box1",
              createInstance("box1", "Box", [
                { type: "text", value: "New edit" },
              ])
            );
            $instances.set(instances);
          }
          if (change === "property") {
            $props.set(
              new Map([
                [
                  "prop",
                  {
                    id: "prop",
                    instanceId: "box1",
                    name: "title",
                    type: "string",
                    value: "New edit",
                  },
                ],
              ])
            );
          }
          if (change === "project") {
            $project.set({ id: "another-project" } as Project);
          }
          return true;
        });
        const transfer = JSON.parse(copied ?? "");
        const fragment = multiple
          ? transfer["@webstudio/instances/v0.1"].fragment
          : transfer["@webstudio/instance/v0.1"];
        expect(
          fragment.instances.find(
            (instance: Instance) => instance.id === "box1"
          ).children
        ).toEqual([{ type: "text", value: "Before" }]);
        expect($instances.get().get("body0")?.children).toEqual(
          roots.map((value) => ({ type: "id", value }))
        );
        for (const id of roots) {
          expect($instances.get().has(id)).toBe(true);
        }
        if (change === "content") {
          expect($instances.get().get("box1")?.children).toEqual([
            { type: "text", value: "New edit" },
          ]);
        }
        if (change === "property") {
          expect($props.get().get("prop")?.value).toBe("New edit");
        }
        expect(notify).toHaveBeenCalledTimes(1);
      } finally {
        $project.set(project);
        $props.set(new Map());
      }
    }
  );

  test("does not copy without a selected instance", async () => {
    selectInstance(undefined);

    expect(instanceText.onCopy?.()).toBeUndefined();
  });

  test("does not cut without a selected instance", async () => {
    selectInstance(undefined);

    expect(instanceText.onCut?.(async () => true)).toBeUndefined();
  });

  test("does not copy or cut the selected root instance", async () => {
    const instances: Instances = toMap([
      createInstance("body0", "Body", [{ type: "id", value: "box1" }]),
      createInstance("box1", "Box", []),
    ] satisfies Instance[]);
    $instances.set(instances);
    selectInstance(["body0"]);

    await expect(instanceText.onCopy?.()).resolves.toBeUndefined();
    await expect(
      instanceText.onCut?.(async () => true)
    ).resolves.toBeUndefined();
    expect($instances.get()).toEqual(instances);
  });

  test("copies multiple selected roots into one combined fragment", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);

    const clipboardData = await instanceText.onCopy?.();

    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        sourceOrigin: window.location.origin,
        rootInstanceIds: ["box1", "box2"],
        fragment: {
          children: [
            { type: "id", value: "box1" },
            { type: "id", value: "box2" },
          ],
          instances: [
            { id: "box1", type: "instance", component: "Box", children: [] },
            { id: "box2", type: "instance", component: "Box", children: [] },
          ],
        },
      },
    });
  });

  test("copies and pastes one rendered Collection Content Block with its resolved direct MDX source", async () => {
    setPageRoot("body");
    $instances.set(
      toMap([
        createInstance("body", "Body", [{ type: "id", value: "collection" }]),
        createInstance("collection", collectionComponent, [
          { type: "id", value: "item" },
        ]),
        createInstance("item", "Box", [{ type: "id", value: "block" }]),
        createInstance("block", blockComponent, [
          { type: "id", value: "templates" },
          { type: "id", value: "mdx-heading" },
        ]),
        createInstance("templates", blockTemplateComponent, []),
        createInstance("mdx-heading", elementComponent, [
          { type: "text", value: "Loaded from MDX" },
        ]),
      ])
    );
    $dataSources.set(
      toMap([
        {
          id: "item-source",
          scopeInstanceId: "collection",
          type: "parameter",
          name: "item",
        },
      ])
    );
    $props.set(
      toMap([
        {
          id: "collection-data",
          instanceId: "collection",
          name: "data",
          type: "json",
          value: [{ mdx: "post" }],
        },
        {
          id: "collection-item",
          instanceId: "collection",
          name: "item",
          type: "parameter",
          value: "item-source",
        },
        {
          id: "block-source",
          instanceId: "block",
          name: "src",
          type: "expression",
          value: `${encodeDataSourceVariable("item-source")}.mdx`,
        },
      ] satisfies Prop[])
    );
    $assets.set(
      toMap([
        {
          id: "post",
          projectId: "my-project",
          type: "file",
          format: "mdx",
          name: "post.mdx",
          size: 0,
          createdAt: "2026-01-01T00:00:00.000Z",
          meta: {},
        },
      ])
    );
    const renderScope = '["block","item","collection[0]","collection","body"]';
    $externalContentRoots.set(
      new Map([
        [
          "post-root",
          {
            sourceBlockInstanceId: "block",
            sourceRenderScope: renderScope,
            blockInstanceId: "runtime-block",
            renderScope,
            instanceIds: new Set<string>(),
            mutationRevision: 0,
            identity: {
              blockInstanceId: "block",
              assetId: "post",
              revision: "revision",
              contentRef: "post.mdx",
              format: "mdx",
              renderScope,
            },
          },
        ],
      ])
    );
    selectInstance(["item", "collection[0]", "collection", "body"]);

    const clipboardData = await instanceText.onCopy?.();
    const fragment = JSON.parse(clipboardData ?? "")[
      "@webstudio/instance/v0.1"
    ];

    expect(fragment.props).toContainEqual({
      id: "block-source",
      instanceId: "block",
      name: "src",
      type: "asset",
      value: "post",
    });
    expect(fragment.assets).toContainEqual(
      expect.objectContaining({ id: "post", format: "mdx" })
    );
    expect(fragment.assetPaths).toEqual({ post: "post.mdx" });
    expect(fragment.instances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "block" }),
        expect.objectContaining({ id: "item" }),
        expect.objectContaining({ id: "templates" }),
      ])
    );
    expect(fragment.instances).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "mdx-heading" })])
    );
    const importAssets = vi
      .spyOn(builderApiTesting.api, "importAssets")
      .mockResolvedValue(new Map([["post", $assets.get().get("post")!]]));
    $instances.set(
      toMap([createInstance("target-body", "Body", [])] satisfies Instance[])
    );
    $props.set(new Map());
    $dataSources.set(new Map());
    setPageRoot("target-body");
    selectInstance(["target-body"]);

    expect(await instanceText.onPaste?.(clipboardData ?? "")).toEqual(
      pasteHandled
    );
    const pastedBlock = Array.from($instances.get().values()).find(
      (instance) => instance.component === blockComponent
    );
    expect(pastedBlock).toBeDefined();
    expect(
      Array.from($props.get().values()).find(
        (prop) => prop.instanceId === pastedBlock?.id && prop.name === "src"
      )
    ).toEqual(expect.objectContaining({ type: "asset", value: "post" }));
    expect(
      Array.from($instances.get().values()).some(
        (instance) => instance.id === "mdx-heading"
      )
    ).toBe(false);

    importAssets.mockRestore();
    $externalContentRoots.set(new Map());
    $props.set(new Map());
    $assets.set(new Map());
    setPageRoot("body0");
  });

  test("pastes multiple copied roots in order and selects pasted roots", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
        ]),
        createInstance("box1", "Box", [{ type: "id", value: "child" }]),
        createInstance("child", "Box", []),
        createInstance("box2", "Box", []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["body0"]);

    const result = await instanceText.onPaste?.(clipboardData);
    expect(result).toEqual(pasteHandled);

    const bodyChildren = $instances.get().get("body0")?.children;
    const pastedRootIds = bodyChildren?.slice(2).map((child) => child.value);
    expect(bodyChildren).toEqual([
      { type: "id", value: "box1" },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: expect.any(String) },
    ]);
    expect(pastedRootIds?.[0]).not.toBe("box1");
    expect(pastedRootIds?.[1]).not.toBe("box2");
    expect($allSelectedInstanceSelectors.get()).toEqual([
      [pastedRootIds?.[0], "body0"],
      [pastedRootIds?.[1], "body0"],
    ]);
  });

  test("transfers assets from another deployment before inserting", async () => {
    $instances.set(
      toMap([createInstance("body0", "Body", [])] satisfies Instance[])
    );
    $assets.set(new Map());
    selectInstance(["body0"]);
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
      projectId: "my-project",
    } satisfies Asset;
    const importAssets = vi
      .spyOn(builderApiTesting.api, "importAssets")
      .mockRejectedValueOnce(new Error("Source is unavailable"))
      .mockImplementation(
        async () => new Map([[sourceAsset.id, importedAsset]])
      );
    const clipboardData = JSON.stringify({
      "@webstudio/instance/v0.1": {
        sourceOrigin: "https://source.example.com",
        instanceSelector: ["image", "source-body"],
        children: [{ type: "id", value: "image" }],
        instances: [createInstance("image", "Image", [])],
        assets: [sourceAsset],
        dataSources: [],
        resources: [],
        props: [
          {
            id: "image-src",
            instanceId: "image",
            name: "src",
            type: "asset",
            value: sourceAsset.id,
          },
        ],
        breakpoints: [],
        styleSourceSelections: [],
        styleSources: [],
        styles: [],
      },
    });

    expect(await instanceText.onPaste?.(clipboardData)).toEqual({
      success: false,
      error:
        "Could not transfer assets from the source Webstudio deployment. Make sure it is reachable and try again.",
    });
    expect($instances.get().get("body0")?.children).toEqual([]);

    expect(await instanceText.onPaste?.(clipboardData)).toEqual(pasteHandled);
    expect($instances.get().get("body0")?.children).toEqual([
      { type: "id", value: expect.any(String) },
    ]);
    expect(importAssets).toHaveBeenLastCalledWith(
      "my-project",
      [
        {
          asset: sourceAsset,
          url: "https://source.example.com/cgi/image/hero.png?format=raw",
        },
      ],
      { onProgress: expect.any(Function) }
    );
    expect(Array.from($props.get().values())).toEqual([
      expect.objectContaining({ type: "asset", value: importedAsset.id }),
    ]);
  });

  test("uses a single forward-moving global progress owner when pasting instances with assets", async () => {
    globalProgress.reset();
    $instances.set(
      toMap([createInstance("body0", "Body", [])] satisfies Instance[])
    );
    $assets.set(new Map());
    selectInstance(["body0"]);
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
      projectId: "my-project",
    } satisfies Asset;
    const importAssets = vi
      .spyOn(builderApiTesting.api, "importAssets")
      .mockImplementation(async (_projectId, _inputs, dependencies) => {
        dependencies?.onProgress?.(52.5);
        return new Map([[sourceAsset.id, importedAsset]]);
      });
    const clipboardData = JSON.stringify({
      "@webstudio/instance/v0.1": {
        sourceOrigin: "https://source.example.com",
        instanceSelector: ["image", "source-body"],
        children: [{ type: "id", value: "image" }],
        instances: [createInstance("image", "Image", [])],
        assets: [sourceAsset],
        dataSources: [],
        resources: [],
        props: [
          {
            id: "image-src",
            instanceId: "image",
            name: "src",
            type: "asset",
            value: sourceAsset.id,
          },
        ],
        breakpoints: [],
        styleSourceSelections: [],
        styleSources: [],
        styles: [],
      },
    });

    let maxActiveCount = 0;
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      const snapshot = globalProgress.getSnapshot();
      maxActiveCount = Math.max(maxActiveCount, snapshot.activeCount);
      seenValues.push(snapshot.value);
    });

    try {
      expect(await instanceText.onPaste?.(clipboardData)).toEqual(pasteHandled);
      expect(importAssets).toHaveBeenCalledWith(
        "my-project",
        expect.any(Array),
        { onProgress: expect.any(Function) }
      );
      expect(maxActiveCount).toBe(1);
      expect(seenValues).toEqual([10, 40, 70, 90, 100]);
      expect(globalProgress.getSnapshot().activeCount).toBe(0);
    } finally {
      unsubscribe();
      importAssets.mockRestore();
      globalProgress.reset();
    }
  });

  test("does not start global progress for same-project instance pastes when all assets are locally reusable", async () => {
    globalProgress.reset();
    $instances.set(
      toMap([createInstance("body0", "Body", [])] satisfies Instance[])
    );
    const localAsset = {
      id: "local-asset",
      projectId: "my-project",
      name: "hero.png",
      type: "image",
      size: 128,
      format: "png",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 1200, height: 800 },
    } satisfies Asset;
    $assets.set(new Map([[localAsset.id, localAsset]]));
    selectInstance(["body0"]);
    const clipboardData = JSON.stringify({
      "@webstudio/instance/v0.1": {
        sourceOrigin: window.location.origin,
        instanceSelector: ["image", "source-body"],
        children: [{ type: "id", value: "image" }],
        instances: [createInstance("image", "Image", [])],
        assets: [localAsset],
        dataSources: [],
        resources: [],
        props: [
          {
            id: "image-src",
            instanceId: "image",
            name: "src",
            type: "asset",
            value: localAsset.id,
          },
        ],
        breakpoints: [],
        styleSourceSelections: [],
        styleSources: [],
        styles: [],
      },
    });
    const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");
    const finishedProgress = globalProgress.start(10);
    finishedProgress.complete();
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });

    try {
      expect(await instanceText.onPaste?.(clipboardData)).toEqual(pasteHandled);
      expect(importAssets).toHaveBeenCalledWith("my-project", [
        {
          asset: localAsset,
          url: `${window.location.origin}/cgi/image/hero.png?format=raw`,
        },
      ]);
      expect(seenValues).toEqual([]);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 100,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
      importAssets.mockRestore();
      globalProgress.reset();
    }
  });

  test("pastes a legacy invalid subtree with a warning", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "legacy-button" },
        ]),
        {
          ...createInstance("legacy-button", elementComponent, [
            { type: "id", value: "legacy-heading" },
          ]),
          tag: "button",
        },
        {
          ...createInstance("legacy-heading", elementComponent, []),
          tag: "h3",
        },
      ] satisfies Instance[])
    );
    selectInstance(["legacy-button", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["body0"]);
    const warn = vi
      .spyOn(builderApiTesting.api.toast, "warn")
      .mockImplementation(() => {});

    expect(await instanceText.onPaste?.(clipboardData)).toEqual(pasteHandled);
    expect($instances.get().get("body0")?.children).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(
      "Pasted with warning: Placing <h3> element inside a <button> violates HTML spec."
    );
  });

  test("sanitizes multi-root clipboard root ids before paste", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);
    const clipboardData = JSON.parse((await instanceText.onCopy?.()) ?? "");
    clipboardData["@webstudio/instances/v0.1"].rootInstanceIds = [
      "box1",
      "child",
      "missing",
      "box1",
    ];
    selectInstance(["body0"]);

    expect(await instanceText.onPaste?.(JSON.stringify(clipboardData))).toEqual(
      pasteHandled
    );

    const bodyChildren = $instances.get().get("body0")?.children;
    expect(bodyChildren).toEqual([
      { type: "id", value: "box1" },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
    ]);

    clipboardData["@webstudio/instances/v0.1"].rootInstanceIds = ["missing"];
    expect(await instanceText.onPaste?.(JSON.stringify(clipboardData))).toEqual(
      pasteHandled
    );
    expect($instances.get().get("body0")?.children).toEqual(bodyChildren);
  });

  test("writes only copyable roots when multi-copy skips selected roots", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "template" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("template", blockTemplateComponent, []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["template", "body0"],
      ["box1", "body0"],
    ]);

    const clipboardData = await instanceText.onCopy?.();

    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        rootInstanceIds: ["box1"],
      },
    });
  });

  test("does not copy when no multi-selected root is copyable", async () => {
    const instances: Instances = toMap([
      createInstance("body0", "Body", [
        { type: "id", value: "template1" },
        { type: "id", value: "template2" },
      ]),
      createInstance("template1", blockTemplateComponent, []),
      createInstance("template2", blockTemplateComponent, []),
    ] satisfies Instance[]);
    $instances.set(instances);
    selectInstances([
      ["template1", "body0"],
      ["template2", "body0"],
    ]);

    await expect(instanceText.onCopy?.()).resolves.toBeUndefined();
    expect($instances.get()).toEqual(instances);
  });

  test("cuts multiple selected roots into one combined fragment and removes them", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);

    const clipboardData = await instanceText.onCut?.(async () => true);

    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        rootInstanceIds: ["box1", "box2"],
      },
    });
    expect($instances.get().get("body0")?.children).toEqual([]);
    expect($instances.get().has("box1")).toBe(false);
    expect($instances.get().has("box2")).toBe(false);
    expect($allSelectedInstanceSelectors.get()).toEqual([]);
  });

  test("cuts only copyable roots when multi-cut skips selected roots", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "template" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("template", blockTemplateComponent, []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["template", "body0"],
      ["box1", "body0"],
    ]);

    const clipboardData = await instanceText.onCut?.(async () => true);

    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        rootInstanceIds: ["box1"],
      },
    });
    expect($instances.get().get("body0")?.children).toEqual([
      { type: "id", value: "template" },
    ]);
    expect($instances.get().has("box1")).toBe(false);
    expect($instances.get().has("template")).toBe(true);
    expect($allSelectedInstanceSelectors.get()).toEqual([]);
  });

  test("does not cut when no multi-selected root is copyable", async () => {
    const instances: Instances = toMap([
      createInstance("body0", "Body", [
        { type: "id", value: "template1" },
        { type: "id", value: "template2" },
      ]),
      createInstance("template1", blockTemplateComponent, []),
      createInstance("template2", blockTemplateComponent, []),
    ] satisfies Instance[]);
    $instances.set(instances);
    selectInstances([
      ["template1", "body0"],
      ["template2", "body0"],
    ]);

    await expect(
      instanceText.onCut?.(async () => true)
    ).resolves.toBeUndefined();
    expect($instances.get()).toEqual(instances);
    expect($allSelectedInstanceSelectors.get()).toEqual([
      ["template1", "body0"],
      ["template2", "body0"],
    ]);
  });
});

describe("paste target", () => {
  test("pastes radix navigation menu fragment with viewport wrapper", async () => {
    const previousMetas = $registeredComponentMetas.get();
    $registeredComponentMetas.set(componentMetas);
    $instances.set(toMap([createInstance("body0", "Body", [])]));
    selectInstance(["body0"]);

    const clipboardData = JSON.stringify({
      "@webstudio/instance/v0.1": {
        instanceSelector: ["nav", "source-parent"],
        children: [{ type: "id", value: "nav" }],
        instances: [
          createInstance(
            "nav",
            "@webstudio-is/sdk-components-react-radix:NavigationMenu",
            [
              { type: "id", value: "list" },
              { type: "id", value: "viewport-container" },
            ]
          ),
          createInstance(
            "list",
            "@webstudio-is/sdk-components-react-radix:NavigationMenuList",
            [{ type: "id", value: "item" }]
          ),
          createInstance(
            "item",
            "@webstudio-is/sdk-components-react-radix:NavigationMenuItem",
            [
              { type: "id", value: "trigger" },
              { type: "id", value: "content" },
            ]
          ),
          createInstance(
            "trigger",
            "@webstudio-is/sdk-components-react-radix:NavigationMenuTrigger",
            [{ type: "id", value: "button" }]
          ),
          createInstance("button", "Button", [{ type: "id", value: "text" }]),
          createInstance("text", "Text", [{ type: "text", value: "About" }]),
          createInstance(
            "content",
            "@webstudio-is/sdk-components-react-radix:NavigationMenuContent",
            [{ type: "id", value: "content-box" }]
          ),
          createInstance("content-box", "Box", [
            { type: "id", value: "content-link" },
          ]),
          createInstance("content-link", "Link", [
            { type: "text", value: "Documentation" },
          ]),
          {
            ...createInstance("viewport-container", "Box", [
              { type: "id", value: "viewport" },
            ]),
            label: "Viewport Container",
          },
          createInstance(
            "viewport",
            "@webstudio-is/sdk-components-react-radix:NavigationMenuViewport",
            []
          ),
        ],
        assets: [],
        dataSources: [],
        resources: [],
        props: [],
        breakpoints: [],
        styleSourceSelections: [],
        styleSources: [],
        styles: [],
      },
    });

    const warn = vi.spyOn(toast, "warn").mockImplementation(() => "");
    const result = await instanceText.onPaste?.(clipboardData);
    expect(result).toEqual(pasteHandled);
    expect(warn).not.toHaveBeenCalled();

    const [pastedNavId] =
      $instances
        .get()
        .get("body0")
        ?.children.map((child) => child.value) ?? [];
    expect($instances.get().get(pastedNavId ?? "")?.component).toBe(
      "@webstudio-is/sdk-components-react-radix:NavigationMenu"
    );
    warn.mockRestore();
    $registeredComponentMetas.set(previousMetas);
  });

  // body0
  //   box1
  //   box2
  const instances: Instances = toMap([
    createInstance("body0", "Body", [
      { type: "id", value: "box1" },
      { type: "id", value: "box2" },
    ]),
    createInstance("box1", "Box", []),
    createInstance("box2", "Box", []),
  ] satisfies Instance[]);

  test("is inside selected instance", async () => {
    $instances.set(instances);
    selectInstance(["box1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["box2", "body0"]);
    await instanceText.onPaste?.(clipboardData);

    const instancesDifference = getMapDifference(instances, $instances.get());
    const [newBox1] = instancesDifference.keys();
    expect($instances.get().get("box2")).toEqual(
      createInstance("box2", "Box", [{ type: "id", value: newBox1 }])
    );
    expect(instancesDifference).toEqual(
      toMap([createInstance(newBox1, "Box", [])])
    );
  });

  test("is after selected instance when same as copied", async () => {
    $instances.set(instances);
    selectInstance(["box1", "body0"]);
    await instanceText.onPaste?.((await instanceText.onCopy?.()) ?? "");

    const instancesDifference = getMapDifference(instances, $instances.get());
    const [newBox1] = instancesDifference.keys();
    expect($instances.get().get("body0")).toEqual(
      createInstance("body0", "Body", [
        { type: "id", value: "box1" },
        { type: "id", value: newBox1 },
        { type: "id", value: "box2" },
      ])
    );
    expect(instancesDifference).toEqual(
      toMap([createInstance(newBox1, "Box", [])])
    );
  });

  test("uses multi-selection paste target after the last selected sibling for old single-root clipboard data", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source" },
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
          { type: "id", value: "tail" },
        ]),
        createInstance("source", "Box", []),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
        createInstance("tail", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["source", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);

    await instanceText.onPaste?.(clipboardData);

    const bodyChildren = $instances.get().get("body0")?.children;
    expect(bodyChildren).toEqual([
      { type: "id", value: "source" },
      { type: "id", value: "box1" },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "tail" },
    ]);
    const pastedId = bodyChildren?.[3]?.value;
    expect(pastedId).not.toBe("source");
    expect($allSelectedInstanceSelectors.get()).toEqual([[pastedId, "body0"]]);
  });

  test("uses multi-selection paste target after the last selected sibling for multi-root clipboard data", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source1" },
          { type: "id", value: "source2" },
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
          { type: "id", value: "tail" },
        ]),
        createInstance("source1", "Box", []),
        createInstance("source2", "Box", []),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
        createInstance("tail", "Box", []),
      ] satisfies Instance[])
    );
    selectInstances([
      ["source1", "body0"],
      ["source2", "body0"],
    ]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstances([
      ["box1", "body0"],
      ["box2", "body0"],
    ]);

    await instanceText.onPaste?.(clipboardData);

    const bodyChildren = $instances.get().get("body0")?.children;
    expect(bodyChildren).toEqual([
      { type: "id", value: "source1" },
      { type: "id", value: "source2" },
      { type: "id", value: "box1" },
      { type: "id", value: "box2" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "tail" },
    ]);
  });

  test("uses lowest common ancestor paste target for mixed-parent multi-selection", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source" },
          { type: "id", value: "section" },
          { type: "id", value: "footer" },
        ]),
        createInstance("source", "Box", []),
        createInstance("section", "Box", [
          { type: "id", value: "group" },
          { type: "id", value: "aside" },
          { type: "id", value: "tail" },
        ]),
        createInstance("group", "Box", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
        createInstance("aside", "Box", []),
        createInstance("tail", "Box", []),
        createInstance("footer", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["source", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstances([
      ["box", "group", "section", "body0"],
      ["aside", "section", "body0"],
    ]);

    await instanceText.onPaste?.(clipboardData);

    expect($instances.get().get("section")?.children).toEqual([
      { type: "id", value: "group" },
      { type: "id", value: "aside" },
      { type: "id", value: "tail" },
      { type: "id", value: expect.any(String) },
    ]);
    expect($instances.get().get("body0")?.children).toEqual([
      { type: "id", value: "source" },
      { type: "id", value: "section" },
      { type: "id", value: "footer" },
    ]);
  });

  test("pastes into shared slot content", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source" },
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("source", "Box", []),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["source", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["slot1", "body0"]);

    await instanceText.onPaste?.(clipboardData);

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
    ]);
  });

  test("pastes into legacy shared slot content", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source" },
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("source", "Box", []),
        createInstance("slot1", "Slot", [{ type: "id", value: "box" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["source", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["slot1", "body0"]);

    await instanceText.onPaste?.(clipboardData);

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

  test("pastes after selected shared slot child in shared slot content", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "fragment", "slot1", "body0"]);

    await instanceText.onPaste?.((await instanceText.onCopy?.()) ?? "");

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

  test("pastes after selected legacy shared slot child in shared slot content", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("slot2", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("box", "Box", []),
        createInstance("heading", "Heading", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "slot1", "body0"]);

    await instanceText.onPaste?.((await instanceText.onCopy?.()) ?? "");

    const fragmentId = expectSlotsShareFragment($instances.get(), [
      "slot1",
      "slot2",
    ]);
    expect($instances.get().get(fragmentId ?? "")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: expect.any(String) },
      { type: "id", value: "heading" },
    ]);
    expectSlotTreeIntegrity($instances.get());
  });

  test("pastes after selected nested shared slot child in shared slot content", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "div" }]),
        createInstance("div", "Box", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "div", "fragment", "slot1", "body0"]);

    await instanceText.onPaste?.((await instanceText.onCopy?.()) ?? "");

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

  test("pastes into nested shared slot container", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "source" },
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("source", "Box", []),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "div" }]),
        createInstance("div", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["source", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["div", "fragment", "slot1", "body0"]);

    await instanceText.onPaste?.(clipboardData);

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
      { type: "id", value: expect.any(String) },
    ]);
  });

  test("pasting a player reconnects progress only within its Animation Group scope", async () => {
    const metas = $registeredComponentMetas.get();
    const props = $props.get();
    const instances = $instances.get();
    try {
      $registeredComponentMetas.set(componentMetas);
      $instances.set(
        toMap([
          createInstance("body0", "Body", [
            { type: "id", value: "group" },
            { type: "id", value: "target" },
          ]),
          createInstance(
            "group",
            "@webstudio-is/sdk-components-animation:AnimateChildren",
            [
              { type: "id", value: "player" },
              { type: "id", value: "inside" },
              { type: "id", value: "slot" },
            ]
          ),
          createInstance("player", "Lottie", []),
          createInstance("inside", "Box", []),
          createInstance("slot", "Slot", [{ type: "id", value: "fragment" }]),
          createInstance("fragment", "Fragment", [
            { type: "id", value: "nested" },
          ]),
          createInstance("nested", "Box", []),
          createInstance("target", "Box", []),
        ])
      );
      const progress =
        encodeDataSourceVariable(animationVariableId("group")) +
        ".Fade.progress";
      $props.set(
        toMap<Prop>([
          {
            id: "progress",
            type: "expression",
            name: "progress",
            instanceId: "player",
            value: progress,
          },
          {
            id: "alt",
            type: "string",
            name: "alt",
            instanceId: "player",
            value: "Logo",
          },
        ])
      );
      selectInstance(["player", "group", "body0"]);
      const copied = (await instanceText.onCopy?.()) ?? "";
      for (const [selector, expected] of [
        [["inside", "group", "body0"], progress],
        [["target", "body0"], "animationGroup.Fade.progress"],
        [
          ["nested", "fragment", "slot", "group", "body0"],
          "animationGroup.Fade.progress",
        ],
      ] as const) {
        selectInstance([...selector]);
        expect(await instanceText.onPaste?.(copied)).toEqual(pasteHandled);
        const id = $instances.get().get(selector[0])?.children[0]?.value;
        expect(id).toBeDefined();
        expect(
          Object.fromEntries(
            [...$props.get().values()]
              .filter((prop) => prop.instanceId === id)
              .map((prop) => [prop.name, prop.value])
          )
        ).toEqual({ alt: "Logo", progress: expected });
      }
    } finally {
      $registeredComponentMetas.set(metas);
      $instances.set(instances);
      $props.set(props);
    }
  });

  test("copies shared slot child and pastes independent copy outside", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
          { type: "id", value: "target" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
        createInstance("target", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "fragment", "slot1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["target", "body0"]);

    await instanceText.onPaste?.(clipboardData);

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    const pastedBoxId = $instances.get().get("target")?.children[0]?.value;
    expect(pastedBoxId).toEqual(expect.any(String));
    expect(pastedBoxId).not.toBe("box");
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
    expect($instances.get().get(pastedBoxId ?? "")?.children).toEqual([]);
  });

  test("copies legacy shared slot child and pastes independent copy outside", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
          { type: "id", value: "target" },
        ]),
        createInstance("slot1", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("slot2", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("box", "Box", []),
        createInstance("heading", "Heading", []),
        createInstance("target", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "slot1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["target", "body0"]);

    await instanceText.onPaste?.(clipboardData);

    const pastedBoxId = $instances.get().get("target")?.children[0]?.value;
    expect(pastedBoxId).toEqual(expect.any(String));
    expect(pastedBoxId).not.toBe("box");
    expect($instances.get().get(pastedBoxId ?? "")?.component).toBe("Box");

    selectInstance(["box", "slot1", "body0"]);
    instanceMutationUtils.convertInstance(elementComponent, "section");

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("box")?.component).toBe(elementComponent);
    expect($instances.get().get("box")?.tag).toBe("section");
    expect($instances.get().get(pastedBoxId ?? "")?.component).toBe("Box");
  });

  test("copies nested shared slot child with scoped data and pastes independent copy outside", async () => {
    const dataSources: DataSources = toMap([
      {
        id: "boxVariable",
        scopeInstanceId: "box",
        type: "variable",
        name: "Box Variable",
        value: { type: "string", value: "value" },
      },
    ] satisfies DataSource[]);
    const props: Props = toMap([
      {
        id: "boxExpressionProp",
        instanceId: "box",
        name: "children",
        type: "expression",
        value: "$ws$dataSource$boxVariable",
      },
      {
        id: "boxResourceProp",
        instanceId: "box",
        name: "resource",
        type: "resource",
        value: "boxResource",
      },
    ] satisfies Prop[]);
    const resources: Resources = toMap([
      {
        id: "boxResource",
        name: "Box Resource",
        method: "get",
        url: "$ws$dataSource$boxVariable",
        headers: [
          {
            name: "authorization",
            value: "$ws$dataSource$boxVariable",
          },
        ],
        searchParams: [
          {
            name: "query",
            value: "$ws$dataSource$boxVariable",
          },
        ],
      },
    ] satisfies Resource[]);
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
          { type: "id", value: "target" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "div" }]),
        createInstance("div", "Box", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
        createInstance("target", "Box", []),
      ] satisfies Instance[])
    );
    $dataSources.set(dataSources);
    $props.set(props);
    $resources.set(resources);
    selectInstance(["box", "div", "fragment", "slot1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["target", "body0"]);

    await instanceText.onPaste?.(clipboardData);

    const pastedBoxId = $instances.get().get("target")?.children[0]?.value;
    const dataSourcesDifference = getMapDifference(
      dataSources,
      $dataSources.get()
    );
    const [newDataSourceId] = dataSourcesDifference.keys();
    const propsDifference = getMapDifference(props, $props.get());
    const resourcesDifference = getMapDifference(resources, $resources.get());
    const [newResourceId] = resourcesDifference.keys();
    expect(pastedBoxId).toEqual(expect.any(String));
    expect(pastedBoxId).not.toBe("box");
    expect(dataSourcesDifference).toEqual(
      toMap([
        {
          ...dataSources.get("boxVariable"),
          id: newDataSourceId,
          scopeInstanceId: pastedBoxId,
        },
      ])
    );
    expect(Array.from(propsDifference.values())).toEqual(
      expect.arrayContaining([
        {
          id: expectString,
          instanceId: pastedBoxId,
          name: "children",
          type: "expression",
          value: encodeDataSourceVariable(newDataSourceId),
        },
        {
          id: expectString,
          instanceId: pastedBoxId,
          name: "resource",
          type: "resource",
          value: newResourceId,
        },
      ])
    );
    expect(resourcesDifference).toEqual(
      toMap([
        {
          id: newResourceId,
          name: "Box Resource",
          method: "get",
          url: encodeDataSourceVariable(newDataSourceId),
          headers: [
            {
              name: "authorization",
              value: encodeDataSourceVariable(newDataSourceId),
            },
          ],
          searchParams: [
            {
              name: "query",
              value: encodeDataSourceVariable(newDataSourceId),
            },
          ],
        },
      ])
    );
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "div" },
    ]);
    expect($instances.get().get("div")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
  });

  test("cuts shared slot child from all slot occurrences", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "fragment", "slot1", "body0"]);

    const clipboardData = await instanceText.onCut?.(async () => true);
    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instance/v0.1": {
        instanceSelector: ["box", "fragment", "slot1", "body0"],
        children: [{ type: "id", value: "box" }],
      },
    });

    expectSlotsShareFragment($instances.get(), ["slot1", "slot2"]);
    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([]);
    expect($instances.get().has("box")).toBe(false);
  });

  test("cuts legacy shared slot child from all slot occurrences", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("slot2", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("box", "Box", []),
        createInstance("heading", "Heading", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "slot1", "body0"]);

    const clipboardData = await instanceText.onCut?.(async () => true);
    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instance/v0.1": {
        instanceSelector: ["box", "slot1", "body0"],
        children: [{ type: "id", value: "box" }],
      },
    });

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
      { type: "id", value: "heading" },
    ]);
    expect($instances.get().has("box")).toBe(false);
  });

  test("cuts nested shared slot child from all slot occurrences", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [{ type: "id", value: "div" }]),
        createInstance("div", "Box", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "div", "fragment", "slot1", "body0"]);

    const clipboardData = await instanceText.onCut?.(async () => true);
    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instance/v0.1": {
        instanceSelector: ["box", "div", "fragment", "slot1", "body0"],
        children: [{ type: "id", value: "box" }],
      },
    });

    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "div" },
    ]);
    expect($instances.get().get("div")?.children).toEqual([]);
    expect($instances.get().has("box")).toBe(false);
  });

  test("cuts shared slot child and preserves shared siblings", async () => {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ]),
        createInstance("slot1", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("slot2", "Slot", [{ type: "id", value: "fragment" }]),
        createInstance("fragment", "Fragment", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
        createInstance("box", "Box", []),
        createInstance("heading", "Heading", []),
      ] satisfies Instance[])
    );
    selectInstance(["box", "fragment", "slot1", "body0"]);

    const clipboardData = await instanceText.onCut?.(async () => true);
    expect(JSON.parse(clipboardData ?? "")).toMatchObject({
      "@webstudio/instance/v0.1": {
        instanceSelector: ["box", "fragment", "slot1", "body0"],
        children: [{ type: "id", value: "box" }],
      },
    });

    expect($instances.get().get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("slot2")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect($instances.get().get("fragment")?.children).toEqual([
      { type: "id", value: "heading" },
    ]);
    expect($instances.get().has("box")).toBe(false);
  });
});

describe("data sources", () => {
  // body0
  //   box1
  //     box2
  const instances: Instances = toMap([
    createInstance("body0", "Body", [{ type: "id", value: "box1" }]),
    createInstance("box1", "Box", [{ type: "id", value: "box2" }]),
    createInstance("box2", "Box", []),
  ] satisfies Instance[]);
  const dataSources: DataSources = toMap([
    {
      id: "box1$state",
      scopeInstanceId: "box1",
      type: "variable",
      name: "state",
      value: { type: "string", value: "initial" },
    },
  ] satisfies DataSource[]);
  const props: Props = toMap([
    {
      id: "box1$stateProp",
      instanceId: "box1",
      name: "state",
      type: "expression",
      value: "$ws$dataSource$box1$state",
    },
    {
      id: "box2$stateProp",
      instanceId: "box2",
      name: "state",
      type: "expression",
      value: "$ws$dataSource$box1$state",
    },
    {
      id: "box2$showProp",
      instanceId: "box2",
      name: "show",
      type: "expression",
      value: `$ws$dataSource$box1$state === 'initial'`,
    },
    {
      id: "box2$onChangeProp",
      instanceId: "box2",
      type: "action",
      name: "onChange",
      value: [
        {
          type: "execute",
          args: ["value"],
          code: `$ws$dataSource$box1$state = value`,
        },
      ],
    },
  ] satisfies Prop[]);

  test("are copy pasted when scoped to copied instances", async () => {
    $instances.set(instances);
    $dataSources.set(dataSources);
    $props.set(props);
    selectInstance(["box1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["body0"]);
    await instanceText.onPaste?.(clipboardData);

    const instancesDifference = getMapDifference(instances, $instances.get());
    const [newBox1, newBox2] = instancesDifference.keys();

    const dataSourcesDifference = getMapDifference(
      dataSources,
      $dataSources.get()
    );
    const [newDataSource1] = dataSourcesDifference.keys();
    expect(dataSourcesDifference).toEqual(
      toMap([
        {
          ...dataSources.get("box1$state"),
          id: newDataSource1,
          scopeInstanceId: newBox1,
        },
      ])
    );

    const propsDifference = getMapDifference(props, $props.get());
    const [newProp1, newProp2, newProp3, newProp4] = propsDifference.keys();
    expect(propsDifference).toEqual(
      toMap([
        {
          id: newProp1,
          instanceId: newBox1,
          name: "state",
          type: "expression",
          value: encodeDataSourceVariable(newDataSource1),
        },
        {
          id: newProp2,
          instanceId: newBox2,
          name: "state",
          type: "expression",
          value: encodeDataSourceVariable(newDataSource1),
        },
        {
          id: newProp3,
          instanceId: newBox2,
          name: "show",
          type: "expression",
          value: `${encodeDataSourceVariable(newDataSource1)} === 'initial'`,
        },
        {
          id: newProp4,
          instanceId: newBox2,
          name: "onChange",
          type: "action",
          value: [
            {
              type: "execute",
              args: ["value"],
              code: `${encodeDataSourceVariable(newDataSource1)} = value`,
            },
          ],
        },
      ])
    );
  });

  test("preserve data sources outside of scope when pasted within their scope", async () => {
    $instances.set(instances);
    $props.set(props);
    $dataSources.set(dataSources);
    selectInstance(["box2", "box1", "body0"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["box1", "body0"]);
    await instanceText.onPaste?.(clipboardData);

    const instancesDifference = getMapDifference(instances, $instances.get());
    const [newBox2] = instancesDifference.keys();

    const dataSourcesDifference = getMapDifference(
      dataSources,
      $dataSources.get()
    );
    expect(dataSourcesDifference).toEqual(new Map());

    const propsDifference = getMapDifference(props, $props.get());
    const [newProp1, newProp2, newProp3] = propsDifference.keys();
    expect(propsDifference).toEqual(
      toMap([
        {
          id: newProp1,
          instanceId: newBox2,
          name: "state",
          type: "expression",
          value: `$ws$dataSource$box1$state`,
        },
        {
          id: newProp2,
          instanceId: newBox2,
          name: "show",
          type: "expression",
          value: `$ws$dataSource$box1$state === 'initial'`,
        },
        {
          id: newProp3,
          instanceId: newBox2,
          type: "action",
          name: "onChange",
          value: [
            {
              args: ["value"],
              code: "$ws$dataSource$box1$state = value",
              type: "execute",
            },
          ],
        },
      ])
    );
  });

  test("copy parameter prop with new data source", async () => {
    setPageRoot("body");
    const instances: Instances = toMap([
      createInstance("body", "Body", [{ type: "id", value: "list" }]),
      createInstance("list", collectionComponent, []),
    ] satisfies Instance[]);
    const dataSources: DataSources = toMap([
      {
        id: "itemDataSource",
        scopeInstanceId: "list",
        type: "parameter",
        name: "item",
      },
    ] satisfies DataSource[]);
    const props: Props = toMap([
      {
        id: "dataProp",
        instanceId: "list",
        name: "data",
        type: "json",
        value: [],
      },
      {
        id: "itemProp",
        instanceId: "list",
        name: "item",
        type: "parameter",
        value: "itemDataSource",
      },
    ] satisfies Prop[]);
    $instances.set(instances);
    $props.set(props);
    $dataSources.set(dataSources);
    selectInstance(["list", "body"]);
    const clipboardData = (await instanceText.onCopy?.()) ?? "";
    selectInstance(["body"]);
    await instanceText.onPaste?.(clipboardData);

    const instancesDifference = getMapDifference(instances, $instances.get());
    const [collectionId] = instancesDifference.keys();

    const dataSourcesDifference = getMapDifference(
      dataSources,
      $dataSources.get()
    );
    const [itemDataSourceId] = dataSourcesDifference.keys();
    expect(dataSourcesDifference).toEqual(
      new Map([
        [
          itemDataSourceId,
          {
            id: itemDataSourceId,
            scopeInstanceId: collectionId,
            type: "parameter",
            name: "item",
          },
        ],
      ])
    );

    const propsDifference = getMapDifference(props, $props.get());
    const [dataPropId, itemPropId] = propsDifference.keys();
    expect(propsDifference).toEqual(
      toMap([
        {
          id: dataPropId,
          instanceId: collectionId,
          name: "data",
          type: "json",
          value: [],
        },
        {
          id: itemPropId,
          instanceId: collectionId,
          name: "item",
          type: "parameter",
          value: itemDataSourceId,
        },
      ])
    );
  });
});

test("when paste into copied instance insert after it", async () => {
  setPageRoot("body");
  $instances.set(
    toMap([
      createInstance("body", "Body", [{ type: "id", value: "box" }]),
      createInstance("box", "Box", []),
    ])
  );
  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  await instanceText.onPaste?.(clipboardData);

  expect($instances.get()).toEqual(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "box" },
        { type: "id", value: expectString },
      ]),
      createInstance("box", "Box", []),
      createInstance(expectString, "Box", []),
    ])
  );
});

test("prevent pasting portal into own descendants", async () => {
  const instances = toMap([
    createInstance("body", "Body", [{ type: "id", value: "portal" }]),
    createInstance("portal", portalComponent, [
      { type: "id", value: "fragment" },
    ]),
    createInstance("fragment", "Fragment", [{ type: "id", value: "box" }]),
    createInstance("box", "Box", []),
  ]);
  $instances.set(instances);
  selectInstance(["portal", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  selectInstance(["fragment", "portal", "body"]);
  await instanceText.onPaste?.(clipboardData);
  expect($instances.get()).toEqual(instances);
});

test("prevent pasting portal into copy of it", async () => {
  const instances = toMap([
    createInstance("body", "Body", [
      { type: "id", value: "portal1" },
      { type: "id", value: "portal2" },
    ]),
    createInstance("portal1", portalComponent, [
      { type: "id", value: "fragment" },
    ]),
    createInstance("portal2", portalComponent, [
      { type: "id", value: "fragment" },
    ]),
    createInstance("fragment", "Fragment", []),
  ]);
  $instances.set(instances);
  selectInstance(["portal1", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  selectInstance(["portal2", "body"]);
  await instanceText.onPaste?.(clipboardData);
  expect($instances.get()).toEqual(instances);
});

test("insert portal into its sibling", async () => {
  setPageRoot("body");
  $instances.set(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "sibling" },
      ]),
      createInstance("portal", portalComponent, [
        { type: "id", value: "fragment" },
      ]),
      createInstance("fragment", "Fragment", []),
      createInstance("sibling", "Box", []),
    ])
  );
  selectInstance(["portal", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  selectInstance(["sibling", "body"]);
  await instanceText.onPaste?.(clipboardData);

  expect($instances.get()).toEqual(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "sibling" },
      ]),
      createInstance("portal", portalComponent, [
        { type: "id", value: "fragment" },
      ]),
      createInstance("fragment", "Fragment", []),
      createInstance("sibling", "Box", [{ type: "id", value: expectString }]),
      createInstance(expectString, portalComponent, [
        { type: "id", value: "fragment" },
      ]),
    ])
  );
});

test("inserts multi-root clipboard into descendant of copied non-portal root", async () => {
  setPageRoot("body");
  $instances.set(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "box" },
      ]),
      createInstance("portal", portalComponent, [
        { type: "id", value: "fragment" },
      ]),
      createInstance("fragment", "Fragment", []),
      createInstance("box", "Box", [{ type: "id", value: "target" }]),
      createInstance("target", "Box", []),
    ])
  );
  selectInstances([
    ["portal", "body"],
    ["box", "body"],
  ]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  selectInstance(["target", "box", "body"]);

  await instanceText.onPaste?.(clipboardData);

  const targetChildren = $instances.get().get("target")?.children;
  const [pastedPortalId, pastedBoxId] =
    targetChildren?.map((child) => (child.type === "id" ? child.value : "")) ??
    [];
  expect(targetChildren).toEqual([
    { type: "id", value: expectString },
    { type: "id", value: expectString },
  ]);
  expect($instances.get().get(pastedPortalId ?? "")?.component).toBe(
    portalComponent
  );
  expect($instances.get().get(pastedBoxId ?? "")?.component).toBe("Box");
});

test("insert into portal fragment when portal is a target", async () => {
  setPageRoot("body");
  $instances.set(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "box" },
      ]),
      createInstance("portal", portalComponent, []),
      createInstance("box", "Box", []),
    ])
  );
  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  selectInstance(["portal", "body"]);

  // fragment not exists
  const prevInstances = $instances.get();
  await instanceText.onPaste?.(clipboardData);
  const newInstances = getMapDifference(prevInstances, $instances.get());
  const boxId = Array.from(newInstances.values()).find(
    (instance) => instance.component === "Box"
  )?.id;
  const fragmentId = Array.from(newInstances.values()).find(
    (instance) => instance.component === "Fragment"
  )?.id;
  if (boxId === undefined || fragmentId === undefined) {
    throw Error("Expected pasted Box and Fragment instances");
  }
  expect($instances.get()).toEqual(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "box" },
      ]),
      createInstance("portal", portalComponent, [
        { type: "id", value: fragmentId },
      ]),
      createInstance(fragmentId, "Fragment", [{ type: "id", value: boxId }]),
      createInstance("box", "Box", []),
      createInstance(boxId, "Box", []),
    ])
  );

  // fragment already exists
  selectInstance(["portal", "body"]);
  await instanceText.onPaste?.(clipboardData);
  expect($instances.get()).toEqual(
    toMap([
      createInstance("body", "Body", [
        { type: "id", value: "portal" },
        { type: "id", value: "box" },
      ]),
      createInstance("portal", portalComponent, [
        { type: "id", value: fragmentId },
      ]),
      createInstance(fragmentId, "Fragment", [
        { type: "id", value: boxId },
        { type: "id", value: expectString },
      ]),
      createInstance("box", "Box", []),
      createInstance(boxId, "Box", []),
      createInstance(expectString, "Box", []),
    ])
  );
});

const createOpacityKeyframeDecl = (
  property: `@keyframes ${string}`,
  fromOpacity: number,
  toOpacity = 1
): StyleDecl => ({
  styleSourceId: "root-local",
  breakpointId: "base",
  property,
  value: {
    type: "keyframes",
    value: [
      {
        offset: 0,
        styles: {
          opacity: { type: "unit", unit: "number", value: fromOpacity },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit", unit: "number", value: toOpacity },
        },
      },
    ],
  },
});

const setupRootKeyframePasteProject = ({
  includeCardToken = false,
  styles,
}: {
  includeCardToken?: boolean;
  styles: StyleDecl[];
}) => {
  setPageRoot("body");
  $breakpoints.set(toMap([{ id: "base", label: "Base" }]));
  $instances.set(
    toMap([
      createInstance("body", "Body", [{ type: "id", value: "box" }]),
      createInstance("box", "Box", []),
    ])
  );
  $styleSources.set(
    toMap([
      { type: "local", id: "root-local" },
      { type: "local", id: "box-local" },
      ...(includeCardToken
        ? [{ type: "token" as const, id: "card-token", name: "Card" }]
        : []),
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      [
        "box",
        {
          instanceId: "box",
          values: includeCardToken
            ? ["card-token", "box-local"]
            : ["box-local"],
        },
      ],
    ])
  );
  $styles.set(
    new Map<string, StyleDecl>(
      styles.map((style) => [getStyleDeclKey(style), style])
    )
  );
};

test("pasting an instance with conflicting :root @keyframes prompts for root style conflict resolution and honors keepBoth", async () => {
  const sourceFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0.4);
  const boxAnim: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn" },
  };
  setupRootKeyframePasteProject({ styles: [sourceFade, boxAnim] });

  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";

  // Target project has a different @keyframes fadeIn on :root
  const targetFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0);
  $styles.set(
    new Map<string, StyleDecl>([
      [getStyleDeclKey(targetFade), targetFade],
      [getStyleDeclKey(boxAnim), boxAnim],
    ])
  );

  const conflictSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("keepBoth");

  selectInstance(["body"]);
  await instanceText.onPaste?.(clipboardData);

  expect(conflictSpy).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({
        incomingStyle: expect.objectContaining({
          property: "@keyframes fadeIn",
        }),
      }),
    ]),
    { allowKeepBoth: true }
  );
  // Original :root @keyframes fadeIn is preserved and incoming is renamed to fadeIn-1
  expect($styles.get().get(getStyleDeclKey(targetFade))).toEqual(targetFade);
  expect($styles.get().has("root-local:base:@keyframes fadeIn-1:")).toBe(true);
  // Existing box keeps fadeIn while pasted box rewrites animationName to fadeIn-1
  expect($styles.get().get(getStyleDeclKey(boxAnim))?.value).toEqual({
    type: "unparsed",
    value: "fadeIn",
  });
  const pastedAnimDecl = Array.from($styles.get().values()).find(
    (styleDecl) =>
      styleDecl.property === "animationName" &&
      styleDecl.styleSourceId !== boxAnim.styleSourceId
  );
  expect(pastedAnimDecl?.value).toEqual({
    type: "unparsed",
    value: "fadeIn-1",
  });
});

test("paste Keep Both recomputes keyframe names against current project state after async conflict dialog", async () => {
  const sourceFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0);
  const boxAnim: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn" },
  };
  setupRootKeyframePasteProject({ styles: [sourceFade, boxAnim] });

  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  expect(clipboardData).not.toBe("");

  const targetFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0.4);
  const concurrentFade1 = createOpacityKeyframeDecl("@keyframes fadeIn-1", 0.8);
  $styles.set(
    new Map<string, StyleDecl>([
      [getStyleDeclKey(targetFade), targetFade],
      [getStyleDeclKey(boxAnim), boxAnim],
    ])
  );

  vi.spyOn(
    builderApiTesting.api,
    "showRootStyleConflictDialog"
  ).mockImplementationOnce(async () => {
    // Simulate another collaborator adding @keyframes fadeIn-1 while the dialog is open.
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(concurrentFade1), concurrentFade1);
    $styles.set(nextStyles);
    return "keepBoth";
  });

  selectInstance(["body"]);
  await instanceText.onPaste?.(clipboardData);

  // Concurrent @keyframes fadeIn-1 must NOT be overwritten; pasted keyframe must become fadeIn-2.
  expect($styles.get().get(getStyleDeclKey(targetFade))).toEqual(targetFade);
  expect($styles.get().get(getStyleDeclKey(concurrentFade1))).toEqual(
    concurrentFade1
  );
  expect($styles.get().has("root-local:base:@keyframes fadeIn-2:")).toBe(true);
  const pastedAnimDecl = Array.from($styles.get().values()).find(
    (styleDecl) =>
      styleDecl.property === "animationName" &&
      styleDecl.styleSourceId !== boxAnim.styleSourceId
  );
  expect(pastedAnimDecl?.value).toEqual({
    type: "unparsed",
    value: "fadeIn-2",
  });
});

test("aborts paste when the page changes after choosing ours removes all incoming root styles", async () => {
  const setup = (opacity: number, color: string) =>
    setupRootKeyframePasteProject({
      includeCardToken: true,
      styles: [
        createOpacityKeyframeDecl("@keyframes fadeIn", opacity),
        {
          styleSourceId: "box-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "fadeIn" },
        },
        {
          styleSourceId: "card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: color },
        },
      ],
    });
  setup(0, "red");
  selectInstance(["box", "body"]);
  const clipboard = (await instanceText.onCopy?.()) ?? "";
  setup(0.5, "blue");
  const pages = createDefaultPages({
    homePageId: "home-page",
    rootInstanceId: "body",
  });
  pages.pages.set("other", {
    ...pages.pages.get("home-page")!,
    id: "other",
    path: "/other",
    rootInstanceId: "other-body",
  });
  $pages.set(pages);
  $instances.set(
    new Map($instances.get()).set(
      "other-body",
      createInstance("other-body", "Body", [])
    )
  );
  const rootDialog = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("ours");
  const tokenDialog = vi
    .spyOn(builderApiTesting.api, "showTokenConflictDialog")
    .mockImplementationOnce(async () => {
      $selectedPageId.set("other");
      return "ours";
    });
  selectInstance(["body"]);
  const before = $instances.get();
  await instanceText.onPaste?.(clipboard);
  expect(rootDialog).toHaveBeenCalledOnce();
  expect(tokenDialog).toHaveBeenCalledOnce();
  expect($instances.get()).toEqual(before);
});

test("paste Keep Both re-validates root keyframe conflicts immediately before insertion after a later token conflict dialog", async () => {
  const sourceFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0);
  const boxAnim: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn" },
  };
  const sourceCardColor: StyleDecl = {
    styleSourceId: "card-token",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  setupRootKeyframePasteProject({
    includeCardToken: true,
    styles: [sourceFade, boxAnim, sourceCardColor],
  });

  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  expect(clipboardData).not.toBe("");

  const targetFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0.4);
  const targetCardColor: StyleDecl = {
    ...sourceCardColor,
    value: { type: "keyword", value: "blue" },
  };
  const concurrentFade1 = createOpacityKeyframeDecl("@keyframes fadeIn-1", 0.8);
  $styles.set(
    new Map<string, StyleDecl>([
      [getStyleDeclKey(targetFade), targetFade],
      [getStyleDeclKey(boxAnim), boxAnim],
      [getStyleDeclKey(targetCardColor), targetCardColor],
    ])
  );

  const rootConflictSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("keepBoth");
  vi.spyOn(
    builderApiTesting.api,
    "showTokenConflictDialog"
  ).mockImplementationOnce(async () => {
    // Simulate another collaborator inserting @keyframes fadeIn-1 during the later token dialog await.
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(concurrentFade1), concurrentFade1);
    $styles.set(nextStyles);
    return "ours";
  });

  selectInstance(["body"]);
  await instanceText.onPaste?.(clipboardData);

  // No duplicate root conflict prompt; collaborator's fadeIn-1 is preserved; pasted keyframe becomes fadeIn-2.
  expect(rootConflictSpy).toHaveBeenCalledTimes(1);
  expect($styles.get().get(getStyleDeclKey(targetFade))).toEqual(targetFade);
  expect($styles.get().get(getStyleDeclKey(concurrentFade1))).toEqual(
    concurrentFade1
  );
  expect($styles.get().has("root-local:base:@keyframes fadeIn-2:")).toBe(true);
  const pastedAnimDecl = Array.from($styles.get().values()).find(
    (styleDecl) =>
      styleDecl.property === "animationName" &&
      styleDecl.styleSourceId !== boxAnim.styleSourceId
  );
  expect(pastedAnimDecl?.value).toEqual({
    type: "unparsed",
    value: "fadeIn-2",
  });
});

test("paste pre-insert re-validation avoids duplicate prompt for unchanged theirs and honors cancel on newly introduced root keyframe conflict", async () => {
  const sourceFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0);
  const boxAnim: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn" },
  };
  const sourceCardColor: StyleDecl = {
    styleSourceId: "card-token",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "red" },
  };
  setupRootKeyframePasteProject({
    includeCardToken: true,
    styles: [sourceFade, boxAnim, sourceCardColor],
  });

  selectInstance(["box", "body"]);
  const clipboardData = (await instanceText.onCopy?.()) ?? "";
  expect(clipboardData).not.toBe("");

  const targetCardColor: StyleDecl = {
    ...sourceCardColor,
    value: { type: "keyword", value: "blue" },
  };
  const concurrentFade = createOpacityKeyframeDecl("@keyframes fadeIn", 0.6);
  // Initially NO fadeIn conflict, only a token conflict.
  $styles.set(
    new Map<string, StyleDecl>([
      [getStyleDeclKey(boxAnim), boxAnim],
      [getStyleDeclKey(targetCardColor), targetCardColor],
    ])
  );

  const rootConflictSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("cancel");
  vi.spyOn(
    builderApiTesting.api,
    "showTokenConflictDialog"
  ).mockImplementationOnce(async () => {
    // Collaborator adds a conflicting @keyframes fadeIn while token dialog is open.
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(concurrentFade), concurrentFade);
    $styles.set(nextStyles);
    return "ours";
  });

  const beforeInstances = $instances.get().size;
  selectInstance(["body"]);
  await instanceText.onPaste?.(clipboardData);

  // Re-validation detected the new root keyframe conflict, prompted once, and cancel aborted insertion.
  expect(rootConflictSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeInstances);
  expect($styles.get().get(getStyleDeclKey(concurrentFade))).toEqual(
    concurrentFade
  );

  // When user approves "theirs" and nothing drifts during token dialog, no duplicate prompt fires.
  rootConflictSpy.mockReset();
  rootConflictSpy.mockResolvedValue("theirs");
  vi.spyOn(
    builderApiTesting.api,
    "showTokenConflictDialog"
  ).mockResolvedValueOnce("ours");
  await instanceText.onPaste?.(clipboardData);
  expect(rootConflictSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeInstances + 1);
  expect($styles.get().get(getStyleDeclKey(sourceFade))).toEqual(sourceFade);
});

test("paste pre-insert re-validation skips second dialog on asset-ID-only rewrite after theirs, while detecting concurrent root changes and Keep Both suffix collisions", async () => {
  const makeAssetKeyframes = (assetId: string): StyleDecl["value"] => ({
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
      {
        offset: 1,
        styles: {
          "background-image": {
            type: "image",
            value: { type: "asset", value: assetId },
          },
        },
      },
    ],
  });

  const sourceAsset = {
    id: "source-kf-asset",
    projectId: "source-project",
    name: "kf-bg.png",
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 800, height: 600 },
  } satisfies Asset;
  const importedAsset = {
    ...sourceAsset,
    id: "imported-kf-asset",
    projectId: "my-project",
  } satisfies Asset;
  const existingTargetKf: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes bgSwap",
    value: makeAssetKeyframes("existing-kf-asset"),
  };
  const concurrentTargetKf: StyleDecl = {
    ...existingTargetKf,
    value: makeAssetKeyframes("concurrent-kf-asset"),
  };
  const concurrentSuffixedKf: StyleDecl = {
    ...existingTargetKf,
    property: "@keyframes bgSwap-1",
    value: makeAssetKeyframes("collaborator-suffixed-asset"),
  };
  const boxAnim: StyleDecl = {
    styleSourceId: "box-local",
    breakpointId: "base",
    property: "animationName",
    value: { type: "unparsed", value: "bgSwap" },
  };
  const targetCardColor: StyleDecl = {
    styleSourceId: "card-token",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "blue" },
  };

  const clipboardData = JSON.stringify({
    "@webstudio/instance/v0.1": {
      sourceOrigin: "https://source.example.com",
      instanceSelector: ["src-box", "src-body"],
      children: [{ type: "id", value: "src-box" }],
      instances: [createInstance("src-box", "Box", [])],
      assets: [sourceAsset],
      dataSources: [],
      resources: [],
      props: [],
      breakpoints: [{ id: "base", label: "Base" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["src-root-local"] },
        { instanceId: "src-box", values: ["src-card-token", "src-box-local"] },
      ],
      styleSources: [
        { type: "local", id: "src-root-local" },
        { type: "local", id: "src-box-local" },
        { type: "token", id: "src-card-token", name: "Card" },
      ],
      styles: [
        {
          styleSourceId: "src-root-local",
          breakpointId: "base",
          property: "@keyframes bgSwap",
          value: makeAssetKeyframes(sourceAsset.id),
        },
        {
          styleSourceId: "src-box-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "bgSwap" },
        },
        {
          styleSourceId: "src-card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    },
  });

  const resetTargetProject = () => {
    setPageRoot("body");
    $assets.set(new Map());
    $breakpoints.set(toMap([{ id: "base", label: "Base" }]));
    $instances.set(
      toMap([
        createInstance("body", "Body", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ])
    );
    $styleSources.set(
      toMap([
        { type: "local", id: "root-local" },
        { type: "local", id: "box-local" },
        { type: "token", id: "card-token", name: "Card" },
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["card-token", "box-local"] }],
      ])
    );
    $styles.set(
      new Map<string, StyleDecl>([
        [getStyleDeclKey(existingTargetKf), existingTargetKf],
        [getStyleDeclKey(boxAnim), boxAnim],
        [getStyleDeclKey(targetCardColor), targetCardColor],
      ])
    );
    selectInstance(["body"]);
  };

  resetTargetProject();
  const rootConflictSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("theirs");
  const tokenConflictSpy = vi
    .spyOn(builderApiTesting.api, "showTokenConflictDialog")
    .mockResolvedValue("ours");
  const importAssetsSpy = vi
    .spyOn(builderApiTesting.api, "importAssets")
    .mockResolvedValue(new Map([[sourceAsset.id, importedAsset]]));

  tokenConflictSpy.mockImplementationOnce(async () => {
    $selectedPageId.set(undefined);
    return "ours";
  });
  await instanceText.onPaste?.(clipboardData);
  expect(tokenConflictSpy).toHaveBeenCalledOnce();
  expect(importAssetsSpy).not.toHaveBeenCalled();

  // 1. Asset-ID-only rewrite after approving "theirs" should not show a second style dialog.
  resetTargetProject();
  rootConflictSpy.mockClear();
  tokenConflictSpy.mockClear();
  const beforeCount1 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);

  expect(rootConflictSpy).toHaveBeenCalledTimes(1);
  expect(tokenConflictSpy).toHaveBeenCalledTimes(1);
  expect(importAssetsSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeCount1 + 1);
  expect($styles.get().get(getStyleDeclKey(existingTargetKf))?.value).toEqual(
    makeAssetKeyframes(importedAsset.id)
  );

  // 2. Genuine concurrent root keyframe change during asset transfer still re-prompts and honors cancel.
  resetTargetProject();
  rootConflictSpy.mockReset();
  rootConflictSpy
    .mockResolvedValueOnce("theirs")
    .mockResolvedValueOnce("cancel");
  tokenConflictSpy.mockReset();
  tokenConflictSpy.mockResolvedValue("ours");
  importAssetsSpy.mockReset();
  importAssetsSpy.mockImplementationOnce(async () => {
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(concurrentTargetKf), concurrentTargetKf);
    $styles.set(nextStyles);
    return new Map([[sourceAsset.id, importedAsset]]);
  });

  const beforeCount2 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);

  expect(rootConflictSpy).toHaveBeenCalledTimes(2);
  expect($instances.get().size).toBe(beforeCount2);
  expect($styles.get().get(getStyleDeclKey(concurrentTargetKf))).toEqual(
    concurrentTargetKf
  );

  // 3. Concurrent Keep Both suffix collision during asset transfer safely re-suffixes without a second prompt.
  resetTargetProject();
  rootConflictSpy.mockReset();
  rootConflictSpy.mockResolvedValue("keepBoth");
  tokenConflictSpy.mockReset();
  tokenConflictSpy.mockResolvedValue("ours");
  importAssetsSpy.mockReset();
  importAssetsSpy.mockImplementationOnce(async () => {
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(concurrentSuffixedKf), concurrentSuffixedKf);
    $styles.set(nextStyles);
    return new Map([[sourceAsset.id, importedAsset]]);
  });

  const beforeCount3 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);

  expect(rootConflictSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeCount3 + 1);
  expect($styles.get().get(getStyleDeclKey(existingTargetKf))).toEqual(
    existingTargetKf
  );
  expect($styles.get().get(getStyleDeclKey(concurrentSuffixedKf))).toEqual(
    concurrentSuffixedKf
  );
  expect(
    $styles.get().get("root-local:base:@keyframes bgSwap-2:")?.value
  ).toEqual(makeAssetKeyframes(importedAsset.id));
  const pastedAnimDecl = Array.from($styles.get().values()).find(
    (styleDecl) =>
      styleDecl.property === "animationName" &&
      styleDecl.styleSourceId !== boxAnim.styleSourceId
  );
  expect(pastedAnimDecl?.value).toEqual({
    type: "unparsed",
    value: "bgSwap-2",
  });
});

test("revalidates concurrent non-keyframe root style conflicts during async paste steps", async () => {
  const incomingColor: StyleDecl = {
    styleSourceId: "src-root-local",
    breakpointId: "base",
    property: "--brand-color",
    value: { type: "unparsed", value: "red" },
  };
  const existingColor: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "--brand-color",
    value: { type: "unparsed", value: "blue" },
  };
  const concurrentColor: StyleDecl = {
    ...existingColor,
    value: { type: "unparsed", value: "green" },
  };
  const targetTokenColor: StyleDecl = {
    styleSourceId: "card-token",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "blue" },
  };
  const clipboardData = JSON.stringify({
    "@webstudio/instance/v0.1": {
      sourceOrigin: window.location.origin,
      instanceSelector: ["src-box", "src-body"],
      children: [{ type: "id", value: "src-box" }],
      instances: [createInstance("src-box", "Box", [])],
      assets: [],
      dataSources: [],
      resources: [],
      props: [],
      breakpoints: [{ id: "base", label: "Base" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["src-root-local"] },
        { instanceId: "src-box", values: ["src-card-token"] },
      ],
      styleSources: [
        { type: "local", id: "src-root-local" },
        { type: "token", id: "src-card-token", name: "Card" },
      ],
      styles: [
        incomingColor,
        {
          styleSourceId: "src-card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    },
  });
  const reset = (rootColor?: StyleDecl) => {
    setPageRoot("body");
    $assets.set(new Map());
    $breakpoints.set(toMap([{ id: "base", label: "Base" }]));
    $instances.set(
      toMap([
        createInstance("body", "Body", [{ type: "id", value: "box" }]),
        createInstance("box", "Box", []),
      ])
    );
    $styleSources.set(
      toMap([
        { type: "local", id: "root-local" },
        { type: "token", id: "card-token", name: "Card" },
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["card-token"] }],
      ])
    );
    const styles = new Map<string, StyleDecl>([
      [getStyleDeclKey(targetTokenColor), targetTokenColor],
    ]);
    if (rootColor !== undefined) {
      styles.set(getStyleDeclKey(rootColor), rootColor);
    }
    $styles.set(styles);
    selectInstance(["body"]);
  };

  // 1. New non-keyframe :root conflict appearing during token dialog must prompt and honor cancel.
  reset();
  const rootSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValue("cancel");
  const tokenSpy = vi
    .spyOn(builderApiTesting.api, "showTokenConflictDialog")
    .mockImplementationOnce(async () => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey(existingColor),
          existingColor
        )
      );
      return "ours";
    });
  const beforeCount1 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);
  expect(rootSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeCount1);
  expect($styles.get().get(getStyleDeclKey(existingColor))).toEqual(
    existingColor
  );

  // 2. Concurrent mutation to an approved "theirs" non-keyframe :root style re-prompts; unchanged "theirs" does not.
  reset(existingColor);
  rootSpy
    .mockReset()
    .mockResolvedValueOnce("theirs")
    .mockResolvedValueOnce("cancel");
  tokenSpy.mockReset().mockImplementationOnce(async () => {
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey(concurrentColor),
        concurrentColor
      )
    );
    return "ours";
  });
  const beforeCount2 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);
  expect(rootSpy).toHaveBeenCalledTimes(2);
  expect($instances.get().size).toBe(beforeCount2);
  expect($styles.get().get(getStyleDeclKey(concurrentColor))).toEqual(
    concurrentColor
  );

  reset(existingColor);
  rootSpy.mockReset().mockResolvedValue("theirs");
  tokenSpy.mockReset().mockResolvedValue("ours");
  const beforeCount3 = $instances.get().size;
  await instanceText.onPaste?.(clipboardData);
  expect(rootSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeCount3 + 1);
  expect($styles.get().get(getStyleDeclKey(existingColor))?.value).toEqual(
    incomingColor.value
  );

  // 3. Asset-ID-only remap on an approved "theirs" non-keyframe :root style does not re-prompt.
  const sourceAsset: Asset = {
    id: "src-root-bg",
    projectId: "source-project",
    name: "root-bg.png",
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 800, height: 600 },
  };
  const importedAsset: Asset = {
    ...sourceAsset,
    id: "imported-root-bg",
    projectId: "my-project",
  };
  const existingRootBg: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "backgroundImage",
    value: { type: "image", value: { type: "asset", value: "existing-bg" } },
  };
  const assetClipboardData = JSON.stringify({
    "@webstudio/instance/v0.1": {
      ...JSON.parse(clipboardData)["@webstudio/instance/v0.1"],
      sourceOrigin: "https://source.example.com",
      assets: [sourceAsset],
      styles: [
        {
          styleSourceId: "src-root-local",
          breakpointId: "base",
          property: "backgroundImage",
          value: {
            type: "image",
            value: { type: "asset", value: sourceAsset.id },
          },
        },
        {
          styleSourceId: "src-card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    },
  });
  reset(existingRootBg);
  rootSpy.mockReset().mockResolvedValue("theirs");
  tokenSpy.mockReset().mockResolvedValue("ours");
  const importAssetsSpy = vi
    .spyOn(builderApiTesting.api, "importAssets")
    .mockResolvedValue(new Map([[sourceAsset.id, importedAsset]]));
  const beforeCount4 = $instances.get().size;
  await instanceText.onPaste?.(assetClipboardData);
  expect(importAssetsSpy).toHaveBeenCalledTimes(1);
  expect(rootSpy).toHaveBeenCalledTimes(1);
  expect($instances.get().size).toBe(beforeCount4 + 1);
  expect($styles.get().get(getStyleDeclKey(existingRootBg))?.value).toEqual({
    type: "image",
    value: { type: "asset", value: importedAsset.id },
  });
});

test("re-suffixes keepBoth keyframes before re-prompting on mixed concurrent root conflicts", async () => {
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
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  });

  const existingFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: makeKf(0),
  };
  const collaboratorFadeIn1: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn-1",
    value: makeKf(0.4),
  };
  const collaboratorPulse: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes pulse",
    value: makeKf(0.3),
  };
  const targetTokenStyle: StyleDecl = {
    styleSourceId: "target-card-token",
    breakpointId: "base",
    property: "color",
    value: { type: "keyword", value: "blue" },
  };

  setPageRoot("body");
  $assets.set(new Map());
  $breakpoints.set(toMap([{ id: "base", label: "Base" }]));
  $instances.set(
    toMap([
      createInstance("body", "Body", [{ type: "id", value: "box" }]),
      createInstance("box", "Box", []),
    ])
  );
  $styleSources.set(
    toMap([
      { type: "local", id: "root-local" },
      { type: "token", id: "target-card-token", name: "card" },
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["box", { instanceId: "box", values: ["target-card-token"] }],
    ])
  );
  $styles.set(
    new Map([
      [getStyleDeclKey(existingFadeIn), existingFadeIn],
      [getStyleDeclKey(targetTokenStyle), targetTokenStyle],
    ])
  );
  selectInstance(["body"]);

  const clipboardData = JSON.stringify({
    "@webstudio/instance/v0.1": {
      sourceOrigin: window.location.origin,
      instanceSelector: ["src-box", "src-body"],
      children: [{ type: "id", value: "src-box" }],
      instances: [createInstance("src-box", "Box", [])],
      props: [],
      dataSources: [],
      resources: [],
      assets: [],
      breakpoints: [{ id: "base", label: "Base" }],
      styleSources: [
        { type: "local", id: "src-root-local" },
        { type: "local", id: "src-box-local" },
        { type: "token", id: "src-card-token", name: "card" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["src-root-local"] },
        { instanceId: "src-box", values: ["src-box-local", "src-card-token"] },
      ],
      styles: [
        {
          styleSourceId: "src-root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
          value: makeKf(0.8),
        },
        {
          styleSourceId: "src-root-local",
          breakpointId: "base",
          property: "@keyframes pulse",
          value: makeKf(0.7),
        },
        {
          styleSourceId: "src-box-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "fadeIn" },
        },
        {
          styleSourceId: "src-card-token",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    },
  });

  // 1st prompt: fadeIn -> user picks keepBoth (becomes fadeIn-1)
  // During token dialog: collaborator concurrently adds BOTH fadeIn-1 and pulse
  // 2nd prompt: must ONLY ask about pulse (fadeIn-1 already re-suffixed to fadeIn-2),
  // and picking "ours" for pulse must keep collaborator's fadeIn-1 intact and bind box to fadeIn-2!
  const rootSpy = vi
    .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
    .mockResolvedValueOnce("keepBoth")
    .mockResolvedValueOnce("ours");
  vi.spyOn(
    builderApiTesting.api,
    "showTokenConflictDialog"
  ).mockImplementationOnce(async () => {
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(collaboratorFadeIn1), collaboratorFadeIn1);
    nextStyles.set(getStyleDeclKey(collaboratorPulse), collaboratorPulse);
    $styles.set(nextStyles);
    return "ours";
  });

  await instanceText.onPaste?.(clipboardData);

  expect(rootSpy).toHaveBeenCalledTimes(2);
  const secondPromptProps =
    rootSpy.mock.calls[1]?.[0].map((c) => c.incomingStyle.property) ?? [];
  expect(secondPromptProps).toEqual(["@keyframes pulse"]);
  expect(
    $styles.get().get("root-local:base:@keyframes fadeIn-1:")?.value
  ).toEqual(collaboratorFadeIn1.value);
  expect(
    $styles.get().get("root-local:base:@keyframes fadeIn-2:")?.value
  ).toEqual(makeKf(0.8));
  expect($styles.get().get("root-local:base:@keyframes pulse:")?.value).toEqual(
    collaboratorPulse.value
  );
  expect(
    Array.from($styles.get().values()).some(
      (decl) =>
        decl.property === "animationName" &&
        decl.value.type === "unparsed" &&
        decl.value.value === "fadeIn-2"
    )
  ).toBe(true);
});

test("multi-copy keeps the original root source order for different animation dependencies", async () => {
  const previous = {
    instances: $instances.get(),
    styles: $styles.get(),
    styleSources: $styleSources.get(),
    selections: $styleSourceSelections.get(),
    breakpoints: $breakpoints.get(),
  };
  try {
    $instances.set(
      toMap([
        createInstance("body0", "Body", [
          { type: "id", value: "box1" },
          { type: "id", value: "box2" },
        ]),
        createInstance("box1", "Box", []),
        createInstance("box2", "Box", []),
      ])
    );
    $breakpoints.set(toMap([{ id: "base", label: "Base" }]));
    $styleSources.set(
      toMap(
        ["a", "b", "local-one", "local-two"].map((id) => ({
          id,
          type: "local" as const,
        }))
      )
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["a", "b"] },
        ],
        ["box1", { instanceId: "box1", values: ["local-one"] }],
        ["box2", { instanceId: "box2", values: ["local-two"] }],
      ])
    );
    const keyframe = (
      styleSourceId: string,
      name: string,
      opacity: number
    ): StyleDecl => ({
      styleSourceId,
      breakpointId: "base",
      property: `@keyframes ${name}`,
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: {
              opacity: { type: "unit", unit: "number", value: opacity },
            },
          },
        ],
      },
    });
    const decls: StyleDecl[] = [
      keyframe("a", "fade", 0.1),
      keyframe("b", "fade", 0.9),
      keyframe("b", "pulse", 0.5),
      {
        styleSourceId: "local-one",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "pulse" },
      },
      {
        styleSourceId: "local-two",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "fade" },
      },
    ];
    $styles.set(new Map(decls.map((decl) => [getStyleDeclKey(decl), decl])));
    for (const ids of [
      ["box1", "box2"],
      ["box2", "box1"],
    ]) {
      selectInstances(ids.map((id) => [id, "body0"]));
      const clipboardData = await instanceText.onCopy?.();
      const fragment = JSON.parse(clipboardData ?? "")[
        "@webstudio/instances/v0.1"
      ].fragment;
      expect(
        fragment.styleSourceSelections.find(
          (selection: { instanceId: string }) =>
            selection.instanceId === ROOT_INSTANCE_ID
        )?.values
      ).toEqual(["a", "b"]);
    }
  } finally {
    $instances.set(previous.instances);
    $styles.set(previous.styles);
    $styleSources.set(previous.styleSources);
    $styleSourceSelections.set(previous.selections);
    $breakpoints.set(previous.breakpoints);
  }
});

test("copying the root is a no-op while project pages are loading", async () => {
  const previous = $pages.get();
  selectInstance(["body0"]);
  try {
    $pages.set(undefined);
    await expect(instanceText.onCopy?.()).resolves.toBeUndefined();
  } finally {
    $pages.set(previous);
  }
});
