import { userEvent } from "@vitest/browser/context";
import { createScrubPointer } from "~/shared/test-utils";
import { act } from "react-dom/test-utils";
import type { CssProperty, StyleValue, Unit } from "@webstudio-is/css-engine";
import { describe, test, expect, vi, onTestFinished } from "vitest";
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

const renderInput = (
  property: CssProperty,
  value: StyleValue,
  validateValue?: (value: StyleValue) => boolean
) => {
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
            validateValue={validateValue}
            onUpdate={onUpdate}
            onDelete={vi.fn()}
            onChangeComplete={onChangeComplete}
          />
        </TooltipProvider>
      )
    );
  render(value);
  const input = container.querySelector("input")!;
  const capture = vi
    .spyOn(input, "setPointerCapture")
    .mockImplementation(() => {});
  onTestFinished(() => {
    capture.mockRestore();
    act(() => root.unmount());
    container.remove();
  });
  return { render, onUpdate, input, onChangeComplete };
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
    const { input } = renderInput(property, value);
    input.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(getComputedStyle(input).cursor.includes("ew-resize")).toBe(
      scrubbable
    );
  }
);

test.each<[CssProperty, Unit, number, number, EventModifierInit?]>([
  ["line-height", "number", 1.5, 1.6],
  ["line-height", "number", 1.5, 1.51, { altKey: true }],
  ["line-height", "number", 1.5, 2.5, { shiftKey: true }],
  ["line-height", "px", 24, 25],
  ["line-height", "%", 150, 151],
  ["font-size", "px", 12, 13],
  ["font-size", "rem", 1, 1.0625],
  ["font-size", "px", 12, 12.1, { altKey: true }],
  ["margin-left", "px", 12, 13],
  ["padding-top", "rem", 1, 1.0625],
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
  ["transition-delay", "ms", -5, -4],
  ["animation-delay", "s", -1, -0.99],
  ["letter-spacing", "px", -2, -1],
  ["flex-grow", "number", 1, 1.1],
  ["order", "number", 1, 2],
  ["grid-template-columns", "fr", 1, 1.1],
  ["rotate", "turn", 0.1, 0.11],
])(
  "%s in %s steps from %s to %s by keyboard and drag",
  (property, unit, value, expected, modifiers) => {
    const initial = { type: "unit" as const, unit, value };
    const { input, onChangeComplete, render } = renderInput(
      property,
      property === "line-height"
        ? { type: "unit", unit: unit === "px" ? "number" : "px", value: 1 }
        : initial
    );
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
    const next = { ...initial, value: expected };
    expect(onChangeComplete).toHaveBeenCalledWith(
      expect.objectContaining({ type: "delta", value: next })
    );
    const pointer = createScrubPointer(input, modifiers);
    pointer("pointerdown");
    pointer("pointermove", 2);
    pointer("pointermove", 12);
    pointer("pointerup");
    expect(onChangeComplete).toHaveBeenCalledWith(
      expect.objectContaining({ type: "scrub-end", value: next })
    );
  }
);

test("keeps the first drag active when unitless min-width becomes pixels", () => {
  const { input, onUpdate, render } = renderInput("min-width", {
    type: "unit",
    unit: "number",
    value: 0,
  });
  const pointer = createScrubPointer(input);
  for (const start of [0, 5]) {
    pointer("pointerdown");
    pointer("pointermove", 2);
    pointer("pointermove", 12);
    expect(input.value).toBe(String(start + 1));
    pointer("pointermove", 48);
    expect(input.value).toBe(String(start + 5));
    pointer("pointerup");
    const saved = { type: "unit", unit: "px", value: start + 5 } as const;
    expect(onUpdate).toHaveBeenLastCalledWith(saved, { isEphemeral: false });
    render(saved);
  }
});

test("font size accumulates small moves, reverses and restores on cancel", async () => {
  const { input } = renderInput("font-size", {
    type: "unit",
    unit: "px",
    value: 12,
  });
  const pointer = createScrubPointer(input);
  pointer("pointerdown");
  pointer("pointermove", 2);
  pointer("pointermove", 56);
  expect(input.value).toBe("16");
  pointer("pointermove", 2);
  expect(input.value).toBe("17");
  pointer("pointermove", -12);
  expect(input.value).toBe("16");
  pointer("pointercancel");
  await new Promise(requestAnimationFrame);
  expect(input.value).toBe("12");
  expect(document.activeElement).toBe(input);
});

test.each<[CssProperty, Unit, number, number]>([
  ["column-count", "number", 1, 2],
  ["width", "px", 0, 1],
  ["height", "%", 0, 1],
  ["row-gap", "rem", 0, 0.0625],
  ["border-top-left-radius", "%", 0, 1],
  ["flex-shrink", "number", 0, 0.1],
  ["font-size", "px", 0, 1],
  ["line-height", "number", 0, 0.1],
  ["border-top-width", "px", 0, 1],
  ["animation-duration", "s", 0, 0.01],
  ["animation-iteration-count", "number", 0, 1],
  ["opacity", "number", 1, 0.99],
  ["opacity", "%", 100, 99],
])(
  "%s stops at %s limit and reverses immediately",
  (property, unit, value, next) => {
    const initial = { type: "unit" as const, unit, value };
    const { input, onChangeComplete } = renderInput(property, initial);
    const direction = Math.sign(value - next);
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          key: direction > 0 ? "ArrowUp" : "ArrowDown",
        })
      );
    });
    expect(onChangeComplete).toHaveBeenCalledWith(
      expect.objectContaining({ type: "delta", value: initial })
    );
    const pointer = createScrubPointer(input);
    pointer("pointerdown");
    pointer("pointermove", 2);
    pointer("pointermove", direction * 60);
    pointer("pointermove", -direction * 12);
    pointer("pointerup");
    expect(onChangeComplete).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "scrub-end",
        value: { ...initial, value: next },
      })
    );
  }
);

test("validation keeps rejected text editable and prevents an invalid arrow step", async () => {
  const { input, onChangeComplete } = renderInput(
    "width",
    { type: "unit", unit: "px", value: 10 },
    (value) => value.type === "unit" && value.value <= 10
  );
  await userEvent.click(input);
  await userEvent.keyboard("{ArrowUp}");
  expect(input.value).toBe("11px");
  await userEvent.fill(input, "20 + 1");
  await userEvent.keyboard("{Enter}");
  expect(input.value).toBe("20 + 1");
  expect(onChangeComplete).not.toHaveBeenCalled();
  await userEvent.fill(input, "8px");
  await userEvent.keyboard("{Enter}");
  expect(onChangeComplete).toHaveBeenCalledWith(
    expect.objectContaining({ value: { type: "unit", value: 8, unit: "px" } })
  );
});
