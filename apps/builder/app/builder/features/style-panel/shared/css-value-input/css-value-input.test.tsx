import { act } from "react-dom/test-utils";
import type { CssProperty, StyleValue, Unit } from "@webstudio-is/css-engine";
import { describe, test, expect, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createRoot } from "react-dom/client";
import { CssValueInputContainer } from "./css-value-input-container";
import { __testing__ } from "./css-value-input";
const { getItemColor } = __testing__;

describe("getItemColor", () => {
  test("returns undefined for non-color keyword", () => {
    expect(getItemColor({ type: "keyword", value: "auto" })).toBeUndefined();
    expect(getItemColor({ type: "keyword", value: "flex" })).toBeUndefined();
  });

  test("returns the keyword value for a named color keyword", () => {
    expect(getItemColor({ type: "keyword", value: "red" })).toBe("red");
    expect(getItemColor({ type: "keyword", value: "transparent" })).toBe(
      "transparent"
    );
  });

  test("returns undefined for non-color var fallback types", () => {
    expect(
      getItemColor({
        type: "var",
        value: "spacing",
        fallback: { type: "unit", value: 8, unit: "px" },
      })
    ).toBeUndefined();
    expect(
      getItemColor({
        type: "var",
        value: "display",
        fallback: { type: "keyword", value: "flex" },
      })
    ).toBeUndefined();
  });

  test("returns color string for rgb var fallback", () => {
    expect(
      getItemColor({
        type: "var",
        value: "brand",
        fallback: { type: "rgb", r: 255, g: 0, b: 0, alpha: 1 },
      })
    ).toBe("rgb(255 0 0 / 1)");
  });

  test("returns color string for color var fallback", () => {
    const result = getItemColor({
      type: "var",
      value: "brand",
      fallback: {
        type: "color",
        colorSpace: "srgb",
        components: [1, 0, 0],
        alpha: 1,
      },
    });
    expect(result).toMatch(/rgb/);
  });

  test("returns value for unparsed var fallback that is a valid color", () => {
    expect(
      getItemColor({
        type: "var",
        value: "brand",
        fallback: { type: "unparsed", value: "red" },
      })
    ).toBe("red");
  });

  test("returns undefined for unparsed var fallback that is not a color", () => {
    expect(
      getItemColor({
        type: "var",
        value: "spacing",
        fallback: { type: "unparsed", value: "1rem" },
      })
    ).toBeUndefined();
  });

  test("returns value for keyword var fallback that is a named color", () => {
    expect(
      getItemColor({
        type: "var",
        value: "brand",
        fallback: { type: "keyword", value: "red" },
      })
    ).toBe("red");
  });

  test("returns undefined for var without fallback", () => {
    expect(getItemColor({ type: "var", value: "brand" })).toBeUndefined();
  });

  test("returns undefined for unit item", () => {
    expect(
      getItemColor({ type: "unit", value: 16, unit: "px" })
    ).toBeUndefined();
  });
});

const createPointer =
  (input: HTMLInputElement, modifiers?: PointerEventInit) =>
  (type: string, movementX = 0) => {
    input.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pressure: 0.5,
        movementX,
        ...modifiers,
      })
    );
  };

const renderInput = (property: CssProperty, value: StyleValue) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const onChangeComplete = vi.fn();
  const onUpdate = vi.fn();
  const render = (value: StyleValue) =>
    act(() =>
      root.render(
        <TooltipProvider>
          <CssValueInputContainer
            property={property}
            styleSource="default"
            value={value}
            onUpdate={onUpdate}
            onDelete={vi.fn()}
            onChangeComplete={onChangeComplete}
          />
        </TooltipProvider>
      )
    );
  render(value);
  return {
    render,
    onUpdate,
    input: container.querySelector("input")!,
    onChangeComplete,
    cleanup() {
      act(() => root.unmount());
      container.remove();
    },
  };
};

test.each<[CssProperty, StyleValue, boolean]>([
  ["color", { type: "rgb", r: 255, g: 0, b: 0, alpha: 1 }, false],
  [
    "background-color",
    { type: "color", colorSpace: "hex", components: [1, 0, 0], alpha: 1 },
    false,
  ],
  ["width", { type: "unit", value: 16, unit: "px" }, true],
])(
  "shows the scrub cursor only for numeric values (%s)",
  (property, value, scrubbable) => {
    const { input, cleanup } = renderInput(property, value);
    try {
      input.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      expect(getComputedStyle(input).cursor.includes("ew-resize")).toBe(
        scrubbable
      );
    } finally {
      cleanup();
    }
  }
);

test.each<[CssProperty, Unit, number, number, EventModifierInit?, number?]>([
  ["line-height", "number", 1.5, 1.6],
  ["line-height", "number", 1.5, 1.51, { altKey: true }],
  ["line-height", "number", 1.5, 2.5, { shiftKey: true }],
  ["line-height", "px", 24, 25],
  ["line-height", "%", 150, 151],
  ["font-size", "px", 12, 13, undefined, 8],
  ["font-size", "rem", 1, 1.0625, undefined, 8],
  ["font-size", "px", 12, 12.1, { altKey: true }, 8],
  ["margin-left", "px", 12, 13, undefined, 8],
  ["padding-top", "rem", 1, 1.0625, undefined, 8],
  ["left", "%", 30, 31],
  ["top", "%", 30, 31],
  ["right", "%", 30, 30.1, { altKey: true }],
  ["bottom", "%", 30, 40, { shiftKey: true }],
  ["width", "rem", 1, 1.0625],
  ["opacity", "number", 0.5, 0.51],
  ["scale", "number", 1, 1.01],
  ["z-index", "number", 2, 3, { altKey: true }],
  ["transition-duration", "s", 0.2, 0.21],
  ["transition-duration", "ms", 200, 201],
  ["flex-grow", "number", 1, 1.1],
  ["order", "number", 1, 2],
  ["grid-template-columns", "fr", 1, 1.1],
  ["rotate", "turn", 0.1, 0.11],
])(
  "%s in %s steps from %s to %s by keyboard and drag",
  (property, unit, value, expected, modifiers, distance = 1) => {
    const initial = { type: "unit" as const, unit, value };
    const { input, onChangeComplete, cleanup, render } = renderInput(
      property,
      property === "line-height"
        ? { type: "unit", unit: unit === "px" ? "number" : "px", value: 1 }
        : initial
    );
    const capture = vi
      .spyOn(input, "setPointerCapture")
      .mockImplementation(() => {});
    try {
      render(initial);
      act(() => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            key: "ArrowUp",
            ...modifiers,
          })
        );
      });
      expect(onChangeComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "delta",
          value: { type: "unit", unit, value: expected },
        })
      );
      const pointer = createPointer(input, modifiers);
      act(() => {
        pointer("pointerdown");
        pointer("pointermove", 2);
        pointer("pointermove", distance);
        pointer("pointerup");
      });
      expect(onChangeComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "scrub-end",
          value: { type: "unit", unit, value: expected },
        })
      );
    } finally {
      capture.mockRestore();
      cleanup();
    }
  }
);

test("keeps the first drag active when unitless min-width becomes pixels", () => {
  const { input, onUpdate, render, cleanup } = renderInput("min-width", {
    type: "unit",
    unit: "number",
    value: 0,
  });
  const capture = vi
    .spyOn(input, "setPointerCapture")
    .mockImplementation(() => {});
  const pointer = createPointer(input);
  try {
    for (const start of [0, 5]) {
      act(() => {
        pointer("pointerdown");
        pointer("pointermove", 2);
      });
      act(() => pointer("pointermove", 1));
      expect(input.value).toBe(String(start + 1));
      act(() => pointer("pointermove", 4));
      expect(input.value).toBe(String(start + 5));
      act(() => pointer("pointerup"));
      const saved = { type: "unit", unit: "px", value: start + 5 } as const;
      expect(onUpdate).toHaveBeenLastCalledWith(saved, { isEphemeral: false });
      render(saved);
    }
  } finally {
    capture.mockRestore();
    cleanup();
  }
});

test("font size accumulates small moves and reverses in whole steps", () => {
  const { input, cleanup } = renderInput("font-size", {
    type: "unit",
    unit: "px",
    value: 12,
  });
  const capture = vi
    .spyOn(input, "setPointerCapture")
    .mockImplementation(() => {});
  const pointer = createPointer(input);
  try {
    act(() => {
      pointer("pointerdown");
      pointer("pointermove", 2);
    });
    act(() => pointer("pointermove", 38));
    expect(input.value).toBe("16");
    act(() => pointer("pointermove", 2));
    expect(input.value).toBe("17");
    act(() => pointer("pointermove", -8));
    expect(input.value).toBe("16");
  } finally {
    act(() => pointer("pointerup"));
    capture.mockRestore();
    cleanup();
  }
});
