import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import "../colors/colors.css";
import * as SelectPrimitive from "@radix-ui/react-select";
import { ComboboxRoot, ComboboxContent, ComboboxListbox } from "./combobox";
import { Popover, PopoverContent } from "./popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "./dropdown-menu";
import { FloatingPanel } from "./floating-panel";
import { Select, SelectContent, SelectItem, SelectViewport } from "./select";

let root: Root | undefined;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const flushEffects = async () => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

test("does not clamp height to a compact data-floating-panel-container", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 40,
        }}
      >
        <FloatingPanel
          open
          title="Images"
          content={<div style={{ height: 240, flexShrink: 0 }} />}
        >
          <button type="button" style={{ height: 28 }}>
            Choose image
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(panel.getBoundingClientRect().height).toBeGreaterThanOrEqual(240);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("does not clamp height to a compact parent dialog container", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        role="dialog"
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 100,
        }}
      >
        <FloatingPanel
          open
          title="Keyframe"
          content={<div style={{ height: 240, flexShrink: 0 }} />}
        >
          <button type="button" style={{ marginTop: 60, height: 28 }}>
            0%
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(panel.getBoundingClientRect().height).toBeGreaterThanOrEqual(240);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("shifts bottom-clamped panels up to stay within the viewport bottom without adding a scrollbar", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const triggerTop = window.innerHeight - 80;

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          width: 240,
          height: window.innerHeight,
        }}
      >
        <FloatingPanel
          open
          title="Settings"
          content={<div style={{ height: 260, flexShrink: 0 }} />}
        >
          <button
            type="button"
            style={{
              position: "absolute",
              top: triggerTop,
              left: 0,
              height: 28,
            }}
          >
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  const rect = panel.getBoundingClientRect();
  expect(rect.top).toBeLessThan(triggerTop);
  expect(rect.bottom).toBeGreaterThanOrEqual(window.innerHeight - 1);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("clamps panels within data-dialog-boundary and scrolls when taller than the boundary", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const topOffset = 40;
  const bottomOffset = 40;
  const boundaryBottom = window.innerHeight - bottomOffset;

  // Non-overflowing panel near boundary bottom shifts up to stay within
  // data-dialog-boundary (not window.innerHeight) without adding a scrollbar.
  await act(async () => {
    root?.render(
      <>
        <div
          data-dialog-boundary
          style={{
            position: "fixed",
            top: topOffset,
            left: 0,
            right: 0,
            bottom: bottomOffset,
            pointerEvents: "none",
          }}
        />
        <div
          data-floating-panel-container
          style={{
            position: "fixed",
            top: topOffset,
            right: 0,
            bottom: bottomOffset,
            width: 240,
          }}
        >
          <FloatingPanel
            open
            title="Boundary panel"
            content={<div style={{ height: 220, flexShrink: 0 }} />}
          >
            <button
              type="button"
              style={{
                position: "absolute",
                bottom: 40,
                left: 0,
                height: 28,
              }}
            >
              Open
            </button>
          </FloatingPanel>
        </div>
      </>
    );
  });
  await flushEffects();

  const shortPanel = document.querySelector<HTMLElement>(
    "[data-floating-panel]"
  )!;
  await vi.waitFor(() => {
    const rect = shortPanel.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(topOffset - 1);
    expect(rect.bottom).toBeGreaterThanOrEqual(boundaryBottom - 1);
    expect(rect.bottom).toBeLessThanOrEqual(boundaryBottom + 1);
    expect(shortPanel.scrollHeight).toBeLessThanOrEqual(
      shortPanel.clientHeight
    );
  });

  // Panel taller than the boundary stays within [topOffset, boundaryBottom] and scrolls.
  await act(async () => {
    root?.render(
      <>
        <div
          data-dialog-boundary
          style={{
            position: "fixed",
            top: topOffset,
            left: 0,
            right: 0,
            bottom: bottomOffset,
            pointerEvents: "none",
          }}
        />
        <div
          data-floating-panel-container
          style={{
            position: "fixed",
            top: topOffset,
            right: 0,
            bottom: bottomOffset,
            width: 240,
          }}
        >
          <FloatingPanel
            key="long"
            open
            title="Long panel"
            content={<div style={{ height: 2000, flexShrink: 0 }} />}
          >
            <button
              type="button"
              style={{ position: "absolute", top: 100, left: 0, height: 28 }}
            >
              Open
            </button>
          </FloatingPanel>
        </div>
      </>
    );
  });
  await flushEffects();

  const longPanel = document.querySelector<HTMLElement>(
    "[data-floating-panel]"
  )!;
  await vi.waitFor(() => {
    const rect = longPanel.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(topOffset - 1);
    expect(rect.bottom).toBeLessThanOrEqual(boundaryBottom + 1);
    expect(longPanel.scrollHeight).toBeGreaterThan(longPanel.clientHeight);
  });
});

test("shifts upward to stay within the viewport bottom when content grows after opening", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  let expandContent: (() => void) | undefined;

  const GrowablePanel = () => {
    const [expanded, setExpanded] = useState(false);
    expandContent = () => setExpanded(true);
    return (
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          width: 240,
          height: window.innerHeight,
        }}
      >
        <FloatingPanel
          open
          title="Growable"
          content={
            <div style={{ height: expanded ? 300 : 80, flexShrink: 0 }} />
          }
        >
          <button
            type="button"
            style={{
              position: "absolute",
              top: window.innerHeight - 160,
              left: 0,
              height: 28,
            }}
          >
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  };

  await act(async () => {
    root?.render(<GrowablePanel />);
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  const initialTop = panel.getBoundingClientRect().top;

  await act(async () => {
    expandContent?.();
  });
  await flushEffects();

  await vi.waitFor(() => {
    const rect = panel.getBoundingClientRect();
    expect(rect.top).toBeLessThan(initialTop);
    expect(rect.bottom).toBeGreaterThanOrEqual(window.innerHeight - 1);
    expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
  });
});

test("preserves explicit height prop without clamping to automatic maxHeight", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 40,
        }}
      >
        <FloatingPanel
          open
          title="Fixed height"
          height={220}
          content={<div style={{ height: 500, flexShrink: 0 }} />}
        >
          <button type="button" style={{ height: 28 }}>
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(Math.round(panel.getBoundingClientRect().height)).toBe(220);
});

test("keeps panel open when selecting from a portalled Select listbox but closes on inline outside listbox", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const onOpenChange = vi.fn();

  const ControlledPanel = () => {
    const [open, setOpen] = useState(true);
    const [value, setValue] = useState("a");
    return (
      <>
        <div role="listbox" aria-label="External inline listbox">
          <div role="option" aria-selected="false" data-testid="inline-option">
            External option
          </div>
        </div>
        <div
          data-floating-panel-container
          style={{
            position: "fixed",
            top: 40,
            right: 0,
            width: 240,
            height: 400,
          }}
        >
          <FloatingPanel
            open={open}
            onOpenChange={(nextOpen) => {
              onOpenChange(nextOpen);
              setOpen(nextOpen);
            }}
            title="Select host"
            content={
              <Select
                options={["a", "b"]}
                value={value}
                onChange={setValue}
                aria-label="Test select"
              />
            }
          >
            <button type="button">Open</button>
          </FloatingPanel>
        </div>
      </>
    );
  };

  await act(async () => {
    root?.render(<ControlledPanel />);
  });
  await flushEffects();

  // Open the portalled Select inside FloatingPanel and interact with its listbox option
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Test select"]'
  )!;
  await act(async () => {
    trigger.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      })
    );
    trigger.click();
  });
  await flushEffects();

  const popperListbox = document.querySelector<HTMLElement>(
    '[data-radix-popper-content-wrapper] [role="listbox"]'
  );
  expect(popperListbox).not.toBeNull();

  await act(async () => {
    popperListbox!.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      })
    );
  });
  await flushEffects();

  expect(onOpenChange).not.toHaveBeenCalledWith(false);
  expect(document.querySelector("[data-floating-panel]")).not.toBeNull();

  // Close the Select popup with Escape, then click an inline outside listbox -> closes FloatingPanel
  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
  });
  await flushEffects();

  const inlineOption = document.querySelector<HTMLElement>(
    '[data-testid="inline-option"]'
  )!;
  await act(async () => {
    inlineOption.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      })
    );
  });
  await flushEffects();

  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("keeps panel open when selecting from an item-aligned SelectContent listbox (UnitSelect pattern)", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const onOpenChange = vi.fn();
  const onValueChange = vi.fn();

  const ItemAlignedSelectHost = () => {
    const [open, setOpen] = useState(true);
    const [unit, setUnit] = useState("ms");
    const [selectOpen, setSelectOpen] = useState(false);

    return (
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 40,
          right: 0,
          width: 240,
          height: 400,
        }}
      >
        <FloatingPanel
          open={open}
          onOpenChange={(nextOpen) => {
            onOpenChange(nextOpen);
            setOpen(nextOpen);
          }}
          title="Unit host"
          content={
            <SelectPrimitive.Root
              value={unit}
              open={selectOpen}
              onOpenChange={setSelectOpen}
              onValueChange={(nextUnit) => {
                onValueChange(nextUnit);
                setUnit(nextUnit);
              }}
            >
              <SelectPrimitive.Trigger aria-label="Unit selector">
                <SelectPrimitive.Value>{unit}</SelectPrimitive.Value>
              </SelectPrimitive.Trigger>
              <SelectPrimitive.Portal>
                <SelectContent>
                  <SelectViewport>
                    <SelectItem value="ms">ms</SelectItem>
                    <SelectItem value="s">s</SelectItem>
                  </SelectViewport>
                </SelectContent>
              </SelectPrimitive.Portal>
            </SelectPrimitive.Root>
          }
        >
          <button type="button">Open</button>
        </FloatingPanel>
      </div>
    );
  };

  await act(async () => {
    root?.render(<ItemAlignedSelectHost />);
  });
  await flushEffects();

  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Unit selector"]'
  )!;
  await act(async () => userEvent.click(trigger));
  await flushEffects();

  const listbox = document.querySelector<HTMLElement>('[role="listbox"]');
  expect(listbox).not.toBeNull();
  // Verify item-aligned SelectContent does NOT render a popper wrapper
  expect(listbox!.closest("[data-radix-popper-content-wrapper]")).toBeNull();
  expect(listbox!.querySelector("[data-radix-select-viewport]")).not.toBeNull();

  const secondsOption = Array.from(
    listbox!.querySelectorAll<HTMLElement>('[role="option"]')
  ).find((option) => option.textContent === "s");
  expect(secondsOption).toBeDefined();

  await act(async () => userEvent.click(secondsOption!));
  await flushEffects();

  expect(onValueChange).toHaveBeenCalledWith("s");
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
  expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
});

test("nested panels, popovers and menus separate at every depth across portals", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const options = (
    <DropdownMenu open modal={false}>
      <DropdownMenuContent data-layer="menu">
        <DropdownMenuSub open>
          <DropdownMenuSubTrigger>Options</DropdownMenuSubTrigger>
          <DropdownMenuSubContent data-layer="submenu">
            Item
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const settings = (
    <FloatingPanel
      open
      title="Animation settings"
      content={
        <>
          <Popover open>
            <PopoverContent data-layer="popover">{options}</PopoverContent>
          </Popover>
          <ComboboxRoot open modal={false}>
            <ComboboxContent>
              <ComboboxListbox role="listbox" />
            </ComboboxContent>
          </ComboboxRoot>
        </>
      }
    />
  );
  await act(async () => {
    root?.render(
      <FloatingPanel
        open
        title="Fade in"
        titleSuffix={settings}
        content={null}
      />
    );
  });
  await flushEffects();

  const panels = document.querySelectorAll("[data-floating-panel]");
  expect(panels).toHaveLength(2);
  const listbox = document.querySelector('[role="listbox"]')!;
  const popover = document.querySelector('[data-layer="popover"]')!;
  const surfaces = [
    ...panels,
    popover,
    document.querySelector('[data-layer="menu"]')!,
    document.querySelector('[data-layer="submenu"]')!,
  ];
  const canvas = document.createElement("canvas").getContext("2d")!;
  const rootElement = document.documentElement;
  const previous = rootElement.dataset.colorScheme;
  try {
    for (const mode of ["light", "dark"]) {
      rootElement.dataset.colorScheme = mode;
      expect(getComputedStyle(listbox).backgroundColor).toBe(
        getComputedStyle(popover).backgroundColor
      );
      const tones = surfaces.map((surface) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = getComputedStyle(surface).backgroundColor;
        canvas.fillRect(0, 0, 1, 1);
        const [red, , , alpha] = canvas.getImageData(0, 0, 1, 1).data;
        expect(alpha).toBe(255);
        return red;
      });
      for (let index = 1; index < tones.length; index++) {
        const difference = tones[index] - tones[index - 1];
        expect(
          mode === "light" ? -difference : difference,
          `${mode} ${tones}`
        ).toBeGreaterThan(0);
      }
    }
  } finally {
    if (previous === undefined) {
      delete rootElement.dataset.colorScheme;
    } else {
      rootElement.dataset.colorScheme = previous;
    }
  }
});
