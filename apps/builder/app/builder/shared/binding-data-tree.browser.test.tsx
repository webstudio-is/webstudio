import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { userEvent } from "@vitest/browser/context";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { BindingDataTree } from "./binding-data-tree";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const renderTree = async ({
  value,
  onSelectPath = vi.fn(),
}: {
  value: Record<string, unknown>;
  onSelectPath?: (expressionPath: string) => void;
}) => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <TooltipProvider delayDuration={0}>
        <BindingDataTree
          variableId="item"
          variableName="item"
          value={value}
          hasVariables={true}
          onSelectPath={onSelectPath}
        />
      </TooltipProvider>
    );
  });

  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      vi.unstubAllGlobals();
    },
  };
};

test("shows full original string in tooltip on hover only for strings truncated past 60 chars", async () => {
  const longText = `${"a".repeat(60)}XYZ_TAIL`;
  const boundaryText = "b".repeat(60);
  const shortText = "short";
  const onSelectPath = vi.fn();

  const { container, cleanup } = await renderTree({
    value: {
      longText,
      boundaryText,
      shortText,
      count: 42,
      nested: { child: "value" },
    },
    onSelectPath,
  });

  try {
    const findSummaryElement = (summary: string) => {
      const candidates = Array.from(
        container.querySelectorAll<HTMLElement>("button[data-tree-button] *")
      );
      return candidates.find((element) => element.textContent === summary);
    };

    const longSummary = findSummaryElement(
      JSON.stringify(`${"a".repeat(60)}…`)
    );
    const boundarySummary = findSummaryElement(JSON.stringify(boundaryText));
    const shortSummary = findSummaryElement(JSON.stringify(shortText));
    const countSummary = findSummaryElement("42");
    const objectSummary = findSummaryElement("Object");

    expect(longSummary).toBeDefined();
    expect(boundarySummary).toBeDefined();
    expect(shortSummary).toBeDefined();
    expect(countSummary).toBeDefined();
    expect(objectSummary).toBeDefined();

    // Non-truncated strings and non-string values must not show a tooltip on hover.
    for (const element of [
      boundarySummary!,
      shortSummary!,
      countSummary!,
      objectSummary!,
    ]) {
      await userEvent.hover(element);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      await userEvent.unhover(element);
    }

    // Truncated string (> 60 chars) shows the full original string in the tooltip on hover.
    await userEvent.hover(longSummary!);
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toBe(longText);

    // Clicking the shortened value still selects the tree row path.
    await userEvent.click(longSummary!);
    expect(onSelectPath).toHaveBeenCalledWith("item.longText");
  } finally {
    await cleanup();
  }
});

test("preserves keyboard expand/collapse and click behavior on tree rows with truncated strings", async () => {
  const onSelectPath = vi.fn();
  const { container, cleanup } = await renderTree({
    value: {
      longText: `${"x".repeat(65)}_end`,
      nested: { child: `${"y".repeat(65)}_nested` },
    },
    onSelectPath,
  });

  try {
    const buttons = container.querySelectorAll<HTMLButtonElement>(
      "button[data-tree-button]"
    );
    expect(buttons.length).toBe(2);

    // Focus the expandable nested row and expand it with ArrowRight.
    expect(
      container.querySelector('button[aria-label="Expand"]')
    ).not.toBeNull();

    await act(async () => {
      buttons[1].focus();
    });
    await userEvent.keyboard("{ArrowRight}");

    expect(
      container.querySelector('button[aria-label="Collapse"]')
    ).not.toBeNull();
    const childRowButtons = container.querySelectorAll<HTMLButtonElement>(
      "button[data-tree-button]"
    );
    expect(childRowButtons.length).toBe(3);

    // Click the newly revealed child row.
    await userEvent.click(childRowButtons[2]);
    expect(onSelectPath).toHaveBeenCalledWith("item.nested.child");
  } finally {
    await cleanup();
  }
});
