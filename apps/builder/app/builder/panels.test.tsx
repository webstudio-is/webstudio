import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { page, userEvent } from "@vitest/browser/context";
import { beforeAll, expect, test } from "vitest";
import "@webstudio-is/design-system/global.css";
import { TooltipProvider } from "@webstudio-is/design-system";
import { $builderMode, $isStyleManagerOpen } from "~/shared/nano-states";
import { Sidebar } from "./panels.stories";

beforeAll(() => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  };
});

test("the paintbrush opens Style manager after Navigator and preserves the active panel", async () => {
  const host = document.createElement("div");
  const previous = document.createElement("button");
  document.body.appendChild(previous);
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <Sidebar />
        </TooltipProvider>
      )
    );
    const navigator = page.getByRole("tab", { name: "Navigator" });
    const brush = page.getByRole("button", { name: "Style manager" });
    expect(brush.element().getAttribute("aria-haspopup")).toBe("dialog");
    expect(brush.element().hasAttribute("aria-controls")).toBe(false);
    expect(brush.element().hasAttribute("aria-selected")).toBe(false);
    const buttons = Array.from(
      navigator.element().closest("[role=tablist]")!.querySelectorAll("button")
    );
    expect(
      buttons[buttons.indexOf(navigator.element() as HTMLButtonElement) + 1]
    ).toBe(brush.element());
    if (navigator.element().getAttribute("aria-selected") !== "true") {
      await act(async () => navigator.click());
    }
    expect(navigator.element().getAttribute("aria-selected")).toBe("true");
    act(() => (navigator.element() as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{ArrowDown}"));
    expect(document.activeElement).toBe(brush.element());
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(
      page.getByRole("dialog", { name: "Style manager" }).elements()
    ).toHaveLength(1);
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect.poll(() => $isStyleManagerOpen.get()).toBe(false);
    await expect
      .poll(() => document.activeElement === brush.element())
      .toBe(true);
    expect(navigator.element().getAttribute("aria-selected")).toBe("true");
    await act(async () => navigator.click());
    expect(navigator.element().getAttribute("aria-selected")).toBe("false");
    await act(async () => navigator.click());
    expect(navigator.element().getAttribute("aria-selected")).toBe("true");
    const assets = page.getByRole("tab", { name: "Assets" });
    await act(async () => assets.click());
    expect(assets.element().getAttribute("aria-selected")).toBe("true");
    act(() => (assets.element() as HTMLElement).focus());
    await act(async () => userEvent.keyboard("{ArrowUp}"));
    expect(document.activeElement).toBe(brush.element());
    await act(async () => userEvent.keyboard("{Shift>}{Tab}{/Shift}"));
    expect(document.activeElement).toBe(previous);
    act(() => $builderMode.set("content"));
    expect(brush.elements()).toHaveLength(0);
    act(() => $builderMode.set("preview"));
    expect(brush.elements()).toHaveLength(0);
  } finally {
    act(() => root.unmount());
    $isStyleManagerOpen.set(false);
    previous.remove();
    host.remove();
  }
});
