import { Section as Space } from "../space/space";
import { InsetControl } from "../position/inset-control";
import { ReadonlyProvider } from "../../shared/readonly";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import { InputPopover } from "./input-popover";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("clearing spacing keeps the input focused instead of exposing canvas shortcuts", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let closes = 0;
  const Harness = () => {
    const [open, setOpen] = useState(true);
    return (
      <TooltipProvider>
        <InputPopover
          styleSource="local"
          property="paddingTop"
          value={{ type: "unit", value: 200, unit: "px" }}
          isOpen={open}
          activeProperties={["paddingTop"]}
          onClose={() => {
            closes += 1;
            setOpen(false);
          }}
        />
      </TooltipProvider>
    );
  };
  try {
    act(() => root.render(<Harness />));
    await vi.waitFor(() =>
      expect(document.querySelector('input[name="paddingTop"]')).not.toBeNull()
    );
    const input = document.querySelector<HTMLInputElement>(
      'input[name="paddingTop"]'
    )!;
    await userEvent.fill(input, "");
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(closes).toBe(0);
    expect(document.activeElement).toBe(input);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test.each(["light", "dark"] as const)(
  "spacing popover uses the floating surface in %s mode",
  async (mode) => {
    document.documentElement.dataset.colorScheme = mode;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          <TooltipProvider>
            <InputPopover
              styleSource="local"
              property="paddingTop"
              value={{ type: "unit", value: 20, unit: "px" }}
              isOpen
              activeProperties={["paddingTop"]}
              onClose={() => {}}
            />
          </TooltipProvider>
        )
      );
      await vi.waitFor(() =>
        expect(document.querySelector('[role="dialog"]')).not.toBeNull()
      );
      const reference = document.createElement("div");
      reference.style.background = "var(--background-floating-raised)";
      document.body.append(reference);
      expect(
        getComputedStyle(document.querySelector('[role="dialog"]')!)
          .backgroundColor
      ).toBe(getComputedStyle(reference).backgroundColor);
      reference.remove();
    } finally {
      act(() => root.unmount());
      container.remove();
      document.documentElement.removeAttribute("data-color-scheme");
    }
  }
);

test.each([
  [Space, "margin-left", 8],
  [InsetControl, "left", 4],
] as const)(
  "diagram %# opens the side next to the hovered value and restores focus",
  async (Diagram, property, count) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const render = (readonly: boolean) =>
      act(() =>
        root.render(
          <TooltipProvider>
            <ReadonlyProvider value={readonly}>
              <Diagram />
            </ReadonlyProvider>
          </TooltipProvider>
        )
      );
    try {
      render(true);
      expect(
        container.querySelector('[aria-disabled="true"][tabindex="-1"]')
      ).not.toBeNull();
      render(false);
      const layout = container.querySelector<HTMLElement>('div[tabindex="0"]')!;
      expect(layout.querySelectorAll("button")).toHaveLength(count);
      await userEvent.hover(layout.querySelectorAll("button")[1]);
      act(() => layout.focus());
      await userEvent.keyboard("{ArrowRight}{Enter}");
      await vi.waitFor(() =>
        expect(document.activeElement?.getAttribute("name")).toBe(property)
      );
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(document.activeElement).toBe(layout));
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  }
);
