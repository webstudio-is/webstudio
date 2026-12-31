import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { __testing__ } from "./grid-areas";
import { GridPositionInputs } from "./grid-position-inputs";

test("grid children can create implicit tracks while named areas stay inside the grid", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  const render = (area: boolean) =>
    act(() =>
      root.render(
        <GridPositionInputs
          gridColumns={2}
          gridRows={3}
          checkBounds={area}
          inclusiveEnd={area}
          value={{ columnStart: 1, columnEnd: 2, rowStart: 1, rowEnd: 3 }}
          onChange={onChange}
        />
      )
    );
  try {
    render(false);
    const fields = Array.from(host.querySelectorAll("input"));
    expect(fields.map((field) => field.max)).toEqual(["", "", "", ""]);
    act(() => {
      fields[1].dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          shiftKey: true,
          bubbles: true,
        })
      );
    });
    expect(onChange.mock.lastCall?.[0].columnEnd).toBeGreaterThan(3);
    render(true);
    expect(fields.map((field) => field.max)).toEqual(["2", "2", "3", "3"]);
  } finally {
    act(() => root.unmount());
  }
});

test.each([0, 1, 2, 3])(
  "named areas reject fractional coordinates at field %i",
  (index) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const onSave = vi.fn();
    const { AreaEditor } = __testing__;
    try {
      act(() =>
        root.render(
          <AreaEditor
            area={undefined}
            editingIndex={undefined}
            gridColumns={3}
            gridRows={3}
            existingAreas={[]}
            onSave={onSave}
            onClose={vi.fn()}
          />
        )
      );
      const input = host.querySelectorAll<HTMLInputElement>(
        'input[type="number"]'
      )[index];
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )!.set!.call(input, "1.5");
        input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
      act(() => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
      expect(input.value).toBe("1.5");
      expect(onSave).not.toHaveBeenCalled();
      expect(input.getAttribute("aria-invalid")).toBe("true");
    } finally {
      act(() => root.unmount());
    }
  }
);
