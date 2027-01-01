import type { ReactNode } from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { userEvent } from "@vitest/browser/context";
import { expect, vi } from "vitest";

export const createBrowserTestRenderer = () => {
  const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  return {
    render: async (element: ReactNode) => act(async () => root.render(element)),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
      global.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    },
  };
};

export const replaceCodeEditorValue = async (
  value: string,
  root: HTMLElement = document.body
) => {
  const cmContent = root.querySelector<HTMLElement>(".cm-content");
  if (cmContent === null) {
    throw new Error("CodeEditor .cm-content not found");
  }
  await act(async () => {
    cmContent.focus();
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    await userEvent.keyboard("{Backspace}");
    if (value.length > 0) {
      document.execCommand("insertText", false, value);
    }
  });
};

export const clickCodeEditorLintAction = async (
  rangeSelector: string,
  actionName: string,
  expectedMessage?: string
) => {
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(rangeSelector)!
  );
  await vi.waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    if (expectedMessage !== undefined) {
      expect(tooltip?.textContent).toContain(expectedMessage);
    }
    expect(tooltip?.querySelector(".cm-diagnosticAction")?.textContent).toBe(
      actionName
    );
  });
  await userEvent.click(
    document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    )!
  );
};

// Give synthetic drags a slow, deterministic pace regardless of the test runner.
export const createScrubPointer = (
  element: Element,
  options?: PointerEventInit
) => {
  let time = 0;
  return (type: string, movementX = 0, movementY = 0) => {
    const event = new PointerEvent(type, {
      bubbles: true,
      pressure: 0.5,
      movementX,
      movementY,
      ...options,
    });
    time += 5 * Math.max(Math.abs(movementX), Math.abs(movementY));
    Object.defineProperty(event, "timeStamp", { value: time });
    act(() => {
      element.dispatchEvent(event);
    });
  };
};
