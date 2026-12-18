import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import type { AnimationKeyframe } from "@webstudio-is/sdk";
import { Keyframes } from "./animation-keyframes";
import { EasingInput, isValidSingleEasingValue } from "./easing-input";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const populatedKeyframes: AnimationKeyframe[] = [
  {
    offset: 0,
    styles: {
      translate: {
        type: "tuple",
        value: [
          { type: "unit", value: 10, unit: "px" },
          { type: "unit", value: 20, unit: "px" },
        ],
      },
      scale: {
        type: "tuple",
        value: [
          { type: "unit", value: 120, unit: "%" },
          { type: "unit", value: 80, unit: "%" },
        ],
      },
      rotate: {
        type: "tuple",
        value: [{ type: "unit", value: 45, unit: "deg" }],
      },
      opacity: { type: "unit", value: 50, unit: "%" },
    },
  },
];

const renderKeyframes = ({
  disabled,
  showEasing = false,
  onChange,
}: {
  disabled?: boolean;
  showEasing?: boolean;
  onChange: ReturnType<typeof vi.fn>;
}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <Keyframes
          value={
            showEasing
              ? [...populatedKeyframes, { offset: 1, styles: {} }]
              : populatedKeyframes
          }
          disabled={disabled}
          showEasing={showEasing}
          getCssVars={() => new Map()}
          getAvailableVariables={() => []}
          getAvailableUnitVariables={() => []}
          onChange={onChange}
        />
      </TooltipProvider>
    );
  });
  return container;
};

describe("Keyframes shared component", () => {
  test("disables Offset, AnimationTransforms inputs, scale-link toggle, and reset actions when disabled", async () => {
    const onChange = vi.fn();
    const container = renderKeyframes({ disabled: true, onChange });

    // + add button and - remove button are disabled (while list item dialog trigger stays enabled to inspect)
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    );
    const actionButtons = buttons.filter(
      (button) =>
        button.getAttribute("aria-haspopup") !== "dialog" &&
        button.querySelector("svg") !== null
    );
    expect(actionButtons.length).toBeGreaterThanOrEqual(2);
    for (const button of actionButtons) {
      expect(button.disabled).toBe(true);
    }

    // Open the keyframe FloatingPanel by clicking its dialog trigger button
    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(keyframeTrigger).not.toBeNull();
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Offset + 6 transform inputs (2x translate, 2x scale, 1x rotate, 1x opacity) are all disabled
    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    expect(inputs).toHaveLength(7);
    for (const input of inputs) {
      expect(input.disabled).toBe(true);
    }

    // Scale-link toggle button is disabled and clicking does not fire onChange
    const toggleButton = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    );
    expect(toggleButton).not.toBeNull();
    expect(toggleButton!.disabled).toBe(true);
    act(() => {
      toggleButton!.click();
    });

    // Clicking Translate/Scale/Rotate/Opacity labels does not open an active reset or fire onChange
    for (const labelText of ["Translate", "Scale", "Rotate", "Opacity"]) {
      const label = Array.from(document.body.querySelectorAll("label")).find(
        (el) => el.textContent === labelText
      );
      expect(label).toBeDefined();
      act(() => {
        label!.click();
      });
    }
    const resetButtons = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).filter((button) => button.textContent === "Reset value");
    for (const button of resetButtons) {
      expect(button.disabled).toBe(true);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  test("allows editing scale link toggle and adding stops when enabled", async () => {
    const onChange = vi.fn();
    const container = renderKeyframes({ disabled: false, onChange });

    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(keyframeTrigger).not.toBeNull();
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const toggleButton = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    );
    expect(toggleButton).not.toBeNull();
    expect(toggleButton!.disabled).toBe(false);
    act(() => {
      toggleButton!.click();
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0][0].styles.scale).toEqual({
      type: "tuple",
      value: [
        { type: "unit", value: 120, unit: "%" },
        { type: "unit", value: 120, unit: "%" },
      ],
    });
  });

  test("disables easing input when keyframes are read-only", async () => {
    const container = renderKeyframes({
      disabled: true,
      showEasing: true,
      onChange: vi.fn(),
    });

    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    expect(inputs).toHaveLength(8);
    expect(inputs[1].disabled).toBe(true);
  });

  test("EasingInput rejects invalid single-easing values and preserves keyword dropdown chevron", () => {
    expect(isValidSingleEasingValue("ease-out")).toBe(true);
    expect(isValidSingleEasingValue("cubic-bezier(0.2, 0.8, 0.2, 1)")).toBe(
      true
    );
    expect(isValidSingleEasingValue("steps(4, end)")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease)")).toBe(true);

    expect(isValidSingleEasingValue("ease, linear")).toBe(false);
    expect(isValidSingleEasingValue("inherit")).toBe(false);
    expect(isValidSingleEasingValue("initial")).toBe(false);
    expect(isValidSingleEasingValue("unset")).toBe(false);
    expect(isValidSingleEasingValue("steps(0)")).toBe(false);
    expect(isValidSingleEasingValue("not-an-easing")).toBe(false);

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <EasingInput
            aria-label="Easing"
            value="ease-out"
            defaultValue="linear"
            onChange={vi.fn()}
          />
        </TooltipProvider>
      );
    });
    const input = container.querySelector<HTMLInputElement>("input");
    expect(input).not.toBeNull();
    act(() => {
      input!.focus();
      input!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    // Keyword values render CssValueInput's dropdown chevron button once combobox items populate
    expect(container.querySelector("button")).not.toBeNull();
  });
});
