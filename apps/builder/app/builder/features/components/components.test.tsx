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
} from "@webstudio-is/sdk";
import { canvasComponentLibraries } from "@webstudio-is/sdk-components-registry/canvas";
import { CollapsibleProvider } from "~/builder/shared/collapsible-section";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import {
  $registeredComponentMetas,
  $registeredTemplates,
  registerComponentLibrary,
  selectInstance,
  selectPage,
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
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { ComponentsPanel } from "./components";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();

const restoreLocalApi = builderApiTesting.useLocalApi();
const previousMetas = $registeredComponentMetas.get();
const previousTemplates = $registeredTemplates.get();

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

afterAll(() => {
  $registeredComponentMetas.set(previousMetas);
  $registeredTemplates.set(previousTemplates);
  restoreLocalApi();
});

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

const setupRadixConflictProject = () => {
  $registeredComponentMetas.set(new Map(Object.entries(coreMetas)));
  $registeredTemplates.set(new Map());
  for (const library of canvasComponentLibraries) {
    registerComponentLibrary(library);
  }
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  $project.set({ id: "project-1" } as Project);
  $pages.set(
    createDefaultPages({ homePageId: "homePageId", rootInstanceId: "bodyId" })
  );
  selectPage("homePageId");
  $instances.set(
    new Map([
      [
        "bodyId",
        { type: "instance", id: "bodyId", component: "Body", children: [] },
      ],
    ])
  );
  $props.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $assets.set(new Map());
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
  selectInstance(["bodyId"]);
};

const renderComponentsPanel = (onClose: () => void) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <CollapsibleProvider>
          <ComponentsPanel publish={vi.fn()} onClose={onClose} />
        </CollapsibleProvider>
      </TooltipProvider>
    );
  });
  return container;
};

const clickDialogCard = (container: HTMLElement) => {
  const dialogItem = container.querySelector<HTMLElement>(
    '[data-drag-component="@webstudio-is/sdk-components-react-radix:Dialog"]'
  );
  expect(dialogItem).not.toBeNull();
  act(() => {
    dialogItem!.click();
  });
};

test("inserts a standalone Lottie player from the Components panel", async () => {
  setupRadixConflictProject();
  const onClose = vi.fn();
  const container = renderComponentsPanel(onClose);
  const card = container.querySelector<HTMLElement>(
    '[data-drag-component="Lottie"]'
  );
  expect(card).not.toBeNull();
  await act(async () => card!.click());
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(
    Array.from($instances.get().values(), ({ component }) => component)
  ).toEqual(["Body", "Lottie"]);
});

describe("ComponentsPanel keyframe conflict handling", () => {
  test("keeps panel open on cancel, closes on confirmed insert, and does not close after unmount", async () => {
    // 1. Cancel keeps ComponentsPanel open
    setupRadixConflictProject();
    const onCloseCancel = vi.fn();
    const cancelSpy = vi
      .spyOn(builderApiTesting.api, "showRootStyleConflictDialog")
      .mockResolvedValueOnce("cancel");

    const cancelContainer = renderComponentsPanel(onCloseCancel);
    clickDialogCard(cancelContainer);

    await vi.waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onCloseCancel).not.toHaveBeenCalled();
    expect($instances.get().get("bodyId")?.children).toEqual([]);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 2. Confirmed insert ("keepBoth") closes ComponentsPanel
    setupRadixConflictProject();
    const onCloseConfirm = vi.fn();
    vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    ).mockResolvedValueOnce("keepBoth");

    const confirmContainer = renderComponentsPanel(onCloseConfirm);
    clickDialogCard(confirmContainer);

    await vi.waitFor(() => {
      expect(onCloseConfirm).toHaveBeenCalledTimes(1);
    });
    expect($instances.get().get("bodyId")?.children).toHaveLength(1);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 3. Unmounting panel while dialog is open does not call onClose after resolution
    setupRadixConflictProject();
    const onCloseUnmounted = vi.fn();
    let resolveDialog: ((value: "keepBoth") => void) | undefined;
    vi.spyOn(
      builderApiTesting.api,
      "showRootStyleConflictDialog"
    ).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDialog = resolve;
        })
    );

    const unmountContainer = renderComponentsPanel(onCloseUnmounted);
    clickDialogCard(unmountContainer);

    await vi.waitFor(() => {
      expect(resolveDialog).toBeDefined();
    });
    act(() => root?.unmount());
    root = undefined;

    await act(async () => {
      resolveDialog!("keepBoth");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onCloseUnmounted).not.toHaveBeenCalled();
  });
});
