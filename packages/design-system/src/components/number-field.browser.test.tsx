import { useState, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { useScrub } from "./primitives/use-scrub";
import { NumberField } from "./number-field";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = (props: Partial<ComponentProps<typeof NumberField>> = {}) => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const complete = vi.fn();
  const Controlled = () => {
    const [value, setValue] = useState<number | "">(0.5);
    return (
      <NumberField
        value={value}
        min={0}
        max={1}
        step={0.05}
        onValueChange={setValue}
        onChangeComplete={complete}
        {...props}
      />
    );
  };
  act(() => root.render(<Controlled />));
  afterEachCleanup = () => {
    act(() => root.unmount());
    host.remove();
  };
  return {
    input: host.querySelector("input")!,
    complete,
    rerender: (next: Partial<ComponentProps<typeof NumberField>>) => {
      Object.assign(props, next);
      root.render(<Controlled />);
    },
  };
};
let afterEachCleanup: () => void;
afterEach(() => afterEachCleanup());

test("keeps an empty draft, snaps on Enter and avoids duplicate completion on blur", async () => {
  const { input, complete } = render();
  await act(async () => await userEvent.clear(input));
  expect(input.value).toBe("");
  await act(async () => await userEvent.fill(input, "0.327"));
  expect(complete).not.toHaveBeenCalled();
  await act(async () => await userEvent.keyboard("{Enter}{Tab}"));
  expect(input.valueAsNumber).toBe(0.35);
  expect(complete.mock.calls).toEqual([[0.35]]);
});

test("supports modifier keys, bounds, and caller prevention", async () => {
  const { input, complete } = render({
    onKeyDown: (event) => {
      if (event.key === "ArrowUp") {
        event.preventDefault();
      }
    },
  });
  act(() => input.focus());
  await act(async () => await userEvent.keyboard("{ArrowDown}{ArrowUp}"));
  expect(input.valueAsNumber).toBe(0.45);
  await act(
    async () => await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}{Tab}")
  );
  expect(complete.mock.calls).toEqual([[0]]);
});

const drag = (
  input: HTMLInputElement,
  end = "pointerup",
  steps: (number | [number, EventModifierInit])[] = [15, -1],
  target: Element = input
) => {
  const container = input.parentElement!;
  // Synthetic pointer events don't create a browser pointer to capture.
  const capture = vi
    .spyOn(container, "setPointerCapture")
    .mockImplementation(() => {});
  try {
    let time = 0;
    for (const [type, movementX, modifiers] of [
      ["pointerdown", 0],
      ["pointermove", 3],
      ...steps.map((step) => {
        const [distance, keys] = typeof step === "number" ? [step] : step;
        return ["pointermove", distance * 12, keys] as const;
      }),
      [end, 0],
    ] as const) {
      act(() => {
        const event = new PointerEvent(type, {
          bubbles: true,
          pressure: 0.5,
          movementX,
          ...modifiers,
        });
        time += Math.abs(movementX) * 5;
        Object.defineProperty(event, "timeStamp", { value: time });
        target.dispatchEvent(event);
      });
    }
  } finally {
    capture.mockRestore();
  }
};

test("changing modifiers during a drag only scales new movements", () => {
  const { input, complete } = render({ step: "any", increment: 0.01 });
  drag(input, "pointerup", [
    1,
    [1, { altKey: true }],
    [1, { shiftKey: true }],
    -1,
  ]);
  expect(complete.mock.calls).toEqual([[0.601]]);
});

test("fine dragging reverses immediately after a fast drag hits either bound", () => {
  const { input, complete } = render({ step: "any", scrubStep: 0.05 });
  for (const direction of [1, -1]) {
    drag(input, "pointerup", [
      [3 * direction, { shiftKey: true }],
      [-direction, { altKey: true }],
    ]);
  }
  expect(complete.mock.calls).toEqual([[0.995], [0.005]]);
});

test("Shift takes ten fixed steps and Alt keeps the smallest valid step", () => {
  const { input, complete } = render({ step: 0.05, max: 2 });
  drag(input, "pointerup", [
    [1, { shiftKey: true, altKey: true }],
    [-1, { altKey: true }],
  ]);
  expect(complete.mock.calls).toEqual([[0.95]]);
  expect(input.validity.valid).toBe(true);
});

test.each([
  [1, 0.48],
  [-1, 0.52],
])(
  "reversing a Shift drag from an off-step value lands on a valid step (%s)",
  (direction, expected) => {
    const { input, complete } = render({ step: 0.04 });
    drag(input, "pointerup", [
      [direction, { shiftKey: true }],
      [-direction, { shiftKey: true }],
    ]);
    expect(complete.mock.calls).toEqual([[expected]]);
    expect(input.validity.valid).toBe(true);
  }
);

test("a narrow range scrubs in steps, immediately reverses at the limit and restores focus", () => {
  const { input, complete } = render();
  drag(input);
  expect(input.valueAsNumber).toBe(0.95);
  expect(complete.mock.calls).toEqual([[0.95]]);
  expect(document.activeElement).toBe(input);
});

test("the field border scrubs without making the suffix interactive", () => {
  const { input, complete } = render({
    css: { width: 140 },
    suffix: <button>Unit</button>,
  });
  const field = input.parentElement!;
  const { right, top, height } = field.getBoundingClientRect();
  const edge = document.elementFromPoint(right - 1, top + height / 2)!;
  expect(edge).toBe(field);
  edge.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  expect(getComputedStyle(edge).cursor).toContain("10 10, ew-resize");
  drag(input, "pointerup", [1], edge);
  expect(complete).toHaveBeenCalledWith(0.55);
  const button = field.querySelector("button")!;
  button.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  expect(getComputedStyle(button).cursor).not.toContain("ew-resize");
});

test("keeps the scrub cursor when a hovered field updates without pointer movement", async () => {
  const { input, rerender } = render();
  await userEvent.hover(input);
  expect(getComputedStyle(input).cursor).toContain("10 10, ew-resize");
  act(() => rerender({ variant: "chromeless" }));
  expect(getComputedStyle(input).cursor).toContain("10 10, ew-resize");
});

test("scrubbing survives adding and removing a text unit", () => {
  const { input, rerender, complete } = render();
  act(() => input.focus());
  for (const suffix of ["%", undefined]) {
    act(() => rerender({ suffix }));
    expect(document.activeElement).toBe(input);
    drag(input, "pointerup", [1]);
  }
  expect(complete.mock.calls).toEqual([[0.55], [0.6]]);
});

test.each(["disabled", "readOnly"])("blocks scrubbing when %s", (key) => {
  const { input, complete, rerender } = render();
  input.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  expect(getComputedStyle(input).cursor).toContain("10 10, ew-resize");
  act(() => rerender({ [key]: true }));
  expect(getComputedStyle(input).cursor).not.toContain("ew-resize");
  drag(input);
  expect(complete).not.toHaveBeenCalled();
  expect(input.valueAsNumber).toBe(0.5);
});

test.each(["pointercancel", "lostpointercapture"])(
  "%s restores the original value and focus",
  (end) => {
    const { input, complete } = render();
    drag(input, end);
    expect(input.valueAsNumber).toBe(0.5);
    expect(complete.mock.calls).toEqual([[0.5]]);
    expect(document.activeElement).toBe(input);
  }
);

test("incomplete negative input is not a request to clear the value", async () => {
  const onValueChange = vi.fn();
  const { input } = render({ onValueChange, min: -1 });
  act(() => {
    input.focus();
    input.select();
  });
  await act(async () => await userEvent.keyboard("-"));
  expect(onValueChange).not.toHaveBeenCalled();
  await act(async () => await userEvent.keyboard("0.3"));
  expect(input.valueAsNumber).toBe(-0.3);
});

test.each([{ disabled: true }, { readOnly: true }, {}])(
  "drops a draft after external reset with %o",
  async (props) => {
    const { input, complete, rerender } = render({
      value: 0.5,
      onValueChange: () => {},
    });
    await act(async () => await userEvent.fill(input, "0.8"));
    act(() => rerender({ value: 0.25, ...props }));
    expect(input.valueAsNumber).toBe(0.25);
    act(() => input.blur());
    expect(complete).not.toHaveBeenCalled();
  }
);

test("crossing the threshold alone does not set an empty field to zero", () => {
  const onValueChange = vi.fn();
  const { input, complete } = render({ value: "", onValueChange });
  drag(input, "pointerup", []);
  expect(onValueChange).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(input.value).toBe("");
});

test("unfinished exponents keep the last valid edit on blur", async () => {
  const { input, complete } = render();
  act(() => {
    input.focus();
    input.select();
  });
  await act(async () => await userEvent.keyboard("1e{Tab}"));
  expect(complete.mock.calls).toEqual([[1]]);
  expect(input.valueAsNumber).toBe(1);
});

test("typing, arrows and drag preserve every digit of safe integers", async () => {
  const { input, complete } = render({ step: 1, max: undefined });
  await act(
    async () => await userEvent.fill(input, String(Number.MAX_SAFE_INTEGER))
  );
  act(() => input.blur());
  expect.soft(complete.mock.calls).toEqual([[Number.MAX_SAFE_INTEGER]]);
  act(() => input.focus());
  await act(async () => await userEvent.keyboard("{ArrowDown}{Tab}"));
  expect.soft(input.valueAsNumber).toBe(Number.MAX_SAFE_INTEGER - 1);
  drag(input, "pointerup", [-1]);
  expect(input.valueAsNumber).toBe(Number.MAX_SAFE_INTEGER - 2);
});

test("scrubs arbitrary decimals without discarding digits or accumulating noise", async () => {
  const { input } = render({ step: "any", scrubStep: 0.1, max: undefined });
  await act(async () => await userEvent.fill(input, "1.1234567890123457"));
  drag(input, "pointerup", [1]);
  expect.soft(input.valueAsNumber).toBe(1.2234567890123457);
  await act(async () => await userEvent.fill(input, "0.1"));
  drag(input, "pointerup", [1, 1]);
  expect(input.valueAsNumber).toBe(0.3);
});

test("arrow keys move to the next valid step from an off-step draft", async () => {
  const { input } = render({ step: 0.1 });
  await act(async () => await userEvent.fill(input, "0.18"));
  await act(async () => await userEvent.keyboard("{ArrowUp}"));
  expect.soft(input.valueAsNumber).toBe(0.2);
  await act(async () => await userEvent.fill(input, "0.12"));
  await act(async () => await userEvent.keyboard("{ArrowDown}"));
  expect(input.valueAsNumber).toBe(0.1);
});

test("cancel restores the exact original even when it is off-step", () => {
  const { input, complete } = render({ step: 0.2 });
  drag(input, "pointercancel");
  expect(input.valueAsNumber).toBe(0.5);
  expect(complete.mock.calls).toEqual([[0.5]]);
});

test("a key at the bound leaves an unchanged value alone", async () => {
  const onValueChange = vi.fn();
  const { input, complete } = render({ max: 0.5, onValueChange });
  act(() => input.focus());
  await act(async () => await userEvent.keyboard("{ArrowUp}{Tab}"));
  expect(onValueChange).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

test("scrub threshold counts pixel movements even above the safe integer range", async () => {
  const { input, complete } = render({ step: 1e18, max: undefined });
  await act(async () => await userEvent.fill(input, "1e20"));
  act(() => input.blur());
  drag(input, "pointerup", [1]);
  expect(complete).toHaveBeenLastCalledWith(1.01e20);
});

test.each([0, -1, NaN, Infinity])(
  "normalizes invalid step %s for arrows, scrubbing and typing",
  async (step) => {
    const { input, complete } = render({ step, max: 3 });
    act(() => input.focus());
    await act(async () => await userEvent.keyboard("{ArrowUp}{Tab}"));
    expect(input.valueAsNumber).toBe(1.5);
    drag(input, "pointerup", [1]);
    expect(input.valueAsNumber).toBe(2.5);
    await act(async () => await userEvent.fill(input, "8"));
    act(() => input.blur());
    expect(complete).toHaveBeenLastCalledWith(3);
    expect(input.step).toBe("any");
  }
);

test("a slow scrub accumulates small moves instead of getting stuck below a step", async () => {
  const { input, complete } = render({ step: 1, scrubStep: 0.1, max: 10 });
  await act(async () => await userEvent.fill(input, "1"));
  act(() => input.blur());
  drag(input, "pointerup", [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  expect(complete).toHaveBeenLastCalledWith(2);
});

test("subpixel value changes accumulate before conversion to a large number", async () => {
  const { input, complete } = render({
    step: 10,
    scrubStep: 0.5,
    min: 1e16,
    max: undefined,
  });
  await act(async () => await userEvent.fill(input, "1e16"));
  act(() => input.blur());
  drag(input, "pointerup", [...Array(20).fill(1)]);
  expect(complete).toHaveBeenLastCalledWith(1e16 + 10);
});

test("typing, arrows and scrubbing use the same fractional bounds and step base", async () => {
  const { input, complete } = render({ min: -0.375, max: 0.625, step: 0.25 });
  expect([input.min, input.max, input.step]).toEqual([
    "-0.375",
    "0.625",
    "0.25",
  ]);
  await act(async () => await userEvent.fill(input, "-0.125"));
  await act(async () => await userEvent.keyboard("{Enter}"));
  expect(complete).toHaveBeenLastCalledWith(-0.125);
  await act(async () => await userEvent.keyboard("{ArrowUp}{Tab}"));
  expect(input.valueAsNumber).toBe(0.125);
  expect(input.validity.valid).toBe(true);
  drag(input, "pointerup", [10]);
  expect(complete).toHaveBeenLastCalledWith(0.625);
  drag(input, "pointerup", [-10]);
  expect(complete).toHaveBeenLastCalledWith(-0.375);
});

test.each([
  { min: 2, max: 1 },
  { min: Infinity, max: undefined },
  { min: undefined, max: -Infinity },
])(
  "an impossible range keeps its draft without stepping to invalid numbers %o",
  async (limits) => {
    const { input, complete } = render({ ...limits, step: 1 });
    await act(async () => await userEvent.fill(input, "3"));
    await act(async () => await userEvent.keyboard("{ArrowDown}{Tab}"));
    drag(input);
    expect(complete.mock.calls).toEqual([[3]]);
  }
);

test("useScrub without a custom stepper still applies the default movement", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  afterEachCleanup = () => act(() => root.unmount());
  const onChange = vi.fn();
  const Example = () => {
    const { scrubRef, inputRef } = useScrub({ value: 7, onChange });
    return (
      <div ref={scrubRef}>
        <input ref={inputRef} />
      </div>
    );
  };
  act(() => root.render(<Example />));
  drag(host.querySelector("input")!, "pointerup", [2]);
  expect(onChange).toHaveBeenCalledWith(9);
});

test("a decimal increment controls arrows and dragging without snapping typed values", async () => {
  const { input, complete } = render({
    min: -1,
    max: 1,
    step: "any",
    increment: 0.1,
  });
  await act(async () => await userEvent.fill(input, "0"));
  await act(async () => await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}{Tab}"));
  expect(complete).toHaveBeenLastCalledWith(0.01);
  await act(async () => await userEvent.fill(input, "-0.1234"));
  act(() => input.blur());
  expect(complete).toHaveBeenLastCalledWith(-0.1234);
  drag(input, "pointerup", [2]);
  expect(complete).toHaveBeenLastCalledWith(0.0766);
});
