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
  variableId = "item",
  variableName = "item",
  value,
  onSelectPath = vi.fn(),
}: {
  variableId?: string;
  variableName?: string;
  value: unknown;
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
          variableId={variableId}
          variableName={variableName}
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
      await userEvent.hover(element, { force: true });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      await userEvent.unhover(element, { force: true });
    }

    // Truncated string (> 60 chars) shows the full original string in the tooltip on hover.
    await userEvent.hover(longSummary!);
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toBe(longText);

    // Clicking the shortened value must not insert; only the Insert button inserts.
    await userEvent.click(longSummary!);
    expect(onSelectPath).not.toHaveBeenCalled();

    const longRowInsertButton = Array.from(
      longSummary!
        .closest("[data-selection-state]")!
        .querySelectorAll<HTMLButtonElement>("[data-tree-action] button")
    ).find((button) => button.textContent === "Insert");
    expect(longRowInsertButton).toBeDefined();
    await userEvent.click(longRowInsertButton!);
    expect(onSelectPath).toHaveBeenCalledWith("item.longText");
  } finally {
    await cleanup();
  }
});

test("preserves keyboard expand/collapse and Insert-button behavior on tree rows with truncated strings", async () => {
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

    // Clicking the newly revealed child row does not insert.
    await userEvent.click(childRowButtons[2]);
    expect(onSelectPath).not.toHaveBeenCalled();

    // Hovering and clicking its Insert button inserts the path.
    await userEvent.hover(childRowButtons[2]);
    const childInsertButton = Array.from(
      childRowButtons[2].parentElement!.querySelectorAll<HTMLButtonElement>(
        "[data-tree-action] button"
      )
    ).find((button) => button.textContent === "Insert");
    expect(childInsertButton).toBeDefined();
    await userEvent.click(childInsertButton!);
    expect(onSelectPath).toHaveBeenCalledWith("item.nested.child");
  } finally {
    await cleanup();
  }
});

test("displays only the value for primitive roots and inserts via the Insert button only", async () => {
  const cases = [
    {
      variableName: "title",
      value: "Example",
      expectedSummary: '"Example"',
      expectedPath: "title",
    },
    {
      variableName: "count",
      value: 42,
      expectedSummary: "42",
      expectedPath: "count",
    },
    {
      variableName: "isActive",
      value: true,
      expectedSummary: "true",
      expectedPath: "isActive",
    },
    {
      variableName: "nullable",
      value: null,
      expectedSummary: "null",
      expectedPath: "nullable",
    },
  ] as const;

  for (const { variableName, value, expectedSummary, expectedPath } of cases) {
    const onSelectPath = vi.fn();
    const { container, cleanup } = await renderTree({
      variableId: variableName,
      variableName,
      value,
      onSelectPath,
    });

    try {
      const buttons = container.querySelectorAll<HTMLButtonElement>(
        "button[data-tree-button]"
      );
      expect(buttons.length).toBe(1);
      expect(buttons[0].textContent).toBe(expectedSummary);
      expect(buttons[0].textContent).not.toContain(variableName);

      await userEvent.click(buttons[0]);
      expect(onSelectPath).not.toHaveBeenCalled();

      await userEvent.hover(buttons[0]);
      const insertButton = Array.from(
        buttons[0].parentElement!.querySelectorAll<HTMLButtonElement>(
          "[data-tree-action] button"
        )
      ).find((button) => button.textContent === "Insert");
      expect(insertButton).toBeDefined();
      await userEvent.click(insertButton!);
      expect(onSelectPath).toHaveBeenCalledWith(expectedPath);
    } finally {
      await cleanup();
    }
  }

  const longText = `${"a".repeat(60)}XYZ_TAIL`;
  const onSelectLongPath = vi.fn();
  const { container, cleanup } = await renderTree({
    variableId: "description",
    variableName: "description",
    value: longText,
    onSelectPath: onSelectLongPath,
  });

  try {
    const buttons = container.querySelectorAll<HTMLButtonElement>(
      "button[data-tree-button]"
    );
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent).toBe(JSON.stringify(`${"a".repeat(60)}…`));
    expect(buttons[0].textContent).not.toContain("description");

    await userEvent.hover(buttons[0].firstElementChild as HTMLElement);
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toBe(longText);

    await userEvent.click(buttons[0]);
    expect(onSelectLongPath).not.toHaveBeenCalled();

    const insertButton = Array.from(
      buttons[0].parentElement!.querySelectorAll<HTMLButtonElement>(
        "[data-tree-action] button"
      )
    ).find((button) => button.textContent === "Insert");
    expect(insertButton).toBeDefined();
    await userEvent.click(insertButton!);
    expect(onSelectLongPath).toHaveBeenCalledWith("description");
  } finally {
    await cleanup();
  }
});
