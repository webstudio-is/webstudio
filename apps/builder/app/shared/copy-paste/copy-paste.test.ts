import { afterAll, afterEach, expect, test, vi } from "vitest";
import { enableMapSet } from "immer";
import { createDefaultPages } from "@webstudio-is/project-build";
import { createEmptyWebstudioFragment } from "@webstudio-is/project-build/runtime";
import {
  coreMetas,
  ROOT_INSTANCE_ID,
  type Instance,
  type StyleDecl,
} from "@webstudio-is/sdk";
import * as baseComponentMetas from "@webstudio-is/sdk-components-react/metas";
import type { Project } from "@webstudio-is/project";
import { __testing__ as builderApiTesting } from "../builder-api";
import { registerContainers } from "../sync/sync-stores";
import { draftPersistence } from "../sync/draft-persistence";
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
} from "../sync/data-stores";
import {
  $authToken,
  $authTokenPermissions,
  $selectedPageId,
  $textEditingInstanceSelector,
  $toastErrors,
  $registeredComponentMetas,
  selectInstance,
  selectInstances,
} from "../nano-states";
import {
  copyFolder,
  copyInstance,
  copyPage,
  copyTemplate,
  cutInstance,
  emitPaste,
  initCopyPaste,
  initCopyPasteForContentEditMode,
} from "./copy-paste";
import { insertFragmentWithBreakpointWarning } from "./fragment-utils";

vi.mock("../fetch.client", async () => {
  const actual =
    await vi.importActual<typeof import("../fetch.client")>("../fetch.client");
  return {
    ...actual,
    fetch: ((...args: Parameters<typeof globalThis.fetch>) =>
      globalThis.fetch(...args)) as typeof globalThis.fetch,
  };
});

enableMapSet();
registerContainers();
afterAll(builderApiTesting.useLocalApi());
$registeredComponentMetas.set(
  new Map(Object.entries({ ...baseComponentMetas, ...coreMetas }))
);

const resetStores = () => {
  $authToken.set(undefined);
  $authTokenPermissions.set({
    canClone: true,
    canCopy: true,
    canPublish: false,
  });
  $instances.set(new Map());
  $project.set(undefined);
  $props.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $breakpoints.set(new Map());
  $styleSourceSelections.set(new Map());
  $styleSources.set(new Map());
  $styles.set(new Map());
  $assets.set(new Map());
  $textEditingInstanceSelector.set(undefined);
  $toastErrors.set([]);
  selectInstance(undefined);
};

const setupPage = () => {
  const pages = createDefaultPages({
    homePageId: "page-id",
    rootInstanceId: "body-id",
  });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [],
        },
      ],
    ])
  );
};

const setupRootCssVariable = (
  property: `--${string}`,
  value: string,
  type?: StyleDecl["type"]
) => {
  $styleSources.set(
    new Map([["root-local", { id: "root-local", type: "local" }]])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ])
  );
  $styles.set(
    new Map([
      [
        `root-local:base:${property}:`,
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property,
          ...(type !== undefined ? { type } : {}),
          value: { type: "unparsed", value },
        },
      ],
    ])
  );
};

const disconnectClipboardData = new WeakMap<ClipboardEvent, () => void>();

const createClipboardEvent = (type: "copy" | "cut" | "paste") => {
  const data = new Map<string, string>();
  let connected = true;
  const clipboardData = {
    getData: (mimeType: string) =>
      connected ? (data.get(mimeType) ?? "") : "",
    setData: (mimeType: string, value: string) => {
      if (connected) {
        data.set(mimeType, value);
      }
    },
  } as DataTransfer;
  const event = new Event(type, {
    bubbles: true,
    cancelable: true,
  }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  if (type === "paste" || type === "cut") {
    disconnectClipboardData.set(event, () => {
      connected = false;
    });
  }
  return { clipboardData, event };
};

const dispatchClipboardEvent = (event: ClipboardEvent) => {
  document.dispatchEvent(event);
  disconnectClipboardData.get(event)?.();
};

class TestDataTransfer {
  data = new Map<string, string>();

  getData(mimeType: string) {
    return this.data.get(mimeType) ?? "";
  }

  setData(mimeType: string, value: string) {
    this.data.set(mimeType, value);
  }
}

class FirefoxClipboardEvent extends Event {
  clipboardData = new TestDataTransfer() as unknown as DataTransfer;

  constructor(type: string, options: EventInit) {
    super(type, options);
  }
}

const setupToastInfo = () => {
  return vi
    .spyOn(builderApiTesting.api.toast, "info")
    .mockImplementation(() => {});
};

const setupToastError = () => {
  return vi
    .spyOn(builderApiTesting.api.toast, "error")
    .mockImplementation(() => {});
};

const setupToastSuccess = () => {
  return vi
    .spyOn(builderApiTesting.api.toast, "success")
    .mockImplementation(() => {});
};

const waitForClipboardEvent = () =>
  new Promise((resolve) => setTimeout(resolve, 20));

const pastePlainText = async (
  value: unknown,
  target: "design-token" | "css-variable" | "cancel" = "css-variable"
) => {
  vi.spyOn(
    builderApiTesting.api,
    "showDesignTokenImportDialog"
  ).mockResolvedValue(target);
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData("text/plain", JSON.stringify(value));
  dispatchClipboardEvent(event);
  await waitForClipboardEvent();
  abortController.abort();
  return event;
};

afterEach(() => {
  resetStores();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("does not copy page to clipboard when copy permission is disabled", async () => {
  resetStores();
  setupPage();
  const warnToast = vi
    .spyOn(builderApiTesting.api.toast, "warn")
    .mockImplementation(() => {});
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  $props.set(
    new Map([
      [
        "dynamic-block",
        {
          id: "dynamic-block",
          instanceId: "body-id",
          name: "src",
          type: "expression",
          value: "$ws$dataSource$dynamic",
        },
      ],
    ])
  );
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  $authToken.set("share-token");
  $authTokenPermissions.set({
    canClone: true,
    canCopy: false,
    canPublish: false,
  });

  await expect(copyPage("page-id")).resolves.toBe(false);
  await expect(copyFolder("root")).resolves.toBe(false);
  await expect(copyTemplate("missing-template")).resolves.toBe(false);

  expect(writeText).not.toHaveBeenCalled();
  expect(warnToast).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("writes ordinary page data synchronously to clipboardData without async clipboard write", () => {
  resetStores();
  setupPage();
  $project.set({ id: "project" } as Project);
  selectInstance(["body-id"]);
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    const { clipboardData, event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(clipboardData.getData("text/plain")).toContain(
      '"@webstudio/page/v0.1"'
    );
    expect(writeText).not.toHaveBeenCalled();
  } finally {
    abortController.abort();
  }
});

test("writes share-link page data asynchronously from a clipboard event", async () => {
  resetStores();
  setupPage();
  $project.set({ id: "project" } as Project);
  $authToken.set("share-token");
  selectInstance(["body-id"]);
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(
      Response.json([
        {
          result: {
            data: {
              grant: "share-grant",
              buildId: "build-1",
              version: 1,
              storageScope: "shared",
            },
          },
        },
      ])
    )
  );
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    const { event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(
      "/trpc/build.issuePageCopySourceGrant"
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('"sourceGrant":"share-grant"')
    );
  } finally {
    fetchSpy.mockRestore();
    abortController.abort();
  }
});

test("preserves user gesture with ClipboardItem promise during share-link copy and surfaces grant errors", async () => {
  resetStores();
  setupPage();
  $project.set({ id: "project" } as Project);
  $authToken.set("share-token");
  selectInstance(["body-id"]);

  let resolveFetch!: (response: Response) => void;
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
  );
  const writtenItems: ClipboardItem[] = [];
  const write = vi.fn(async (items: ClipboardItem[]) => {
    writtenItems.push(...items);
    const blob = await items[0].getType("text/plain");
    await blob.text();
  });
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { write, writeText },
  });

  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    const { event } = createClipboardEvent("copy");
    dispatchClipboardEvent(event);

    // clipboard.write is invoked synchronously inside the user-gesture frame
    // before the grant request resolves.
    expect(event.defaultPrevented).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(writtenItems).toHaveLength(1);
    expect(writeText).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    resolveFetch(
      Response.json([
        {
          result: {
            data: {
              grant: "share-grant",
              buildId: "build-1",
              version: 1,
              storageScope: "shared",
            },
          },
        },
      ])
    );
    await waitForClipboardEvent();
    const text = await (await writtenItems[0].getType("text/plain")).text();
    expect(text).toContain('"sourceGrant":"share-grant"');
    expect(text).toContain(
      '"sourceRevision":{"buildId":"build-1","version":1}'
    );
  } finally {
    fetchSpy.mockRestore();
    abortController.abort();
  }

  // Grant failures keep same-project local paste working by serializing sourceGrantError
  // instead of a grant, while copy-preparation errors (stale project) still surface an error toast.
  const errorToast = setupToastError();
  const rejectSpy = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Grant network failure"));
  const writeFallback = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      write: vi.fn().mockRejectedValue(new TypeError("Unsupported")),
      writeText: writeFallback,
    },
  });
  await expect(copyPage("page-id")).resolves.toBe(true);
  expect(errorToast).not.toHaveBeenCalled();
  expect(writeFallback).toHaveBeenCalledWith(
    expect.stringContaining('"sourceGrantError":"PAGE_COPY_REQUEST_UNKNOWN"')
  );
  expect(writeFallback.mock.calls[0]?.[0]).not.toContain('"sourceGrant":');
  rejectSpy.mockRestore();

  draftPersistence.begin("project", "pending-draft");
  const stalledCopy = copyPage("page-id");
  draftPersistence.complete("project", "pending-draft", true);
  $project.set({ id: "other-project" } as Project);
  await expect(stalledCopy).resolves.toBe(false);
  expect(errorToast).toHaveBeenCalledWith(
    "Could not prepare the selected content for copying."
  );
  draftPersistence.reset();
});

test("logged-in assetful page copy uses ClipboardItem promise to mint a grant and surfaces errors without writing", async () => {
  resetStores();
  setupPage();
  $project.set({ id: "project" } as Project);
  $authToken.set(undefined);
  selectInstance(["body-id"]);
  const asset = {
    id: "hero-1",
    projectId: "project",
    name: "hero.png",
    type: "image" as const,
    format: "png",
    size: 100,
    createdAt: "2026-01-01",
    meta: { width: 100, height: 100 },
  };
  $assets.set(new Map([[asset.id, asset]]));
  const pages = $pages.get()!;
  $pages.set({
    ...pages,
    pages: new Map([
      [
        "page-id",
        {
          ...pages.pages.get("page-id")!,
          meta: { socialImageAssetId: asset.id },
        },
      ],
    ]),
  });

  const writtenItems: ClipboardItem[] = [];
  const write = vi.fn(async (items: ClipboardItem[]) => {
    writtenItems.push(...items);
    const blob = await items[0].getType("text/plain");
    await blob.text();
  });
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { write, writeText: vi.fn() },
  });
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json([
      {
        result: {
          data: {
            grant: "logged-in-grant",
            buildId: "build-1",
            version: 1,
            storageScope: "cloud-a",
          },
        },
      },
    ])
  );
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    const { event } = createClipboardEvent("copy");
    dispatchClipboardEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    await waitForClipboardEvent();
    const text = await (await writtenItems[0].getType("text/plain")).text();
    expect(text).toContain('"sourceGrant":"logged-in-grant"');
  } finally {
    fetchSpy.mockRestore();
    abortController.abort();
  }

  // Logged-in grant failures serialize sourceGrantError so local same-project paste still succeeds.
  const errorToast = setupToastError();
  const rejectSpy = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Grant failed"));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      write: vi.fn().mockRejectedValue(new TypeError("Unsupported")),
      writeText,
    },
  });
  await expect(copyPage("page-id")).resolves.toBe(true);
  expect(errorToast).not.toHaveBeenCalled();
  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining('"sourceGrantError":"PAGE_COPY_REQUEST_UNKNOWN"')
  );
  expect(writeText.mock.calls[0]?.[0]).not.toContain('"sourceGrant":');
  rejectSpy.mockRestore();
});

test("falls back to writeText on synchronous ClipboardItem or clipboard.write errors, avoids dead setData, and avoids duplicate permission toasts", async () => {
  resetStores();
  setupPage();
  $project.set({ id: "project" } as Project);
  $authToken.set("share-token");
  selectInstance(["body-id"]);

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(
      Response.json([
        {
          result: {
            data: {
              grant: "share-grant",
              buildId: "build-1",
              version: 1,
              storageScope: "shared",
            },
          },
        },
      ])
    )
  );

  // Synchronous throw inside new ClipboardItem() falls back cleanly to writeText.
  const writeTextFromItemThrow = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal(
    "ClipboardItem",
    class ThrowingClipboardItem {
      constructor() {
        throw new TypeError("ClipboardItem promise unsupported");
      }
    }
  );
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      write: vi.fn(),
      writeText: writeTextFromItemThrow,
    },
  });
  await expect(copyPage("page-id")).resolves.toBe(true);
  expect(writeTextFromItemThrow).toHaveBeenCalledWith(
    expect.stringContaining('"sourceGrant":"share-grant"')
  );

  // Synchronous throw inside navigator.clipboard.write() falls back cleanly and does not write dead clipboardData after async resolve.
  vi.unstubAllGlobals();
  vi.stubGlobal("DataTransfer", TestDataTransfer);
  vi.stubGlobal("ClipboardEvent", FirefoxClipboardEvent);
  const writeTextFromSyncWriteThrow = vi.fn().mockResolvedValue(undefined);
  const syncThrowingWrite = vi.fn(() => {
    throw new TypeError("Sync clipboard.write failure");
  });
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      write: syncThrowingWrite,
      writeText: writeTextFromSyncWriteThrow,
    },
  });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    const { clipboardData, event } = createClipboardEvent("copy");
    const setDataSpy = vi.spyOn(clipboardData, "setData");
    dispatchClipboardEvent(event);
    await waitForClipboardEvent();
    expect(event.defaultPrevented).toBe(true);
    expect(syncThrowingWrite).toHaveBeenCalledTimes(1);
    expect(setDataSpy).not.toHaveBeenCalled();
    expect(writeTextFromSyncWriteThrow).toHaveBeenCalledWith(
      expect.stringContaining('"sourceGrant":"share-grant"')
    );
  } finally {
    abortController.abort();
    fetchSpy.mockRestore();
  }

  // Disabled copy permission emits at most one permission toast per operation.
  $toastErrors.set([]);
  $authTokenPermissions.set({
    canClone: true,
    canCopy: false,
    canPublish: false,
  });
  await expect(copyPage("page-id")).resolves.toBe(false);
  expect($toastErrors.get()).toEqual([
    "Copying has been disabled by the project owner",
  ]);
  $toastErrors.set([]);
  await expect(copyInstance()).resolves.toBe(false);
  expect($toastErrors.get()).toEqual([
    "Copying has been disabled by the project owner",
  ]);
  $toastErrors.set([]);
  await cutInstance();
  expect($toastErrors.get()).toEqual([
    "Copying has been disabled by the project owner",
  ]);
});

test("does not copy instance to clipboard when no instance is selected", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });

  await copyInstance();

  expect(writeText).not.toHaveBeenCalled();
});

test("copies selected instance through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body-id",
          {
            type: "instance",
            id: "body-id",
            component: "Body",
            children: [{ type: "id", value: "box-id" }],
          },
        ],
        [
          "box-id",
          {
            type: "instance",
            id: "box-id",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    selectInstance(["box-id", "body-id"]);
    const { clipboardData, event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboardData.getData("text/plain")).toBe("");
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('"@webstudio/instance/v0.1"')
    );
  } finally {
    abortController.abort();
  }
});

test("copies multi-selected instances through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body-id",
          {
            type: "instance",
            id: "body-id",
            component: "Body",
            children: [
              { type: "id", value: "box-id" },
              { type: "id", value: "heading-id" },
            ],
          },
        ],
        [
          "box-id",
          {
            type: "instance",
            id: "box-id",
            component: "Box",
            children: [],
          },
        ],
        [
          "heading-id",
          {
            type: "instance",
            id: "heading-id",
            component: "Heading",
            children: [],
          },
        ],
      ])
    );
    selectInstances([
      ["box-id", "body-id"],
      ["heading-id", "body-id"],
    ]);
    const { clipboardData, event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboardData.getData("text/plain")).toBe("");
    expect(JSON.parse(writeText.mock.calls[0]?.[0] ?? "")).toMatchObject({
      "@webstudio/instances/v0.1": {
        rootInstanceIds: ["box-id", "heading-id"],
      },
    });
  } finally {
    abortController.abort();
  }
});

test("content mode copies selected instances through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  try {
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body-id",
          {
            type: "instance",
            id: "body-id",
            component: "Body",
            children: [{ type: "id", value: "box-id" }],
          },
        ],
        [
          "box-id",
          {
            type: "instance",
            id: "box-id",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    selectInstance(["box-id", "body-id"]);
    const { clipboardData, event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboardData.getData("text/plain")).toBe("");
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('"@webstudio/instance/v0.1"')
    );
    expect(toastInfo).not.toHaveBeenCalled();
  } finally {
    abortController.abort();
  }
});

test("content mode reports unsupported copy selection", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  try {
    const { event } = createClipboardEvent("copy");

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(false);
    expect(toastInfo).toHaveBeenCalledWith(
      "This selection cannot be copied here."
    );
  } finally {
    abortController.abort();
  }
});

test("content mode pastes instance clipboard data through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  try {
    $project.set({ id: "project-id" } as Project);
    setupPage();
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body-id",
          {
            type: "instance",
            id: "body-id",
            component: "Body",
            children: [{ type: "id", value: "box-id" }],
          },
        ],
        [
          "box-id",
          {
            type: "instance",
            id: "box-id",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    selectInstance(["box-id", "body-id"]);
    const { event: copyEvent } = createClipboardEvent("copy");
    dispatchClipboardEvent(copyEvent);
    await waitForClipboardEvent();
    const clipboardText = writeText.mock.calls[0]?.[0] ?? "";
    selectInstance(["body-id"]);
    const { clipboardData, event } = createClipboardEvent("paste");
    clipboardData.setData("text/plain", clipboardText);

    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    expect(event.defaultPrevented).toBe(true);
    expect($instances.get().get("body-id")?.children).toEqual([
      { type: "id", value: "box-id" },
      { type: "id", value: expect.any(String) },
    ]);
    expect(toastInfo).not.toHaveBeenCalled();
  } finally {
    abortController.abort();
  }
});

test("pastes multi-selected instance clipboard data through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  try {
    $project.set({ id: "project-id" } as Project);
    setupPage();
    $instances.set(
      new Map<Instance["id"], Instance>([
        [
          "body-id",
          {
            type: "instance",
            id: "body-id",
            component: "Body",
            children: [
              { type: "id", value: "source-1" },
              { type: "id", value: "source-2" },
              { type: "id", value: "target" },
            ],
          },
        ],
        [
          "source-1",
          {
            type: "instance",
            id: "source-1",
            component: "Box",
            children: [],
          },
        ],
        [
          "source-2",
          {
            type: "instance",
            id: "source-2",
            component: "Heading",
            children: [],
          },
        ],
        [
          "target",
          {
            type: "instance",
            id: "target",
            component: "Box",
            children: [],
          },
        ],
      ])
    );
    selectInstances([
      ["source-1", "body-id"],
      ["source-2", "body-id"],
    ]);
    const { event: copyEvent } = createClipboardEvent("copy");
    dispatchClipboardEvent(copyEvent);
    await waitForClipboardEvent();
    const clipboardText = writeText.mock.calls[0]?.[0] ?? "";
    expect(JSON.parse(clipboardText)).toMatchObject({
      "@webstudio/instances/v0.1": {
        rootInstanceIds: ["source-1", "source-2"],
      },
    });

    selectInstance(["target", "body-id"]);
    const { clipboardData, event } = createClipboardEvent("paste");
    clipboardData.setData("text/plain", clipboardText);
    dispatchClipboardEvent(event);
    await waitForClipboardEvent();

    const targetChildren = $instances.get().get("target")?.children;
    expect(targetChildren).toEqual([
      { type: "id", value: expect.any(String) },
      { type: "id", value: expect.any(String) },
    ]);
    expect(targetChildren?.[0]?.value).not.toBe("source-1");
    expect(targetChildren?.[1]?.value).not.toBe("source-2");
    expect(
      $instances.get().get(targetChildren?.[0]?.value ?? "")?.component
    ).toBe("Box");
    expect(
      $instances.get().get(targetChildren?.[1]?.value ?? "")?.component
    ).toBe("Heading");
  } finally {
    abortController.abort();
  }
});

test("does not paste malformed webstudio instance json as plain text", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastError = setupToastError();
  initCopyPaste({ signal: abortController.signal });
  $project.set({ id: "project-id" } as Project);
  setupPage();
  selectInstance(["body-id"]);
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData(
    "text/plain",
    `{"@webstudio/instance/v0.1":{"instanceSelector":["missing-id","body-id"]`
  );

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(true);
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect(toastError).toHaveBeenCalledWith(
    "Could not paste Webstudio instance data. The clipboard data appears to be incomplete or invalid."
  );
  abortController.abort();
});

test("reports malformed Webflow json through generic paste", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastError = setupToastError();
  initCopyPaste({ signal: abortController.signal });
  setupPage();
  selectInstance(["body-id"]);
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData(
    "application/json",
    JSON.stringify({ type: "@webflow/XscpData" })
  );

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(true);
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect(toastError).toHaveBeenCalledWith(expect.any(String));
  abortController.abort();
});

test("imports pasted DTCG tokens through the runtime mutation pipeline", async () => {
  resetStores();
  setupPage();
  const toastError = setupToastError();
  const toastSuccess = setupToastSuccess();
  const event = await pastePlainText({
    color: {
      $type: "color",
      primary: { $value: "#123456" },
      action: { $ref: "#/color/primary" },
    },
  });

  expect(toastError).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
  expect(
    Array.from($styles.get().values()).map((style) => [
      style.property,
      style.value,
    ])
  ).toEqual(
    expect.arrayContaining([
      ["--color-primary", { type: "unparsed", value: "#123456" }],
      ["--color-action", { type: "unparsed", value: "#123456" }],
    ])
  );
  expect(toastSuccess).toHaveBeenCalledWith("Imported 2 tokens.");
});

test("imports a pasted DTCG composite as one Webstudio design token", async () => {
  resetStores();
  setupPage();
  const toastError = setupToastError();
  const toastSuccess = setupToastSuccess();
  const event = await pastePlainText(
    {
      typography: {
        $type: "typography",
        body: {
          $value: {
            fontFamily: ["Inter", "sans-serif"],
            fontSize: { value: 16, unit: "px" },
            fontWeight: 400,
            letterSpacing: { value: 0, unit: "px" },
            lineHeight: 1.5,
          },
        },
      },
    },
    "design-token"
  );

  expect(toastError).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
  const token = Array.from($styleSources.get().values()).find(
    (source) => source.type === "token"
  );
  expect(token).toMatchObject({ name: "typography-body" });
  expect(
    Array.from($styles.get().values())
      .filter((style) => style.styleSourceId === token?.id)
      .map((style) => style.property)
  ).toEqual(
    expect.arrayContaining([
      "fontFamily",
      "fontSize",
      "fontWeight",
      "letterSpacing",
      "lineHeight",
    ])
  );
  expect(toastSuccess).toHaveBeenCalledWith("Imported 1 token.");
});

test("keeps ambiguous primitives as CSS variables when importing design tokens", async () => {
  resetStores();
  setupPage();
  setupToastError();
  await pastePlainText(
    {
      color: {
        $type: "color",
        primary: { $value: "#123456" },
      },
      spacing: {
        $type: "dimension",
        small: { $value: { value: 8, unit: "px" } },
      },
    },
    "design-token"
  );

  expect(
    Array.from($styleSources.get().values()).find(
      (source) => source.type === "token"
    )
  ).toMatchObject({ name: "color-primary" });
  expect(
    Array.from($styles.get().values()).find(
      (style) => style.property === "--spacing-small"
    )?.value
  ).toEqual({ type: "unparsed", value: "8px" });
});

test("cancels a pasted token import without changing project styles", async () => {
  resetStores();
  setupPage();
  setupToastError();
  const event = await pastePlainText(
    { color: { $type: "color", $value: "#123456" } },
    "cancel"
  );

  expect(event.defaultPrevented).toBe(true);
  expect($styleSources.get().size).toBe(0);
  expect($styles.get().size).toBe(0);
});

test("resolves token conflicts for fragments through the shared paste helper", async () => {
  resetStores();
  setupPage();
  setupToastError();
  $project.set({ id: "project-id" } as Project);
  $styleSources.set(
    new Map([
      [
        "existing-token",
        { id: "existing-token", type: "token", name: "Primary" },
      ],
    ])
  );
  $styles.set(
    new Map([
      [
        "existing-token:base:color:",
        {
          styleSourceId: "existing-token",
          breakpointId: "base",
          property: "color",
          value: { type: "unparsed", value: "red" },
        },
      ],
    ])
  );
  const fragment = createEmptyWebstudioFragment();
  fragment.styleSources.push({
    id: "incoming-token",
    type: "token",
    name: "Primary",
  });
  fragment.styles.push({
    styleSourceId: "incoming-token",
    breakpointId: "base",
    property: "color",
    value: { type: "unparsed", value: "blue" },
  });
  const conflictDialog = vi
    .spyOn(builderApiTesting.api, "showTokenConflictDialog")
    .mockResolvedValue("ours");

  await insertFragmentWithBreakpointWarning(fragment);

  expect(conflictDialog).toHaveBeenCalledWith([
    expect.objectContaining({
      tokenName: "Primary",
      fragmentTokenId: "incoming-token",
    }),
  ]);
  expect(Array.from($styleSources.get().values())).toEqual([
    { id: "existing-token", type: "token", name: "Primary" },
  ]);
  expect($styles.get().get("existing-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
});

test("does not insert a fragment when token conflict resolution is cancelled", async () => {
  resetStores();
  setupPage();
  setupToastError();
  $project.set({ id: "project-id" } as Project);
  $styleSources.set(
    new Map([
      [
        "existing-token",
        { id: "existing-token", type: "token", name: "Primary" },
      ],
    ])
  );
  const fragment = createEmptyWebstudioFragment();
  fragment.styleSources.push({
    id: "incoming-token",
    type: "token",
    name: "Primary",
  });
  fragment.styles.push({
    styleSourceId: "incoming-token",
    breakpointId: "base",
    property: "color",
    value: { type: "unparsed", value: "blue" },
  });
  vi.spyOn(builderApiTesting.api, "showTokenConflictDialog").mockResolvedValue(
    "cancel"
  );

  const inserted = await insertFragmentWithBreakpointWarning(fragment);

  expect(inserted).toBe(false);
  expect(Array.from($styleSources.get().values())).toEqual([
    { id: "existing-token", type: "token", name: "Primary" },
  ]);
});

test.each([
  ["ours", "old", undefined],
  ["theirs", "old", "#123456"],
  ["merge", "#123456", undefined],
] as const)(
  "resolves pasted design token collisions with %s",
  async (resolution, expectedValue, expectedRenamedValue) => {
    resetStores();
    setupPage();
    setupRootCssVariable("--color", "old");
    setupToastError();
    setupToastSuccess();
    const conflictDialog = vi
      .spyOn(builderApiTesting.api, "showTokenConflictDialog")
      .mockResolvedValue(resolution);
    await pastePlainText({
      color: { $type: "color", $value: "#123456" },
    });

    expect(conflictDialog).toHaveBeenCalledWith([
      {
        tokenName: "--color",
      },
    ]);
    expect($styles.get().get("root-local:base:--color:")?.value).toEqual({
      type: "unparsed",
      value: expectedValue,
    });
    expect($styles.get().get("root-local:base:--color-1:")?.value).toEqual(
      expectedRenamedValue === undefined
        ? undefined
        : { type: "unparsed", value: expectedRenamedValue }
    );
  }
);

test("silently reuses an identical pasted design value", async () => {
  resetStores();
  setupPage();
  setupRootCssVariable("--color", "#123456", "color");
  setupToastError();
  const toastSuccess = setupToastSuccess();
  const conflictDialog = vi.spyOn(
    builderApiTesting.api,
    "showTokenConflictDialog"
  );
  await pastePlainText({
    color: { $type: "color", $value: "#123456" },
  });

  expect(conflictDialog).not.toHaveBeenCalled();
  expect($styles.get().size).toBe(1);
  expect(toastSuccess).toHaveBeenCalledWith(
    "Imported 0 tokens; skipped 1 existing."
  );
});

test("imports the default mode from pasted Figma variables", async () => {
  resetStores();
  setupPage();
  const toastError = setupToastError();
  const toastSuccess = setupToastSuccess();
  await pastePlainText({
    meta: {
      variableCollections: {
        palette: {
          defaultModeId: "dark",
          modes: [
            { modeId: "light", name: "Light" },
            { modeId: "dark", name: "Dark" },
          ],
        },
      },
      variables: {
        primary: {
          name: "Color/Primary",
          resolvedType: "COLOR",
          variableCollectionId: "palette",
          valuesByMode: {
            light: { r: 1, g: 1, b: 1 },
            dark: { r: 0, g: 0, b: 0 },
          },
        },
      },
    },
  });

  expect(toastError).not.toHaveBeenCalled();
  expect(
    Array.from($styles.get().values()).find(
      (style) => style.property === "--color-primary"
    )?.value
  ).toEqual({ type: "unparsed", value: "rgb(0 0 0 / 1)" });
  expect(toastSuccess).toHaveBeenCalledWith("Imported 1 token.");
});

test("imports pasted DTCG resolver documents and composite tokens", async () => {
  resetStores();
  setupPage();
  const toastError = setupToastError();
  const toastSuccess = setupToastSuccess();
  const event = await pastePlainText({
    version: "2025.10",
    resolutionOrder: [
      {
        type: "set",
        name: "Base",
        sources: [
          {
            body: {
              $type: "typography",
              $value: {
                fontFamily: "Inter",
                fontSize: { value: 16, unit: "px" },
                fontWeight: 500,
                letterSpacing: { value: 0, unit: "px" },
                lineHeight: 1.5,
              },
            },
          },
        ],
      },
    ],
  });

  expect(toastError).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
  expect(
    Array.from($styles.get().values()).map((style) => [
      style.property,
      style.value,
    ])
  ).toEqual(
    expect.arrayContaining([
      ["--body-font-family", { type: "unparsed", value: '"Inter"' }],
      ["--body-font-size", { type: "unparsed", value: "16px" }],
      ["--body-font-weight", { type: "unparsed", value: "500" }],
      ["--body-letter-spacing", { type: "unparsed", value: "0px" }],
      ["--body-line-height", { type: "unparsed", value: "1.5" }],
    ])
  );
  expect(toastSuccess).toHaveBeenCalledWith("Imported 5 tokens.");
});

test("reports invalid pasted design token documents", async () => {
  resetStores();
  setupPage();
  const toastError = setupToastError();
  const event = await pastePlainText({
    spacing: {
      $type: "dimension",
      $value: { value: 8, unit: "invalid" },
    },
  });

  expect(event.defaultPrevented).toBe(true);
  expect($styles.get()).toEqual(new Map());
  expect(toastError).toHaveBeenCalledWith(
    expect.stringContaining("invalid dimension unit invalid")
  );
});

test("does not intercept native paste while editing text", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastError = setupToastError();
  initCopyPaste({ signal: abortController.signal });
  setupPage();
  $textEditingInstanceSelector.set({
    selector: ["text-id", "body-id"],
    reason: "click",
    mouseX: 0,
    mouseY: 0,
  });
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData(
    "text/plain",
    `{"@webstudio/instance/v0.1":{"instanceSelector":["missing-id","body-id"]`
  );

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(false);
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect(toastError).not.toHaveBeenCalled();
  abortController.abort();
});

test("cuts multi-selected instances through clipboard event", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [
            { type: "id", value: "box-id" },
            { type: "id", value: "heading-id" },
          ],
        },
      ],
      [
        "box-id",
        {
          type: "instance",
          id: "box-id",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading-id",
        {
          type: "instance",
          id: "heading-id",
          component: "Heading",
          children: [],
        },
      ],
    ])
  );
  selectInstances([
    ["box-id", "body-id"],
    ["heading-id", "body-id"],
  ]);
  const { event } = createClipboardEvent("cut");

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(true);
  expect(JSON.parse(writeText.mock.calls[0]?.[0] ?? "")).toMatchObject({
    "@webstudio/instances/v0.1": {
      rootInstanceIds: ["box-id", "heading-id"],
    },
  });
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect($instances.get().has("box-id")).toBe(false);
  expect($instances.get().has("heading-id")).toBe(false);
  abortController.abort();
});

test("content mode blocks cut through clipboard event", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  const { event } = createClipboardEvent("cut");

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(false);
  expect(toastInfo).toHaveBeenCalledWith(
    "Cutting is allowed in design mode only."
  );
  abortController.abort();
});

test("content mode reports unsupported paste clipboard data", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData("text/plain", "plain text");

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(true);
  expect(toastInfo).toHaveBeenCalledWith(
    "This clipboard data cannot be pasted here."
  );
  abortController.abort();
});

test("content mode reports malformed webstudio instance clipboard data", async () => {
  resetStores();
  const abortController = new AbortController();
  const toastInfo = setupToastInfo();
  const toastError = setupToastError();
  initCopyPasteForContentEditMode({ signal: abortController.signal });
  const { clipboardData, event } = createClipboardEvent("paste");
  clipboardData.setData(
    "text/plain",
    `{"@webstudio/instance/v0.1":{"instanceSelector":["missing-id","body-id"]`
  );

  dispatchClipboardEvent(event);
  await waitForClipboardEvent();

  expect(event.defaultPrevented).toBe(true);
  expect(toastError).toHaveBeenCalledWith(
    "Could not paste Webstudio instance data. The clipboard data appears to be incomplete or invalid."
  );
  expect(toastInfo).not.toHaveBeenCalledWith(
    "This clipboard data cannot be pasted here."
  );
  abortController.abort();
});

test("does not intercept native copy from inputs", () => {
  resetStores();
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [{ type: "id", value: "box-id" }],
        },
      ],
      [
        "box-id",
        {
          type: "instance",
          id: "box-id",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  selectInstance(["box-id", "body-id"]);
  const input = document.createElement("input");
  document.body.appendChild(input);
  const { clipboardData, event } = createClipboardEvent("copy");

  input.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(false);
  expect(clipboardData.getData("text/plain")).toBe("");
  input.remove();
  abortController.abort();
});

test("does not intercept native copy while editing canvas text", () => {
  resetStores();
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [{ type: "id", value: "text-id" }],
        },
      ],
      [
        "text-id",
        {
          type: "instance",
          id: "text-id",
          component: "Text",
          children: [],
        },
      ],
    ])
  );
  selectInstance(["text-id", "body-id"]);
  $textEditingInstanceSelector.set({
    selector: ["text-id", "body-id"],
    reason: "enter",
  });
  const { clipboardData, event } = createClipboardEvent("copy");

  dispatchClipboardEvent(event);

  expect(event.defaultPrevented).toBe(false);
  expect(clipboardData.getData("text/plain")).toBe("");
  abortController.abort();
});

test("copies selected instance to clipboard", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [{ type: "id", value: "box-id" }],
        },
      ],
      [
        "box-id",
        {
          type: "instance",
          id: "box-id",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  selectInstance(["box-id", "body-id"]);

  await copyInstance();

  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining('"@webstudio/instance/v0.1"')
  );
});

test("copies multi-selected instances to clipboard and emits paste for every root", async () => {
  resetStores();
  setupPage();
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });
  let clipboardText = "";
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      writeText: vi.fn(async (text: string) => {
        clipboardText = text;
      }),
      readText: vi.fn(async () => clipboardText),
    },
  });
  vi.stubGlobal("DataTransfer", TestDataTransfer);
  vi.stubGlobal("ClipboardEvent", FirefoxClipboardEvent);
  $project.set({ id: "project-id" } as Project);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [
            { type: "id", value: "source-1" },
            { type: "id", value: "source-2" },
            { type: "id", value: "target" },
          ],
        },
      ],
      [
        "source-1",
        {
          type: "instance",
          id: "source-1",
          component: "Box",
          children: [],
        },
      ],
      [
        "source-2",
        {
          type: "instance",
          id: "source-2",
          component: "Heading",
          children: [],
        },
      ],
      [
        "target",
        {
          type: "instance",
          id: "target",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  selectInstances([
    ["source-1", "body-id"],
    ["source-2", "body-id"],
  ]);

  await copyInstance();
  expect(JSON.parse(clipboardText)).toMatchObject({
    "@webstudio/instances/v0.1": {
      rootInstanceIds: ["source-1", "source-2"],
    },
  });

  selectInstance(["target", "body-id"]);
  await emitPaste();

  expect($instances.get().get("target")?.children).toEqual([
    { type: "id", value: expect.any(String) },
    { type: "id", value: expect.any(String) },
  ]);
  abortController.abort();
});

const setupEmitPasteProject = () => {
  resetStores();
  setupPage();
  $project.set({ id: "project-id" } as Project);
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [
            { type: "id", value: "source" },
            { type: "id", value: "target" },
          ],
        },
      ],
      [
        "source",
        { type: "instance", id: "source", component: "Box", children: [] },
      ],
      [
        "target",
        { type: "instance", id: "target", component: "Box", children: [] },
      ],
    ])
  );
};

const setupEmitPasteClipboard = () => {
  let clipboardText = "";
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      writeText: vi.fn(async (text: string) => {
        clipboardText = text;
      }),
      readText: vi.fn(async () => clipboardText),
    },
  });
  vi.stubGlobal("DataTransfer", TestDataTransfer);
  vi.stubGlobal("ClipboardEvent", FirefoxClipboardEvent);
};

test("content mode emits paste through the content mode handler", async () => {
  setupEmitPasteProject();
  setupEmitPasteClipboard();
  const abortController = new AbortController();
  initCopyPasteForContentEditMode({ signal: abortController.signal });

  selectInstance(["source", "body-id"]);
  await copyInstance();
  selectInstance(["target", "body-id"]);
  await emitPaste();

  expect($instances.get().get("target")?.children).toEqual([
    { type: "id", value: expect.any(String) },
  ]);
  abortController.abort();
});

test("content mode reports clipboard text it cannot paste through emit paste", async () => {
  setupEmitPasteProject();
  setupEmitPasteClipboard();
  const toastInfo = setupToastInfo();
  const abortController = new AbortController();
  initCopyPasteForContentEditMode({ signal: abortController.signal });

  selectInstance(["target", "body-id"]);
  await emitPaste();

  expect(toastInfo).toHaveBeenCalledWith(
    "This clipboard data cannot be pasted here."
  );
  abortController.abort();
});

test("does not emit paste when copy permission is disabled", async () => {
  setupEmitPasteProject();
  setupEmitPasteClipboard();
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });

  selectInstance(["source", "body-id"]);
  await copyInstance();
  $authTokenPermissions.set({
    canClone: true,
    canCopy: false,
    canPublish: false,
  });
  selectInstance(["target", "body-id"]);
  await emitPaste();

  expect($instances.get().get("target")?.children).toEqual([]);
  abortController.abort();
});

test("does not emit paste while editing canvas text", async () => {
  setupEmitPasteProject();
  setupEmitPasteClipboard();
  const abortController = new AbortController();
  initCopyPaste({ signal: abortController.signal });

  selectInstance(["source", "body-id"]);
  await copyInstance();
  $textEditingInstanceSelector.set({
    selector: ["target", "body-id"],
    reason: "click",
    mouseX: 0,
    mouseY: 0,
  });
  selectInstance(["target", "body-id"]);
  await emitPaste();

  expect($instances.get().get("target")?.children).toEqual([]);
  abortController.abort();
});

test("does not cut instance to clipboard when no instance is selected", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });

  await cutInstance();

  expect(writeText).not.toHaveBeenCalled();
});

test.each(["keyboard", "programmatic"] as const)(
  "%s cut preserves selected instances until the clipboard write succeeds",
  async (mode) => {
    for (const multiple of [false, true]) {
      for (const outcome of ["success", "failure", "disabled"] as const) {
        resetStores();
        setupPage();
        const toastError = setupToastError();
        const roots = multiple ? ["box-id", "heading-id"] : ["box-id"];
        const instances = new Map<string, Instance>([
          [
            "body-id",
            {
              type: "instance",
              id: "body-id",
              component: "Body",
              children: roots.map((value) => ({ type: "id", value })),
            },
          ],
          ...roots.map((id): [string, Instance] => [
            id,
            { type: "instance", id, component: "Box", children: [] },
          ]),
        ]);
        $instances.set(instances);
        selectInstances(roots.map((id) => [id, "body-id"]));
        let finishWrite = () => {};
        const writeText = vi.fn(
          () =>
            new Promise<void>((resolve, reject) => {
              finishWrite = () =>
                outcome === "failure"
                  ? reject(new Error("Clipboard write denied"))
                  : resolve();
            })
        );
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        const controller = new AbortController();
        initCopyPaste({ signal: controller.signal });
        if (outcome === "disabled") {
          $authTokenPermissions.set({
            ...$authTokenPermissions.get(),
            canCopy: false,
          });
        }
        let operation: Promise<unknown> | undefined;
        try {
          if (mode === "keyboard") {
            const { event } = createClipboardEvent("cut");
            dispatchClipboardEvent(event);
          } else {
            operation = Promise.resolve(cutInstance()).catch(
              (error: unknown) => error
            );
          }
          await waitForClipboardEvent();
          expect($instances.get()).toEqual(instances);
          expect(writeText).toHaveBeenCalledTimes(
            outcome === "disabled" ? 0 : 1
          );
          finishWrite();
          await operation;
          await waitForClipboardEvent();
          if (outcome === "success") {
            for (const id of roots) {
              expect($instances.get().has(id)).toBe(false);
            }
            expect($instances.get().get("body-id")?.children).toEqual([]);
          } else {
            expect($instances.get()).toEqual(instances);
            if (mode === "keyboard" && outcome === "failure") {
              expect(toastError).toHaveBeenCalled();
            }
          }
        } finally {
          finishWrite();
          await operation;
          await waitForClipboardEvent();
          controller.abort();
          vi.restoreAllMocks();
        }
      }
    }
  }
);

test("cuts selected instance to clipboard and removes it", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [{ type: "id", value: "box-id" }],
        },
      ],
      [
        "box-id",
        {
          type: "instance",
          id: "box-id",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  selectInstance(["box-id", "body-id"]);

  await cutInstance();

  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining('"@webstudio/instance/v0.1"')
  );
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect($instances.get().has("box-id")).toBe(false);
});

test("cuts multi-selected instances to clipboard and removes every root", async () => {
  resetStores();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { writeText },
  });
  $instances.set(
    new Map<Instance["id"], Instance>([
      [
        "body-id",
        {
          type: "instance",
          id: "body-id",
          component: "Body",
          children: [
            { type: "id", value: "box-id" },
            { type: "id", value: "heading-id" },
          ],
        },
      ],
      [
        "box-id",
        {
          type: "instance",
          id: "box-id",
          component: "Box",
          children: [],
        },
      ],
      [
        "heading-id",
        {
          type: "instance",
          id: "heading-id",
          component: "Heading",
          children: [],
        },
      ],
    ])
  );
  selectInstances([
    ["box-id", "body-id"],
    ["heading-id", "body-id"],
  ]);

  await cutInstance();

  expect(JSON.parse(writeText.mock.calls[0]?.[0] ?? "")).toMatchObject({
    "@webstudio/instances/v0.1": {
      rootInstanceIds: ["box-id", "heading-id"],
    },
  });
  expect($instances.get().get("body-id")?.children).toEqual([]);
  expect($instances.get().has("box-id")).toBe(false);
  expect($instances.get().has("heading-id")).toBe(false);
});
