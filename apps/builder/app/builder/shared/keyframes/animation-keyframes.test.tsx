import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { toValue } from "@webstudio-is/css-engine";
import type { AnimationKeyframe } from "@webstudio-is/sdk";
import { Keyframes } from "./animation-keyframes";
import type { KeyframeCssValueInputComponent } from "./animation-transforms";

const TestCssValueInput: KeyframeCssValueInputComponent = ({
  id,
  property,
  value,
  disabled,
  placeholder,
}) => (
  <input
    id={id}
    name={property}
    disabled={disabled}
    placeholder={placeholder}
    readOnly
    value={value ? toValue(value) : ""}
  />
);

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
  onChange,
}: {
  disabled?: boolean;
  onChange: ReturnType<typeof vi.fn>;
}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <Keyframes
          value={populatedKeyframes}
          disabled={disabled}
          CssValueInput={TestCssValueInput}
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
    const translateInputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>(
        'input[name="translate"]'
      )
    );
    const scaleInputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>('input[name="scale"]')
    );
    const rotateInputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>('input[name="rotate"]')
    );
    const opacityInputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>('input[name="opacity"]')
    );
    expect(translateInputs).toHaveLength(2);
    expect(scaleInputs).toHaveLength(2);
    expect(rotateInputs).toHaveLength(1);
    // 1 Offset input (property="opacity") + 1 Opacity transform input
    expect(opacityInputs).toHaveLength(2);

    for (const input of [
      ...translateInputs,
      ...scaleInputs,
      ...rotateInputs,
      ...opacityInputs,
    ]) {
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
});
