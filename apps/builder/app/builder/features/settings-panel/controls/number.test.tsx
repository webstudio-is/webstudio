import { userEvent } from "@vitest/browser/context";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { NumberControl } from "./number";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("pausing or cancelling a number scrub does not save intermediate settings", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onChange = vi.fn();

  try {
    const render = (value: number) =>
      act(() =>
        root.render(
          <TooltipProvider>
            <NumberControl
              instanceId="shader"
              meta={{ type: "number", control: "number", required: false }}
              prop={undefined}
              propName="amount"
              computedValue={value}
              onChange={onChange}
            />
          </TooltipProvider>
        )
      );
    render(0.5);
    const input = host.querySelector("input")!;
    const container = input.parentElement!;
    vi.spyOn(container, "setPointerCapture").mockImplementation(() => {});
    vi.spyOn(container, "requestPointerLock").mockImplementation(
      () => new Promise(() => {})
    );
    const pointer = (type: string, movementX = 0) => {
      act(() => {
        input.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        );
      });
    };
    await act(async () => await userEvent.fill(input, "0.8"));
    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({ type: "number", value: 0.8 })
    );
    render(0.8);
    onChange.mockClear();

    for (const end of ["pointercancel", "pointerup"]) {
      pointer("pointerdown");
      pointer("pointermove", 3);
      pointer("pointermove", 2);
      expect(input.valueAsNumber).toBe(0.9);
      // Let the browser blur the inert scrub container and pass the draft autosave delay.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 600));
      });
      expect(onChange).not.toHaveBeenCalled();
      pointer(end);
      if (end === "pointercancel") {
        expect(input.valueAsNumber).toBe(0.8);
      }
    }
    expect(onChange.mock.calls).toEqual([[{ type: "number", value: 0.9 }]]);
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    host.remove();
  }
});

test("percent controls keep fractions in bindings, pasted values, arrow steps and drags", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    const render = (value: number, bound = false) =>
      act(() =>
        root.render(
          <TooltipProvider>
            <NumberControl
              instanceId="shader"
              meta={{ type: "number", control: "number", required: false }}
              prop={
                bound
                  ? {
                      id: "prop",
                      instanceId: "shader",
                      name: "amount",
                      type: "expression",
                      value: "0.29",
                    }
                  : undefined
              }
              propName="amount"
              computedValue={value}
              numberProps={{ min: -1, max: 1, increment: 0.01, percent: true }}
              onChange={onChange}
            />
          </TooltipProvider>
        )
      );
    render(0.29, true);
    const input = host.querySelector("input")!;
    expect(input.value).toBe("29");
    expect(input.disabled).toBe(true);
    expect(host.textContent).toContain("%");
    expect(onChange).not.toHaveBeenCalled();
    render(0.29);
    expect(input.min).toBe("-100");
    expect(input.max).toBe("100");
    await act(async () => await userEvent.fill(input, "-12.34"));
    await act(async () => await userEvent.keyboard("{ArrowUp}{Tab}"));
    expect(onChange).toHaveBeenLastCalledWith({
      type: "number",
      value: -0.1134,
    });
    render(-0.1134);
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "55.55%");
    act(() => {
      input.focus();
      input.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData,
        })
      );
      input.blur();
    });
    expect(onChange).toHaveBeenLastCalledWith({
      type: "number",
      value: 0.5555,
    });
    render(0.5555);
    vi.spyOn(input.parentElement!, "setPointerCapture").mockImplementation(
      () => {}
    );
    for (const [type, movementX] of [
      ["pointerdown", 0],
      ["pointermove", 3],
      ["pointermove", 2],
      ["pointerup", 0],
    ] as const) {
      act(() => {
        input.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        );
      });
      if (movementX === 2) {
        expect(input.getAttribute("aria-valuetext")).toBe("57.55%");
      }
    }
    expect(onChange).toHaveBeenLastCalledWith({
      type: "number",
      value: 0.5755,
    });
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    host.remove();
  }
});

test("preset bounds prevent invalid autosaves and keep fine typed precision", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    act(() =>
      root.render(
        <TooltipProvider>
          <NumberControl
            instanceId="shader"
            meta={{ type: "number", control: "number", required: false }}
            prop={undefined}
            propName="u_noise"
            computedValue={0.25}
            numberProps={{ min: 0, max: 1, increment: 0.01 }}
            onChange={onChange}
          />
        </TooltipProvider>
      )
    );
    const input = host.querySelector("input")!;
    await act(async () => await userEvent.fill(input, "1.7"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => input.blur());
    expect(onChange).toHaveBeenLastCalledWith({ type: "number", value: 1 });
    await act(async () => await userEvent.fill(input, "0.1234"));
    await act(async () => await userEvent.keyboard("{ArrowUp}{Tab}"));
    expect(onChange).toHaveBeenLastCalledWith({
      type: "number",
      value: 0.1334,
    });
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
