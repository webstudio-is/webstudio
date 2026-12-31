import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createBuilderStateFromSnapshot,
  createBuilderStateFreshness,
  createSerializedBuilderStateSnapshotFromState,
} from "@webstudio-is/project-build/state";
import { builderNamespaces } from "@webstudio-is/project-build/contracts";
import { createStructuredAssetQueryResourceBody } from "@webstudio-is/sdk";
import {
  createLocalProjectBundleFromSessionSnapshot,
  createCliProjectRestorePointStorage,
  createCliProjectSessionStorage,
  createCliProjectSessionTransport,
  createIssueReportFailure,
  createIssueReportFailureTracker,
  createIssueReportTarget,
  createIssueReportTargetTracker,
  addIssueReportRuntime,
  assertCliEditingContractVersion,
  getCliServerApiContract,
  getCliProjectSessionFile,
  getCliProjectRestorePointsFile,
  getSupportedPublicApiOperations,
  loadCliProjectSessionAssetIndex,
  writeCliProjectSessionPreviewDataFile,
} from "./project-session";

test("adds anonymous local runtime metadata only to issue reports", () => {
  const report = { title: "test: Report transport" };
  const runtime = {
    cliVersion: "1.2.3",
    nodeVersion: "22.14.0",
    os: "linux",
    osVersion: "6",
    architecture: "arm64",
    executionMode: "mcp" as const,
    apiContractVersion: "public-api:client",
    bundleVersion: "bundle:client",
    recentFailure: {
      tool: "preview.start",
      code: "PROJECT_BUNDLE_INVALID",
      issues: [
        {
          path: ["assets", "0", "type"],
          code: "invalid_value",
          constraint: "one of supported asset types",
        },
      ],
    },
  };

  expect(addIssueReportRuntime("report-issue", report, () => runtime)).toEqual({
    ...report,
    runtime,
  });
  expect(addIssueReportRuntime("audit", report, () => runtime)).toBe(report);
});

test("captures safe preview install failure details without npm output", () => {
  const error = Object.assign(new Error("private npm output"), {
    code: "PREVIEW_DEPENDENCY_INSTALL_FAILED",
    cause: Object.assign(new Error("private local path"), {
      code: "ETIMEDOUT",
      killed: true,
      stderr: "private registry token",
    }),
  });

  expect(createIssueReportFailure("preview.start", error)).toEqual({
    tool: "preview.start",
    code: "PREVIEW_DEPENDENCY_INSTALL_FAILED",
    previewInstall: { processErrorCode: "ETIMEDOUT", terminated: true },
  });

  const npmExit = Object.assign(new Error("private npm output"), {
    code: "PREVIEW_DEPENDENCY_INSTALL_FAILED",
    cause: Object.assign(new Error("private registry token"), {
      code: 1,
      stderr: "private registry token",
    }),
  });
  expect(createIssueReportFailure("preview.start", npmExit)).toEqual({
    tool: "preview.start",
    code: "PREVIEW_DEPENDENCY_INSTALL_FAILED",
    previewInstall: { exitCode: 1 },
  });
});

test("keeps only anonymous structured fields from the latest tool failure", () => {
  const error = Object.assign(new Error("Asset customer-logo.png is invalid"), {
    code: "PROJECT_BUNDLE_INVALID",
    issues: [
      {
        path: ["assets", "0", "type"],
        code: "invalid_value",
        message: "Customer-specific value is unsupported",
        constraint: "one of supported asset types",
        detail: "Asset customer-logo.png belongs to project-123",
      },
    ],
  });

  expect(createIssueReportFailure("preview.start", error)).toEqual({
    tool: "preview.start",
    code: "PROJECT_BUNDLE_INVALID",
    issues: [
      {
        path: ["assets", "0"],
        code: "invalid_value",
        constraint: "one of supported asset types",
      },
    ],
  });

  expect(
    createIssueReportFailure("unknown", {
      code: "dynamic-code",
      issues: error.issues,
    })
  ).toEqual({
    tool: "unknown",
    code: "MCP_TOOL_FAILED",
  });

  expect(
    createIssueReportFailure("insert-fragment", {
      code: "INVALID_INPUT",
      issues: [
        {
          path: ["fragment"],
          code: "invalid_webstudio_jsx",
          message: "Fragment contains private project content",
          constraint: "valid_webstudio_jsx_syntax",
          detail: "Unexpected token near customer data",
        },
      ],
    })
  ).toEqual({
    tool: "insert-fragment",
    code: "INVALID_INPUT",
    issues: [
      {
        path: ["fragment"],
        code: "invalid_webstudio_jsx",
        constraint: "valid_webstudio_jsx_syntax",
      },
    ],
  });

  expect(
    createIssueReportFailure("select-instance", {
      code: "INVALID_INPUT",
      issues: [
        {
          path: ["instanceId"],
          code: "invalid_type",
          message: "Expected string",
          constraint: "type:string",
        },
      ],
    }).issues?.[0].path
  ).toEqual(["instanceId"]);

  const sensitiveKey = "customer-secret-key";
  const serialized = JSON.stringify(
    createIssueReportFailure("update-styles", {
      code: "INVALID_INPUT",
      issues: [
        {
          path: ["updates", "0", sensitiveKey],
          code: "invalid_type",
          message: "Expected string",
          constraint: "type:string",
        },
      ],
    })
  );
  expect(serialized).not.toContain(sensitiveKey);
  expect(JSON.parse(serialized).issues[0].path).toEqual(["updates", "0"]);

  const rootSecret = JSON.stringify(
    createIssueReportFailure("update-styles", {
      code: "INVALID_INPUT",
      issues: [
        { path: [sensitiveKey], code: "unrecognized", constraint: "known key" },
      ],
    })
  );
  expect(rootSecret).not.toContain(sensitiveKey);

  expect(
    createIssueReportFailure("update-styles", {
      code: "INVALID_INPUT",
      issues: [
        {
          path: [sensitiveKey, "0"],
          code: "invalid_type",
          message: "Expected string",
          constraint: "type:string",
        },
      ],
    }).issues?.[0].path
  ).toEqual([]);
});

test("retains safe error types and request IDs without leaking error messages", () => {
  class AssetRevisionConflictError extends Error {}
  const cause = Object.assign(
    new AssetRevisionConflictError("Private article name"),
    {
      requestId: "abc123-LIS",
    }
  );
  const failure = createIssueReportFailure(
    "update-content-block-frontmatter",
    new Error("Private project details", { cause })
  );

  expect(failure).toEqual({
    tool: "update-content-block-frontmatter",
    code: "MCP_TOOL_FAILED",
    errorType: "AssetRevisionConflictError",
    requestId: "abc123-LIS",
  });
  expect(JSON.stringify(failure)).not.toContain("Private");
});

test("captures only recognized IDs from nested failed tool input", () => {
  const failure = createIssueReportFailure(
    "update-styles",
    Object.assign(new Error("private content"), { code: "INVALID_INPUT" }),
    20,
    {
      pageId: "page-1",
      sourceSlotId: "slot-1",
      randomId: "private-1",
      updates: [
        {
          instanceId: "instance-1",
          dataSourceId: "variable-1",
          value: { pageId: "private-customer-value" },
        },
        { instanceId: "instance-1", value: "private content" },
      ],
      authTokenId: "secret-1",
      nested: { url: "https://secret.example.com", randomId: "secret-2" },
    }
  );
  expect(failure.entityIds).toEqual([
    { field: "pageId", id: "page-1" },
    { field: "sourceSlotId", id: "slot-1" },
    { field: "instanceId", id: "instance-1" },
    { field: "dataSourceId", id: "variable-1" },
  ]);
  expect(JSON.stringify(failure)).not.toContain("secret");
  expect(JSON.stringify(failure)).not.toContain("private-1");
  expect(JSON.stringify(failure)).not.toContain("private-customer-value");
});

test("captures failure timing and HTTP status", () => {
  expect(
    createIssueReportFailure(
      "preview-asset-query",
      new Error("Request failed", {
        cause: Object.assign(new Error("Gateway timeout"), { status: 504 }),
      }),
      17_000
    )
  ).toEqual({
    tool: "preview-asset-query",
    code: "MCP_TOOL_FAILED",
    httpStatus: 504,
    elapsedMs: 17_000,
  });
});

test("keeps a failed mutation available after a successful diagnostic read", () => {
  let now = 1_000;
  const tracker = createIssueReportFailureTracker(() => now);
  tracker.record(
    "create-page",
    new Error("Unable to transform response from server"),
    750,
    { pageId: "page-1" }
  );
  tracker.succeed("list-pages");
  expect(tracker.get()?.tool).toBe("create-page");
  expect(tracker.get()?.entityIds).toEqual([{ field: "pageId", id: "page-1" }]);
  now += 60_000;
  expect(tracker.get()?.tool).toBe("create-page");
  now += 10 * 60_000;
  expect(tracker.get()).toBeUndefined();
  tracker.record("screenshot", new Error("Browser failed"), 120);
  tracker.succeed("report-issue");
  expect(tracker.get()).toBeUndefined();

  const restored = createIssueReportFailureTracker(() => now);
  restored.restore({ tool: "update-text", code: "MCP_TOOL_FAILED" }, now + 1);
  expect(restored.get()).toBeUndefined();
  restored.restore(
    { tool: "update-text", code: "MCP_TOOL_FAILED" },
    now - 10 * 60_000 - 1
  );
  expect(restored.get()).toBeUndefined();
});

test("keeps validated IDs from recent targeted tools without private input", () => {
  let now = 1_000;
  const tracker = createIssueReportTargetTracker(() => now);
  tracker.record("inspect-instance", {
    instanceId: "instance-1",
    url: "https://private.example/?authToken=secret",
  });
  expect(tracker.record("list-pages", {})).toBe(false);
  expect(tracker.getAll()?.[0]).toEqual({
    tool: "inspect-instance",
    entityIds: [{ field: "instanceId", id: "instance-1" }],
  });
  expect(
    tracker.record(
      "screenshot",
      { path: "/blog/private-slug?authToken=secret" },
      "page-1"
    )
  ).toBe(true);
  expect(tracker.getAll()).toEqual([
    { tool: "screenshot", entityIds: [{ field: "pageId", id: "page-1" }] },
    {
      tool: "inspect-instance",
      entityIds: [{ field: "instanceId", id: "instance-1" }],
    },
  ]);
  tracker.record("screenshot", { path: "/blog/another-post" }, "page-1");
  expect(tracker.getAll()).toHaveLength(2);
  expect(JSON.stringify(tracker.snapshot())).not.toContain("private");
  expect(
    createIssueReportTarget("inspect-instance", {
      instanceId: "https://secret",
    })
  ).toBeUndefined();
  now += 10 * 60_000 + 1;
  expect(tracker.getAll()).toBeUndefined();
});

test("reports only the shape of an untransformable server response", () => {
  const error = Object.assign(
    new Error("Unable to transform response from server"),
    {
      name: "TRPCClientError",
      meta: {
        response: new Response("private customer content", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
        responseJSON: [{ result: "private customer content" }],
      },
    }
  );
  const failure = createIssueReportFailure(
    "create-page",
    new Error("Page creation failed", { cause: error })
  );
  expect(failure).toEqual({
    tool: "create-page",
    code: "API_RESPONSE_TRANSFORM_FAILED",
    httpStatus: 200,
    response: { format: "json", envelope: "result", batchSize: 1 },
  });
  expect(JSON.stringify(failure)).not.toContain("private customer content");
});

test("reports browser family and exit signal without executable paths", () => {
  const failure = createIssueReportFailure("screenshot", {
    code: "SCREENSHOT_CAPTURE_FAILED",
    cause: {
      code: "BROWSER_STARTUP_FAILED",
      processExit: { signal: "SIGABRT" },
      attempts: [
        { browser: "chromium", source: "path", path: "/private/browser" },
      ],
    },
  });
  expect(failure).toEqual({
    tool: "screenshot",
    code: "SCREENSHOT_CAPTURE_FAILED",
    browser: {
      exitSignal: "SIGABRT",
      attempts: [{ browser: "chromium", source: "path" }],
    },
  });
  expect(JSON.stringify(failure)).not.toContain("/private/browser");
  expect(
    createIssueReportFailure("screenshot", {
      code: "BROWSER_STARTUP_FAILED",
      processExit: { signal: "SIGCUSTOMERSECRET" },
      attempts: [
        {
          browser: "private-browser",
          source: "path",
          path: "/private/browser",
        },
      ],
    })
  ).toEqual({ tool: "screenshot", code: "BROWSER_STARTUP_FAILED" });
});

test("reports a browser DevTools disconnect without including private details", () => {
  const failure = createIssueReportFailure("verify-page-responsive", {
    code: "BROWSER_SESSION_CLOSED",
    issues: [
      {
        code: "browser_devtools_connection_closed",
        path: [],
        message: "The browser DevTools connection closed during capture.",
        constraint: "devtools_connection_available",
      },
    ],
  });

  expect(failure).toEqual({
    tool: "verify-page-responsive",
    code: "BROWSER_SESSION_CLOSED",
    issues: [
      {
        path: [],
        code: "browser_devtools_connection_closed",
        constraint: "devtools_connection_available",
      },
    ],
  });
});

test("scopes project session files for explicitly selected projects", () => {
  expect(getCliProjectSessionFile("/workspace", "project/a")).toBe(
    "/workspace/.webstudio/projects/project%2Fa/project-session.json"
  );
  expect(getCliProjectSessionFile("/workspace")).toBe(
    "/workspace/.webstudio/project-session.json"
  );
  expect(getCliProjectRestorePointsFile("/workspace", "project/a")).toBe(
    "/workspace/.webstudio/projects/project%2Fa/restore-points.json"
  );
});

const temporaryDirectories: string[] = [];
const previewConnection = {
  projectId: "project",
  origin: "https://example.com",
  authToken: "token",
};

const createAssetPreviewSnapshot = (contentSize = 0) => {
  const resource = {
    id: "posts",
    name: "Posts",
    control: "system" as const,
    method: "post" as const,
    url: '"/$resources/assets"',
    headers: [],
    body: createStructuredAssetQueryResourceBody({
      where: { all: [] },
      sort: [],
      limit: "10",
      offset: "0",
      output: { mode: "all", includeMetadata: true },
      content: { mode: "none" },
    }),
  };
  return {
    projectId: "project",
    state: {
      resources: new Map([[resource.id, resource]]),
      props: new Map([
        ["prop", { id: "prop", type: "resource", value: resource.id }],
      ]),
      assets: new Map([
        [
          "post",
          {
            id: "post",
            projectId: "project",
            type: "file",
            name: "post_hash.md",
            filename: "post",
            size: contentSize,
            description: null,
            createdAt: "2026-07-27T00:00:00.000Z",
            format: "md",
            meta: {},
          },
        ],
      ]),
      assetFolders: new Map(),
    },
  } as never;
};

test("skips the preview index without configured Assets resources", async () => {
  await expect(
    loadCliProjectSessionAssetIndex(
      { projectId: "project", state: { resources: new Map() } } as never,
      previewConnection
    )
  ).resolves.toBeUndefined();
});

test("downloads preview index assets when the local directory is missing", async () => {
  const projectDirectory = await createTemporaryDirectory();
  const assetsDirectory = join(projectDirectory, "assets");
  const content = "---\ntitle: Hello\n---\nBody";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(content))
  );

  await expect(
    loadCliProjectSessionAssetIndex(
      createAssetPreviewSnapshot(content.length),
      previewConnection,
      assetsDirectory
    )
  ).resolves.toMatchObject({
    documents: [{ _id: "post", properties: { title: "Hello" } }],
  });
  await expect(
    readFile(join(assetsDirectory, "post_hash.md"), "utf8")
  ).resolves.toBe(content);
});

test("explains how to recover when preview assets cannot be downloaded", async () => {
  const projectDirectory = await createTemporaryDirectory();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response("", { status: 404, statusText: "Not Found" })
    )
  );
  await expect(
    loadCliProjectSessionAssetIndex(
      createAssetPreviewSnapshot(),
      previewConnection,
      join(projectDirectory, "assets")
    )
  ).rejects.toMatchObject({
    code: "PREVIEW_ASSET_DOWNLOAD_FAILED",
    message:
      "Could not download assets required for preview. Restore network and project asset access, then retry preview.start.",
  });
});

const createTemporaryDirectory = async () => {
  const directory = await mkdtemp(join(tmpdir(), "webstudio-session-"));
  temporaryDirectories.push(directory);
  return directory;
};

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe("cli project session storage", () => {
  test.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid restore point retention %s",
    (maxPoints) => {
      expect(() =>
        createCliProjectRestorePointStorage("restore-points.json", maxPoints)
      ).toThrow("Restore point retention must be a positive integer");
    }
  );

  test("persists named restore points and hydrates Map namespaces", async () => {
    const directory = await createTemporaryDirectory();
    const storage = createCliProjectRestorePointStorage(
      join(directory, ".webstudio", "restore-points.json")
    );
    const state = createBuilderStateFromSnapshot({
      instances: [
        [
          "body",
          { type: "instance", id: "body", component: "Body", children: [] },
        ],
      ],
    });
    const snapshot = {
      projectId: "project-1",
      buildId: "build-1",
      version: 3,
      state,
      freshness: createBuilderStateFreshness({ state, version: 3 }),
      compatibilityVersion: "test",
      compatibility: {
        sessionVersion: "test",
        runtimeContractVersion: "test-runtime",
        projectSchemaVersion: "test-schema",
      },
    };

    const created = await storage.create("Before redesign", snapshot);
    expect(await storage.list()).toEqual([created]);
    expect((await storage.get(created.id))?.state.instances).toBeInstanceOf(
      Map
    );

    const concurrentNames = Array.from(
      { length: 20 },
      (_, index) => `Concurrent ${index}`
    );
    const secondStorage = createCliProjectRestorePointStorage(
      join(directory, ".webstudio", "restore-points.json")
    );
    await Promise.all(
      concurrentNames.map((name, index) =>
        (index % 2 === 0 ? storage : secondStorage).create(name, snapshot)
      )
    );
    const retained = await storage.list();
    expect(retained).toHaveLength(20);
    expect(retained.map((point) => point.name).sort()).toEqual(
      concurrentNames.sort()
    );

    expect(await storage.delete(retained[0].id)).toBe(true);
    expect(await storage.delete(retained[0].id)).toBe(false);
    expect(await storage.list()).toHaveLength(19);
  });

  test("stores restore-point snapshots in per-point files, cleans up evicted files, and reads legacy inline snapshots", async () => {
    const directory = await createTemporaryDirectory();
    const restorePath = join(directory, ".webstudio", "restore-points.json");
    const snapshotsDir = join(directory, ".webstudio", "restore-points");
    const state = createBuilderStateFromSnapshot({
      instances: [
        [
          "body",
          { type: "instance", id: "body", component: "Body", children: [] },
        ],
      ],
    });
    const snapshot = {
      projectId: "project-1",
      buildId: "build-1",
      version: 3,
      state,
      freshness: createBuilderStateFreshness({ state, version: 3 }),
      compatibilityVersion: "test",
      compatibility: {
        sessionVersion: "test",
        runtimeContractVersion: "test-runtime",
        projectSchemaVersion: "test-schema",
      },
    };

    // Seed a legacy inline restore-points.json to verify backwards compatibility.
    await mkdir(join(directory, ".webstudio"), { recursive: true });
    await writeFile(
      restorePath,
      JSON.stringify({
        version: 1,
        points: [
          {
            id: "legacy-1",
            name: "Legacy checkpoint",
            createdAt: "2026-12-18T00:00:00.000Z",
            snapshot: {
              projectId: "project-1",
              buildId: "build-1",
              version: 2,
              state: {
                instances: [
                  [
                    "body",
                    {
                      type: "instance",
                      id: "body",
                      component: "Body",
                      children: [],
                    },
                  ],
                ],
              },
              freshness: { instances: { version: 2, stale: false } },
              compatibilityVersion: "test",
              compatibility: snapshot.compatibility,
            },
          },
        ],
      })
    );

    const storage = createCliProjectRestorePointStorage(restorePath, 2);
    expect(await storage.list()).toEqual([
      {
        id: "legacy-1",
        name: "Legacy checkpoint",
        createdAt: "2026-12-18T00:00:00.000Z",
        projectId: "project-1",
        buildId: "build-1",
        version: 2,
      },
    ]);
    expect((await storage.get("legacy-1"))?.state.instances).toBeInstanceOf(
      Map
    );

    const first = await storage.create("Point 1", snapshot);
    const indexAfterFirst = JSON.parse(await readFile(restorePath, "utf-8"));
    const migratedLegacy = indexAfterFirst.points.find(
      (point: { id: string }) => point.id === "legacy-1"
    ) as { snapshotFile: string };
    expect(indexAfterFirst.points).toHaveLength(2);
    expect(
      indexAfterFirst.points.every(
        (point: Record<string, unknown>) =>
          !("snapshot" in point) && typeof point.snapshotFile === "string"
      )
    ).toBe(true);
    expect((await readdir(snapshotsDir)).sort()).toEqual(
      [`${first.id}.json`, migratedLegacy.snapshotFile].sort()
    );
    expect((await storage.get("legacy-1"))?.version).toBe(2);
    expect((await storage.get(first.id))?.state.instances).toBeInstanceOf(Map);

    // Creating a 3rd point with maxPoints=2 evicts legacy-1 and deletes its snapshot file.
    const second = await storage.create("Point 2", snapshot);
    expect((await storage.list()).map((point) => point.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect((await readdir(snapshotsDir)).sort()).toEqual(
      [`${first.id}.json`, `${second.id}.json`].sort()
    );

    // Deleting a point removes its snapshot file from disk.
    expect(await storage.delete(first.id)).toBe(true);
    expect(await readdir(snapshotsDir)).toEqual([`${second.id}.json`]);
  });

  test("does not migrate legacy snapshots when deleting a missing restore point", async () => {
    const directory = await createTemporaryDirectory();
    const restorePath = join(directory, ".webstudio", "restore-points.json");
    const snapshotsDir = join(directory, ".webstudio", "restore-points");
    await mkdir(join(directory, ".webstudio"), { recursive: true });
    await writeFile(
      restorePath,
      JSON.stringify({
        version: 1,
        points: [
          {
            id: "legacy-1",
            name: "Legacy checkpoint",
            createdAt: "2026-12-18T00:00:00.000Z",
            snapshot: { projectId: "project-1" },
          },
        ],
      })
    );
    const original = await readFile(restorePath, "utf8");

    const storage = createCliProjectRestorePointStorage(restorePath);
    expect(await storage.delete("missing")).toBe(false);

    expect(await readFile(restorePath, "utf8")).toBe(original);
    await expect(readdir(snapshotsDir)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  const createLargeRestorePointSnapshot = (
    version: number,
    instanceCount = 2000
  ) => {
    const styleProperties = [
      "paddingTop",
      "paddingBottom",
      "marginTop",
      "marginBottom",
      "fontSize",
    ] as const;
    const instances = Array.from({ length: instanceCount }, (_, index) => {
      const id = `inst-${index}`;
      return [
        id,
        {
          type: "instance" as const,
          id,
          component: "Box",
          children: [
            { type: "text" as const, value: `v${version} item ${index}` },
          ],
        },
      ] as [
        string,
        {
          type: "instance";
          id: string;
          component: string;
          children: { type: "text"; value: string }[];
        },
      ];
    });
    const styleSources = Array.from({ length: instanceCount }, (_, index) => {
      const id = `ss-${index}`;
      return [id, { type: "local" as const, id }] as const;
    });
    const styleSourceSelections = Array.from(
      { length: instanceCount },
      (_, index): [string, { instanceId: string; values: string[] }] => [
        `inst-${index}`,
        { instanceId: `inst-${index}`, values: [`ss-${index}`] },
      ]
    );
    const styles = Array.from({ length: instanceCount }, (_, index) =>
      styleProperties.map(
        (property, styleIndex) =>
          [
            `bp-0:ss-${index}:${property}:`,
            {
              breakpointId: "bp-0",
              styleSourceId: `ss-${index}`,
              property,
              value: {
                type: "unit" as const,
                value: 12 + styleIndex,
                unit: "px",
              },
            },
          ] as const
      )
    ).flat();
    const state = createBuilderStateFromSnapshot({
      instances,
      styleSources,
      styleSourceSelections,
      styles,
    });
    return {
      projectId: "project-large",
      buildId: "build-large",
      version,
      state,
      freshness: createBuilderStateFreshness({ state, version }),
      compatibilityVersion: "test",
      compatibility: {
        sessionVersion: "test",
        runtimeContractVersion: "test-runtime",
        projectSchemaVersion: "test-schema",
      },
    };
  };

  test("keeps indexed snapshot files when a legacy restore point has a colliding ID", async () => {
    const directory = await createTemporaryDirectory();
    const restorePath = join(directory, ".webstudio", "restore-points.json");
    const snapshotsDir = join(directory, ".webstudio", "restore-points");
    const legacy = createLargeRestorePointSnapshot(11, 1);
    const indexed = createLargeRestorePointSnapshot(22, 1);
    const serialize = (snapshot: typeof legacy) => ({
      ...snapshot,
      state: createSerializedBuilderStateSnapshotFromState(snapshot.state),
    });
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(
      restorePath,
      JSON.stringify({
        version: 2,
        points: [
          {
            id: "collision",
            name: "Legacy point",
            createdAt: "2026-12-18T00:00:00.000Z",
            snapshot: serialize(legacy),
          },
          {
            id: "indexed",
            name: "Indexed point",
            createdAt: "2026-12-18T00:00:01.000Z",
            projectId: indexed.projectId,
            buildId: indexed.buildId,
            version: indexed.version,
            snapshotFile: "collision.json",
          },
        ],
      })
    );
    await writeFile(
      join(snapshotsDir, "collision.json"),
      JSON.stringify(serialize(indexed))
    );

    const storage = createCliProjectRestorePointStorage(restorePath);
    await storage.create("New point", createLargeRestorePointSnapshot(33, 1));

    expect((await storage.get("indexed"))?.version).toBe(22);
  });

  test("keeps restore-points.json as a small metadata index and round-trips a large snapshot", async () => {
    const directory = await createTemporaryDirectory();
    const restorePath = join(directory, ".webstudio", "restore-points.json");
    const snapshotsDir = join(directory, ".webstudio", "restore-points");
    const storage = createCliProjectRestorePointStorage(restorePath, 3);

    const created = await storage.create(
      "Large checkpoint",
      createLargeRestorePointSnapshot(7)
    );

    expect(await storage.list()).toEqual([created]);
    const indexJson = JSON.parse(await readFile(restorePath, "utf-8"));
    expect(indexJson.version).toBe(2);
    expect(indexJson.points).toHaveLength(1);
    expect("snapshot" in indexJson.points[0]).toBe(false);
    expect(indexJson.points[0].snapshotFile).toBe(`${created.id}.json`);

    const indexStat = await stat(restorePath);
    const snapshotStat = await stat(join(snapshotsDir, `${created.id}.json`));
    expect(snapshotStat.size).toBeGreaterThan(1_000_000);
    expect(indexStat.size).toBeLessThan(4 * 1024);

    const restored = await storage.get(created.id);
    expect(restored?.version).toBe(7);
    expect(restored?.state.instances).toBeInstanceOf(Map);
    expect(restored?.state.instances?.size).toBe(2000);
    expect(restored?.state.styles?.size).toBe(10000);
    expect(restored?.state.instances?.get("inst-0")?.children).toEqual([
      { type: "text", value: "v7 item 0" },
    ]);
    expect(restored?.state.instances?.get("inst-1999")?.children).toEqual([
      { type: "text", value: "v7 item 1999" },
    ]);
  });

  test(
    "streams and migrates a large legacy inline restore-points.json under a constrained heap",
    { timeout: 60_000 },
    async () => {
      const directory = await createTemporaryDirectory();
      const restorePath = join(directory, ".webstudio", "restore-points.json");
      await mkdir(join(directory, ".webstudio"), { recursive: true });

      const largeState = createBuilderStateFromSnapshot({
        instances: [
          [
            "body",
            {
              type: "instance" as const,
              id: "body",
              component: "Body",
              children: [
                { type: "text" as const, value: "x".repeat(5_000_000) },
              ],
            },
          ],
        ],
      });
      const sampleSnapshot = {
        projectId: "project-large",
        buildId: "build-large",
        version: 1,
        state: largeState,
        freshness: createBuilderStateFreshness({
          state: largeState,
          version: 1,
        }),
        compatibilityVersion: "test",
        compatibility: {
          sessionVersion: "test",
          runtimeContractVersion: "test-runtime",
          projectSchemaVersion: "test-schema",
        },
      };
      const serializedPretty = JSON.stringify(
        {
          ...sampleSnapshot,
          state: createSerializedBuilderStateSnapshotFromState(
            sampleSnapshot.state
          ),
        },
        undefined,
        2
      );

      // Stream-write 16 legacy inline points (~80 MB) without inflating the test process heap.
      const legacyCount = 16;
      const writer = createWriteStream(restorePath, { encoding: "utf8" });
      writer.write('{\n  "version": 1,\n  "points": [\n');
      for (let index = 0; index < legacyCount; index += 1) {
        if (index > 0) {
          writer.write(",\n");
        }
        writer.write(
          `    {\n      "id": "legacy-${index}",\n      "name": "Legacy ${index}",\n      "createdAt": "2026-12-18T00:00:${String(index).padStart(2, "0")}.000Z",\n      "snapshot": ${serializedPretty}\n    }`
        );
      }
      writer.write("\n  ]\n}\n");
      await new Promise<void>((resolveWrite, rejectWrite) => {
        writer.on("error", rejectWrite);
        writer.end(resolveWrite);
      });
      expect((await stat(restorePath)).size).toBeGreaterThan(70_000_000);

      const currentDir = dirname(fileURLToPath(import.meta.url));
      const require = createRequire(import.meta.url);
      const tsxUrl = pathToFileURL(require.resolve("tsx")).href;
      const reactGlobalUrl = pathToFileURL(
        resolve(currentDir, "../../../scripts/register-react-global.ts")
      ).href;
      const sessionModuleUrl = pathToFileURL(
        resolve(currentDir, "project-session.ts")
      ).href;

      const execFileAsync = promisify(execFile);
      const { stdout } = await execFileAsync(process.execPath, [
        "--max-old-space-size=160",
        "--conditions=webstudio",
        "--import",
        tsxUrl,
        "--import",
        reactGlobalUrl,
        "--input-type=module",
        "-e",
        `
          import { readdir, readFile, stat } from "node:fs/promises";
          import { streamArray } from "stream-json/streamers/stream-array.js";
          import { createCliProjectRestorePointStorage } from ${JSON.stringify(sessionModuleUrl)};

          let streamHighWaterMark;
          const asStream = streamArray.asStream;
          streamArray.asStream = (options) => {
            streamHighWaterMark = options?.readableHighWaterMark ?? "default";
            return asStream(options);
          };

          const restorePath = process.argv[1];
          const snapshotsDir = restorePath.replace(/\\.json$/, "");
          const storage = createCliProjectRestorePointStorage(restorePath, 3);
          const listedBefore = await storage.list();
          const firstLegacy = await storage.get("legacy-0");
          const created = await storage.create("After upgrade", firstLegacy);
          streamArray.asStream = asStream;
          const listedAfter = await storage.list();
          const retainedLegacy = await storage.get("legacy-15");
          const indexJson = JSON.parse(await readFile(restorePath, "utf8"));
          console.log(JSON.stringify({
            listedBeforeCount: listedBefore.length,
            firstLegacyInstances: firstLegacy?.state.instances?.size,
            firstLegacyStyles: firstLegacy?.state.styles?.size ?? 0,
            firstLegacyTextLength: firstLegacy?.state.instances?.get("body")?.children[0]?.value?.length,
            listedAfterIds: listedAfter.map((point) => point.id),
            retainedLegacyInstances: retainedLegacy?.state.instances?.size,
            indexBytes: (await stat(restorePath)).size,
            hasInlineSnapshot: indexJson.points.some((point) => "snapshot" in point),
            streamHighWaterMark,
            indexedSnapshotFiles: indexJson.points.map((point) => point.snapshotFile).sort(),
            snapshotFiles: (await readdir(snapshotsDir)).sort(),
            createdId: created.id,
          }));
        `,
        restorePath,
      ]);

      const result = JSON.parse(stdout.trim());
      expect(result.listedBeforeCount).toBe(legacyCount);
      expect(result.firstLegacyInstances).toBe(1);
      expect(result.firstLegacyStyles).toBe(0);
      expect(result.firstLegacyTextLength).toBe(5_000_000);
      expect(result.listedAfterIds).toEqual([
        "legacy-14",
        "legacy-15",
        result.createdId,
      ]);
      expect(result.retainedLegacyInstances).toBe(1);
      expect(result.indexBytes).toBeLessThan(4 * 1024);
      expect(result.hasInlineSnapshot).toBe(false);
      expect(result.streamHighWaterMark).toBe(1);
      expect(result.snapshotFiles).toEqual(result.indexedSnapshotFiles);
      expect(result.snapshotFiles).toContain(`${result.createdId}.json`);
    }
  );

  test("persists session state without the Web Crypto global", async () => {
    vi.stubGlobal("crypto", undefined);
    const directory = await createTemporaryDirectory();
    const state = createBuilderStateFromSnapshot({});
    const snapshot = {
      projectId: "project-1",
      buildId: "build-1",
      version: 1,
      state,
      freshness: createBuilderStateFreshness({ state, version: 1 }),
      compatibilityVersion: "test",
      compatibility: {
        sessionVersion: "test",
        runtimeContractVersion: "test-runtime",
        projectSchemaVersion: "test-schema",
      },
    };

    await expect(
      createCliProjectSessionStorage(
        join(directory, ".webstudio", "project-session.json")
      ).save(snapshot, {})
    ).resolves.toEqual({ revision: expect.any(String) });
    await expect(
      createCliProjectRestorePointStorage(
        join(directory, ".webstudio", "restore-points.json")
      ).create("Before mutation", snapshot)
    ).resolves.toEqual(expect.objectContaining({ id: expect.any(String) }));
  });

  test("persists builder state snapshots as JSON and checks revisions", async () => {
    const directory = await createTemporaryDirectory();
    const path = join(directory, ".webstudio", "project-session.json");
    const storage = createCliProjectSessionStorage(path);
    const state = createBuilderStateFromSnapshot({
      pages: {
        homePageId: "home",
        rootFolderId: "root",
        pages: new Map([
          [
            "home",
            {
              id: "home",
              name: "Home",
              path: "",
              title: "Home",
              rootInstanceId: "body",
              meta: {},
            },
          ],
        ]),
        folders: new Map([
          ["root", { id: "root", name: "Root", slug: "", children: ["home"] }],
        ]),
      },
      instances: [
        [
          "body",
          { type: "instance", id: "body", component: "Body", children: [] },
        ],
      ],
    });

    const first = await storage.save(
      {
        projectId: "project-1",
        buildId: "build-1",
        version: 1,
        state,
        freshness: createBuilderStateFreshness({ state, version: 1 }),
        compatibilityVersion: "test",
        compatibility: {
          sessionVersion: "test",
          runtimeContractVersion: "test-runtime",
          projectSchemaVersion: "test-schema",
        },
      },
      {}
    );

    const persisted = await storage.load();
    expect(persisted?.state.pages?.pages.has("home")).toBe(true);
    expect(persisted?.state.instances?.has("body")).toBe(true);
    const saved = JSON.parse(await readFile(path, "utf-8"));

    expect(saved.state.pages.pages).toEqual([
      {
        id: "home",
        name: "Home",
        path: "",
        title: "Home",
        rootInstanceId: "body",
        meta: {},
      },
    ]);
    expect(saved.state.pages.folders).toEqual([
      { id: "root", name: "Root", slug: "", children: ["home"] },
    ]);
    expect(saved.state.instances).toEqual([
      [
        "body",
        { type: "instance", id: "body", component: "Body", children: [] },
      ],
    ]);

    await expect(
      storage.save(
        {
          ...persisted!,
          version: 2,
        },
        { expectedRevision: "stale" }
      )
    ).rejects.toMatchObject({ code: "PROJECT_SESSION_BUSY" });

    await expect(
      storage.save(
        {
          ...persisted!,
          version: 2,
        },
        { expectedRevision: first?.revision }
      )
    ).resolves.toEqual({ revision: expect.any(String) });
  });

  test.each([
    { marker: 1, expected: "ResourceForm" },
    { marker: undefined, expected: "WebhookForm" },
  ])(
    "normalizes historical $expected in session and restore storage",
    async ({ marker, expected }) => {
      const directory = await createTemporaryDirectory();
      const sessionPath = join(directory, ".webstudio", "project-session.json");
      const restorePath = join(directory, ".webstudio", "restore-points.json");
      const sessionStorage = createCliProjectSessionStorage(sessionPath);
      const restoreStorage = createCliProjectRestorePointStorage(restorePath);
      const state = createBuilderStateFromSnapshot({
        pages: {
          homePageId: "home",
          rootFolderId: "root",
          pages: new Map([
            [
              "home",
              {
                id: "home",
                name: "Home",
                path: "",
                title: "Home",
                rootInstanceId: "form",
                meta: {},
              },
            ],
          ]),
          folders: new Map([
            [
              "root",
              { id: "root", name: "Root", slug: "", children: ["home"] },
            ],
          ]),
        },
        instances: [
          [
            "form",
            {
              type: "instance",
              id: "form",
              component: "ResourceForm",
              children: [],
            },
          ],
        ],
      });
      const snapshot = {
        projectId: "project-1",
        buildId: "build-1",
        version: 3,
        state,
        freshness: createBuilderStateFreshness({ state, version: 3 }),
        compatibilityVersion: "test",
        compatibility: {
          sessionVersion: "test",
          runtimeContractVersion: "test-runtime",
          projectSchemaVersion: "test-schema",
        },
      };
      const { revision } = (await sessionStorage.save(snapshot, {}))!;
      const point = await restoreStorage.create("Historical", snapshot);

      const makeHistorical = (saved: {
        state: {
          instances: [string, { component: string }][];
          pages: Record<string, unknown>;
        };
      }) => {
        saved.state.instances[0][1].component = "Form";
        if (marker !== undefined) {
          saved.state.pages.formComponentIdentityVersion = marker;
        }
        return saved;
      };
      await writeFile(
        sessionPath,
        JSON.stringify(
          makeHistorical(JSON.parse(await readFile(sessionPath, "utf8")))
        )
      );
      const restoreFile = JSON.parse(await readFile(restorePath, "utf8"));
      const restoreSnapshotPath = join(
        directory,
        ".webstudio",
        "restore-points",
        restoreFile.points[0].snapshotFile
      );
      await writeFile(
        restoreSnapshotPath,
        JSON.stringify(
          makeHistorical(
            JSON.parse(await readFile(restoreSnapshotPath, "utf8"))
          )
        )
      );

      const loaded = await sessionStorage.load();
      const restored = await restoreStorage.get(point.id);
      for (const result of [loaded, restored]) {
        expect(result?.state.instances?.get("form")?.component).toBe(expected);
        expect(result?.state.pages).not.toHaveProperty(
          "formComponentIdentityVersion"
        );
        expect(result?.compatibilityVersion).toBe("test");
        expect(result?.version).toBe(3);
      }
      expect(loaded?.revision).toBe(revision);
    }
  );
});

describe("CLI/server operation contract", () => {
  const connection = {
    projectId: "project-1",
    origin: "https://example.com",
    authToken: "token",
  };

  test("uses the server operation catalog to hide unsupported server-only operations", async () => {
    const contract = await getCliServerApiContract(connection, async () => ({
      apiContract: {
        version: "public-api:server",
        operationIds: ["auth.me"],
      },
    }));

    expect(contract).toMatchObject({
      serverVersion: "public-api:server",
      negotiated: true,
    });
    expect(contract.supportedOperationIds.has("auth.me")).toBe(true);
    expect(
      getSupportedPublicApiOperations(contract).some(
        (operation) => operation.id === "auth.me"
      )
    ).toBe(true);
    expect(
      getSupportedPublicApiOperations(contract).some(
        (operation) => operation.serverOnly && operation.id !== "auth.me"
      )
    ).toBe(false);
  });

  test("keeps established local operations on legacy servers but hides new routed operations", async () => {
    const contract = await getCliServerApiContract(connection, async () => ({
      canView: true,
    }));
    const operations = getSupportedPublicApiOperations(contract);

    expect(contract.negotiated).toBe(false);
    expect(
      operations.some((operation) => operation.command === "list-pages")
    ).toBe(true);
    expect(
      operations.some((operation) => operation.command === "insert-component")
    ).toBe(false);
    expect(
      operations.some((operation) => operation.command === "insert-fragment")
    ).toBe(false);
    expect(operations.some((operation) => operation.serverOnly)).toBe(false);
  });

  test("rejects edits early when the MCP CLI uses a different API contract", () => {
    expect(() =>
      assertCliEditingContractVersion({
        clientVersion: "public-api:client",
        serverVersion: "public-api:server",
        supportedOperationIds: new Set(),
        missingServerOperationIds: [],
        negotiated: true,
      })
    ).toThrow(
      "The Webstudio CLI and API use different editing contracts. Expected public-api:server, received public-api:client. Restart the MCP server with the latest CLI; if it is already current, retry after the Webstudio API deployment is updated."
    );

    expect(() =>
      assertCliEditingContractVersion({
        clientVersion: "public-api:client",
        serverVersion: "public-api:client",
        supportedOperationIds: new Set(),
        missingServerOperationIds: [],
        negotiated: true,
      })
    ).not.toThrow();
    expect(() =>
      assertCliEditingContractVersion({
        clientVersion: "public-api:client",
        supportedOperationIds: new Set(),
        missingServerOperationIds: [],
        negotiated: false,
      })
    ).not.toThrow();
  });
});

const previewMarketplaceProduct = {
  category: "pageTemplates" as const,
  name: "Session template",
  thumbnailAssetId: "asset-1",
  author: "Webstudio",
  email: "hello@example.com",
  website: "https://example.com",
  issues: "",
  description: "A reusable project-session template.",
};

const createPreviewSessionSnapshot = () => {
  const state = createBuilderStateFromSnapshot({
    marketplaceProduct: previewMarketplaceProduct,
    pages: {
      homePageId: "home",
      rootFolderId: "root",
      meta: { siteName: "Session Site" },
      pages: new Map([
        [
          "home",
          {
            id: "home",
            name: "Home",
            path: "",
            title: "Home",
            rootInstanceId: "body",
            meta: {},
          },
        ],
        [
          "design-system",
          {
            id: "design-system",
            name: "Design System",
            path: "/design-system",
            title: "Design System",
            rootInstanceId: "design-system-body",
            meta: {},
          },
        ],
      ]),
      folders: new Map([
        [
          "root",
          {
            id: "root",
            name: "Root",
            slug: "",
            children: ["home", "design-system"],
          },
        ],
      ]),
    },
    instances: [
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [
            { type: "id", value: "header" },
            { type: "id", value: "main" },
            { type: "id", value: "footer" },
          ],
        },
      ],
      [
        "header",
        {
          type: "instance",
          id: "header",
          component: "Box",
          children: [],
        },
      ],
      [
        "main",
        { type: "instance", id: "main", component: "Box", children: [] },
      ],
      [
        "footer",
        {
          type: "instance",
          id: "footer",
          component: "Box",
          children: [],
        },
      ],
      [
        "design-system-body",
        {
          type: "instance",
          id: "design-system-body",
          component: "Body",
          children: [],
        },
      ],
    ],
    assetFolders: [
      [
        "asset-folder",
        {
          id: "asset-folder",
          projectId: "project",
          name: "Images",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    ],
    props: [],
    styles: [],
    styleSources: [],
    styleSourceSelections: [],
    dataSources: [],
    resources: [],
    assets: [],
    breakpoints: [],
  });
  return {
    projectId: "project",
    buildId: "build",
    version: 7,
    state,
    freshness: createBuilderStateFreshness({ state, version: 7 }),
    compatibilityVersion: "test",
    compatibility: {
      sessionVersion: "test",
      runtimeContractVersion: "test-runtime",
      projectSchemaVersion: "test-schema",
    },
  };
};

test("creates preview bundle from complete project session snapshot", async () => {
  const snapshot = createPreviewSessionSnapshot();
  const assetIndex = { marker: "derived-index" } as never;
  const bundle = createLocalProjectBundleFromSessionSnapshot(snapshot, {
    origin: "https://assets.example.com",
    assetIndex,
  });

  expect(bundle.origin).toBe("https://assets.example.com");
  expect(bundle.assetIndex).toBe(assetIndex);
  expect(bundle.projectTitle).toBe("Session Site");
  expect(bundle.page.id).toBe("home");
  expect(bundle.pages.map((page) => page.path)).toEqual(["", "/design-system"]);
  expect(bundle.build.pages.pages).toEqual(bundle.pages);
  expect(bundle.build.instances.map(([id]) => id)).toEqual([
    "body",
    "header",
    "main",
    "footer",
    "design-system-body",
  ]);
  expect(bundle.build.marketplaceProduct).toEqual(previewMarketplaceProduct);
  expect(bundle.assetFolders).toEqual([
    expect.objectContaining({ id: "asset-folder", name: "Images" }),
  ]);

  const directory = await createTemporaryDirectory();
  const path = join(directory, "data.json");
  const ensureNamespaces = vi.fn(async () => snapshot);
  await writeCliProjectSessionPreviewDataFile({
    session: { ensureNamespaces },
    connection: {
      projectId: "project",
      origin: "https://assets.example.com",
      authToken: "token",
    },
    path,
    assetsDirectory: directory,
  });

  expect(ensureNamespaces).toHaveBeenCalledWith(builderNamespaces);
  const written = JSON.parse(await readFile(path, "utf8")) as {
    build: {
      instances: Array<[string, { children: Array<{ value: string }> }]>;
      styles: unknown[];
    };
  };
  expect(
    written.build.instances[0]?.[1].children.map(({ value }) => value)
  ).toEqual(["header", "main", "footer"]);
  expect(written.build.styles).toEqual([]);
});

test("rejects incomplete project session snapshots before preview generation", () => {
  const snapshot = createPreviewSessionSnapshot();
  snapshot.state.styles = undefined;

  expect(() => createLocalProjectBundleFromSessionSnapshot(snapshot)).toThrow(
    "Project session is missing preview data: styles"
  );
});

describe("cli project session transport", () => {
  test("preserves JSON gateway status when mapping remote error codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              {
                error: {
                  message: "Gateway Timeout",
                  code: -32603,
                  data: {
                    code: "INTERNAL_SERVER_ERROR",
                    httpStatus: 504,
                    path: "builderApi.apply-patch",
                  },
                },
              },
            ]),
            {
              status: 504,
              headers: { "content-type": "application/json" },
            }
          )
      )
    );
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
    });

    await expect(
      transport.commitPatch({
        projectId: "project-1",
        buildId: "build-1",
        baseVersion: 1,
        transactions: [],
      })
    ).rejects.toMatchObject({
      name: "INTERNAL_SERVER_ERROR",
      code: "INTERNAL_SERVER_ERROR",
      cause: {
        data: {
          code: "INTERNAL_SERVER_ERROR",
          httpStatus: 504,
        },
      },
    });
  });

  test("adapts public API build snapshots into project-session state", async () => {
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      getBuildSnapshot: async (input) => {
        expect(input.include).toEqual([
          "pages",
          "folders",
          "instances",
          "projectSettings",
        ]);
        return {
          projectId: "project-1",
          buildId: "build-1",
          version: 1,
          pages: [
            {
              id: "home",
              name: "Home",
              path: "",
              title: "Home",
              rootInstanceId: "body",
              meta: {},
            },
          ],
          pageTemplates: [
            {
              id: "template-1",
              name: "Landing",
              title: "Landing",
              rootInstanceId: "template-body",
              meta: {},
            },
          ],
          homePageId: "home",
          rootFolderId: "root",
          formComponentIdentityVersion: 1,
          meta: { siteName: "Acme" },
          compiler: { atomicStyles: true },
          redirects: [{ old: "/old", new: "/new", status: "301" }],
          projectSettings: {
            meta: { siteName: "Canonical Acme" },
            compiler: { atomicStyles: false },
          },
          folders: [
            {
              id: "root",
              name: "Root",
              slug: "",
              children: ["home"],
            },
          ],
          instances: [
            {
              type: "instance",
              id: "body",
              component: "Body",
              children: [{ type: "id", value: "form" }],
            },
            {
              type: "instance",
              id: "form",
              component: "Form",
              children: [],
            },
          ],
        };
      },
    });

    const snapshot = await transport.fetchNamespaces({
      projectId: "project-1",
      namespaces: ["pages", "instances", "projectSettings"],
    });

    expect(snapshot.state.pages?.pages.get("home")?.name).toBe("Home");
    expect("formComponentIdentityVersion" in (snapshot.state.pages ?? {})).toBe(
      false
    );
    expect(snapshot.state.pages?.pageTemplates?.get("template-1")?.name).toBe(
      "Landing"
    );
    expect(snapshot.state.pages?.meta).toBeUndefined();
    expect(snapshot.state.pages?.compiler).toBeUndefined();
    expect(snapshot.state.pages?.redirects).toEqual([
      { old: "/old", new: "/new", status: "301" },
    ]);
    expect(snapshot.state.pages?.folders.get("root")?.children).toEqual([
      "home",
    ]);
    expect(snapshot.state.instances?.get("body")?.component).toBe("Body");
    expect(snapshot.state.instances?.get("form")?.component).toBe(
      "ResourceForm"
    );
    expect(snapshot.state.projectSettings).toEqual({
      meta: { siteName: "Canonical Acme" },
      compiler: { atomicStyles: false },
    });
  });

  test("reconstructs unmarked old-server Form snapshots as WebhookForm", async () => {
    const includes: string[][] = [];
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      getBuildSnapshot: async ({ include }) => {
        includes.push(include ?? []);
        return {
          projectId: "project-1",
          buildId: "build-1",
          version: 1,
          homePageId: "home",
          rootFolderId: "root",
          pages: [
            {
              id: "home",
              name: "Home",
              path: "",
              title: "Home",
              rootInstanceId: "body",
              meta: {},
            },
          ],
          folders: [{ id: "root", name: "Root", slug: "", children: ["home"] }],
          instances: [
            { type: "instance", id: "form", component: "Form", children: [] },
          ],
        };
      },
    });

    const snapshot = await transport.fetchNamespaces({
      projectId: "project-1",
      namespaces: ["instances"],
    });
    expect("formComponentIdentityVersion" in (snapshot.state.pages ?? {})).toBe(
      false
    );
    expect(snapshot.state.instances?.get("form")?.component).toBe(
      "WebhookForm"
    );
    expect(includes[0]).toContain("pages");
  });

  test("falls back to legacy page settings when the server rejects projectSettings", async () => {
    const includes: unknown[] = [];
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      getBuildSnapshot: async (input) => {
        includes.push(input.include);
        if (input.include?.includes("projectSettings")) {
          throw Object.assign(new Error("Unsupported include"), {
            data: {
              code: "BAD_REQUEST",
              issues: [
                {
                  code: "invalid_value",
                  path: ["include", input.include.indexOf("projectSettings")],
                },
              ],
            },
          });
        }
        return {
          projectId: "project-1",
          buildId: "build-1",
          version: 1,
          pages: [
            {
              id: "home",
              name: "Home",
              path: "",
              title: "Home",
              rootInstanceId: "body",
              meta: {},
            },
          ],
          folders: [
            {
              id: "root",
              name: "Root",
              slug: "",
              children: ["home"],
            },
          ],
          homePageId: "home",
          rootFolderId: "root",
          meta: { siteName: "Legacy Acme" },
          compiler: { atomicStyles: true },
        };
      },
    });

    const snapshot = await transport.fetchNamespaces({
      projectId: "project-1",
      namespaces: ["projectSettings"],
    });

    expect(includes).toEqual([["projectSettings"], ["pages", "folders"]]);
    expect(snapshot.state.projectSettings).toEqual({
      meta: { siteName: "Legacy Acme" },
      compiler: { atomicStyles: true },
    });
  });

  test("does not hide unrelated snapshot errors", async () => {
    const getBuildSnapshot = vi.fn(async () => {
      throw new Error("Network unavailable");
    });
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      getBuildSnapshot,
    });

    await expect(
      transport.fetchNamespaces({
        projectId: "project-1",
        namespaces: ["projectSettings"],
      })
    ).rejects.toThrow("Network unavailable");
    expect(getBuildSnapshot).toHaveBeenCalledTimes(1);
  });

  test("adapts injected permission reader to project session transport", async () => {
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      getPermissions: async (input) => {
        expect(input).toEqual({ projectId: "project-1" });
        return {
          canView: true,
          canEdit: false,
          canBuild: false,
          canAdmin: false,
          canUseApi: true,
        };
      },
    });

    await expect(
      transport.getPermissions?.({ projectId: "project-1" })
    ).resolves.toEqual({
      canView: true,
      canEdit: false,
      canBuild: false,
      canAdmin: false,
      canUseApi: true,
    });
  });

  test("reports transport compatibility metadata", async () => {
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
        headers: { "x-webstudio-client-version": "1.2.3" },
      },
    });

    await expect(
      transport.getCompatibility?.({ projectId: "project-1" })
    ).resolves.toEqual(
      expect.objectContaining({
        sessionVersion: "cli-project-session-v1",
        apiCompatibilityVersion: "1.2.3",
      })
    );
  });

  test("keeps configured project id for default server operation transport", async () => {
    let requestBody = "";
    let requestUrl = "";
    const issueReportRuntime = vi.fn(() => {
      throw new Error("issue report runtime should be lazy");
    });
    const fetch = vi.fn(async (request: URL | RequestInfo) => {
      if (request instanceof Request) {
        requestUrl = request.url;
        requestBody = await request.clone().text();
      } else {
        requestUrl = String(request);
      }
      return new Response(
        JSON.stringify([
          {
            result: {
              data: {
                id: "project-1",
                buildId: "build-1",
                version: 1,
              },
            },
          },
        ]),
        { headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetch);
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
      issueReportRuntime,
    });

    await transport.executeServerOperation?.({
      operationId: "projects.get",
      input: { projectId: "other-project" },
    });

    const requestText = `${requestUrl}\n${requestBody}`;
    expect(requestText).toContain("project-1");
    expect(requestText).not.toContain("other-project");
    expect(issueReportRuntime).not.toHaveBeenCalled();
  });

  test("adds project ID and runtime metadata to issue report requests", async () => {
    let requestBody = "";
    const fetch = vi.fn(
      async (request: URL | RequestInfo, init?: RequestInit) => {
        if (request instanceof Request) {
          requestBody = await request.clone().text();
        } else if (typeof init?.body === "string") {
          requestBody = init.body;
        }
        return new Response(
          JSON.stringify([
            {
              result: {
                data: {
                  status: "created",
                  issueNumber: 1,
                  issueUrl: "https://example.com/issues/1",
                },
              },
            },
          ]),
          { headers: { "content-type": "application/json" } }
        );
      }
    );
    vi.stubGlobal("fetch", fetch);
    const transport = createCliProjectSessionTransport({
      connection: {
        projectId: "project-1",
        origin: "https://example.com",
        authToken: "token",
      },
    });

    await transport.executeServerOperation?.({
      operationId: "reports.issue",
      input: {
        trigger: "user-requested",
        category: "tool-failure",
        deduplicationKey: "report-runtime",
        title: "fix: Include report runtime",
        agent: {
          client: "Codex",
          model: "test-model",
          reasoningEffort: "medium",
        },
        report: {
          userStory: "Use issue reporting.",
          summary: "Runtime metadata was omitted.",
          attemptedWorkflow: ["Submit an issue report."],
          expectedBehavior: "The report includes runtime metadata.",
          actualResult: "The report omitted runtime metadata.",
          recoveryAttempts: ["Inspect the created issue."],
          userImpact: "The report is harder to diagnose.",
          technicalContext: "The CLI transport submitted the report.",
          acceptanceCriteria: ["The report includes runtime metadata."],
        },
      },
    });

    const body = JSON.parse(requestBody) as {
      0: { runtime?: Record<string, unknown> };
    };
    expect(body[0].runtime).toEqual({
      projectId: "project-1",
      cliVersion: expect.any(String),
      nodeVersion: process.versions.node,
      os: process.platform,
      osVersion: expect.any(String),
      architecture: process.arch,
      executionMode: "mcp",
      apiContractVersion: expect.any(String),
      bundleVersion: expect.any(String),
    });
  });
});
