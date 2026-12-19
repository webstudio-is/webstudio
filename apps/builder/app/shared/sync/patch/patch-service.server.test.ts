import { beforeEach, describe, expect, test, vi } from "vitest";

const patchLoadedBuild = vi.hoisted(() => vi.fn());
const realPatchLoadedBuild = vi.hoisted(() => ({
  current: undefined as unknown as (...args: unknown[]) => Promise<unknown>,
}));
const authorizePatchEntries = vi.hoisted(() => vi.fn());
const createContentModeCapabilities = vi.hoisted(() =>
  vi.fn(() => ({ capabilities: true }))
);

vi.mock("@webstudio-is/project/index.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@webstudio-is/project/index.server")>();
  realPatchLoadedBuild.current = actual.patchLoadedBuild as (
    ...args: unknown[]
  ) => Promise<unknown>;
  return {
    ...actual,
    patchLoadedBuild,
  };
});

vi.mock("./patch-auth.server", () => ({
  assertProjectPermit: vi.fn(),
  authorizePatchEntries,
  createContentModeCapabilities,
  createWriterContext: vi.fn(),
}));
import {
  applyPatchRequest,
  loadAuthorizedPatchState,
} from "./patch-service.server";
import { singlePlayerVersionMismatchResult } from "@webstudio-is/project/index.server";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import * as assetUploader from "@webstudio-is/asset-uploader/server";
import type { NormalizedPatchRequest } from "./patch-normalize.server";

const configuredResources = JSON.stringify([
  {
    id: "posts",
    name: "Posts",
    control: "system",
    method: "post",
    url: JSON.stringify("/$resources/assets"),
    headers: [],
    body: '{ query: { where: { all: [] }, sort: [], limit: 20, offset: 0, content: { mode: "none" } } }',
  },
]);

const buildRow = {
  projectId: "project-1",
  version: 3,
  lastTransactionId: null,
  pages: JSON.stringify({}),
  instances: JSON.stringify([]),
  props: JSON.stringify([]),
  styleSources: JSON.stringify([]),
  styleSourceSelections: JSON.stringify([]),
  styles: JSON.stringify([]),
  breakpoints: JSON.stringify([]),
  resources: configuredResources,
};

const createContext = (
  row: Omit<typeof buildRow, "lastTransactionId"> & {
    lastTransactionId: string | null;
  } = buildRow
) => {
  const selectedColumns: string[] = [];
  const writes: string[] = [];
  const context = {
    postgrest: {
      client: {
        from: (table: string) => {
          if (table !== "Build") {
            throw new Error(`Unexpected table: ${table}`);
          }
          return {
            update: () => {
              writes.push(`${table}.update`);
              throw new Error(`Unexpected ${table} update`);
            },
            insert: () => {
              writes.push(`${table}.insert`);
              throw new Error(`Unexpected ${table} insert`);
            },
            delete: () => {
              writes.push(`${table}.delete`);
              throw new Error(`Unexpected ${table} delete`);
            },
            select: (columns: string) => ({
              eq: (column: string, value: string) => {
                if (column !== "id" || value !== "build-1") {
                  throw new Error(
                    `Unexpected Build filter: ${column}=${value}`
                  );
                }
                selectedColumns.push(columns);
                const result = Promise.resolve({
                  data: [
                    Object.fromEntries(
                      columns
                        .split(", ")
                        .map((column) => [
                          column,
                          row[column as keyof typeof row],
                        ])
                    ),
                  ],
                  error: undefined,
                });
                return Object.assign(result, {
                  single: async () => ({
                    data: row,
                    error: undefined,
                  }),
                });
              },
            }),
          };
        },
      },
    },
  };
  return Object.assign(context, {
    selectedColumns,
    writes,
  }) as unknown as AppContext & {
    selectedColumns: string[];
    writes: string[];
  };
};

const defaultPatchesByNamespace: Record<string, unknown[]> = {
  pages: [{ op: "add", path: ["meta", "siteName"], value: "Site" }],
  instances: [
    { op: "replace", path: ["body-1", "children", 0, "value"], value: "Text" },
  ],
  props: [{ op: "replace", path: ["prop-1", "value"], value: "New title" }],
  assets: [
    {
      op: "add",
      path: ["asset-1"],
      value: { id: "asset-1", name: "post.md" },
    },
  ],
  resources: [{ op: "replace", path: ["posts", "name"], value: "Articles" }],
  assetFolders: [{ op: "replace", path: ["folder-1", "name"], value: "News" }],
};

const transaction = (id: string, namespace = "props") => ({
  id,
  payload: [
    {
      namespace,
      patches: defaultPatchesByNamespace[namespace] ?? [
        { op: "replace", path: ["item-1"], value: {} },
      ],
    },
  ],
});

const patch: NormalizedPatchRequest = {
  buildId: "build-1",
  projectId: "project-1",
  clientVersion: 3,
  entries: [
    {
      seq: 1,
      transaction: transaction("tx-1") as never,
      writer: { type: "token", authToken: "token-1" },
    },
    {
      seq: 2,
      transaction: transaction("tx-2") as never,
      writer: { type: "token", authToken: "token-2" },
    },
  ],
};

describe("applyPatchRequest", () => {
  beforeEach(() => {
    patchLoadedBuild.mockReset();
    authorizePatchEntries.mockReset();
    createContentModeCapabilities.mockClear();
  });

  test.each(["instances", "props", "assets"])(
    "loads the instance and prop data needed to validate %s saves",
    async (namespace) => {
      const entry = {
        ...patch.entries[0],
        transaction: transaction("asset-validation", namespace) as never,
      };
      authorizePatchEntries.mockResolvedValue({
        authorized: [{ entry, context: { writer: 1 } }],
        rejected: [],
      });
      patchLoadedBuild.mockImplementation(async ({ build }) => {
        expect(JSON.parse(build.instances)).toEqual([]);
        expect(JSON.parse(build.props)).toEqual([]);
        return { status: "ok", version: 4, build: { ...build, version: 4 } };
      });
      const context = createContext();
      await expect(
        applyPatchRequest(context, { ...patch, entries: [entry] })
      ).resolves.toMatchObject({ status: "ok" });
      const columns = context.selectedColumns.at(-1)?.split(", ");
      expect(columns).toEqual(expect.arrayContaining(["instances", "props"]));
      expect(columns).not.toContain("resources");
      expect(patchLoadedBuild).toHaveBeenCalledTimes(1);
    }
  );

  test("omits props for pages-only saves while keeping pages and instances", async () => {
    const entry = {
      ...patch.entries[0],
      transaction: transaction("pages-save", "pages") as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));
    const context = createContext();
    await expect(
      applyPatchRequest(context, { ...patch, entries: [entry] })
    ).resolves.toMatchObject({ status: "ok" });
    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, pages, instances",
    ]);
  });

  test("omits instances for non-asset top-level prop saves and keeps instances for ambiguous or asset prop saves", async () => {
    const nonAssetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-non-asset-prop",
        payload: [
          {
            namespace: "props",
            patches: [
              {
                op: "add",
                path: ["prop-1"],
                value: {
                  id: "prop-1",
                  instanceId: "body-1",
                  name: "title",
                  type: "string",
                  value: "Hello",
                },
              },
              { op: "remove", path: ["prop-2"] },
            ],
          },
        ],
      } as never,
    };
    const assetPropEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-prop",
        payload: [
          {
            namespace: "props",
            patches: [
              {
                op: "add",
                path: ["src"],
                value: {
                  id: "src",
                  instanceId: "img-1",
                  name: "src",
                  type: "asset",
                  value: "asset-1",
                },
              },
            ],
          },
        ],
      } as never,
    };
    const nestedPropEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-nested-prop",
        payload: [
          {
            namespace: "props",
            patches: [
              { op: "replace", path: ["prop-1", "value"], value: "Updated" },
            ],
          },
        ],
      } as never,
    };
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    for (const [entry, expectedColumns] of [
      [nonAssetEntry, "projectId, version, lastTransactionId, props"],
      [
        assetPropEntry,
        "projectId, version, lastTransactionId, props, instances",
      ],
      [
        nestedPropEntry,
        "projectId, version, lastTransactionId, props, instances",
      ],
    ] as const) {
      authorizePatchEntries.mockResolvedValueOnce({
        authorized: [{ entry, context: { writer: 1 } }],
        rejected: [],
      });
      const context = createContext();
      await expect(
        applyPatchRequest(context, { ...patch, entries: [entry] })
      ).resolves.toMatchObject({ status: "ok" });
      expect(context.selectedColumns).toEqual([
        "projectId, version",
        expectedColumns,
      ]);
    }
  });

  test("omits props and instances for metadata-only asset saves and empty patch payloads", async () => {
    const metadataEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-meta",
        payload: [
          {
            namespace: "assets",
            patches: [
              {
                op: "replace",
                path: ["asset-1", "description"],
                value: "Alt text",
              },
              {
                op: "replace",
                path: ["asset-1", "filename"],
                value: "hero.png",
              },
              { op: "remove", path: ["asset-2"] },
            ],
          },
        ],
      } as never,
    };
    const emptyEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-empty",
        payload: [
          { namespace: "pages", patches: [] },
          { namespace: "instances", patches: [] },
          { namespace: "props", patches: [] },
        ],
      } as never,
    };
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    for (const entry of [metadataEntry, emptyEntry]) {
      authorizePatchEntries.mockResolvedValueOnce({
        authorized: [{ entry, context: { writer: 1 } }],
        rejected: [],
      });
      const context = createContext();
      await expect(
        applyPatchRequest(context, { ...patch, entries: [entry] })
      ).resolves.toMatchObject({ status: "ok" });
      expect(context.selectedColumns).toEqual([
        "projectId, version",
        "projectId, version, lastTransactionId",
      ]);
    }

    const combinedFolderAssetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-folder-asset-meta",
        payload: [
          {
            namespace: "assetFolders",
            patches: [
              {
                op: "add",
                path: ["folder-1"],
                value: { id: "folder-1", projectId: "project-1", name: "Img" },
              },
            ],
          },
          {
            namespace: "assets",
            patches: [
              {
                op: "replace",
                path: ["asset-1", "folderId"],
                value: "folder-1",
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValueOnce({
      authorized: [{ entry: combinedFolderAssetEntry, context: { writer: 1 } }],
      rejected: [],
    });
    const combinedContext = createContext();
    await expect(
      applyPatchRequest(combinedContext, {
        ...patch,
        entries: [combinedFolderAssetEntry],
      })
    ).resolves.toMatchObject({ status: "ok" });
    expect(combinedContext.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, props, instances",
    ]);
  });

  test("keeps full projected namespace columns for multi-entry stale batches", async () => {
    const firstEntry = {
      ...patch.entries[0],
      transaction: transaction("tx-replayed", "props") as never,
    };
    const secondEntry = {
      ...patch.entries[1],
      transaction: {
        id: "tx-next",
        payload: [
          {
            namespace: "styles",
            patches: [
              { op: "add", path: ["s:b:color:"], value: { property: "color" } },
            ],
          },
        ],
      } as never,
    };
    const context = createContext({
      ...buildRow,
      version: 4,
      lastTransactionId: "tx-replayed",
    });
    authorizePatchEntries.mockResolvedValueOnce({
      authorized: [
        { entry: firstEntry, context: { writer: 1 } },
        { entry: secondEntry, context: { writer: 2 } },
      ],
      rejected: [],
    });
    patchLoadedBuild
      .mockImplementationOnce(async ({ build }) => ({
        status: "ok",
        version: build.version,
        build,
      }))
      .mockImplementationOnce(async ({ build }) => {
        expect(build.styles).toBe(JSON.stringify([]));
        return { status: "ok", version: 5, build: { ...build, version: 5 } };
      });

    await expect(
      applyPatchRequest(context, {
        ...patch,
        clientVersion: 3,
        entries: [firstEntry, secondEntry],
      })
    ).resolves.toEqual({
      status: "ok",
      version: 5,
      entries: [
        { seq: 1, transactionId: "tx-replayed", status: "accepted" },
        { seq: 2, transactionId: "tx-next", status: "accepted" },
      ],
    });
    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, props, instances, styles",
    ]);
  });

  test("loads only base columns and uses real patchLoadedBuild for stale matching retry and conflicting ids with zero writes", async () => {
    patchLoadedBuild.mockImplementation((...args: unknown[]) =>
      realPatchLoadedBuild.current(...args)
    );

    const retryEntry = {
      ...patch.entries[0],
      transaction: transaction("tx-retry", "instances") as never,
    };
    const retryContext = createContext({
      ...buildRow,
      version: 4,
      lastTransactionId: "tx-retry",
    });
    authorizePatchEntries.mockResolvedValueOnce({
      authorized: [{ entry: retryEntry, context: retryContext }],
      rejected: [],
    });

    await expect(
      applyPatchRequest(retryContext, {
        ...patch,
        clientVersion: 3,
        entries: [retryEntry],
      })
    ).resolves.toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-retry", status: "accepted" }],
    });
    expect(retryContext.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId",
    ]);
    expect(retryContext.writes).toEqual([]);

    const conflictEntry = {
      ...patch.entries[0],
      transaction: transaction("tx-different", "instances") as never,
    };
    const conflictContext = createContext({
      ...buildRow,
      version: 4,
      lastTransactionId: "tx-retry",
    });
    authorizePatchEntries.mockResolvedValueOnce({
      authorized: [{ entry: conflictEntry, context: conflictContext }],
      rejected: [],
    });

    await expect(
      applyPatchRequest(conflictContext, {
        ...patch,
        clientVersion: 3,
        entries: [conflictEntry],
      })
    ).resolves.toEqual(singlePlayerVersionMismatchResult);
    expect(conflictContext.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId",
    ]);
    expect(conflictContext.writes).toEqual([]);
  });

  test("forwards a combined resource and asset patch", async () => {
    const combinedEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-combined",
        payload: [
          {
            namespace: "resources",
            patches: [
              { op: "replace", path: ["posts", "name"], value: "Articles" },
            ],
          },
          {
            namespace: "assets",
            patches: [
              {
                op: "add",
                path: ["asset-1"],
                value: { id: "asset-1", name: "post.md" },
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: combinedEntry, context: { writer: 1 } }],
      rejected: [],
    });
    const nextResources = JSON.stringify([
      {
        id: "posts",
        name: "Posts",
        control: "system",
        method: "post",
        url: JSON.stringify("/$resources/assets"),
        headers: [],
        body: '{ query: { where: { all: [] }, sort: [], limit: 10, offset: 0, content: { mode: "none" } } }',
      },
    ]);
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4, resources: nextResources },
    }));
    const context = createContext();
    const result = await applyPatchRequest(context, {
      ...patch,
      entries: [combinedEntry],
    });
    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, resources, props, instances",
    ]);
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        transactions: [combinedEntry.transaction],
        build: expect.objectContaining({ resources: configuredResources }),
      }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-combined", status: "accepted" }],
    });
  });

  test("forwards asset-folder patches", async () => {
    const folderEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-folder",
        payload: [
          {
            namespace: "assetFolders",
            patches: [
              { op: "replace", path: ["folder-1", "name"], value: "News" },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: folderEntry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), {
      ...patch,
      entries: [folderEntry],
    });
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transactions: [folderEntry.transaction] }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-folder", status: "accepted" }],
    });
  });

  test("forwards added assets", async () => {
    const assetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-add",
        payload: [
          {
            namespace: "assets",
            patches: [
              {
                op: "add",
                path: ["asset-1"],
                value: { id: "asset-1", name: "post.md" },
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: assetEntry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), {
      ...patch,
      entries: [assetEntry],
    });
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transactions: [assetEntry.transaction] }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-asset-add", status: "accepted" }],
    });
  });

  test("forwards a swapped asset revision", async () => {
    const assetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-revision",
        payload: [
          {
            namespace: "assets",
            patches: [
              {
                op: "replace",
                path: ["asset-1", "name"],
                value: "post-revision.md",
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: assetEntry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), {
      ...patch,
      entries: [assetEntry],
    });
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transactions: [assetEntry.transaction] }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [
        { seq: 1, transactionId: "tx-asset-revision", status: "accepted" },
      ],
    });
  });

  test("forwards standard asset metadata changes", async () => {
    const assetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-filename",
        payload: [
          {
            namespace: "assets",
            patches: [
              {
                op: "replace",
                path: ["asset-1", "filename"],
                value: "Public post title.md",
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: assetEntry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), {
      ...patch,
      entries: [assetEntry],
    });
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transactions: [assetEntry.transaction] }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [
        { seq: 1, transactionId: "tx-asset-filename", status: "accepted" },
      ],
    });
  });

  test("forwards asset descriptions", async () => {
    const assetEntry = {
      ...patch.entries[0],
      transaction: {
        id: "tx-asset-description",
        payload: [
          {
            namespace: "assets",
            patches: [
              {
                op: "replace",
                path: ["asset-1", "description"],
                value: "Decorative description",
              },
            ],
          },
        ],
      } as never,
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: assetEntry, context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), {
      ...patch,
      entries: [assetEntry],
    });
    expect(patchLoadedBuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ transactions: [assetEntry.transaction] }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [
        { seq: 1, transactionId: "tx-asset-description", status: "accepted" },
      ],
    });
  });

  test("returns per-entry partial results while applying authorized entries", async () => {
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: patch.entries[1], context: { writer: 2 } }],
      rejected: [
        {
          entry: patch.entries[0],
          errors: "You don't have permission to edit this project.",
        },
      ],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const context = createContext();

    const result = await applyPatchRequest(context, patch);

    expect(createContentModeCapabilities).not.toHaveBeenCalled();
    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, props, instances",
    ]);
    expect(authorizePatchEntries).toHaveBeenCalledWith(
      expect.anything(),
      patch,
      expect.any(Function)
    );
    expect(patchLoadedBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        build: expect.objectContaining({ version: 3 }),
        transactions: [patch.entries[1].transaction],
      }),
      { writer: 2 }
    );
    expect(result).toEqual({
      status: "partial",
      version: 4,
      entries: [
        {
          seq: 1,
          transactionId: "tx-1",
          status: "rejected",
          errors: "You don't have permission to edit this project.",
        },
        { seq: 2, transactionId: "tx-2", status: "accepted" },
      ],
    });
  });

  test("loads content-mode capability columns only when authorization requests them", async () => {
    authorizePatchEntries.mockImplementation(
      async (_context, _patch, getInitialContentModeCapabilities) => {
        await getInitialContentModeCapabilities();
        return {
          authorized: [{ entry: patch.entries[0], context: { writer: 1 } }],
          rejected: [],
        };
      }
    );
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));
    const context = createContext();

    const result = await applyPatchRequest(context, patch);

    expect(createContentModeCapabilities).toHaveBeenCalledWith({
      breakpoints: JSON.stringify([]),
      pages: buildRow.pages,
      instances: JSON.stringify([]),
      props: JSON.stringify([]),
      styleSourceSelections: JSON.stringify([]),
      styleSources: JSON.stringify([]),
      styles: JSON.stringify([]),
    });
    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "pages, instances, props, styleSources, styleSourceSelections, styles, breakpoints",
      "projectId, version, lastTransactionId, props, instances",
    ]);
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-1", status: "accepted" }],
    });
  });

  test("loads existing folders only for Editor folder saves", async () => {
    const loadFolders = vi
      .spyOn(assetUploader, "loadAssetFoldersByProject")
      .mockResolvedValue([{ id: "existing-folder" }] as never);
    const folderPatch: NormalizedPatchRequest = {
      ...patch,
      entries: [
        {
          ...patch.entries[0],
          transaction: transaction("tx-folder", "assetFolders") as never,
        },
      ],
    };
    authorizePatchEntries.mockImplementation(
      async (_context, _patch, getInitialContentModeCapabilities) => {
        const capabilities = await getInitialContentModeCapabilities();
        expect(capabilities.assetFolders).toEqual(
          _patch === folderPatch
            ? new Map([["existing-folder", { id: "existing-folder" }]])
            : undefined
        );
        return { authorized: [], rejected: [] };
      }
    );

    try {
      await applyPatchRequest(createContext(), folderPatch);
      expect(loadFolders).toHaveBeenCalledTimes(1);
      expect(loadFolders).toHaveBeenCalledWith("project-1", expect.anything(), {
        skipPermissionsCheck: true,
      });
      await applyPatchRequest(createContext(), patch);
      expect(loadFolders).toHaveBeenCalledTimes(1);
    } finally {
      loadFolders.mockRestore();
    }
  });

  test("does not load patch columns or persist when every entry is rejected", async () => {
    authorizePatchEntries.mockResolvedValue({
      authorized: [],
      rejected: [
        {
          entry: patch.entries[0],
          errors: "You don't have permission to edit this project.",
        },
      ],
    });
    const context = createContext();

    const result = await applyPatchRequest(context, patch);

    expect(context.selectedColumns).toEqual(["projectId, version"]);
    expect(patchLoadedBuild).not.toHaveBeenCalled();
    expect(result).toEqual({
      status: "partial",
      version: 3,
      entries: [
        {
          seq: 1,
          transactionId: "tx-1",
          status: "rejected",
          errors: "You don't have permission to edit this project.",
        },
      ],
    });
  });

  test("does not load resources for an asset-only patch", async () => {
    const assetsPatch: NormalizedPatchRequest = {
      ...patch,
      entries: [
        {
          seq: 1,
          transaction: transaction("tx-assets", "assets") as never,
          writer: { type: "token", authToken: "token-1" },
        },
      ],
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [{ entry: assetsPatch.entries[0], context: { writer: 1 } }],
      rejected: [],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));
    const context = createContext();

    const result = await applyPatchRequest(context, assetsPatch);

    expect(context.selectedColumns).toEqual([
      "projectId, version",
      "projectId, version, lastTransactionId, props, instances",
    ]);
    expect(patchLoadedBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        build: expect.objectContaining({
          projectId: "project-1",
          version: 3,
          lastTransactionId: null,
        }),
        transactions: [assetsPatch.entries[0].transaction],
      }),
      { writer: 1 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 4,
      entries: [{ seq: 1, transactionId: "tx-assets", status: "accepted" }],
    });
  });

  test("falls back to per-entry apply when a mixed authorized batch fails", async () => {
    const context = { writer: 1 };
    authorizePatchEntries.mockResolvedValue({
      authorized: [
        { entry: patch.entries[0], context },
        { entry: patch.entries[1], context },
      ],
      rejected: [],
    });
    patchLoadedBuild
      .mockResolvedValueOnce({ status: "error", errors: "batch failed" })
      .mockImplementationOnce(async ({ build }) => ({
        status: "ok",
        version: 4,
        build: { ...build, version: 4 },
      }))
      .mockResolvedValueOnce({ status: "error", errors: "entry failed" });

    const result = await applyPatchRequest(createContext(), patch);

    expect(result).toEqual({
      status: "partial",
      version: 4,
      entries: [
        { seq: 1, transactionId: "tx-1", status: "accepted" },
        {
          seq: 2,
          transactionId: "tx-2",
          status: "failed",
          errors: "entry failed",
        },
      ],
    });
  });

  test("does not apply a later entry against state left by a failed save", async () => {
    authorizePatchEntries.mockResolvedValue({
      authorized: [
        { entry: patch.entries[0], context: { writer: 1 } },
        { entry: patch.entries[1], context: { writer: 2 } },
      ],
      rejected: [],
    });
    patchLoadedBuild.mockResolvedValue({
      status: "error",
      errors: "first save failed",
    });

    const result = await applyPatchRequest(createContext(), patch);

    expect(patchLoadedBuild).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      status: "partial",
      version: 3,
      entries: [
        {
          seq: 1,
          transactionId: "tx-1",
          status: "failed",
          errors: "first save failed",
        },
        {
          seq: 2,
          transactionId: "tx-2",
          status: "failed",
          errors: "first save failed",
        },
      ],
    });
  });

  test("applies mixed writer entries with their own context without batching", async () => {
    authorizePatchEntries.mockResolvedValue({
      authorized: [
        { entry: patch.entries[0], context: { writer: 1 } },
        { entry: patch.entries[1], context: { writer: 2 } },
      ],
      rejected: [],
    });
    patchLoadedBuild
      .mockImplementationOnce(async ({ build }) => ({
        status: "ok",
        version: 4,
        build: { ...build, version: 4 },
      }))
      .mockImplementationOnce(async ({ build }) => ({
        status: "ok",
        version: 5,
        build: { ...build, version: 5 },
      }));

    const result = await applyPatchRequest(createContext(), patch);

    expect(patchLoadedBuild).toHaveBeenCalledTimes(2);
    expect(patchLoadedBuild).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        build: expect.objectContaining({ version: 3 }),
        clientVersion: 3,
        transactions: [patch.entries[0].transaction],
      }),
      { writer: 1 }
    );
    expect(patchLoadedBuild).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        build: expect.objectContaining({ version: 4 }),
        clientVersion: 4,
        transactions: [patch.entries[1].transaction],
      }),
      { writer: 2 }
    );
    expect(result).toEqual({
      status: "ok",
      version: 5,
      entries: [
        { seq: 1, transactionId: "tx-1", status: "accepted" },
        { seq: 2, transactionId: "tx-2", status: "accepted" },
      ],
    });
  });

  test("preserves entry order when transaction ids are duplicated", async () => {
    const duplicatePatch: NormalizedPatchRequest = {
      ...patch,
      entries: [
        {
          seq: 1,
          transaction: transaction("tx-duplicate") as never,
          writer: { type: "token", authToken: "token-1" },
        },
        {
          seq: 2,
          transaction: transaction("tx-duplicate") as never,
          writer: { type: "token", authToken: "token-2" },
        },
      ],
    };
    authorizePatchEntries.mockResolvedValue({
      authorized: [
        { entry: duplicatePatch.entries[1], context: { writer: 2 } },
      ],
      rejected: [
        {
          entry: duplicatePatch.entries[0],
          errors: "You don't have permission to edit this project.",
        },
      ],
    });
    patchLoadedBuild.mockImplementation(async ({ build }) => ({
      status: "ok",
      version: 4,
      build: { ...build, version: 4 },
    }));

    const result = await applyPatchRequest(createContext(), duplicatePatch);

    expect(result).toEqual({
      status: "partial",
      version: 4,
      entries: [
        {
          seq: 1,
          transactionId: "tx-duplicate",
          status: "rejected",
          errors: "You don't have permission to edit this project.",
        },
        { seq: 2, transactionId: "tx-duplicate", status: "accepted" },
      ],
    });
  });

  test("does not convert thrown per-entry persistence errors into terminal entry failures", async () => {
    const context = { writer: 1 };
    authorizePatchEntries.mockResolvedValue({
      authorized: [
        { entry: patch.entries[0], context },
        { entry: patch.entries[1], context },
      ],
      rejected: [],
    });
    patchLoadedBuild
      .mockResolvedValueOnce({ status: "error", errors: "batch failed" })
      .mockImplementationOnce(async ({ build }) => ({
        status: "ok",
        version: 4,
        build: { ...build, version: 4 },
      }))
      .mockRejectedValueOnce(new Error("PostgREST unavailable"));

    await expect(applyPatchRequest(createContext(), patch)).rejects.toThrow(
      "PostgREST unavailable"
    );
  });
});

describe("loadAuthorizedPatchState", () => {
  beforeEach(() => {
    createContentModeCapabilities.mockClear();
  });

  test("does not load content-mode capabilities for initial patch state", async () => {
    await expect(
      loadAuthorizedPatchState({
        authToken: "token",
        buildId: "build-1",
        context: createContext(),
      })
    ).resolves.toEqual({
      projectId: "project-1",
      version: 3,
    });

    expect(createContentModeCapabilities).not.toHaveBeenCalled();
  });
});

test("replayed relay batches cannot replace the original copy guard version", async () => {
  patchLoadedBuild.mockReset();
  patchLoadedBuild.mockResolvedValue({
    status: "ok",
    version: 4,
    build: buildRow,
  });
  const context = createContext();
  const entries = [
    {
      ...patch.entries[0],
      transaction: {
        ...transaction("copy-transaction"),
        pageCopyGuard: {
          buildId: "build-1",
          baseVersion: 2,
          assetCatalogRevision: "0".repeat(64),
        },
      } as never,
    },
  ];
  authorizePatchEntries.mockResolvedValue({
    authorized: [{ entry: entries[0], context }],
    rejected: [],
  });
  await expect(
    applyPatchRequest(context, { ...patch, clientVersion: 3, entries })
  ).resolves.toMatchObject({
    status: "partial",
    entries: [
      {
        transactionId: "copy-transaction",
        status: "failed",
        errors: "VERSION_CONFLICT",
      },
    ],
  });
  expect(patchLoadedBuild).not.toHaveBeenCalled();
});

test("a guarded copy replay acknowledges the persisted version so the next edit can save", async () => {
  patchLoadedBuild.mockReset();
  const context = createContext({
    ...buildRow,
    version: 4,
    lastTransactionId: "copy-transaction",
  });
  const copyEntry = {
    ...patch.entries[0],
    transaction: {
      ...transaction("copy-transaction"),
      pageCopyGuard: {
        buildId: "build-1",
        baseVersion: 3,
        assetCatalogRevision: "0".repeat(64),
      },
    } as never,
  };
  authorizePatchEntries
    .mockResolvedValueOnce({
      authorized: [{ entry: copyEntry, context }],
      rejected: [],
    })
    .mockResolvedValueOnce({
      authorized: [{ entry: patch.entries[1], context }],
      rejected: [],
    });
  patchLoadedBuild.mockImplementation(async ({ build, clientVersion }) =>
    clientVersion === build.version
      ? {
          status: "ok",
          version: build.version + 1,
          build: { ...build, version: build.version + 1 },
        }
      : { status: "version_mismatched", errors: "Version has changed" }
  );

  const replay = await applyPatchRequest(context, {
    ...patch,
    clientVersion: 3,
    entries: [copyEntry],
  });
  expect(patchLoadedBuild).not.toHaveBeenCalled();
  if (replay.status !== "ok" || replay.version === undefined) {
    throw new Error("Expected an acknowledged copy replay");
  }
  const next = await applyPatchRequest(context, {
    ...patch,
    clientVersion: replay.version,
    entries: [patch.entries[1]],
  });
  expect(replay.version).toBe(4);
  expect(next).toMatchObject({
    status: "ok",
    version: 5,
    entries: [{ transactionId: "tx-2", status: "accepted" }],
  });
});

test("guarded page copy replay uses fresh selectBuildColumns version when Build advances concurrently", async () => {
  patchLoadedBuild.mockReset();
  const context = createContext({
    ...buildRow,
    version: 3,
    lastTransactionId: null,
  });
  const copyEntry = {
    ...patch.entries[0],
    transaction: {
      ...transaction("copy-transaction"),
      pageCopyGuard: {
        buildId: "build-1",
        baseVersion: 3,
        assetCatalogRevision: "0".repeat(64),
      },
    } as never,
  };
  authorizePatchEntries.mockResolvedValueOnce({
    authorized: [{ entry: copyEntry, context }],
    rejected: [],
  });
  // First Build select (loadBuildState) returns version 3; second select
  // (selectBuildColumns inside loadBuildForPatch) returns version 4 after a
  // concurrent commit already applied "copy-transaction".
  let buildSelectCount = 0;
  const originalFrom = context.postgrest.client.from;
  (context.postgrest.client as unknown as { from: unknown }).from = (
    table: string
  ) => {
    if (table === "Build") {
      buildSelectCount += 1;
      const version = buildSelectCount === 1 ? 3 : 4;
      const lastTransactionId =
        buildSelectCount === 1 ? null : "copy-transaction";
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { projectId: "project-1", version },
              error: null,
            }),
            then: (resolve: (value: unknown) => void) =>
              resolve({
                data: [
                  {
                    ...buildRow,
                    version,
                    lastTransactionId,
                  },
                ],
                error: null,
              }),
          }),
        }),
      };
    }
    return originalFrom(table as never);
  };

  const replay = await applyPatchRequest(context, {
    ...patch,
    clientVersion: 3,
    entries: [copyEntry],
  });
  expect(patchLoadedBuild).not.toHaveBeenCalled();
  expect(replay).toMatchObject({
    status: "ok",
    version: 4,
    entries: [{ transactionId: "copy-transaction", status: "accepted" }],
  });
});
