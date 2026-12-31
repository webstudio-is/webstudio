import * as SelectPrimitive from "@radix-ui/react-select";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import "../colors/colors.css";
import { theme } from "../stitches.config";
import { Box } from "./box";
import { Select, SelectContent, SelectItem, SelectViewport } from "./select";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test.each(["light", "dark"] as const)(
  "select menu clears the trigger and separates from it in %s mode",
  async (mode) => {
    document.documentElement.dataset.colorScheme = mode;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      act(() =>
        root.render(<Select options={["Block", "Flex"]} defaultValue="Block" />)
      );
      const trigger = container.querySelector<HTMLButtonElement>("button")!;
      const bottom = trigger.getBoundingClientRect().bottom;
      await act(async () => userEvent.click(trigger));
      await vi.waitFor(() =>
        expect(document.querySelector('[role="listbox"]')).not.toBeNull()
      );
      const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
      expect(list.getBoundingClientRect().top - bottom).toBeGreaterThanOrEqual(
        4
      );
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      const brightness = (element: Element) => {
        context.fillStyle = getComputedStyle(element).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data)
          .slice(0, 3)
          .reduce((sum, channel) => sum + channel, 0);
      };
      const panel = document.createElement("div");
      panel.style.backgroundColor = "var(--background-primary)";
      document.body.append(panel);
      expect(
        mode === "light"
          ? brightness(list) < brightness(panel)
          : brightness(list) > brightness(panel)
      ).toBe(true);
      panel.remove();
    } finally {
      act(() => root.unmount());
      container.remove();
      document.documentElement.removeAttribute("data-color-scheme");
    }
  }
);

test("select menu widens to fit long option labels without manual sizing and respects the viewport", async () => {
  const container = document.createElement("div");
  container.style.width = "80px";
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        <Select
          fullWidth
          options={["Entry", "Exit", "Entry Crossing", "Exit Crossing"]}
          defaultValue="Entry"
          getDescription={(option) =>
            `Animates as the subject element passes ${option} across the scrollport with a long explanatory sentence.`
          }
        />
      )
    );
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => userEvent.click(trigger));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    );
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    const triggerWidth = trigger.getBoundingClientRect().width;
    const listRect = list.getBoundingClientRect();
    const longOption = Array.from(
      list.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent === "Entry Crossing")!;
    const lineHeight = Number.parseFloat(
      getComputedStyle(longOption).lineHeight
    );
    const optionPadding =
      Number.parseFloat(getComputedStyle(longOption).paddingTop) +
      Number.parseFloat(getComputedStyle(longOption).paddingBottom);

    expect(listRect.width).toBeGreaterThan(triggerWidth);
    // Long description should wrap instead of stretching the menu across the viewport.
    expect(listRect.width).toBeLessThan(260);
    // Long option label fits on a single line without horizontal overflow.
    expect(longOption.scrollWidth).toBeLessThanOrEqual(longOption.clientWidth);
    expect(longOption.getBoundingClientRect().height).toBeLessThanOrEqual(
      lineHeight + optionPadding + 2
    );
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("select menu keeps trigger width for short options and clamps ultra-long options to the viewport", async () => {
  const container = document.createElement("div");
  container.style.width = "180px";
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        <Select
          fullWidth
          options={["Block", "Flex"]}
          defaultValue="Block"
          getDescription={() =>
            "Displays an element as a block-level element with a long description that must wrap inside the menu."
          }
        />
      )
    );
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => userEvent.click(trigger));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    );
    const shortList = document.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(shortList.getBoundingClientRect().width).toBeCloseTo(180, 0);

    act(() =>
      root.render(
        <Select
          fullWidth
          options={["Short", "VeryLongOptionLabel ".repeat(40).trim()]}
          defaultValue="Short"
        />
      )
    );
    await vi.waitFor(() => {
      const longList = document.querySelector<HTMLElement>('[role="listbox"]')!;
      expect(longList.getBoundingClientRect().width).toBeGreaterThan(180);
    });
    const longList = document.querySelector<HTMLElement>('[role="listbox"]')!;
    const longListRect = longList.getBoundingClientRect();
    expect(longListRect.left).toBeGreaterThanOrEqual(0);
    expect(longListRect.right).toBeLessThanOrEqual(window.innerWidth);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("direct item-aligned SelectContent without position='popper' keeps natural sizing", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        <SelectPrimitive.Root defaultValue="px">
          <SelectPrimitive.Trigger style={{ width: "28px" }}>
            <SelectPrimitive.Value />
          </SelectPrimitive.Trigger>
          <SelectPrimitive.Portal>
            <SelectContent>
              <SelectViewport>
                <SelectItem value="px" text="sentence">
                  px
                </SelectItem>
                <SelectItem value="fit-content" text="sentence">
                  fit-content
                </SelectItem>
              </SelectViewport>
            </SelectContent>
          </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
      )
    );
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => userEvent.click(trigger));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    );
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    const style = getComputedStyle(list);
    expect(list.hasAttribute("data-side")).toBe(false);
    expect(style.minWidth).toBe("auto");
    expect(style.maxWidth).toBe("none");
    expect(list.getBoundingClientRect().width).toBeGreaterThan(
      trigger.getBoundingClientRect().width
    );
    const wideOption = Array.from(
      list.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent === "fit-content")!;
    expect(wideOption.scrollWidth).toBeLessThanOrEqual(wideOption.clientWidth);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("select menu widens to honor a fixed-width description box even with a narrow trigger and short options", async () => {
  const container = document.createElement("div");
  container.style.width = "102px";
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        <Select
          fullWidth
          options={["both", "backwards", "forwards", "none"]}
          defaultValue="both"
          getDescription={(option) => (
            <Box css={{ width: theme.spacing[28] }}>
              {option === "both"
                ? "The animation state is applied before and after the active period. Set if unsure whether it's In or Out"
                : "No animation is applied before or after the active period"}
            </Box>
          )}
        />
      )
    );
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => userEvent.click(trigger));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    );
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    const description = document.querySelector<HTMLElement>(
      '[data-select-description="content"]'
    )!;
    const activeDescription = description.lastElementChild as HTMLElement;
    const triggerWidth = trigger.getBoundingClientRect().width;
    const listRect = list.getBoundingClientRect();

    expect(triggerWidth).toBeCloseTo(102, 0);
    // Description sets the popup width (theme.spacing[25] = 160px + margins/borders = 170px)
    // instead of letting the 102px trigger and short options crush the description.
    expect(description.getBoundingClientRect().width).toBeCloseTo(160, 0);
    expect(listRect.width).toBeGreaterThanOrEqual(160);
    expect(listRect.width).toBeLessThan(260);
    expect(listRect.right).toBeLessThanOrEqual(window.innerWidth);
    expect(activeDescription.scrollWidth).toBeLessThanOrEqual(
      activeDescription.clientWidth
    );
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("select menu keeps narrow trigger width when no description is present, widens for descriptions, and clamps to available viewport width", async () => {
  const container = document.createElement("div");
  container.style.width = "80px";
  document.body.append(container);
  const root = createRoot(container);
  try {
    // Without a description, short options keep the 80px trigger width.
    act(() =>
      root.render(
        <Select fullWidth options={["start", "end"]} defaultValue="start" />
      )
    );
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => userEvent.click(trigger));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    );
    expect(
      document
        .querySelector<HTMLElement>('[role="listbox"]')!
        .getBoundingClientRect().width
    ).toBeCloseTo(80, 0);

    // Adding a plain-string description widens the popup to fit the description width.
    act(() =>
      root.render(
        <Select
          fullWidth
          options={["start", "end"]}
          defaultValue="start"
          getDescription={() =>
            "Distance from the top of the scroll container where animation begins"
          }
        />
      )
    );
    await vi.waitFor(() => {
      const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
      expect(list.getBoundingClientRect().width).toBeGreaterThanOrEqual(160);
    });
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(list.getBoundingClientRect().width).toBeLessThan(260);

    // Narrow available viewport width clamps both the popup and the description without overflow.
    list.style.setProperty("--radix-select-content-available-width", "120px");
    await vi.waitFor(() => {
      expect(list.getBoundingClientRect().width).toBeCloseTo(120, 0);
    });
    const clampedDesc = document.querySelector<HTMLElement>(
      '[data-select-description="content"]'
    )!.lastElementChild as HTMLElement;
    expect(clampedDesc.scrollWidth).toBeLessThanOrEqual(
      clampedDesc.clientWidth
    );
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
