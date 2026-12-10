import { act } from "react-dom/test-utils";
import { page } from "@vitest/browser/context";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createBrowserTestRenderer } from "~/shared/test-utils";
import { createTrpcInterceptor } from "~/shared/trpc/trpc-test-utils";

const requests: Array<{ path: string; input: unknown }> = [];

let pendingTransferResponse: {
  notificationId: string;
  recipientEmail: string;
} | null = null;
let cancelResponse: { success: true } | { success: false; error: string } = {
  success: true,
};
type SharedWorkspacesResult =
  | { success: true; data: Array<{ id: string; name: string }> }
  | { success: false; error: string };

let sharedWorkspacesHandler: (
  input: unknown
) => SharedWorkspacesResult | Promise<SharedWorkspacesResult> = () => ({
  success: true,
  data: [],
});

const interceptor = createTrpcInterceptor(
  {
    GET: {
      "workspace.getPendingProjectTransfer": () => ({
        success: true,
        data: pendingTransferResponse,
      }),
      "workspace.findSharedWorkspacesByOwnerEmail": (input) =>
        sharedWorkspacesHandler(input),
    },
    POST: {
      "notification.cancel": () => cancelResponse,
      "workspace.transferProject": () => ({ success: true }),
    },
  },
  (path, input) => requests.push({ path, input })
);

let renderer: ReturnType<typeof createBrowserTestRenderer>;
let TransferProjectDialog: typeof import("./transfer-project-dialog").TransferProjectDialog;
let $user: typeof import("~/shared/nano-states").$user;
let $workspaces: typeof import("~/shared/nano-states").$workspaces;

beforeAll(async () => {
  vi.resetModules();
  interceptor.start();
  ({ $user, $workspaces } = await import("~/shared/nano-states"));
  ({ TransferProjectDialog } = await import("./transfer-project-dialog"));
  const { updateCsrfToken } = await import("~/shared/csrf.client");
  updateCsrfToken("test-token");
});

beforeEach(() => {
  requests.length = 0;
  pendingTransferResponse = null;
  cancelResponse = { success: true };
  sharedWorkspacesHandler = () => ({ success: true, data: [] });
  $user.set({
    id: "owner-1",
    email: "owner@example.com",
    username: "owner",
    image: null,
    provider: null,
    projectsTags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  $workspaces.set([
    {
      id: "ws-1",
      name: "My workspace",
      isDefault: true,
      role: "own",
    },
  ]);
  renderer = createBrowserTestRenderer();
});

afterEach(() => renderer.unmount());

afterAll(() => interceptor.stop());

const renderDialog = async () => {
  const onOpenChange = vi.fn();
  const router = createMemoryRouter(
    [
      {
        path: "/dashboard",
        element: (
          <TooltipProvider>
            <TransferProjectDialog
              isOpen={true}
              onOpenChange={onOpenChange}
              projectId="proj-1"
              title="Marketing Site"
            />
          </TooltipProvider>
        ),
      },
    ],
    { initialEntries: ["/dashboard"] }
  );
  await renderer.render(<RouterProvider router={router} />);
  return { onOpenChange };
};

test("shows only pending cancellation view, cancels it via notification.cancel, and switches to the transfer form", async () => {
  pendingTransferResponse = {
    notificationId: "notif-123",
    recipientEmail: "first@example.com",
  };

  await renderDialog();

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("first@example.com");
    expect(document.body.textContent).toContain(
      "A transfer is already pending for this project. Cancel it first."
    );
  });

  expect(requests).toContainEqual({
    path: "workspace.getPendingProjectTransfer",
    input: { projectId: "proj-1" },
  });

  // Dedicated cancellation view: no Pending label and no transfer form controls
  expect(document.body.textContent).not.toContain("Pending");
  expect(page.getByLabelText("Recipient").query()).toBeNull();
  expect(page.getByRole("button", { name: "Move" }).query()).toBeNull();
  expect(page.getByRole("button", { name: "Transfer" }).query()).toBeNull();

  // Cancel the pending transfer
  pendingTransferResponse = null;
  await act(async () => page.getByRole("button", { name: "Cancel" }).click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "notification.cancel",
      input: { notificationId: "notif-123" },
    });
    expect(document.body.textContent).not.toContain("first@example.com");
    expect(page.getByLabelText("Recipient").query()).not.toBeNull();
  });

  // After cancellation, the normal transfer form appears and sends a new request
  await act(async () =>
    page.getByLabelText("Recipient").fill("second@example.com")
  );
  const transferButton = page.getByRole("button", { name: "Transfer" });
  expect(transferButton.element()).toHaveProperty("disabled", false);
  await act(async () => transferButton.click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "second@example.com",
      },
    });
  });
});

test("surfaces error and refreshes pending transfer when cancel loses a race", async () => {
  pendingTransferResponse = {
    notificationId: "notif-race",
    recipientEmail: "recipient@example.com",
  };
  cancelResponse = {
    success: false,
    error: "Notification not found or already acted on",
  };

  await renderDialog();

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("recipient@example.com");
  });
  expect(page.getByLabelText("Recipient").query()).toBeNull();

  // Simulate the transfer having been accepted before cancel clicked
  pendingTransferResponse = null;
  await act(async () => page.getByRole("button", { name: "Cancel" }).click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain(
      "Notification not found or already acted on"
    );
    expect(document.body.textContent).not.toContain("recipient@example.com");
    expect(page.getByLabelText("Recipient").query()).not.toBeNull();
  });

  const pendingQueries = requests.filter(
    (r) => r.path === "workspace.getPendingProjectTransfer"
  );
  expect(pendingQueries).toHaveLength(2);
});

test("email-only transfer omits pre-selected own workspace and hides sender workspaces while loading", async () => {
  sharedWorkspacesHandler = () => new Promise(() => {});

  const { onOpenChange } = await renderDialog();

  // Sender's own workspace is shown before an email is entered
  expect(
    page.getByRole("button", { name: /My workspace/ }).query()
  ).not.toBeNull();

  await act(async () =>
    page.getByLabelText("Recipient").fill("recipient@example.com")
  );

  // Sender workspaces are hidden while the recipient lookup is pending
  expect(
    page.getByRole("button", { name: /My workspace|Select workspace/ }).query()
  ).toBeNull();

  await act(async () => page.getByRole("button", { name: "Transfer" }).click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "recipient@example.com",
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

test("hides sender workspaces and allows email-only transfer when recipient lookup fails", async () => {
  sharedWorkspacesHandler = () => ({
    success: false,
    error: "Lookup failed",
  });

  const { onOpenChange } = await renderDialog();

  await act(async () =>
    page.getByLabelText("Recipient").fill("recipient@example.com")
  );

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.findSharedWorkspacesByOwnerEmail",
      input: { email: "recipient@example.com" },
    });
  });

  expect(
    page.getByRole("button", { name: /My workspace|Select workspace/ }).query()
  ).toBeNull();

  await act(async () => page.getByRole("button", { name: "Transfer" }).click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "recipient@example.com",
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

test("sends targetWorkspaceId when a recipient workspace is explicitly selected", async () => {
  sharedWorkspacesHandler = () => ({
    success: true,
    data: [{ id: "ws-recipient", name: "Recipient Team" }],
  });

  await renderDialog();

  await act(async () =>
    page.getByLabelText("Recipient").fill("recipient@example.com")
  );

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain(
      "Their workspaces you have access to"
    );
  });

  await act(async () =>
    page.getByRole("button", { name: /Select workspace/ }).click()
  );
  await act(async () =>
    page.getByRole("menuitemradio", { name: "Recipient Team" }).click()
  );
  await act(async () => page.getByRole("button", { name: "Transfer" }).click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "recipient@example.com",
        targetWorkspaceId: "ws-recipient",
      },
    });
  });
});

test("ignores late lookup response for previous recipient and keeps current recipient workspace selected", async () => {
  let resolveLookupA: ((value: SharedWorkspacesResult) => void) | undefined;
  sharedWorkspacesHandler = (input) => {
    const email = (input as { email?: string })?.email;
    if (email === "a@example.com") {
      return new Promise((resolve) => {
        resolveLookupA = resolve;
      });
    }
    return {
      success: true,
      data: [{ id: "ws-b", name: "B Workspace" }],
    };
  };

  await renderDialog();

  // Start lookup for recipient A and wait for its request to be in flight
  await act(async () => page.getByLabelText("Recipient").fill("a@example.com"));
  await vi.waitFor(() => {
    expect(resolveLookupA).toBeDefined();
  });

  // Switch to recipient B and select B's workspace
  await act(async () => page.getByLabelText("Recipient").fill("b@example.com"));
  await vi.waitFor(() => {
    expect(
      page.getByRole("button", { name: /Select workspace/ }).query()
    ).not.toBeNull();
  });
  await act(async () =>
    page.getByRole("button", { name: /Select workspace/ }).click()
  );
  await act(async () =>
    page.getByRole("menuitemradio", { name: "B Workspace" }).click()
  );

  // Resolve A's lookup late and let the HTTP response settle — must not overwrite B
  await act(async () => {
    resolveLookupA!({
      success: true,
      data: [{ id: "ws-a", name: "A Workspace" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  expect(
    page.getByRole("button", { name: /B Workspace/ }).query()
  ).not.toBeNull();
  expect(document.body.textContent).not.toContain("A Workspace");

  await act(async () => page.getByRole("button", { name: "Transfer" }).click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "b@example.com",
        targetWorkspaceId: "ws-b",
      },
    });
  });
});
