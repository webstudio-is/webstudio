import { act } from "react-dom/test-utils";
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

const interceptor = createTrpcInterceptor(
  {
    GET: {
      "workspace.getPendingProjectTransfer": () => ({
        success: true,
        data: pendingTransferResponse,
      }),
      "workspace.findSharedWorkspacesByOwnerEmail": () => ({
        success: true,
        data: [],
      }),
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

const renderDialog = async (onOpenChange = vi.fn()) => {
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

const setInputValue = async (input: HTMLInputElement, value: string) => {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  await act(async () => {
    nativeSetter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

test("shows pending transfer, cancels it via notification.cancel, and allows starting a new transfer", async () => {
  pendingTransferResponse = {
    notificationId: "notif-123",
    recipientEmail: "first@example.com",
  };

  await renderDialog();

  await vi.waitFor(() => {
    const banner = document.querySelector("[data-pending-transfer]");
    expect(banner?.textContent).toContain("first@example.com");
    expect(banner?.textContent).toContain("Pending…");
  });

  expect(requests).toContainEqual({
    path: "workspace.getPendingProjectTransfer",
    input: { projectId: "proj-1" },
  });

  // Entering a recipient while a transfer is pending keeps Transfer disabled
  const emailInput = document.querySelector<HTMLInputElement>(
    "input#transfer-email"
  );
  expect(emailInput).not.toBeNull();
  await setInputValue(emailInput!, "second@example.com");

  const getTransferButton = () =>
    Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Transfer"
    );
  expect(getTransferButton()?.disabled).toBe(true);

  // Cancel the pending transfer
  const cancelButton = document.querySelector<HTMLButtonElement>(
    "[data-pending-transfer] button"
  );
  expect(cancelButton).not.toBeNull();
  pendingTransferResponse = null;
  await act(async () => cancelButton!.click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "notification.cancel",
      input: { notificationId: "notif-123" },
    });
    expect(document.querySelector("[data-pending-transfer]")).toBeNull();
  });

  // After cancellation, the Transfer button is enabled and sends a new request
  const transferButton = getTransferButton();
  expect(transferButton?.disabled).toBe(false);
  await act(async () => transferButton!.click());

  await vi.waitFor(() => {
    expect(requests).toContainEqual({
      path: "workspace.transferProject",
      input: {
        projectId: "proj-1",
        recipientEmail: "second@example.com",
        targetWorkspaceId: "ws-1",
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
    expect(document.querySelector("[data-pending-transfer]")).not.toBeNull();
  });

  // Simulate the transfer having been accepted before cancel clicked
  pendingTransferResponse = null;
  const cancelButton = document.querySelector<HTMLButtonElement>(
    "[data-pending-transfer] button"
  );
  await act(async () => cancelButton!.click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain(
      "Notification not found or already acted on"
    );
    expect(document.querySelector("[data-pending-transfer]")).toBeNull();
  });

  const pendingQueries = requests.filter(
    (r) => r.path === "workspace.getPendingProjectTransfer"
  );
  expect(pendingQueries).toHaveLength(2);
});
