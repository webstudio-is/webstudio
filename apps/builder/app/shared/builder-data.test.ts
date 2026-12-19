import { FetchInterceptor } from "@mswjs/interceptors/fetch";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { invalidateCachedBuilderData } from "./builder-data-cache.client";

const interceptor = new FetchInterceptor();
let loadBuilderData: typeof import("./builder-data").loadBuilderData;

beforeAll(async () => {
  interceptor.apply();
  // Import after applying FetchInterceptor so fetch.client captures the intercepted fetch.
  const [builderDataModule, csrfModule] = await Promise.all([
    import("./builder-data"),
    import("~/shared/csrf.client"),
  ]);
  csrfModule.updateCsrfToken("test-csrf-token");
  loadBuilderData = builderDataModule.loadBuilderData;
});

afterAll(() => {
  interceptor.dispose();
});

const projectId = `project-${Math.random().toString(36).slice(2)}`;

const createProject = (title: string) => ({
  id: projectId,
  userId: "user-1",
  title,
  domain: "example.wstd.io",
  isDeleted: false,
  createdAt: "2026-12-19T00:00:00.000Z",
  tags: [],
  workspaceId: null,
  previewImageAssetId: null,
  previewImageAsset: null,
  marketplaceApprovalStatus: "UNLISTED" as const,
  latestBuildVirtual: [],
  latestStaticBuild: null,
  domainsVirtual: [],
});

const createBuildIdentity = (
  version: number,
  overrides: {
    id?: string;
    updatedAt?: string;
    lastTransactionId?: string | null;
  } = {}
) => ({
  id: overrides.id ?? "build-1",
  version,
  updatedAt: overrides.updatedAt ?? "2026-12-19T00:00:00.000Z",
  lastTransactionId:
    overrides.lastTransactionId === undefined
      ? `tx-${version}`
      : overrides.lastTransactionId,
});

const createChangedPayload = (
  version: number,
  title = "Project",
  identityOverrides?: {
    id?: string;
    updatedAt?: string;
    lastTransactionId?: string | null;
  }
) => {
  const buildIdentity = createBuildIdentity(version, identityOverrides);
  return {
    status: "changed" as const,
    buildIdentity,
    data: {
      id: buildIdentity.id,
      version,
      projectId,
      createdAt: "2026-12-19T00:00:00.000Z",
      updatedAt: buildIdentity.updatedAt,
      pages: {
        meta: {},
        homePage: {
          id: "page-1",
          name: "Home",
          path: "/",
          title: '"Home"',
          meta: {},
          rootInstanceId: "body-1",
        },
        pages: [],
      },
      breakpoints: [],
      styles: [],
      styleSources: [],
      styleSourceSelections: [],
      props: [],
      dataSources: [],
      resources: [],
      instances: [
        {
          id: "body-1",
          type: "instance" as const,
          component: "Body",
          children: [],
        },
      ],
      marketplaceProduct: undefined,
      projectSettings: { meta: {}, compiler: {} },
      deployment: undefined,
      assets: [],
      assetFolders: [],
      project: createProject(title),
      publisherHost: "wstd.io",
    },
  };
};

type LoadDataIfModifiedInput = {
  projectId: string;
  cachedBuildIdentity?: {
    id: string;
    version: number;
    updatedAt: string;
    lastTransactionId: string | null;
  };
};

type HttpErrorResponse = {
  type: "httpError";
  status: number;
  body: Record<string, unknown>;
};

type NetworkErrorResponse = {
  type: "networkError";
  error: Error;
};

type InterceptedResponse =
  | Record<string, unknown>
  | HttpErrorResponse
  | NetworkErrorResponse;

const isHttpErrorResponse = (
  value: InterceptedResponse
): value is HttpErrorResponse =>
  value.type === "httpError" && typeof value.status === "number";

const isNetworkErrorResponse = (
  value: InterceptedResponse
): value is NetworkErrorResponse =>
  value.type === "networkError" && value.error instanceof Error;

const interceptLoadDataIfModified = (
  responses: ReadonlyArray<InterceptedResponse>
) => {
  const receivedInputs: LoadDataIfModifiedInput[] = [];
  let index = 0;

  interceptor.on("request", ({ request, controller }) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin || !url.pathname.startsWith("/trpc/")) {
      return;
    }
    if (
      request.method !== "GET" ||
      url.pathname !== "/trpc/build.loadDataIfModified"
    ) {
      controller.respondWith(
        new Response(
          `Unexpected tRPC request: ${request.method} ${url.pathname}`,
          { status: 500 }
        )
      );
      return;
    }

    const rawInput = url.searchParams.get("input");
    const parsedBatch = rawInput === null ? {} : JSON.parse(rawInput);
    const input = (
      url.searchParams.get("batch") === "1" ? parsedBatch["0"] : parsedBatch
    ) as LoadDataIfModifiedInput;
    receivedInputs.push(input);

    const responseSpec = responses[index];
    index += 1;
    if (responseSpec === undefined) {
      controller.respondWith(
        new Response("Unexpected extra build.loadDataIfModified request", {
          status: 500,
        })
      );
      return;
    }

    if (isNetworkErrorResponse(responseSpec)) {
      controller.errorWith(responseSpec.error);
      return;
    }

    if (isHttpErrorResponse(responseSpec)) {
      const errorBody =
        url.searchParams.get("batch") === "1"
          ? [responseSpec.body]
          : responseSpec.body;
      controller.respondWith(
        Response.json(errorBody, { status: responseSpec.status })
      );
      return;
    }

    const body =
      url.searchParams.get("batch") === "1"
        ? [{ result: { data: responseSpec } }]
        : { result: { data: responseSpec } };
    controller.respondWith(Response.json(body));
  });

  return receivedInputs;
};

afterEach(async () => {
  interceptor.removeAllListeners("request");
  await invalidateCachedBuilderData(projectId);
});

describe("loadBuilderData (HTTP boundary)", () => {
  test("caches build data and restores it with fresh metadata on unchanged response", async () => {
    const buildIdentity = createBuildIdentity(4);
    const receivedInputs = interceptLoadDataIfModified([
      createChangedPayload(4, "Initial Title"),
      {
        status: "unchanged",
        buildIdentity,
        projectId,
        assets: [
          {
            id: "asset-1",
            projectId,
            name: "photo.png",
            filename: "photo.png",
            type: "image",
            format: "png",
            size: 123,
            meta: { width: 10, height: 10 },
            createdAt: "2026-12-19T00:00:00.000Z",
          },
        ],
        assetFolders: [],
        project: createProject("Updated Title"),
        publisherHost: "updated.wstd.io",
      },
    ]);

    const controller = new AbortController();
    const first = await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });
    expect(receivedInputs).toEqual([{ projectId }]);
    expect(first.version).toBe(4);
    expect(first.project.title).toBe("Initial Title");
    expect(first.instances.get("body-1")?.component).toBe("Body");

    const second = await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });
    expect(receivedInputs).toEqual([
      { projectId },
      { projectId, cachedBuildIdentity: buildIdentity },
    ]);
    expect(second.version).toBe(4);
    expect(second.project.title).toBe("Updated Title");
    expect(second.publisherHost).toBe("updated.wstd.io");
    expect(second.assets.get("asset-1")?.filename).toBe("photo.png");
    expect(second.instances.get("body-1")?.component).toBe("Body");
  });

  test("bypasses cache when skipCache is true", async () => {
    const receivedInputs = interceptLoadDataIfModified([
      createChangedPayload(4),
      createChangedPayload(5),
    ]);

    const controller = new AbortController();
    await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });

    const reloaded = await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
      skipCache: true,
    });

    expect(receivedInputs).toEqual([{ projectId }, { projectId }]);
    expect(reloaded.version).toBe(5);
  });

  test("sends no cached build identity after mutation invalidation", async () => {
    const receivedInputs = interceptLoadDataIfModified([
      createChangedPayload(4),
      createChangedPayload(5),
    ]);

    const controller = new AbortController();
    await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });

    await invalidateCachedBuilderData(projectId);

    const reloaded = await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });

    expect(receivedInputs).toEqual([{ projectId }, { projectId }]);
    expect(reloaded.version).toBe(5);
  });

  test("rejects an unchanged response whose build identity does not match cache and clears it", async () => {
    const initialIdentity = createBuildIdentity(4);
    const receivedInputs = interceptLoadDataIfModified([
      createChangedPayload(4),
      {
        status: "unchanged",
        buildIdentity: createBuildIdentity(4, {
          lastTransactionId: "tx-4-different-branch",
        }),
        projectId,
        assets: [],
        assetFolders: [],
        project: createProject("Project"),
        publisherHost: "wstd.io",
      },
      createChangedPayload(5),
    ]);

    const controller = new AbortController();
    await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });

    await expect(
      loadBuilderData({
        projectId,
        signal: controller.signal,
        silent: true,
      })
    ).rejects.toThrow();

    // After mismatch cleanup, the next load requests a full build without stale validator.
    const recovered = await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });
    expect(recovered.version).toBe(5);
    expect(receivedInputs).toEqual([
      { projectId },
      { projectId, cachedBuildIdentity: initialIdentity },
      { projectId },
    ]);
  });

  test("does not serve cached build data on authorization failure or offline network error", async () => {
    interceptLoadDataIfModified([
      createChangedPayload(4),
      {
        type: "httpError",
        status: 403,
        body: {
          error: {
            message: "You don't have access to this project",
            code: -32003,
            data: { code: "FORBIDDEN", httpStatus: 403 },
          },
        },
      },
      {
        type: "networkError",
        error: new TypeError("Failed to fetch"),
      },
    ]);

    const controller = new AbortController();
    await loadBuilderData({
      projectId,
      signal: controller.signal,
      silent: true,
    });

    await expect(
      loadBuilderData({
        projectId,
        signal: controller.signal,
        silent: true,
      })
    ).rejects.toThrow("You don't have access to this project");

    await expect(
      loadBuilderData({
        projectId,
        signal: controller.signal,
        silent: true,
      })
    ).rejects.toThrow("Unable to load builder data.");
  });
});
