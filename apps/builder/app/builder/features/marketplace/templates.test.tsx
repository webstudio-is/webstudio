import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  coreMetas,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
  type WebstudioData,
} from "@webstudio-is/sdk";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import { CollapsibleProvider } from "~/builder/shared/collapsible-section";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import {
  $registeredComponentMetas,
  $selectedPageId,
  selectInstance,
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
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import { registerContainers } from "~/shared/sync/sync-stores";
import { Templates } from "./templates";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { api: builderApi } = builderApiTesting;
afterAll(builderApiTesting.useLocalApi());

registerContainers();
$registeredComponentMetas.set(
  new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
);

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const createOpacityKeyframes = (
  from: number,
  to: number
): Extract<StyleDecl["value"], { type: "keyframes" }> => ({
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: { opacity: { type: "unit", unit: "number", value: from } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: to } },
    },
  ],
});

const setupTargetProject = () => {
  $project.set({ id: "target-project" } as Project);
  $assets.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $props.set(new Map());
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ])
  );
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
        {
          type: "instance",
          id: "boxId",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  $styleSources.set(
    new Map([["target-root", { type: "local", id: "target-root" }]])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ])
  );
  const existingBase: StyleDecl = {
    styleSourceId: "target-root",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: createOpacityKeyframes(0, 1),
  };
  const existingMobile: StyleDecl = {
    styleSourceId: "target-root",
    breakpointId: "mobile",
    property: "@keyframes fadeIn",
    value: createOpacityKeyframes(0.1, 1),
  };
  $styles.set(
    new Map([
      [getStyleDeclKey(existingBase), existingBase],
      [getStyleDeclKey(existingMobile), existingMobile],
    ])
  );
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
  selectInstance(["boxId", "bodyId"]);
};

const createMarketplaceSectionData = (): WebstudioData => {
  const pages = createDefaultPages({ rootInstanceId: "sectionBody" });
  const homePage = pages.pages.get(pages.homePageId)!;
  homePage.name = "Hero Section";
  homePage.marketplace = { include: true, category: "Hero" };

  const incomingKeyframes: StyleDecl = {
    styleSourceId: "source-root",
    breakpointId: "source-base",
    property: "@keyframes fadeIn",
    value: createOpacityKeyframes(0.5, 1),
  };
  const incomingAnimName: StyleDecl = {
    styleSourceId: "source-section",
    breakpointId: "source-base",
    property: "animationName",
    value: { type: "unparsed", value: "fadeIn" },
  };

  return {
    pages,
    assets: new Map(),
    breakpoints: new Map([
      ["source-base", { id: "source-base", label: "Base" }],
    ]),
    dataSources: new Map(),
    resources: new Map(),
    props: new Map(),
    instances: new Map([
      [
        "sectionBody",
        {
          type: "instance",
          id: "sectionBody",
          component: "Body",
          children: [{ type: "id", value: "heroBox" }],
        },
      ],
      [
        "heroBox",
        {
          type: "instance",
          id: "heroBox",
          component: "Box",
          children: [],
        },
      ],
    ]),
    styleSources: new Map([
      ["source-root", { type: "local", id: "source-root" }],
      ["source-section", { type: "local", id: "source-section" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
      ],
      ["heroBox", { instanceId: "heroBox", values: ["source-section"] }],
    ]),
    styles: new Map([
      [getStyleDeclKey(incomingKeyframes), incomingKeyframes],
      [getStyleDeclKey(incomingAnimName), incomingAnimName],
    ]),
  };
};

const clickMarketplaceSection = (data: WebstudioData) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <CollapsibleProvider initialOpen="*">
          <Templates
            name="Sections"
            projectId="marketplace-project"
            productCategory="sectionTemplates"
            authorizationToken={undefined}
            data={data}
            onOpenChange={() => {}}
          />
        </CollapsibleProvider>
      </TooltipProvider>
    );
  });
  const option = container.querySelector<HTMLElement>('[role="option"]');
  expect(option).not.toBeNull();
  act(() => {
    option!.click();
  });
};

describe("Marketplace section root keyframe conflict resolution", () => {
  test("routes section insertion through root conflict resolution and respects cancel, keepBoth, and theirs", async () => {
    // 1. Cancel prevents insertion and preserves existing root keyframes
    setupTargetProject();
    const cancelSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValue("cancel");

    clickMarketplaceSection(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    });
    expect(cancelSpy.mock.calls[0]?.[1]).toEqual({ allowKeepBoth: true });
    expect($instances.get().size).toBe(2);
    expect(
      $styles.get().get("target-root:base:@keyframes fadeIn:")?.value
    ).toEqual(createOpacityKeyframes(0, 1));
    expect(
      $styles.get().get("target-root:mobile:@keyframes fadeIn:")?.value
    ).toEqual(createOpacityKeyframes(0.1, 1));

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 2. Keep both preserves existing keyframes and renames incoming section's keyframe + reference
    setupTargetProject();
    const keepBothSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValue("keepBoth");

    clickMarketplaceSection(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect($instances.get().size).toBe(3);
    });
    expect(keepBothSpy).toHaveBeenCalledTimes(1);
    expect(
      $styles.get().get("target-root:base:@keyframes fadeIn:")?.value
    ).toEqual(createOpacityKeyframes(0, 1));
    expect(
      $styles.get().get("target-root:base:@keyframes fadeIn-1:")?.value
    ).toEqual(createOpacityKeyframes(0.5, 1));
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.property === "animationName" &&
          decl.value.type === "unparsed" &&
          decl.value.value === "fadeIn-1"
      )
    ).toBe(true);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 3. Use incoming replaces target fadeIn family and removes stale target mobile variant
    setupTargetProject();
    const theirsSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValue("theirs");

    clickMarketplaceSection(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect($instances.get().size).toBe(3);
    });
    expect(theirsSpy).toHaveBeenCalledTimes(1);
    expect(
      $styles.get().get("target-root:base:@keyframes fadeIn:")?.value
    ).toEqual(createOpacityKeyframes(0.5, 1));
    expect($styles.get().has("target-root:mobile:@keyframes fadeIn:")).toBe(
      false
    );
  });

  test("page insertion revalidates concurrent root conflicts and aborts on null builderApi response or project switch", async () => {
    const clickMarketplacePage = (data: WebstudioData) => {
      const container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => {
        root!.render(
          <TooltipProvider>
            <CollapsibleProvider initialOpen="*">
              <Templates
                name="Pages"
                projectId="marketplace-project"
                productCategory="pageTemplates"
                authorizationToken={undefined}
                data={data}
                onOpenChange={() => {}}
              />
            </CollapsibleProvider>
          </TooltipProvider>
        );
      });
      const option = container.querySelector<HTMLElement>('[role="option"]');
      expect(option).not.toBeNull();
      act(() => {
        option!.click();
      });
    };

    // 1. Concurrent root keyframe edit during dialog re-prompts instead of overwriting
    setupTargetProject();
    const concurrentKf = createOpacityKeyframes(0.9, 1);
    const conflictSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockImplementationOnce(async () => {
        const nextStyles = new Map($styles.get());
        nextStyles.set("target-root:base:@keyframes fadeIn:", {
          styleSourceId: "target-root",
          breakpointId: "base",
          property: "@keyframes fadeIn",
          value: concurrentKf,
        });
        $styles.set(nextStyles);
        return "theirs";
      })
      .mockResolvedValueOnce("cancel");

    clickMarketplacePage(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect(conflictSpy).toHaveBeenCalledTimes(2);
    });
    expect(
      $styles.get().get("target-root:base:@keyframes fadeIn:")?.value
    ).toEqual(concurrentKf);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 2. Project switch mid-dialog aborts page copy
    setupTargetProject();
    const pageCountBefore = $pages.get()?.pages.size ?? 0;
    const switchSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockImplementationOnce(async () => {
        $project.set({ id: "other-project" } as Project);
        return "theirs";
      });

    clickMarketplacePage(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect(switchSpy).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect($pages.get()?.pages.size).toBe(pageCountBefore);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 3. null response from builderApi aborts cleanly without copying
    setupTargetProject();
    const nullSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValueOnce(null as never);

    clickMarketplacePage(createMarketplaceSectionData());

    await vi.waitFor(() => {
      expect(nullSpy).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect($pages.get()?.pages.size).toBe(pageCountBefore);
  });
});
