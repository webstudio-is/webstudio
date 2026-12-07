import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { enableMapSet } from "immer";
import { globalProgress } from "@webstudio-is/design-system";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import { copyStyleSourceTransfer } from "@webstudio-is/project-build/runtime";
import { coreMetas, type Asset, type Instance } from "@webstudio-is/sdk";
import * as baseComponentMetas from "@webstudio-is/sdk-components-react/metas";
import { __testing__ as builderApiTesting } from "../builder-api";
import { getWebstudioData } from "../instance-utils/data";
import { $registeredComponentMetas, selectInstance } from "../nano-states";
import { $selectedPageId } from "../nano-states/pages";
import {
  $assets,
  $breakpoints,
  $instances,
  $pages,
  $project,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "../sync/data-stores";
import { registerContainers } from "../sync/sync-stores";
import { pasteHandled } from "./copy-paste";
import {
  copyReusableStyleSourceData,
  styleSource,
} from "./plugin-style-source";

afterAll(builderApiTesting.useLocalApi());

enableMapSet();
registerContainers();

const setupStyleSourceStore = () => {
  globalProgress.reset();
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
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body0",
        {
          type: "instance",
          id: "body0",
          component: "Body",
          children: [{ type: "id", value: "box0" }],
        },
      ],
      [
        "box0",
        {
          type: "instance",
          id: "box0",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  $assets.set(new Map());
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $styles.set(new Map());
};

describe("style-source copy-paste plugin", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalProgress.reset();
  });

  test("does not start global progress for same-project style source pastes when all assets are locally reusable", async () => {
    setupStyleSourceStore();
    const assetUrl = `${window.location.origin}/cgi/image/bg.png?format=raw`;
    const localAsset = {
      id: assetUrl,
      projectId: "my-project",
      name: "bg.png",
      type: "image",
      size: 128,
      format: "png",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 1200, height: 800 },
    } satisfies Asset;
    $assets.set(new Map([[localAsset.id, localAsset]]));
    $styleSources.set(new Map([["local-0", { id: "local-0", type: "local" }]]));
    $styleSourceSelections.set(
      new Map([["box0", { instanceId: "box0", values: ["local-0"] }]])
    );
    $styles.set(
      new Map([
        [
          "local-0:base:backgroundImage:",
          {
            styleSourceId: "local-0",
            breakpointId: "base",
            property: "backgroundImage",
            value: {
              type: "layers",
              value: [
                {
                  type: "image",
                  value: { type: "asset", value: localAsset.id },
                },
              ],
            },
          },
        ],
      ])
    );
    const clipboardData = copyReusableStyleSourceData("local-0", "local");
    selectInstance(["box0", "body0"]);

    const importAssets = vi.spyOn(builderApiTesting.api, "importAssets");
    const finishedProgress = globalProgress.start(10);
    finishedProgress.complete();
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });

    try {
      expect(await styleSource.onPaste?.(clipboardData)).toEqual(pasteHandled);
      expect(importAssets).toHaveBeenCalledWith("my-project", [
        {
          asset: expect.objectContaining({
            id: assetUrl,
            name: "bg.png",
            type: "image",
          }),
          url: assetUrl,
        },
      ]);
      expect(seenValues).toEqual([]);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 100,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });

  test("tracks global progress when pasting style sources with non-reusable assets and resets on failure", async () => {
    setupStyleSourceStore();
    const sourceOrigin = "https://source.example.com";
    const sourceAssetId = `${sourceOrigin}/cgi/image/bg.png?format=raw`;
    const sourceAsset = {
      id: "source-bg",
      projectId: "source-project",
      name: "bg.png",
      type: "image",
      size: 128,
      format: "png",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: null,
      meta: { width: 1200, height: 800 },
    } satisfies Asset;
    const importedAsset = {
      ...sourceAsset,
      id: "imported-bg",
      projectId: "my-project",
    } satisfies Asset;
    $assets.set(new Map([[sourceAsset.id, sourceAsset]]));
    $styleSources.set(new Map([["local-0", { id: "local-0", type: "local" }]]));
    $styleSourceSelections.set(
      new Map([["box0", { instanceId: "box0", values: ["local-0"] }]])
    );
    $styles.set(
      new Map([
        [
          "local-0:base:backgroundImage:",
          {
            styleSourceId: "local-0",
            breakpointId: "base",
            property: "backgroundImage",
            value: {
              type: "layers",
              value: [
                {
                  type: "image",
                  value: { type: "asset", value: sourceAsset.id },
                },
              ],
            },
          },
        ],
      ])
    );
    const clipboardData = copyStyleSourceTransfer(getWebstudioData(), {
      styleSourceId: "local-0",
      sourceType: "local",
      sourceOrigin,
    }).data;
    $assets.set(new Map());
    selectInstance(["box0", "body0"]);

    const importAssets = vi
      .spyOn(builderApiTesting.api, "importAssets")
      .mockImplementationOnce(async (_projectId, _inputs, dependencies) => {
        dependencies?.onProgress?.(52.5);
        $assets.set(new Map([[importedAsset.id, importedAsset]]));
        return new Map([[sourceAssetId, importedAsset]]);
      })
      .mockRejectedValueOnce(new Error("import failed"));

    let maxActiveCount = 0;
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      const snapshot = globalProgress.getSnapshot();
      maxActiveCount = Math.max(maxActiveCount, snapshot.activeCount);
      seenValues.push(snapshot.value);
    });

    try {
      expect(await styleSource.onPaste?.(clipboardData)).toEqual(pasteHandled);
      expect(importAssets).toHaveBeenCalledWith(
        "my-project",
        expect.any(Array),
        { onProgress: expect.any(Function) }
      );
      expect(maxActiveCount).toBe(1);
      expect(seenValues).toEqual([10, 53, 100]);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 100,
        activeCount: 0,
      });

      expect(await styleSource.onPaste?.(clipboardData)).toEqual({
        success: false,
        error:
          "Could not transfer assets from the source Webstudio deployment. Make sure it is reachable and try again.",
      });
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });
});
