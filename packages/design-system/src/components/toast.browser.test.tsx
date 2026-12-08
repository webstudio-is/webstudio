import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import hotToast from "react-hot-toast/headless";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "@vitest/browser/context";
import "../colors/colors.css";
import { Toaster, toast } from "./toast";
import { TooltipProvider } from "./tooltip";

let root: Root | undefined;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(async () => {
  act(() => {
    toast.dismiss();
    hotToast.remove();
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("Clear all appears below multiple visible toasts and dismisses them", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <TooltipProvider>
        <Toaster />
      </TooltipProvider>
    );
  });
  await act(async () => {
    toast.info("First notification");
    toast.info("Second notification");
  });
  await new Promise((resolve) => setTimeout(resolve, 300));

  const clearAll = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Clear all"
  );
  expect(clearAll).toBeDefined();

  const visibleToasts = Array.from(
    document.querySelectorAll<HTMLElement>('li[data-state="open"]')
  ).filter((item) =>
    ["First notification", "Second notification"].some((message) =>
      item.textContent?.includes(message)
    )
  );
  expect(visibleToasts).toHaveLength(2);
  const lastToastBottom = Math.max(
    ...visibleToasts.map((item) => item.getBoundingClientRect().bottom)
  );
  expect(clearAll!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    lastToastBottom
  );

  await act(async () => {
    await page.elementLocator(clearAll!).click();
    await new Promise((resolve) => setTimeout(resolve, 1500));
  });

  const remainingVisibleToasts = Array.from(
    document.querySelectorAll<HTMLElement>('li[data-state="open"]')
  ).filter((item) =>
    ["First notification", "Second notification"].some((message) =>
      item.textContent?.includes(message)
    )
  );
  expect(remainingVisibleToasts).toHaveLength(0);
});

test("Copy button copies custom copyText, falls back to displayed text, and clears stale copyText on id update", async () => {
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <TooltipProvider>
        <Toaster />
      </TooltipProvider>
    );
  });

  // 1. Custom copyText without changing displayed content
  await act(async () => {
    toast.success(<>The project has been successfully published.</>, {
      id: "publish-status",
      duration: Number.POSITIVE_INFINITY,
      copyText: "https://example.com/about",
    });
  });

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain(
      "The project has been successfully published."
    );
  });

  const copyButton = page.getByRole("button", { name: "Copy to clipboard" });
  await expect.element(copyButton).toBeVisible();
  await copyButton.click();

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenLastCalledWith("https://example.com/about");
  });

  // 2. Updating the same toast id without copyText clears stale copyText
  await act(async () => {
    toast.error("Publish failed", {
      id: "publish-status",
      duration: Number.POSITIVE_INFINITY,
    });
  });

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Publish failed");
  });

  await copyButton.click();

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenLastCalledWith("Publish failed");
  });

  // 3. New toast without copyText falls back to displayed text
  await act(async () => {
    hotToast.remove();
  });
  await act(async () => {
    toast.success("Project saved successfully", {
      duration: Number.POSITIVE_INFINITY,
    });
  });

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Project saved successfully");
  });

  await copyButton.click();

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenLastCalledWith("Project saved successfully");
  });
});
