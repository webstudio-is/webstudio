import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { Select } from "./select";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("Home and End scroll the select viewport while the description stays outside", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    const options = Array.from({ length: 40 }, (_, i) => String(i));
    await act(async () => {
      root.render(
        <Select
          open
          options={options}
          defaultValue="0"
          getDescription={(value) => value}
        />
      );
    });
    const viewport = document.querySelector<HTMLElement>(
      "[data-radix-select-viewport]"
    )!;
    const items = viewport.querySelectorAll('[role="option"]');
    const description = document.querySelector(
      '[data-select-description="content"]'
    );
    expect(description).not.toBeNull();
    expect(viewport.contains(description)).toBe(false);
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
    for (const [key, index] of [
      ["End", options.length - 1],
      ["Home", 0],
    ] as const) {
      await act(async () => {
        viewport.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true })
        );
        await vi.waitFor(() =>
          expect(document.activeElement).toBe(items[index])
        );
      });
      if (key === "End") {
        expect(viewport.scrollTop).toBeGreaterThan(0);
      } else {
        expect(viewport.scrollTop).toBe(0);
      }
    }
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
