import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ContextMenuContent,
  ContextMenuItem,
  globalProgress,
} from "@webstudio-is/design-system";
import {
  $lastTransactionId,
  reportTransactionCompletion,
} from "~/shared/sync/project-queue";
import type { AssetType } from "@webstudio-is/sdk";
import { createAssetManagerTestRenderer } from "../asset-manager/test-utils";
import { __testing__, AssetsShell } from "./assets-shell";
import type { uploadAssets } from "./upload-assets";

const { handleExternalAssetDrop, readDroppedUrls } = __testing__;

Object.defineProperty(globalThis, "DOMRect", {
  configurable: true,
  value: {
    fromRect: ({ x = 0, y = 0, width = 0, height = 0 }: DOMRectInit = {}) => ({
      x,
      y,
      width,
      height,
      top: y,
      right: x + width,
      bottom: y + height,
      left: x,
    }),
  },
});

const renderer = createAssetManagerTestRenderer();
beforeEach(() => {
  globalProgress.reset();
  $lastTransactionId.set(undefined);
});
afterEach(() => {
  globalProgress.reset();
  $lastTransactionId.set(undefined);
  renderer.cleanup();
});

describe("AssetsShell", () => {
  test.each([true, false])(
    "places folder notices after filters and before content (empty: %s)",
    (isEmpty) => {
      const content = (
        <button type="button" data-folder-content>
          Back
        </button>
      );
      const container = renderer.render(
        <AssetsShell
          searchProps={{}}
          filters={
            <button type="button" data-filter>
              Filter
            </button>
          }
          contentNotice={<div role="alert">Unavailable</div>}
          isEmpty={isEmpty}
          emptyContent={content}
          type="file"
        >
          {content}
        </AssetsShell>
      );
      const notice = container.querySelector('[role="alert"]')!;
      expect(notice).not.toBeNull();
      expect(
        container
          .querySelector("[data-filter]")!
          .compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING
      ).not.toBe(0);
      expect(
        notice.compareDocumentPosition(
          container.querySelector("[data-folder-content]")!
        ) & Node.DOCUMENT_POSITION_FOLLOWING
      ).not.toBe(0);
    }
  );

  test("centers the empty state independently from empty folder content", () => {
    const container = renderer.render(
      <AssetsShell
        searchProps={{}}
        isEmpty
        type="file"
        emptyContent={<button type="button">Back</button>}
      >
        <div />
      </AssetsShell>
    );

    expect(
      container.querySelector("[data-asset-panel-state-overlay]")
    ).not.toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some(
        (button) => button.textContent === "Back"
      )
    ).toBe(true);
  });

  test("advertises folder drops only when folder management is enabled", () => {
    const container = renderer.render(
      <AssetsShell searchProps={{}} isEmpty type="file" allowFolderDrop>
        <div />
      </AssetsShell>
    );

    expect(container.textContent).toContain("Drop files or folders here");
  });

  test("opens its context menu from panel chrome outside the asset list", () => {
    const container = renderer.render(
      <AssetsShell
        searchProps={{}}
        isEmpty={false}
        type="file"
        contextMenu={
          <ContextMenuContent>
            <ContextMenuItem>Paste</ContextMenuItem>
          </ContextMenuContent>
        }
      >
        <div>Asset list</div>
      </AssetsShell>
    );

    const search = container.querySelector("input");
    act(() => {
      search?.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 10,
          clientY: 10,
        })
      );
    });

    expect(document.body.textContent).toContain("Paste");
  });

  test("normalizes 10..95 upload progress across multiple groups and folder batches without clamping to 100 early", async () => {
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });
    const releases = new Map<string, () => void>();
    const upload: typeof uploadAssets = <T extends File | URL>(
      type: AssetType,
      filesOrUrls: T[],
      options: { folderId?: string } = {},
      dependencies: { onProgress?: (value: number) => void } = {}
    ) => {
      if (filesOrUrls.length === 0) {
        return Promise.resolve(new Map<T, string>());
      }
      const batchKey = `${options.folderId ?? "root"}:${type}`;
      return new Promise<Map<T, string>>((resolve) => {
        releases.set(batchKey, () => {
          dependencies.onProgress?.(95);
          resolve(
            new Map(
              filesOrUrls.map((item, index) => [
                item,
                `asset-${batchKey}-${index}`,
              ])
            )
          );
        });
      });
    };

    const imageFile = new File(["img"], "hero.png", { type: "image/png" });
    const fontFile = new File(["font"], "font.woff2", {
      type: "font/woff2",
    });
    const folderFile = new File(["pdf"], "guide.pdf", {
      type: "application/pdf",
    });

    try {
      const pending = handleExternalAssetDrop(
        {
          droppedItemsPromise: Promise.resolve({
            files: [imageFile, fontFile],
            directories: [
              { name: "docs", files: [folderFile], directories: [] },
            ],
          }),
          droppedUrlsPromise: Promise.resolve([]),
          externalFiles: [],
          type: "file",
          allowFolderDrop: true,
        },
        {
          upload,
          createFolder: () => "folder-docs",
          waitForNextTransaction: async () => {},
        }
      );

      await vi.waitFor(() => {
        expect(releases.has("root:image")).toBe(true);
        expect(releases.has("root:font")).toBe(true);
        expect(releases.has("folder-docs:file")).toBe(true);
      });

      releases.get("root:image")!();
      await Promise.resolve();
      // 1 of 2 root groups across 2 total batches => ~32%, definitely < 100.
      expect(globalProgress.getSnapshot().value).toBe(32);

      releases.get("root:font")!();
      await Promise.resolve();
      // All root files done, folder batch pending => 53%.
      expect(globalProgress.getSnapshot().value).toBe(53);

      expect(seenValues).not.toContain(100);

      releases.get("folder-docs:file")!();
      await pending;

      expect(globalProgress.getSnapshot()).toEqual({
        value: 100,
        activeCount: 0,
      });
    } finally {
      unsubscribe();
    }
  });

  test("settles folder-drop global progress when folder transaction fails", async () => {
    const folderFile = new File(["img"], "hero.png", { type: "image/png" });
    const pending = handleExternalAssetDrop(
      {
        droppedItemsPromise: Promise.resolve({
          files: [],
          directories: [
            { name: "images", files: [folderFile], directories: [] },
          ],
        }),
        droppedUrlsPromise: Promise.resolve([]),
        externalFiles: [],
        type: "image",
        allowFolderDrop: true,
      },
      {
        createFolder: () => {
          $lastTransactionId.set("tx-folder-fail");
          return "folder-images";
        },
      }
    );

    await vi.waitFor(() => {
      expect($lastTransactionId.get()).toBe("tx-folder-fail");
      expect(globalProgress.getSnapshot().activeCount).toBe(1);
    });

    reportTransactionCompletion("tx-folder-fail", false);
    await pending;

    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("settles folder-drop global progress when folder transaction times out", async () => {
    vi.useFakeTimers();
    try {
      const folderFile = new File(["img"], "hero.png", { type: "image/png" });
      const pending = handleExternalAssetDrop(
        {
          droppedItemsPromise: Promise.resolve({
            files: [],
            directories: [
              { name: "images", files: [folderFile], directories: [] },
            ],
          }),
          droppedUrlsPromise: Promise.resolve([]),
          externalFiles: [],
          type: "image",
          allowFolderDrop: true,
        },
        {
          createFolder: () => {
            $lastTransactionId.set("tx-folder-timeout");
            return "folder-images";
          },
        }
      );

      await vi.advanceTimersByTimeAsync(0);
      expect(globalProgress.getSnapshot().activeCount).toBe(1);

      await vi.advanceTimersByTimeAsync(60_000);
      await pending;

      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test("settles global progress when a dropped text/uri-list item contains a malformed URI", async () => {
    const malformedUriItem = {
      type: "text/uri-list",
      kind: "string",
      getAsString: (callback: FunctionStringCallback) => {
        queueMicrotask(() => callback("not a valid url"));
      },
    } as unknown as DataTransferItem;

    await handleExternalAssetDrop({
      droppedItemsPromise: Promise.resolve({ files: [], directories: [] }),
      droppedUrlsPromise: readDroppedUrls([malformedUriItem]),
      externalFiles: [],
      type: "image",
      allowFolderDrop: true,
    });

    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("does not start progress or upload when every dropped file is rejected", async () => {
    const uploaded: (File | URL)[] = [];
    let uploadCalls = 0;
    const upload: typeof uploadAssets = async <T extends File | URL>(
      _type: AssetType,
      filesOrUrls: T[]
    ) => {
      uploadCalls += 1;
      uploaded.push(...filesOrUrls);
      return new Map<T, string>();
    };

    await handleExternalAssetDrop(
      {
        droppedItemsPromise: Promise.resolve({
          files: [new File(["doc"], "guide.pdf", { type: "application/pdf" })],
          directories: [],
        }),
        droppedUrlsPromise: Promise.resolve([]),
        externalFiles: [],
        type: "image",
        allowFolderDrop: true,
      },
      { upload }
    );

    expect(uploadCalls).toBe(0);
    expect(uploaded).toEqual([]);
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("does not submit an empty URL upload batch alongside valid files", async () => {
    const batches: { type: AssetType; count: number }[] = [];
    const upload: typeof uploadAssets = async <T extends File | URL>(
      type: AssetType,
      filesOrUrls: T[]
    ) => {
      batches.push({ type, count: filesOrUrls.length });
      return new Map<T, string>();
    };

    await handleExternalAssetDrop(
      {
        droppedItemsPromise: Promise.resolve({
          files: [new File(["image"], "hero.png", { type: "image/png" })],
          directories: [],
        }),
        droppedUrlsPromise: Promise.resolve([]),
        externalFiles: [],
        type: "image",
        allowFolderDrop: true,
      },
      { upload }
    );

    expect(batches).toEqual([{ type: "image", count: 1 }]);
  });

  test("ignores synthetic directory File in externalFiles when droppedItems has directories", async () => {
    const syntheticDirFile = new File([], "docs", { type: "" });
    const folderFile = new File(["doc"], "guide.pdf", {
      type: "application/pdf",
    });
    const uploaded: File[] = [];

    await handleExternalAssetDrop(
      {
        droppedItemsPromise: Promise.resolve({
          files: [],
          directories: [{ name: "docs", files: [folderFile], directories: [] }],
        }),
        droppedUrlsPromise: Promise.resolve([]),
        externalFiles: [syntheticDirFile],
        type: "file",
        allowFolderDrop: true,
      },
      {
        upload: async (_type, files) => {
          uploaded.push(...(files as File[]));
          return new Map();
        },
        createFolder: () => "folder-docs",
        waitForNextTransaction: async () => {},
      }
    );

    expect(uploaded).toEqual([folderFile]);
  });
});
