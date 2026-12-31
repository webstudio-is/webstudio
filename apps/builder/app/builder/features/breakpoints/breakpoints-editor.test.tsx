import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createDefaultPages } from "@webstudio-is/project-build";
import { $breakpoints, $pages } from "~/shared/sync/data-stores";
import {
  $selectedBreakpoint,
  $selectedBreakpointId,
} from "~/shared/nano-states/breakpoints";
import { registerContainers } from "~/shared/sync/sync-stores";
import { BreakpointsEditor, __testing__ } from "./breakpoints-editor";
import { BreakpointsMenu } from "./breakpoints-menu";
import { BreakpointsSelector } from "./breakpoints-selector";

const { BreakpointEditorItem } = __testing__;
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test.each([
  ["enter", "899", 899],
  ["tab", "899px", 899],
  ["click", "899", 899],
  ["enter", "", 0],
  ["tab", "-1", 0],
] as const)(
  "keeps the breakpoint draft until %s commits %s",
  async (commit, text, expected) => {
    const onChangeComplete = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          <TooltipProvider>
            <BreakpointEditorItem
              breakpoint={{ id: "tablet", label: "Tablet", maxWidth: 991 }}
              onChangeComplete={onChangeComplete}
              onDelete={() => {}}
            />
          </TooltipProvider>
        )
      );
      const input = container.querySelector<HTMLInputElement>(
        '[aria-label="Breakpoint width"]'
      )!;
      await act(async () => {
        await userEvent.fill(input, "8");
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 650));
      });
      expect(onChangeComplete).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(input);
      await act(async () => {
        await userEvent.fill(input, text);
      });
      await act(async () => {
        if (commit === "click") {
          await userEvent.click(
            container.querySelector<HTMLInputElement>(
              'input[placeholder="Breakpoint name"]'
            )!
          );
        } else {
          await userEvent.keyboard(commit === "enter" ? "{Enter}" : "{Tab}");
        }
      });
      expect(onChangeComplete).toHaveBeenLastCalledWith({
        id: "tablet",
        label: "Tablet",
        maxWidth: expected,
      });
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  }
);

test("cancels a width draft on Escape, external updates and custom conditions", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onChangeComplete = vi.fn();
  const render = (values: { maxWidth: number } | { condition: string }) =>
    act(() =>
      root.render(
        <TooltipProvider>
          <BreakpointEditorItem
            breakpoint={{ id: "tablet", label: "Tablet", ...values }}
            onChangeComplete={onChangeComplete}
            onDelete={() => {}}
          />
        </TooltipProvider>
      )
    );
  try {
    render({ maxWidth: 991 });
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="Breakpoint width"]'
    )!;
    const edit = () =>
      act(async () => {
        await userEvent.fill(input, "800");
      });
    await edit();
    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });
    expect.soft(input.value).toBe("991");
    await edit();
    render({ maxWidth: 0 });
    expect.soft(input.value).toBe("0");
    await edit();
    render({ condition: "orientation:portrait" });
    expect(input.disabled).toBe(true);
    expect.soft(input.value).toBe("0");
    render({ maxWidth: 0 });
    expect(input.value).toBe("0");
    expect(onChangeComplete).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test.each([
  ["Max width", { minWidth: 768 }, { maxWidth: 768 }],
  ["Min width", { maxWidth: 991 }, { minWidth: 991 }],
] as const)(
  "saves a breakpoint when switching to %s",
  async (option, original, expected) => {
    const onChangeComplete = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          <TooltipProvider>
            <BreakpointEditorItem
              breakpoint={{ id: "tablet", label: "Tablet", ...original }}
              onChangeComplete={onChangeComplete}
              onDelete={() => {}}
            />
          </TooltipProvider>
        )
      );
      await act(async () => {
        await userEvent.click(container.querySelector('[role="combobox"]')!);
      });
      await act(async () => {
        await userEvent.click(
          Array.from(
            document.querySelectorAll<HTMLElement>('[role="option"]')
          ).find((element) => element.textContent === option)!
        );
      });
      expect(onChangeComplete).toHaveBeenLastCalledWith({
        id: "tablet",
        label: "Tablet",
        ...expected,
      });
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  }
);

registerContainers();

test("shows both imported bounds in the menu and selector tooltip", async () => {
  const previous = $breakpoints.get();
  const selected = $selectedBreakpointId.get();
  const range = { id: "range", label: "Tablet", minWidth: 768, maxWidth: 1024 };
  const breakpoints = new Map([[range.id, range]]);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    $breakpoints.set(breakpoints);
    $selectedBreakpointId.set(range.id);
    act(() =>
      root.render(
        <TooltipProvider delayDuration={0}>
          <BreakpointsSelector />
        </TooltipProvider>
      )
    );
    await act(
      async () => await userEvent.hover(container.querySelector("button")!)
    );
    await vi.waitFor(() => {
      expect(document.querySelector('[role="tooltip"]')).toBeTruthy();
    });
    expect
      .soft(document.querySelector('[role="tooltip"]')?.textContent)
      .toContain("768px–1024px");
    act(() =>
      root.render(
        <BreakpointsMenu
          breakpoints={breakpoints}
          selectedBreakpoint={range}
          open
          triggerOpen
          onOpenChange={() => {}}
          onEditClick={() => {}}
        />
      )
    );
    expect(
      document.querySelector('[role="menuitemcheckbox"]')?.textContent
    ).toContain("768–1024 PX");
  } finally {
    act(() => root.unmount());
    container.remove();
    $breakpoints.set(previous);
    $selectedBreakpointId.set(selected);
  }
});

test("falls back to the base when a selected breakpoint disappears after a custom condition", () => {
  const previous = $breakpoints.get();
  const selected = $selectedBreakpointId.get();
  try {
    $breakpoints.set(
      new Map([
        [
          "motion",
          {
            id: "motion",
            label: "Motion",
            condition: "prefers-reduced-motion:reduce",
          },
        ],
        ["base", { id: "base", label: "Base" }],
      ])
    );
    $selectedBreakpointId.set("deleted");
    expect($selectedBreakpoint.get()?.id).toBe("base");
  } finally {
    $breakpoints.set(previous);
    $selectedBreakpointId.set(selected);
  }
});

test("creating a breakpoint keeps focus and order until the editor reopens, and saves once", async () => {
  const previous = $breakpoints.get();
  const pages = $pages.get();
  $pages.set(createDefaultPages({ rootInstanceId: "body" }));
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["desktop", { id: "desktop", label: "Desktop", minWidth: 1200 }],
    ])
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (open: boolean) =>
    act(() =>
      root.render(
        <TooltipProvider>
          <BreakpointsEditor open={open} onDelete={() => {}}>
            <button>Open</button>
          </BreakpointsEditor>
        </TooltipProvider>
      )
    );
  const names = () =>
    Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input[placeholder="Breakpoint name"]'
      ),
      (input) => input.value
    );
  try {
    render(true);
    await act(async () => {
      await userEvent.click(
        document.querySelector('[aria-label="Add breakpoint"]')!
      );
    });
    const name = document.querySelector<HTMLInputElement>(
      'input[placeholder="Breakpoint name"]'
    )!;
    const width = document.querySelector<HTMLInputElement>(
      '[aria-label="Breakpoint width"]'
    )!;
    await act(async () => {
      await userEvent.fill(name, "Tablet");
    });
    await act(async () => {
      await userEvent.click(width);
    });
    expect.soft(names()).toEqual(["Tablet", "Desktop"]);
    expect.soft(document.activeElement === width).toBe(true);
    await act(async () => {
      await userEvent.fill(width, "768");
    });
    await act(async () => {
      await userEvent.keyboard("{Enter}");
    });
    render(false);
    expect($breakpoints.get().size).toBe(3);
    expect([...$breakpoints.get().values()]).toContainEqual(
      expect.objectContaining({ label: "Tablet", minWidth: 768 })
    );
    render(true);
    expect(names()).toEqual(["Desktop", "Tablet"]);
  } finally {
    act(() => root.unmount());
    container.remove();
    $breakpoints.set(previous);
    $pages.set(pages);
  }
});

test("keeps both imported bounds on rename and edits each independently", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onChangeComplete = vi.fn();
  const breakpoint = {
    id: "range",
    label: "Range",
    minWidth: 768,
    maxWidth: 991,
  };
  try {
    act(() =>
      root.render(
        <TooltipProvider>
          <BreakpointEditorItem
            breakpoint={breakpoint}
            onChangeComplete={onChangeComplete}
            onDelete={() => {}}
          />
        </TooltipProvider>
      )
    );
    await act(async () => {
      await userEvent.fill(
        container.querySelector('input[placeholder="Breakpoint name"]')!,
        "Tablet"
      );
    });
    await act(async () => {
      await userEvent.keyboard("{Tab}");
    });
    expect(onChangeComplete).toHaveBeenLastCalledWith({
      ...breakpoint,
      label: "Tablet",
    });
    const widths = container.querySelectorAll<HTMLInputElement>(
      '[aria-label="Breakpoint width"]'
    );
    expect(widths).toHaveLength(2);
    const units = Array.from(
      container.querySelectorAll<HTMLElement>('button[role="combobox"]')
    ).filter((element) => element.textContent === "px");
    expect(units).toHaveLength(2);
    await act(async () => {
      await userEvent.click(units[1]);
    });
    expect(
      Array.from(
        document.querySelectorAll('[role="option"]'),
        (option) => option.textContent
      )
    ).toContain("rem");
    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });
    onChangeComplete.mockClear();
    await act(async () => {
      await userEvent.fill(widths[1], "768");
    });
    await act(async () => {
      await userEvent.keyboard("{Enter}");
    });
    expect(onChangeComplete).not.toHaveBeenCalled();
    expect(widths[1].getAttribute("data-color")).toBe("error");
    await act(async () => {
      await userEvent.fill(widths[1], "900");
    });
    await act(async () => {
      await userEvent.keyboard("{Enter}");
    });
    expect(onChangeComplete).toHaveBeenLastCalledWith(
      expect.objectContaining({ minWidth: 768, maxWidth: 900 })
    );
    await act(async () => {
      await userEvent.fill(widths[0], "780");
    });
    await act(async () => {
      await userEvent.keyboard("{Enter}");
    });
    expect(onChangeComplete).toHaveBeenLastCalledWith(
      expect.objectContaining({ minWidth: 780, maxWidth: 900 })
    );
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
