import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import type { Project } from "@webstudio-is/project";
import { createTrpcInterceptor } from "~/shared/trpc/trpc-test-utils";
import type { Domain } from "./domains";
import { PENDING_TIMEOUT } from "./publish-status";
import type { SessionPublish } from "./session-publishes";

let Domains: typeof import("./domains").Domains;
let StatusIcon: typeof import("./domains").__testing__.StatusIcon;
let authPermitStore: typeof import("~/shared/nano-states").$authPermit;
let root: Root | undefined;
let container: HTMLDivElement | undefined;
let interceptor: ReturnType<typeof createTrpcInterceptor>;
const requests: Array<{ route: string; input: unknown }> = [];
let verifyHandler: () => unknown = () => ({ success: true });

const DAY_IN_MS = 24 * 60 * 60 * 1000;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  vi.resetModules();
  interceptor = createTrpcInterceptor(
    {
      POST: {
        "domain.updateStatus": (input) => ({
          success: true,
          domain: {
            id: "domain-id-1",
            domain: (input as { domain: string }).domain,
            status: "ACTIVE",
            error: null,
          },
        }),
        "domain.verify": () => verifyHandler(),
      },
    },
    (route, input) => requests.push({ route, input })
  );
  interceptor.start();
  ({ $authPermit: authPermitStore } = await import("~/shared/nano-states"));
  const domainsModule = await import("./domains");
  Domains = domainsModule.Domains;
  StatusIcon = domainsModule.__testing__.StatusIcon;
  (await import("~/shared/csrf.client")).updateCsrfToken("test-token");
  (await import("~/shared/sync/data-stores")).$publisherHost.set("wstd.io");
}, 60_000);

beforeEach(() => {
  requests.length = 0;
  verifyHandler = () => ({ success: true });
});

afterEach(() => {
  act(() => {
    root?.unmount();
    authPermitStore.set("view");
  });
  root = undefined;
  container?.remove();
  container = undefined;
});

afterAll(() => {
  interceptor.stop();
});

const renderStatus = (
  publishStatus: "PENDING" | "PUBLISHED" | "FAILED" | undefined,
  {
    age = 0,
    isLoading = false,
    latestPublish,
    onOpenReport,
    onSectionClick,
  }: {
    age?: number;
    isLoading?: boolean;
    latestPublish?: SessionPublish;
    onOpenReport?: (domain: string) => void;
    onSectionClick?: () => void;
  } = {}
) => {
  if (container === undefined) {
    container = document.createElement("div");
    container.style.setProperty("--foreground-warning", "rgb(200, 160, 0)");
    container.style.setProperty("--foreground-positive", "rgb(0, 160, 0)");
    container.style.setProperty("--foreground-negative", "rgb(200, 0, 0)");
    container.style.setProperty("--foreground-secondary", "rgb(100, 100, 100)");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  const projectDomain = {
    domain: "example.com",
    status: "ACTIVE",
    verified: true,
    latestBuildVirtual:
      publishStatus === undefined
        ? null
        : {
            buildId: "current-build",
            publishStatus,
            createdAt: new Date(Date.now() - age).toISOString(),
          },
  } as Domain;
  act(() =>
    root?.render(
      <div onClick={onSectionClick}>
        <TooltipProvider>
          <StatusIcon
            projectDomain={projectDomain}
            isLoading={isLoading}
            latestPublish={latestPublish}
            onOpenReport={onOpenReport}
          />
        </TooltipProvider>
      </div>
    )
  );
  const icon = container.querySelector("svg");
  expect(icon).not.toBeNull();
  return getComputedStyle(icon!).color;
};

test.each([
  { status: "PUBLISHED" as const, color: "rgb(0, 160, 0)" },
  { status: "FAILED" as const, color: "rgb(200, 0, 0)" },
])(
  "shows yellow while publishing, then the $status color",
  ({ status, color }) => {
    expect(renderStatus("PENDING")).toBe("rgb(200, 160, 0)");
    expect(renderStatus(status)).toBe(color);
  }
);

test("keeps status loading neutral and expired publishing red", () => {
  expect(renderStatus("PENDING")).toBe("rgb(200, 160, 0)");
  expect(renderStatus("PENDING", { isLoading: true })).toBe(
    "rgb(100, 100, 100)"
  );
  expect(renderStatus("PENDING", { age: PENDING_TIMEOUT + 1000 })).toBe(
    "rgb(200, 0, 0)"
  );
});

test("does not show success for a domain that has never been published", () => {
  expect(renderStatus(undefined)).toBe("rgb(100, 100, 100)");
});

test.each([
  ["pending", "rgb(200, 160, 0)"],
  ["failed", "rgb(200, 0, 0)"],
  ["success", "rgb(0, 160, 0)"],
] as const)(
  "uses the matching %s session log instead of the persisted status",
  (status, color) => {
    expect(
      renderStatus(status === "failed" ? "PUBLISHED" : "PENDING", {
        age: PENDING_TIMEOUT + 1000,
        latestPublish: {
          buildId: "current-build",
          target: "site",
          domains: ["example.com"],
          findings: [],
          status,
        },
      })
    ).toBe(color);
  }
);

test("ignores a log for a different domain build", () => {
  expect(
    renderStatus("PUBLISHED", {
      latestPublish: {
        buildId: "old-build",
        target: "site",
        domains: ["example.com"],
        findings: [],
        status: "failed",
      },
    })
  ).toBe("rgb(0, 160, 0)");
});

test("opening a domain report does not toggle the surrounding section", () => {
  const onOpenReport = vi.fn();
  const onSectionClick = vi.fn();
  renderStatus("PUBLISHED", { onOpenReport, onSectionClick });
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() =>
    container!
      .querySelector('button[aria-label="Publish log: example.com"]')
      ?.dispatchEvent(event)
  );
  expect(onOpenReport).toHaveBeenCalledExactlyOnceWith("example.com");
  expect(onSectionClick).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
});

const createDomain = (overrides: Partial<Domain> = {}): Domain =>
  ({
    projectId: "project-1",
    domainId: overrides.domain ?? "domain-id-1",
    domain: "example.com",
    status: "PENDING",
    verified: true,
    cname: "cname-1",
    expectedTxtRecord: "txt-1",
    domainTxtRecord: "txt-1",
    error: null,
    createdAt: new Date(Date.now() - 10 * DAY_IN_MS).toISOString(),
    updatedAt: new Date(Date.now() - 7 * DAY_IN_MS).toISOString(),
    latestBuildVirtual: null,
    ...overrides,
  }) as Domain;

const renderDomains = (
  domains: Domain[],
  newDomains = new Set<string>(),
  permit: "admin" | "view" = "admin"
) => {
  container = document.createElement("div");
  container.style.setProperty("--foreground-negative", "rgb(200, 0, 0)");
  container.style.setProperty("--foreground-secondary", "rgb(100, 100, 100)");
  document.body.appendChild(container);
  root = createRoot(container);
  const refresh = vi.fn(async () => {});
  const project = {
    id: "project-1",
    domain: "project-1",
    latestBuildVirtual: null,
    domainsVirtual: domains,
  } as unknown as Project;
  act(() => {
    authPermitStore.set(permit);
    root?.render(
      <TooltipProvider>
        <Domains
          newDomains={newDomains}
          domains={domains}
          refresh={refresh}
          project={project}
        />
      </TooltipProvider>
    );
  });
  return { refresh };
};

describe("Domains status refresh on dialog open", () => {
  test("does not refresh domains from a read-only Publish view", async () => {
    const { refresh } = renderDomains(
      [createDomain({ domain: "read-only.example.com", status: "PENDING" })],
      new Set(),
      "view"
    );

    await act(async () => {});

    expect(requests).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  test("checks verified non-ACTIVE domains and excludes ACTIVE, new, and stale UNVERIFIED domains", async () => {
    const freshUpdatedAt = new Date(Date.now() - 60_000).toISOString();
    const { refresh } = renderDomains(
      [
        createDomain({
          domain: "stale-pending.example.com",
          status: "PENDING",
        }),
        createDomain({
          domain: "stale-initializing.example.com",
          status: "INITIALIZING",
        }),
        createDomain({
          domain: "stale-error.example.com",
          status: "ERROR",
          error: "Provider error",
        }),
        createDomain({
          domain: "fresh-pending.example.com",
          status: "PENDING",
          updatedAt: freshUpdatedAt,
        }),
        createDomain({
          domain: "fresh-error.example.com",
          status: "ERROR",
          error: "Provider error",
          updatedAt: freshUpdatedAt,
        }),
        createDomain({ domain: "active.example.com", status: "ACTIVE" }),
        createDomain({
          domain: "just-added.example.com",
          status: "PENDING",
        }),
        createDomain({
          domain: "stale-unverified.example.com",
          status: "INITIALIZING",
          verified: false,
        }),
      ],
      new Set(["just-added.example.com"])
    );

    await vi.waitFor(
      () => {
        expect(requests).toHaveLength(5);
        expect(refresh).toHaveBeenCalledTimes(5);
      },
      { timeout: 10_000 }
    );
    await act(async () => {});

    expect(requests).toEqual([
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "stale-pending.example.com",
          mode: "automatic",
        },
      },
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "stale-initializing.example.com",
          mode: "automatic",
        },
      },
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "stale-error.example.com",
          mode: "automatic",
        },
      },
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "fresh-pending.example.com",
          mode: "automatic",
        },
      },
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "fresh-error.example.com",
          mode: "automatic",
        },
      },
    ]);
  });

  test("asks the server to check a fresh pending domain when Publish opens", async () => {
    const staleDomain = createDomain({
      domain: "retry-throttled.example.com",
      status: "PENDING",
    });

    const firstOpen = renderDomains([staleDomain]);
    await vi.waitFor(
      () => {
        expect(requests).toHaveLength(1);
        expect(firstOpen.refresh).toHaveBeenCalledTimes(1);
      },
      { timeout: 10_000 }
    );
    await act(async () => {});

    expect(requests).toEqual([
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "retry-throttled.example.com",
          mode: "automatic",
        },
      },
    ]);

    act(() => root?.unmount());
    root = undefined;
    container?.remove();
    container = undefined;
    requests.length = 0;

    // The server owns the cooldown, not the UI's state-change timestamp.
    const refreshedDomain = createDomain({
      domain: "retry-throttled.example.com",
      status: "PENDING",
      updatedAt: new Date().toISOString(),
    });
    const secondOpen = renderDomains([refreshedDomain]);
    await vi.waitFor(
      () => {
        expect(requests).toHaveLength(1);
        expect(secondOpen.refresh).toHaveBeenCalledTimes(1);
      },
      { timeout: 10_000 }
    );
    await act(async () => {});

    expect(requests).toEqual([
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "retry-throttled.example.com",
          mode: "automatic",
        },
      },
    ]);
  });

  test("verifies then updates status for fresh UNVERIFIED domains", async () => {
    const { refresh } = renderDomains([
      createDomain({
        domain: "unverified.example.com",
        status: "INITIALIZING",
        verified: false,
        updatedAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ]);

    await vi.waitFor(
      () => {
        expect(requests.map(({ route }) => route)).toEqual([
          "domain.verify",
          "domain.updateStatus",
        ]);
        expect(refresh).toHaveBeenCalledTimes(2);
      },
      { timeout: 10_000 }
    );
    await act(async () => {});

    expect(requests).toEqual([
      {
        route: "domain.verify",
        input: {
          projectId: "project-1",
          domainId: "unverified.example.com",
        },
      },
      {
        route: "domain.updateStatus",
        input: {
          projectId: "project-1",
          domain: "unverified.example.com",
          mode: "automatic",
        },
      },
    ]);
  });

  test("clears the loading state when automatic verification rejects", async () => {
    verifyHandler = () => Promise.reject(new Error("request failed"));
    renderDomains([
      createDomain({
        domain: "unverified.example.com",
        status: "INITIALIZING",
        verified: false,
        updatedAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ]);
    const statusIcon = container?.querySelector(
      'button[aria-label="Publish log: unverified.example.com"] svg'
    );
    expect(statusIcon).not.toBeNull();

    await vi.waitFor(
      () => {
        expect(requests).toHaveLength(1);
        expect(getComputedStyle(statusIcon!).color).toBe("rgb(200, 0, 0)");
      },
      { timeout: 10_000 }
    );
    await act(async () => {});

    expect(requests).toEqual([
      {
        route: "domain.verify",
        input: {
          projectId: "project-1",
          domainId: "unverified.example.com",
        },
      },
    ]);
  });
});
