import { Fragment, useState, type ComponentProps } from "react";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { AssetThumbnail } from "./asset-thumbnail";
import { BackThumbnail, FolderThumbnail } from "./asset-folder-thumbnail";
import type { Asset } from "@webstudio-is/sdk";
import { createAssetFolderFixture } from "@webstudio-is/sdk/testing";
import { $assetManagerClipboard } from "./asset-manager-clipboard";
import { createAssetManagerTestRenderer } from "./test-utils";
import {
  $authPermit,
  $builderMode,
  $selectedPageId,
} from "~/shared/nano-states";
import type { AssetManagerThumbnailInteractions } from "./asset-manager-thumbnail";
import {
  $assetFolders,
  $assets,
  $pages,
  $project,
} from "~/shared/sync/data-stores";
import {
  createDefaultCollectionConfig,
  parseCollectionConfig,
} from "@webstudio-is/content-engine";
import { createDefaultPages } from "@webstudio-is/project-build";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { createContentCollectionFolder } from "./asset-folder-dialogs";
import { AssetsPanel } from "~/builder/features/assets/assets";
import { getSetting, setSetting } from "../client-settings";
import { clientSettingsStorageKey } from "~/shared/color-scheme";
import {
  createAssetContentBridge,
  __testing__ as bridgeTesting,
} from "~/shared/asset-content-bridge.client";
import {
  assetContentDescriptorHeader,
  serializeAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";

const { initBridge, clearBridge } = bridgeTesting;

const folder = createAssetFolderFixture({ id: "folder", name: "Documents" });
const uploadedAssetContainer = {
  status: "uploaded",
  asset: {
    id: "asset",
    projectId: "project",
    name: "document.pdf",
    format: "pdf",
    size: 100,
    type: "file",
    meta: {},
    createdAt: "2026-01-01T00:00:00.000Z",
  },
} satisfies ComponentProps<typeof AssetThumbnail>["assetContainer"];

const createInteractions = (
  onSelectionChange = vi.fn()
): AssetManagerThumbnailInteractions => ({
  onSelectionChange: (_item, selected) => onSelectionChange(selected),
  onItemPointerDown: vi.fn(),
  onItemClick: vi.fn(),
  onModifiedArrow: vi.fn(),
  onContextMenuSelection: vi.fn(),
  onContextMenuActions: vi.fn(),
  getDragItems: (item) => [item],
});

const createFolderThumbnail = (
  props: Partial<ComponentProps<typeof FolderThumbnail>> = {}
) => (
  <FolderThumbnail
    folder={folder}
    selected={false}
    canManage={false}
    interactions={createInteractions()}
    canMoveItems={() => false}
    onOpen={vi.fn()}
    onMoveItems={vi.fn()}
    {...props}
  />
);

const createUploadedAssetThumbnail = (
  props: Partial<ComponentProps<typeof AssetThumbnail>> = {}
) => (
  <AssetThumbnail
    assetContainer={uploadedAssetContainer}
    interactions={createInteractions()}
    {...props}
  />
);

const openSettingsFromActionsMenu = ({
  container,
  triggerLabel,
  settingsTitle,
}: {
  container: HTMLElement;
  triggerLabel: string;
  settingsTitle: string;
}) => {
  const actions = container.querySelector<HTMLButtonElement>(
    `[aria-label="${triggerLabel}"]`
  );
  act(() => {
    actions?.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0 })
    );
  });

  expect(document.body.textContent).not.toContain(settingsTitle);
  const menuItems = Array.from(
    document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
  );
  const settings = menuItems.find((item) => item.textContent === "Settings");
  const rename = menuItems.find((item) => item.textContent === "Rename");
  expect(settings).toBeDefined();
  expect(rename).toBeUndefined();
  act(() => settings?.click());
};

const setControlValue = (
  control: HTMLInputElement | HTMLTextAreaElement,
  value: string
) => {
  const valueSetter = Object.getOwnPropertyDescriptor(
    control instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : HTMLTextAreaElement.prototype,
    "value"
  )?.set;
  valueSetter?.call(control, value);
  control.dispatchEvent(new InputEvent("input", { bubbles: true }));
};

const selectFolderOption = (label: string) => {
  const trigger = document.querySelector<HTMLButtonElement>(
    '[aria-label="Folder"]'
  );
  act(() => {
    trigger?.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
      })
    );
  });
  const option = Array.from(
    document.querySelectorAll<HTMLElement>('[role="option"]')
  ).find((candidate) => candidate.textContent === label);
  if (option === undefined) {
    throw new Error(`Expected folder option ${label}`);
  }
  act(() => {
    option.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
      })
    );
    option.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
      })
    );
  });
};

const renderer = createAssetManagerTestRenderer();
test.each([false, true])(
  "opens the available entry editor from its validation indicator (settings: %s)",
  (hasEntrySettings) => {
    const onOpen = vi.fn();
    const onEntrySettings = hasEntrySettings ? vi.fn() : undefined;
    const container = renderer.render(
      <TooltipProvider>
        {createUploadedAssetThumbnail({
          entryError: "Title needs a value",
          onOpen,
          onEntrySettings,
        })}
      </TooltipProvider>
    );
    const indicator = container.querySelector<HTMLButtonElement>(
      '[aria-label="Review errors in document.pdf"]'
    );
    expect(indicator).not.toBeNull();
    expect(indicator).toBeEnabled();
    expect(getComputedStyle(indicator!).pointerEvents).toBe("auto");
    act(() => indicator?.click());
    expect(onEntrySettings ?? onOpen).toHaveBeenCalledOnce();
    if (hasEntrySettings) {
      expect(onOpen).not.toHaveBeenCalled();
    }
  }
);

test("uses entry-specific edit and canvas actions", () => {
  const onOpen = vi.fn();
  const onEntryOpenOnCanvas = vi.fn();
  const container = renderer.render(
    <TooltipProvider>
      {createUploadedAssetThumbnail({
        isCollectionEntry: true,
        onOpen,
        onEntryOpenOnCanvas,
      })}
    </TooltipProvider>
  );
  act(() => {
    container
      .querySelector<HTMLButtonElement>(
        '[aria-label="Actions for document.pdf"]'
      )
      ?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  const menuItems = Array.from(
    document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
  );
  expect(menuItems.map((item) => item.textContent)).toEqual(
    expect.arrayContaining(["Edit file", "Open on canvas"])
  );
  expect(menuItems.map((item) => item.textContent)).not.toContain("Open");
  act(() =>
    menuItems.find((item) => item.textContent === "Open on canvas")?.click()
  );
  expect(onEntryOpenOnCanvas).toHaveBeenCalledOnce();
});

test("shows unavailable canvas navigation instead of hiding it", async () => {
  const container = renderer.render(
    <TooltipProvider delayDuration={0}>
      {createUploadedAssetThumbnail({
        isCollectionEntry: true,
        onOpen: vi.fn(),
      })}
    </TooltipProvider>
  );
  act(() => {
    container
      .querySelector<HTMLButtonElement>(
        '[aria-label="Actions for document.pdf"]'
      )
      ?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  const openOnCanvas = document.body.querySelector<HTMLElement>(
    '[role="menuitem"][aria-label^="Open on canvas."]'
  );
  expect(openOnCanvas).not.toBeNull();
  expect(openOnCanvas).toHaveAttribute("data-disabled");
  expect(openOnCanvas?.querySelector("svg")).not.toBeNull();
  act(() => {
    openOnCanvas?.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })
    );
  });
  await vi.waitFor(() =>
    expect(document.body.querySelector('[role="tooltip"]')).toHaveTextContent(
      "Choose a dynamic Entry page with one URL parameter in Collection settings."
    )
  );
});
registerContainers();
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
beforeEach(() => {
  setSetting("lastAssetFolderIds", {});
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
  const pages = createDefaultPages({ rootInstanceId: "body" });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $authPermit.set("build");
  $builderMode.set("design");
  $project.set({ id: "project" } as never);
  $assetFolders.set(new Map([[folder.id, folder]]));
  if (uploadedAssetContainer.status === "uploaded") {
    $assets.set(
      new Map([[uploadedAssetContainer.asset.id, uploadedAssetContainer.asset]])
    );
  }
});
afterEach(() => {
  renderer.cleanup();
  setSetting("lastAssetFolderIds", {});
  $assetManagerClipboard.set(undefined);
  $assetFolders.set(new Map());
  $assets.set(new Map());
  $project.set(undefined);
  $pages.set(undefined);
});

describe("AssetThumbnail", () => {
  test("shows the Shader icon on fragment files", () => {
    const container = renderer.render(
      <TooltipProvider>
        {createUploadedAssetThumbnail({
          assetContainer: {
            status: "uploaded",
            asset: {
              ...uploadedAssetContainer.asset,
              name: "water.frag",
              format: "frag",
            },
          },
        })}
      </TooltipProvider>
    );
    expect(container.querySelector("svg filter")).not.toBeNull();
  });

  test("restores the Assets folder on reopen and persists returning to root", () => {
    const panel = (
      <TooltipProvider>
        <AssetsPanel publish={vi.fn()} onClose={vi.fn()} />
      </TooltipProvider>
    );
    let container = renderer.render(panel);
    act(() =>
      container
        .querySelector<HTMLElement>('[aria-label="Folder Documents"]')!
        .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    );
    expect(getSetting("lastAssetFolderIds")).toEqual({ project: folder.id });
    expect(
      JSON.parse(localStorage.getItem(clientSettingsStorageKey)!)
        .lastAssetFolderIds
    ).toEqual({ project: folder.id });
    renderer.cleanup();
    container = renderer.render(panel);
    expect(
      container.querySelector('[aria-label="Folder Documents"]')
    ).toBeNull();
    const root = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Root"
    )!;
    act(() => root.click());
    expect(getSetting("lastAssetFolderIds")).toEqual({});
    renderer.cleanup();
    container = renderer.render(panel);
    expect(
      container.querySelector('[aria-label="Folder Documents"]')
    ).not.toBeNull();
  });

  test("restores folders per project and forgets deleted folders", () => {
    setSetting("lastAssetFolderIds", { project: folder.id, other: "deleted" });
    const panel = (
      <TooltipProvider>
        <AssetsPanel publish={vi.fn()} onClose={vi.fn()} />
      </TooltipProvider>
    );
    const container = renderer.render(panel);
    expect(
      container.querySelector('[aria-label="Folder Documents"]')
    ).toBeNull();
    act(() => $project.set({ id: "other" } as never));
    expect(
      container.querySelector('[aria-label="Folder Documents"]')
    ).not.toBeNull();
    expect(getSetting("lastAssetFolderIds")).toEqual({ project: folder.id });
    act(() => $project.set({ id: "project" } as never));
    expect(
      container.querySelector('[aria-label="Folder Documents"]')
    ).toBeNull();
    act(() => $assetFolders.set(new Map()));
    expect(getSetting("lastAssetFolderIds")).toEqual({});
  });
  test("opens collection settings after configuring an existing folder from its menu", async () => {
    const existingFolder = { ...folder, projectId: "project" };
    $assetFolders.set(new Map([[folder.id, existingFolder]]));
    const sources = [
      createDefaultCollectionConfig(),
      "---\ndraft: true\n---\n",
    ];
    const files: Asset[] = ["collection.json", "template.mdx"].map(
      (name, index) => ({
        id: `setup-${index}`,
        name,
        type: "file",
        format: index === 0 ? "json" : "mdx",
        projectId: "project",
        folderId: folder.id,
        size: sources[index].length,
        createdAt: folder.createdAt,
        meta: {},
      })
    );
    const request: typeof fetch = async (input) => {
      const url = new URL(String(input), location.origin);
      if (url.pathname === "/rest/assets/collection-folders") {
        return Response.json({ folder: existingFolder, assets: files });
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    };
    initBridge(
      createAssetContentBridge({
        origin: location.origin,
        authorize: () => true,
        requireReload: vi.fn(),
        request: async (input) => {
          const id = new URL(input).pathname.split("/")[3];
          const index = files.findIndex((file) => file.id === id);
          if (index === -1) {
            throw new Error("Unknown test asset");
          }
          return new Response(sources[index], {
            headers: {
              [assetContentDescriptorHeader]: serializeAssetContentDescriptor(
                files[index]
              ),
              "content-length": String(files[index].size),
            },
          });
        },
      })
    );
    try {
      const container = renderer.render(
        <TooltipProvider>
          <AssetsPanel
            publish={vi.fn()}
            onClose={vi.fn()}
            createCollection={(input) =>
              createContentCollectionFolder({ ...input, request })
            }
          />
        </TooltipProvider>
      );
      act(() =>
        container
          .querySelector<HTMLButtonElement>(
            '[aria-label="Actions for Documents"]'
          )!
          .dispatchEvent(
            new MouseEvent("pointerdown", { bubbles: true, button: 0 })
          )
      );
      act(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
          .find((item) => item.textContent === "Use as content collection")!
          .click()
      );
      await act(async () =>
        Array.from(document.querySelectorAll("button"))
          .find((button) => button.textContent === "Use as content collection")!
          .click()
      );
      await vi.waitFor(() =>
        expect(
          Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent === "Configure collection"
          )
        ).toBeDefined()
      );
      await act(async () =>
        Array.from(document.querySelectorAll("button"))
          .find((button) => button.textContent === "Configure collection")!
          .click()
      );
      await vi.waitFor(() => {
        const dialog = Array.from(
          document.querySelectorAll('[role="dialog"]')
        ).find(
          (element) =>
            document.getElementById(
              element.getAttribute("aria-labelledby") ?? ""
            )?.textContent === "Collection settings"
        );
        expect(dialog).toBeDefined();
        expect(
          dialog!.querySelector('input[aria-label="Title label"]')
        ).not.toBeNull();
      });
    } finally {
      renderer.cleanup();
      clearBridge();
    }
  });
  test("opens collection setup from a regular folder actions menu", () => {
    $authPermit.set("own");
    $builderMode.set("design");
    const container = renderer.render(
      createFolderThumbnail({ canManage: true })
    );
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Actions for Documents"]'
        )!
        .dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true, button: 0 })
        )
    );
    const action = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Use as content collection");
    expect(action).toBeDefined();
    act(() => action!.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(
      "Use as content collection"
    );
  });
  test.each([
    { action: "Settings", openTitle: "Asset settings" },
    { action: "Delete", openTitle: "Delete asset?" },
  ])(
    "closes an open $action control when the asset becomes collection-reserved",
    ({ action, openTitle }) => {
      const templateAsset: Asset = {
        id: "template",
        projectId: "project",
        name: "template.mdx",
        filename: "template",
        folderId: folder.id,
        format: "mdx",
        size: 1,
        type: "file",
        meta: {},
        createdAt: "2026-01-01T00:00:00.000Z",
      };
      $authPermit.set("edit");
      $assets.set(new Map([[templateAsset.id, templateAsset]]));
      let reserveAsset: () => void = () => undefined;
      const DynamicAssetThumbnail = () => {
        const [reserved, setReserved] = useState(false);
        reserveAsset = () => setReserved(true);
        return (
          <AssetThumbnail
            assetContainer={{ status: "uploaded", asset: templateAsset }}
            interactions={createInteractions()}
            isCollectionEntry={reserved}
            isCollectionReserved={reserved}
          />
        );
      };
      const container = renderer.render(
        <TooltipProvider>
          <DynamicAssetThumbnail />
        </TooltipProvider>
      );
      act(() => {
        container
          .querySelector<HTMLButtonElement>(
            '[aria-label="Actions for template.mdx"]'
          )
          ?.dispatchEvent(
            new MouseEvent("pointerdown", { bubbles: true, button: 0 })
          );
      });
      const actionItem = Array.from(
        document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
      ).find((item) => item.textContent?.startsWith(action));
      expect(actionItem).toBeDefined();
      act(() => actionItem?.click());
      expect(document.body.textContent).toContain(openTitle);

      act(reserveAsset);

      expect(document.body.textContent).not.toContain(openTitle);
    }
  );

  test("closes an open asset delete confirmation when authorization becomes view-only", () => {
    const container = renderer.render(
      <TooltipProvider>{createUploadedAssetThumbnail()}</TooltipProvider>
    );
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Actions for document.pdf"]'
        )
        ?.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true, button: 0 })
        );
    });
    const deleteAction = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent?.startsWith("Delete"));
    expect(deleteAction).toBeDefined();
    act(() => deleteAction?.click());
    expect(document.body.textContent).toContain("Delete asset?");

    act(() => $authPermit.set("view"));

    expect(document.body.textContent).not.toContain("Delete asset?");
  });

  test("discards pending settings when an asset becomes collection-reserved", async () => {
    const targetFolder = createAssetFolderFixture({
      id: "target",
      name: "Target",
    });
    const templateAsset: Asset = {
      id: "template",
      projectId: "project",
      name: "template.mdx",
      filename: "template",
      description: "Original description",
      folderId: folder.id,
      format: "mdx",
      size: 1,
      type: "file",
      meta: {},
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    $authPermit.set("edit");
    $assetFolders.set(
      new Map([
        [folder.id, folder],
        [targetFolder.id, targetFolder],
      ])
    );
    $assets.set(new Map([[templateAsset.id, templateAsset]]));
    let reserveAsset: () => void = () => undefined;
    const DynamicAssetThumbnail = () => {
      const [reserved, setReserved] = useState(false);
      reserveAsset = () => setReserved(true);
      return (
        <AssetThumbnail
          assetContainer={{ status: "uploaded", asset: templateAsset }}
          interactions={createInteractions()}
          isCollectionEntry={reserved}
          isCollectionReserved={reserved}
        />
      );
    };
    const container = renderer.render(
      <TooltipProvider>
        <DynamicAssetThumbnail />
      </TooltipProvider>
    );
    openSettingsFromActionsMenu({
      container,
      triggerLabel: "Actions for template.mdx",
      settingsTitle: "Asset settings",
    });
    const filename = document.querySelector<HTMLInputElement>(
      "#asset-manager-filename"
    );
    const description = document.querySelector<HTMLTextAreaElement>(
      "#asset-manager-description"
    );
    if (filename === null || description === null) {
      throw new Error("Expected editable asset settings");
    }
    act(() => {
      setControlValue(filename, "renamed.mdx");
      setControlValue(description, "Pending description");
    });
    selectFolderOption(targetFolder.name);

    act(reserveAsset);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 550));
    });

    expect($assets.get().get(templateAsset.id)).toMatchObject({
      filename: templateAsset.filename,
      description: templateAsset.description,
      folderId: templateAsset.folderId,
    });
  });

  test("saves pending settings on an ordinary unmount", () => {
    const targetFolder = createAssetFolderFixture({
      id: "target",
      name: "Target",
    });
    $assetFolders.set(
      new Map([
        [folder.id, folder],
        [targetFolder.id, targetFolder],
      ])
    );
    const container = renderer.render(
      <TooltipProvider>{createUploadedAssetThumbnail()}</TooltipProvider>
    );
    openSettingsFromActionsMenu({
      container,
      triggerLabel: "Actions for document.pdf",
      settingsTitle: "Asset settings",
    });
    const filename = document.querySelector<HTMLInputElement>(
      "#asset-manager-filename"
    );
    const description = document.querySelector<HTMLTextAreaElement>(
      "#asset-manager-description"
    );
    if (filename === null || description === null) {
      throw new Error("Expected editable asset settings");
    }
    act(() => {
      setControlValue(filename, "renamed.pdf");
      setControlValue(description, "Saved description");
    });
    selectFolderOption(targetFolder.name);

    renderer.cleanup();

    expect($assets.get().get("asset")).toMatchObject({
      filename: "renamed",
      description: "Saved description",
      folderId: targetFolder.id,
    });
  });

  test.each([
    {
      context: "a different project",
      projectId: "other-project",
      name: uploadedAssetContainer.asset.name,
    },
    {
      context: "a replacement asset revision",
      projectId: uploadedAssetContainer.asset.projectId,
      name: "replacement-document.pdf",
    },
  ])("does not save pending settings into $context", ({ projectId, name }) => {
    const targetFolder = createAssetFolderFixture({
      id: "target",
      name: "Target",
    });
    $assetFolders.set(
      new Map([
        [folder.id, folder],
        [targetFolder.id, targetFolder],
      ])
    );
    const container = renderer.render(
      <TooltipProvider>{createUploadedAssetThumbnail()}</TooltipProvider>
    );
    openSettingsFromActionsMenu({
      container,
      triggerLabel: "Actions for document.pdf",
      settingsTitle: "Asset settings",
    });
    const filename = document.querySelector<HTMLInputElement>(
      "#asset-manager-filename"
    );
    const description = document.querySelector<HTMLTextAreaElement>(
      "#asset-manager-description"
    );
    if (filename === null || description === null) {
      throw new Error("Expected editable asset settings");
    }
    act(() => {
      setControlValue(filename, "pending.pdf");
      setControlValue(description, "Pending description");
    });
    selectFolderOption(targetFolder.name);

    const currentAsset = {
      ...uploadedAssetContainer.asset,
      projectId,
      name,
      filename: "current-document",
      description: "Current description",
    };
    act(() => {
      $project.set({ id: projectId } as never);
      $assets.set(new Map([[currentAsset.id, currentAsset]]));
    });
    renderer.cleanup();

    expect($assets.get().get(currentAsset.id)).toEqual(currentAsset);
  });

  test("hides collection settings from edit-only users", () => {
    const configAsset: Asset = {
      id: "config",
      projectId: "project",
      name: "collection.json",
      filename: "collection",
      format: "json",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    const templateAsset: Asset = {
      id: "template",
      projectId: "project",
      name: "template.mdx",
      filename: "template",
      format: "mdx",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    $authPermit.set("edit");
    const container = renderer.render(
      createFolderThumbnail({
        canManage: true,
        collection: {
          status: "ready",
          folderId: folder.id,
          configAsset,
          templateAsset,
          config: parseCollectionConfig(createDefaultCollectionConfig()),
          templateProperties: { draft: true },
        },
      })
    );
    const actions = container.querySelector<HTMLButtonElement>(
      '[aria-label="Actions for Documents"]'
    );

    act(() => {
      actions?.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, button: 0 })
      );
    });

    const labels = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).map((item) => item.textContent);
    expect(labels).toContain("Settings");
    expect(labels).not.toContain("Collection settings");
  });

  test("keeps the opened collection revision while settings have unsaved edits", async () => {
    const configAsset: Asset = {
      id: "config",
      projectId: "project",
      name: "collection.json",
      filename: "collection",
      format: "json",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    const templateAsset: Asset = {
      id: "template",
      projectId: "project",
      name: "template.mdx",
      filename: "template",
      format: "mdx",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    const initialCollection = {
      status: "ready" as const,
      folderId: folder.id,
      configAsset,
      templateAsset,
      config: parseCollectionConfig(createDefaultCollectionConfig()),
      templateProperties: { draft: true },
    };
    let receiveRemoteUpdate: () => void = () => undefined;
    const DynamicFolderThumbnail = () => {
      const [collection, setCollection] = useState(initialCollection);
      receiveRemoteUpdate = () =>
        setCollection({
          ...initialCollection,
          templateAsset: {
            ...templateAsset,
            name: "remote-template.mdx",
            filename: "remote-template",
          },
        });
      return createFolderThumbnail({
        canManage: true,
        collection,
      });
    };
    const container = renderer.render(
      <TooltipProvider>
        <DynamicFolderThumbnail />
      </TooltipProvider>
    );
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Actions for Documents"]'
        )
        ?.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true, button: 0 })
        );
    });
    const collectionSettings = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Collection settings");
    expect(collectionSettings).toBeDefined();
    await act(async () => collectionSettings?.click());
    const templateName = document.querySelector<HTMLInputElement>(
      '[aria-label="Entry template name"]'
    );
    if (templateName === null) {
      throw new Error("Expected entry template name");
    }
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      valueSetter?.call(templateName, "draft-template");
      templateName.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });

    await act(async () => receiveRemoteUpdate());

    expect(templateName.value).toBe("draft-template");
  });

  test("marks collection folders with a collection icon", () => {
    const configAsset: Asset = {
      id: "config",
      projectId: "project",
      name: "collection.json",
      filename: "collection",
      format: "json",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    const templateAsset: Asset = {
      id: "template",
      projectId: "project",
      name: "template.mdx",
      filename: "template",
      format: "mdx",
      folderId: folder.id,
      type: "file",
      size: 1,
      description: null,
      createdAt: "2026-09-02T00:00:00.000Z",
      meta: {},
    };
    const container = renderer.render(
      createFolderThumbnail({
        collection: {
          status: "ready",
          folderId: folder.id,
          configAsset,
          templateAsset,
          config: parseCollectionConfig(createDefaultCollectionConfig()),
          templateProperties: { draft: true },
        },
      })
    );

    const thumbnail = container.querySelector(
      '[aria-label="Folder Documents"]'
    );
    const collectionIcon = thumbnail?.querySelector(
      "[data-collection-folder-icon]"
    );
    expect(collectionIcon).toBeInstanceOf(SVGElement);
    expect(
      collectionIcon?.querySelector('path[stroke="currentColor"]')
    ).toBeInstanceOf(SVGElement);
  });

  test("keeps collection entry filenames read-only", () => {
    const container = renderer.render(
      <TooltipProvider>
        {createUploadedAssetThumbnail({ isCollectionEntry: true })}
      </TooltipProvider>
    );
    openSettingsFromActionsMenu({
      container,
      triggerLabel: "Actions for document.pdf",
      settingsTitle: "Asset settings",
    });

    expect(
      document.querySelector<HTMLInputElement>("#asset-manager-filename")
        ?.readOnly
    ).toBe(true);
  });

  test.each(["context", "dropdown"])(
    "opens conversion confirmation from the collection folder %s menu",
    async (menu) => {
      act(() => $authPermit.set("own"));
      const interactions = createInteractions();
      let convertFromContext: (() => void) | undefined;
      interactions.onContextMenuActions = (actions) => {
        if (typeof actions.convertCollection === "function") {
          convertFromContext = actions.convertCollection;
        }
      };
      const container = renderer.render(
        <TooltipProvider>
          {createFolderThumbnail({
            canManage: true,
            interactions,
            collection: {
              status: "ready",
              folderId: folder.id,
              configAsset: {
                ...uploadedAssetContainer.asset,
                id: "config",
                name: "collection.json",
                format: "json",
                type: "file",
                meta: {},
              },
              templateAsset: {
                ...uploadedAssetContainer.asset,
                id: "template",
                name: "template.mdx",
                format: "mdx",
                type: "file",
                meta: {},
              },
              config: parseCollectionConfig(createDefaultCollectionConfig()),
              templateProperties: {},
            },
          })}
        </TooltipProvider>
      );
      const target = container.querySelector<HTMLElement>(
        menu === "context"
          ? '[aria-label="Folder Documents"]'
          : '[aria-label="Actions for Documents"]'
      )!;
      act(() =>
        target.dispatchEvent(
          new MouseEvent(menu === "context" ? "contextmenu" : "pointerdown", {
            bubbles: true,
            button: menu === "context" ? 2 : 0,
          })
        )
      );
      const convert = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitem"]')
      ).find((item) => item.textContent === "Convert to regular folder");
      if (menu === "context") {
        expect(convertFromContext).toBeDefined();
        await act(async () => convertFromContext?.());
      } else {
        expect(convert).toBeDefined();
        await act(async () => convert?.click());
      }
      await vi.waitFor(() =>
        expect(document.querySelector('[role="dialog"]')).not.toBeNull()
      );
      const cancel = Array.from(
        document.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent === "Keep collection")!;
      expect(cancel).toBeDefined();
      await act(async () => cancel.click());
      await vi.waitFor(() =>
        expect(document.querySelector('[role="dialog"]')).toBeNull()
      );
    }
  );

  test.each(["collection.json", "custom-template.mdx"])(
    "marks and protects collection file %s for owners",
    (filename) => {
      act(() => $authPermit.set("own"));
      const onOpen = vi.fn();
      const container = renderer.render(
        <TooltipProvider>
          {createUploadedAssetThumbnail({
            assetContainer: {
              status: "uploaded",
              asset: {
                ...uploadedAssetContainer.asset,
                name: filename,
                filename: undefined,
              },
            },
            isCollectionFile: true,
            isCollectionReserved: true,
            onOpen,
            onMove: vi.fn(),
          })}
        </TooltipProvider>
      );
      expect(
        container.querySelector('[aria-label="Collection file"]')
      ).not.toBeNull();
      expect(container.querySelector('[aria-label="Unused asset"]')).toBeNull();
      act(() =>
        container
          .querySelector<HTMLButtonElement>(
            `[aria-label="Actions for ${filename}"]`
          )
          ?.dispatchEvent(
            new MouseEvent("pointerdown", { bubbles: true, button: 0 })
          )
      );
      const items = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitem"]')
      );
      expect(items.length).toBeGreaterThan(0);
      expect(
        items.every(
          (item) =>
            item.getAttribute("aria-disabled") === "true" ||
            item.textContent === "Open" ||
            item.textContent === "Download" ||
            item.textContent === "Settings"
        )
      ).toBe(true);
      const disabledItems = items.filter(
        (item) => item.getAttribute("aria-disabled") === "true"
      );
      expect(disabledItems).toHaveLength(5);
      act(() => items.find((item) => item.textContent === "Open")?.click());
      expect(onOpen).toHaveBeenCalledOnce();
      openSettingsFromActionsMenu({
        container,
        triggerLabel: `Actions for ${filename}`,
        settingsTitle: "Asset settings",
      });
      expect(
        document.querySelector('[aria-label="Used by collection"]')
      ).not.toBeNull();
      expect(
        document.querySelector("[data-asset-settings-usage-indicator]")
      ).toBeNull();
      expect(
        document.querySelector<HTMLInputElement>("#asset-manager-filename")
          ?.readOnly
      ).toBe(true);
      expect(
        document.querySelector<HTMLButtonElement>('[role="combobox"]')?.disabled
      ).toBe(true);
      expect(
        document.querySelector<HTMLTextAreaElement>(
          "#asset-manager-description"
        )?.readOnly
      ).toBe(false);
    }
  );

  test.each([
    {
      triggerLabel: "Actions for Documents",
      render: (onMove: () => void) =>
        createFolderThumbnail({ canManage: true, onMove }),
    },
    {
      triggerLabel: "Actions for document.pdf",
      render: (onMove: () => void) => createUploadedAssetThumbnail({ onMove }),
    },
  ])("moves from the $triggerLabel menu", ({ triggerLabel, render }) => {
    const onMove = vi.fn();
    const container = renderer.render(render(onMove));
    const trigger = container.querySelector<HTMLButtonElement>(
      `[aria-label="${triggerLabel}"]`
    );
    act(() => {
      trigger?.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, button: 0 })
      );
    });
    const move = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Move");
    expect(move).toBeDefined();

    act(() => move?.click());

    expect(onMove).toHaveBeenCalledOnce();
  });

  test("renders asset, folder, and Back components through the shared card", () => {
    const container = renderer.render(
      <Fragment>
        <AssetThumbnail
          assetContainer={{
            status: "uploading",
            objectURL: "blob:document",
            asset: {
              id: "asset",
              name: "document.pdf",
              filename: undefined,
              format: "pdf",
              description: undefined,
              type: "file",
              folderId: "folder",
            },
          }}
          interactions={createInteractions()}
        />
        {createFolderThumbnail()}
        <BackThumbnail onOpen={vi.fn()} />
      </Fragment>
    );

    const thumbnails = container.querySelectorAll("[data-asset-thumbnail]");
    const managedThumbnails = container.querySelectorAll(
      "[data-asset-manager-thumbnail]"
    );
    expect(thumbnails).toHaveLength(3);
    expect(managedThumbnails).toHaveLength(2);
    expect(thumbnails[0]?.tagName).toBe("BUTTON");
    expect(thumbnails[1]?.tagName).toBe("BUTTON");
    expect(thumbnails[2]?.tagName).toBe("BUTTON");
    expect(container.textContent).toContain("document.pdf");
    expect(container.textContent).toContain("Documents");
    expect(container.textContent).toContain("Back");

    const backIcon = thumbnails[2]?.querySelector("svg");
    expect(backIcon?.children).toHaveLength(1);
    expect(backIcon?.firstElementChild?.tagName).toBe("path");
    expect(backIcon?.firstElementChild?.getAttribute("vector-effect")).toBe(
      "non-scaling-stroke"
    );
  });

  test("falls back to a file preview when the browser cannot decode a video", () => {
    const container = renderer.render(
      <AssetThumbnail
        assetContainer={{
          status: "uploaded",
          asset: {
            id: "video-asset",
            projectId: "project",
            name: "sample.avi",
            format: "avi",
            size: 100,
            type: "video",
            meta: { width: 640, height: 360 },
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        }}
        interactions={createInteractions()}
      />
    );
    const video = container.querySelector("video");
    expect(video).toBeInstanceOf(HTMLVideoElement);

    act(() => video?.dispatchEvent(new Event("error", { bubbles: true })));

    expect(container.querySelector("video")).toBeNull();
    expect(container.textContent).toContain("AVI");
  });

  test("uses focus for folder selection and opens only on activation", () => {
    const onOpen = vi.fn();
    const onSelectionChange = vi.fn();
    const container = renderer.render(
      createFolderThumbnail({
        selected: true,
        forcedSelection: true,
        interactions: createInteractions(onSelectionChange),
        onOpen,
      })
    );

    const button = container.querySelector("button");
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    expect(
      button?.closest('[role="option"]')?.getAttribute("aria-selected")
    ).toBe("true");
    button?.focus();
    expect(onSelectionChange).toHaveBeenLastCalledWith(true);
    outside.focus();
    expect(onSelectionChange).toHaveBeenLastCalledWith(false);

    button?.click();
    expect(onOpen).not.toHaveBeenCalled();

    button?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onOpen).toHaveBeenCalledOnce();

    button?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    expect(onOpen).toHaveBeenCalledTimes(2);

    button?.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true })
    );
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  test("opens an asset from double click, keyboard, context, and dropdown actions", () => {
    const onOpen = vi.fn();
    const interactions = createInteractions();
    const container = renderer.render(
      <TooltipProvider>
        {createUploadedAssetThumbnail({ interactions, onOpen })}
      </TooltipProvider>
    );
    const card = container.querySelector<HTMLButtonElement>(
      "[data-asset-manager-thumbnail-button]"
    );

    card?.click();
    expect(onOpen).not.toHaveBeenCalled();

    card?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onOpen).toHaveBeenCalledOnce();

    card?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    expect(onOpen).toHaveBeenCalledTimes(2);

    card?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        button: 2,
        cancelable: true,
      })
    );
    expect(interactions.onContextMenuActions).toHaveBeenCalledWith(
      expect.objectContaining({ open: onOpen }),
      undefined
    );

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Actions for document.pdf"]'
        )
        ?.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true, button: 0 })
        );
    });
    const open = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Open");
    expect(open).toBeDefined();

    act(() => open?.click());
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  describe.each([
    {
      variant: "folder",
      thumbnailLabel: "Folder Documents",
      triggerLabel: "Actions for Documents",
      settingsTitle: "Folder settings",
      shortcutActions: ["Cut", "Copy", "Paste", "Duplicate", "Delete"],
      render: () => createFolderThumbnail({ canManage: true }),
    },
    {
      variant: "asset",
      thumbnailLabel: undefined,
      triggerLabel: "Actions for document.pdf",
      settingsTitle: "Asset settings",
      shortcutActions: ["Cut", "Copy", "Duplicate", "Delete"],
      render: createUploadedAssetThumbnail,
    },
  ])("$variant thumbnail actions", (thumbnail) => {
    const render = () =>
      renderer.render(<TooltipProvider>{thumbnail.render()}</TooltipProvider>);

    test("skips actions with Tab and reaches them with arrow keys", () => {
      const container = render();
      const card = container.querySelector<HTMLButtonElement>(
        thumbnail.thumbnailLabel === undefined
          ? "[data-asset-thumbnail]"
          : `[aria-label="${thumbnail.thumbnailLabel}"]`
      );
      const actions = container.querySelector<HTMLButtonElement>(
        `[aria-label="${thumbnail.triggerLabel}"]`
      );

      expect(card?.tabIndex).toBe(0);
      expect(actions?.tabIndex).toBe(-1);
      expect(
        actions?.closest("header")?.getAttribute("data-asset-thumbnail-header")
      ).toBe("");

      card?.focus();
      card?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
      expect(document.activeElement).toBe(actions);

      actions?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })
      );
      expect(document.activeElement).toBe(card);
    });

    test("opens settings from the actions menu", () => {
      const container = render();
      openSettingsFromActionsMenu({
        container,
        triggerLabel: thumbnail.triggerLabel,
        settingsTitle: thumbnail.settingsTitle,
      });
      expect(document.body.textContent).toContain(thumbnail.settingsTitle);
      expect(
        document
          .querySelector('[role="dialog"]')
          ?.querySelector('[aria-label="Actions"]')
      ).toBeNull();
    });

    test("shows keyboard shortcuts in the actions menu", () => {
      $assetManagerClipboard.set({
        operation: "copy",
        items: [{ type: "asset", id: "asset" }],
        projectId: "project",
      });
      const container = render();
      act(() => {
        container
          .querySelector<HTMLButtonElement>(
            `[aria-label="${thumbnail.triggerLabel}"]`
          )
          ?.dispatchEvent(
            new MouseEvent("pointerdown", { bubbles: true, button: 0 })
          );
      });
      const menuItems = Array.from(
        document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')
      );

      for (const label of thumbnail.shortcutActions) {
        const item = menuItems.find((item) =>
          item.textContent?.startsWith(label)
        );
        expect(item?.querySelector("kbd"), label).toBeInstanceOf(HTMLElement);
      }
    });
  });

  test("shows the unused asset indicator in the thumbnail", () => {
    const container = renderer.render(
      <TooltipProvider>{createUploadedAssetThumbnail()}</TooltipProvider>
    );

    const header = container.querySelector<HTMLElement>(
      "header[data-asset-thumbnail-header]"
    );
    expect(
      header?.querySelector('[role="img"][aria-label="Unused asset"]')
    ).toBeInstanceOf(HTMLElement);
    expect(
      header?.querySelector('[aria-label="Actions for document.pdf"]')
    ).toBeInstanceOf(HTMLButtonElement);
  });

  test("does not offer paste from another project on a folder", () => {
    $assetManagerClipboard.set({
      operation: "copy",
      items: [
        {
          type: "asset",
          id: "asset",
        },
      ],
      projectId: "another-project",
    });
    const container = renderer.render(
      <TooltipProvider>
        {createFolderThumbnail({ canManage: true })}
      </TooltipProvider>
    );
    const actions = container.querySelector<HTMLButtonElement>(
      '[aria-label="Actions for Documents"]'
    );
    act(() => {
      actions?.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, button: 0 })
      );
    });

    expect(
      Array.from(document.body.querySelectorAll('[role="menuitem"]')).some(
        (item) => item.textContent === "Paste"
      )
    ).toBe(false);
  });
});
