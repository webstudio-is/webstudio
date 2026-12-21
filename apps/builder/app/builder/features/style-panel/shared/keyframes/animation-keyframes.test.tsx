import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import type { AnimationKeyframe } from "@webstudio-is/sdk";
import { CssValueInput } from "../css-value-input";
import { Keyframes } from "./animation-keyframes";
import { LocalStyleBlockEditor } from "~/builder/shared/css-editor/local-style-block-editor";
import { EasingInput } from "./easing-input";
import { isValidSingleEasingValue } from "./easing-validator";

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

  test("treats single-value CSS scale as linked, preserves non-tuple var() transforms, and handles translate axis reset safely", async () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const singleScaleAndVarRotate: AnimationKeyframe[] = [
      {
        offset: 0,
        styles: {
          scale: {
            type: "tuple",
            value: [{ type: "unit", value: 0.8, unit: "number" }],
          },
          rotate: { type: "var", value: "angle" },
          backgroundColor: { type: "keyword", value: "red" },
        },
      },
    ];
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={singleScaleAndVarRotate}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={onChange}
          />
        </TooltipProvider>
      );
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
    // inputs: [offset, translateX, translateY, scaleX, scaleY, rotate, opacity]
    expect(inputs[3].value).toBe("0.8");
    expect(inputs[4].value).toBe("0.8");

    // Non-tuple var() rotate and legacy camelCase backgroundColor appear in the CSS editor
    const cmContent = document.body.querySelector<HTMLElement>(".cm-content");
    expect(cmContent?.textContent).toContain("rotate: var(--angle)");
    expect(cmContent?.textContent).toContain("background-color: red");

    // Clearing unset Translate X + Enter must not create translate: 0px 0px
    const translateXInput = inputs[1];
    act(() => {
      translateXInput.focus();
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(translateXInput, "");
      translateXInput.dispatchEvent(new Event("input", { bubbles: true }));
      translateXInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    const nonEphemeralTranslateWrites = onChange.mock.calls.filter(
      ([next, isEphemeral]) =>
        isEphemeral === false && next?.[0]?.styles?.translate !== undefined
    );
    expect(nonEphemeralTranslateWrites).toHaveLength(0);
  });

  test("strips stale easing when a stop becomes the final stop via delete or offset reorder", async () => {
    const committed: AnimationKeyframe[][] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const initial: AnimationKeyframe[] = [
      { offset: 0, easing: "ease-in", styles: {} },
      { offset: 0.5, easing: "steps(4, end)", styles: {} },
      { offset: 1, styles: {} },
    ];
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={initial}
            showEasing
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                committed.push(next);
              }
            }}
          />
        </TooltipProvider>
      );
    });

    // Delete the last stop (100%) -> 50% becomes the last stop and must lose its stale easing
    const deleteButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    ).filter((button) => button.getAttribute("aria-haspopup") !== "dialog");
    // Delete buttons are the Minus buttons inside each row (skip the top Add button)
    const lastDeleteButton = deleteButtons.at(-1)!;
    act(() => {
      lastDeleteButton.click();
    });
    expect(committed.at(-1)).toEqual([
      { offset: 0, easing: "ease-in", styles: {} },
      { offset: 0.5, styles: {} },
    ]);

    // Reorder a middle stop past the final stop -> moved stop becomes final and loses stale easing
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";
    committed.length = 0;

    const reorderContainer = document.createElement("div");
    document.body.appendChild(reorderContainer);
    root = createRoot(reorderContainer);
    const reorderInitial: AnimationKeyframe[] = [
      { offset: 0, easing: "ease-in", styles: {} },
      { offset: 0.5, easing: "steps(4, end)", styles: {} },
      { offset: 0.8, styles: {} },
    ];
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={reorderInitial}
            showEasing
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                committed.push(next);
              }
            }}
          />
        </TooltipProvider>
      );
    });

    const stopTriggers = Array.from(
      reorderContainer.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    );
    expect(stopTriggers).toHaveLength(3);
    await act(async () => {
      stopTriggers[1].click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const offsetInput = document.body.querySelector<HTMLInputElement>("input");
    expect(offsetInput).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      offsetInput!.focus();
      setter?.call(offsetInput!, "100%");
      offsetInput!.dispatchEvent(new Event("input", { bubbles: true }));
      offsetInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(committed.at(-1)).toEqual([
      { offset: 0, easing: "ease-in", styles: {} },
      { offset: 0.8, styles: {} },
      { offset: 1, styles: {} },
    ]);
  });

  test("EasingInput rejects non-easing functions, steps(1, jump-none), strips var() preview fallbacks, and blocks disabled dialog editing", () => {
    expect(isValidSingleEasingValue("bogus(var(--x))")).toBe(false);
    expect(isValidSingleEasingValue("rgb(from red r g b)")).toBe(false);
    expect(isValidSingleEasingValue("steps(1, jump-none)")).toBe(false);
    expect(isValidSingleEasingValue("steps(2, jump-none)")).toBe(true);
    // var() structural validation: valid custom property with optional empty or nonempty fallback
    expect(isValidSingleEasingValue("var(not-a-var)")).toBe(false);
    expect(isValidSingleEasingValue("var(--)")).toBe(false);
    expect(isValidSingleEasingValue("var()")).toBe(false);
    expect(isValidSingleEasingValue("var(--ease,)")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, )")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, /* comment */)")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, var(--b,))")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, {})")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, foo:bar)")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, var(not-a-var))")).toBe(false);
    expect(isValidSingleEasingValue("var(--ease)")).toBe(true);
    expect(isValidSingleEasingValue("var(--custom, fallback)")).toBe(true);
    expect(isValidSingleEasingValue("var(--ease, ease-out)")).toBe(true);
    expect(
      isValidSingleEasingValue("var(--ease, cubic-bezier(0.2, 0.8, 0.2, 1))")
    ).toBe(true);
    expect(
      isValidSingleEasingValue("var(--ease, var(--fallback, linear))")
    ).toBe(true);
    // linear() requires at least two stops and valid nested var()
    expect(isValidSingleEasingValue("linear()")).toBe(false);
    expect(isValidSingleEasingValue("linear(0)")).toBe(false);
    expect(isValidSingleEasingValue("linear(0, )")).toBe(false);
    expect(isValidSingleEasingValue("linear(0, var(not-a-var))")).toBe(false);
    expect(
      isValidSingleEasingValue("cubic-bezier(0.2, 0.8, 0.2, var(not-a-var))")
    ).toBe(false);
    expect(isValidSingleEasingValue("linear(0, 1)")).toBe(true);
    expect(isValidSingleEasingValue("linear(0, 0.25 75%, 1)")).toBe(true);
    expect(isValidSingleEasingValue("linear(0, var(--mid))")).toBe(true);

    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <EasingInput
            aria-label="Easing"
            value="cubic-bezier(0.2, 0.8, 0.2, 1)"
            disabled
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    // Disabled EasingInput with a complex function must not render ValueEditorDialog trigger button
    expect(container.querySelector("button")).toBeNull();

    // Highlighting a CSS variable option with a preview fallback strips the fallback
    const highlightSpy = vi.fn();
    act(() => {
      root!.render(
        <TooltipProvider>
          <EasingInput
            aria-label="Easing"
            value="var(--ease)"
            getAvailableUnitVariables={() => [
              {
                type: "var",
                value: "ease",
                fallback: { type: "unit", value: 16, unit: "px" },
              },
            ]}
            onChange={highlightSpy}
          />
        </TooltipProvider>
      );
    });
    const input = container.querySelector<HTMLInputElement>("input")!;
    // Bare var(--ease) renders as a VarValue (compact --ease display) rather than unparsed
    expect(input.value).toBe("--ease");
    act(() => {
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    const varOption = Array.from(
      document.body.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent?.includes("--ease"));
    expect(varOption).toBeDefined();
    act(() => {
      varOption!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    });
    const ephemeralVarCalls = highlightSpy.mock.calls.filter(
      ([val, isEphemeral]) =>
        isEphemeral === true &&
        typeof val === "string" &&
        val.includes("--ease")
    );
    expect(ephemeralVarCalls.length).toBeGreaterThan(0);
    expect(ephemeralVarCalls.every(([val]) => val === "var(--ease)")).toBe(
      true
    );
  });

  test("preserves 3D/axis-angle tuples and var() transforms in CSS editor and guards reset/delete/link operations", async () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const unsupportedTransforms: AnimationKeyframe[] = [
      {
        offset: 0,
        styles: {
          translate: {
            type: "tuple",
            value: [
              { type: "unit", value: 10, unit: "px" },
              { type: "unit", value: 20, unit: "px" },
              { type: "unit", value: 30, unit: "px" },
            ],
          },
          scale: {
            type: "tuple",
            value: [
              { type: "unit", value: 1, unit: "number" },
              { type: "unit", value: 2, unit: "number" },
              { type: "unit", value: 3, unit: "number" },
            ],
          },
          rotate: {
            type: "tuple",
            value: [
              { type: "keyword", value: "x" },
              { type: "unit", value: 45, unit: "deg" },
            ],
          },
        },
      },
    ];
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={unsupportedTransforms}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // All unsupported 3D and axis-angle tuples stay in the CSS editor
    const cmContent = document.body.querySelector<HTMLElement>(".cm-content");
    expect(cmContent?.textContent).toContain("translate: 10px 20px 30px");
    expect(cmContent?.textContent).toContain("scale: 1 2 3");
    expect(cmContent?.textContent).toContain("rotate: x 45deg");

    // Transform inputs show defaults rather than claiming unsupported tuples
    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    // [offset, translateX, translateY, scaleX, scaleY, rotate, opacity]
    expect(inputs[1].value).toBe("0");
    expect(inputs[2].value).toBe("0");
    expect(inputs[3].value).toBe("100");
    expect(inputs[4].value).toBe("100");
    expect(inputs[5].value).toBe("0");

    // Clearing default inputs + Enter must not delete or overwrite unsupported tuples
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    for (const input of [inputs[1], inputs[3], inputs[5]]) {
      act(() => {
        input.focus();
        setter?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
    }

    // Toggling Scale link (unlink -> link) must not overwrite unsupported 3D scale
    const scaleLinkButton = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    )!;
    act(() => {
      scaleLinkButton.click();
    });
    act(() => {
      scaleLinkButton.click();
    });

    const committedCalls = onChange.mock.calls.filter(
      ([, isEphemeral]) => isEphemeral === false
    );
    expect(committedCalls).toHaveLength(0);

    // Top-level var() transforms and 4-item axis-angle rotate tuples also stay in CSS editor
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    const varAndVectorContainer = document.createElement("div");
    document.body.appendChild(varAndVectorContainer);
    root = createRoot(varAndVectorContainer);
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={[
              {
                offset: 0,
                styles: {
                  translate: { type: "var", value: "offset" },
                  scale: { type: "var", value: "zoom" },
                  rotate: {
                    type: "tuple",
                    value: [
                      { type: "unit", value: 1, unit: "number" },
                      { type: "unit", value: 0, unit: "number" },
                      { type: "unit", value: 0, unit: "number" },
                      { type: "unit", value: 45, unit: "deg" },
                    ],
                  },
                },
              },
            ]}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={vi.fn()}
          />
        </TooltipProvider>
      );
    });
    const varTrigger = varAndVectorContainer.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      varTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const varCmContent =
      document.body.querySelector<HTMLElement>(".cm-content");
    expect(varCmContent?.textContent).toContain("translate: var(--offset)");
    expect(varCmContent?.textContent).toContain("scale: var(--zoom)");
    expect(varCmContent?.textContent).toContain("rotate: 1 0 0 45deg");
  });

  test("does not commit spurious delete on unset scale X reset and treats 1 and 100% scale identity defaults consistently", async () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={[{ offset: 0, styles: {} }]}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      trigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    // Resetting unset Scale X, Rotate, and Opacity must not commit spurious deletes
    for (const input of [inputs[3], inputs[5], inputs[6]]) {
      act(() => {
        input.focus();
        setter?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
    }
    // Unlink -> link when scale is unset must not write scale: 100% 100%
    const scaleLinkButton = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    )!;
    act(() => {
      scaleLinkButton.click();
    });
    act(() => {
      scaleLinkButton.click();
    });
    expect(
      onChange.mock.calls.filter(([, isEphemeral]) => isEphemeral === false)
    ).toHaveLength(0);

    // scale: 1 2 -> resetting Scale Y must treat 1 and 100% as identity and delete scale
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    const committed: AnimationKeyframe[][] = [];
    const container2 = document.createElement("div");
    document.body.appendChild(container2);
    root = createRoot(container2);
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={[
              {
                offset: 0,
                styles: {
                  scale: {
                    type: "tuple",
                    value: [
                      { type: "unit", value: 1, unit: "number" },
                      { type: "unit", value: 2, unit: "number" },
                    ],
                  },
                },
              },
            ]}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                committed.push(next);
              }
            }}
          />
        </TooltipProvider>
      );
    });

    const trigger2 = container2.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      trigger2!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const inputs2 = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    const scaleYInput = inputs2[4];
    act(() => {
      scaleYInput.focus();
      setter?.call(scaleYInput, "");
      scaleYInput.dispatchEvent(new Event("input", { bubbles: true }));
      scaleYInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(committed.at(-1)?.[0]?.styles).toEqual({});

    // scale: 1 100% must initialize as linked
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    const container3 = document.createElement("div");
    document.body.appendChild(container3);
    root = createRoot(container3);
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={[
              {
                offset: 0,
                styles: {
                  scale: {
                    type: "tuple",
                    value: [
                      { type: "unit", value: 1, unit: "number" },
                      { type: "unit", value: 100, unit: "%" },
                    ],
                  },
                },
              },
            ]}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={vi.fn()}
          />
        </TooltipProvider>
      );
    });
    const trigger3 = container3.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      trigger3!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const linkButton3 = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    );
    expect(linkButton3?.getAttribute("aria-pressed")).toBe("true");
  });

  test("entering 3D/axis-angle rotate in Rotate input preserves existing rotate while entering none resets it", async () => {
    const committed: AnimationKeyframe[][] = [];
    const onChange = vi.fn((next, isEphemeral) => {
      if (next !== undefined && isEphemeral === false) {
        committed.push(next);
      }
    });
    const container = renderKeyframes({ onChange });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    // [offset, translateX, translateY, scaleX, scaleY, rotate, opacity]
    const rotateInput = inputs[5];
    expect(rotateInput.value).toBe("45");

    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;

    // Entering `x 45deg` must NOT delete the existing `45deg` rotate
    act(() => {
      rotateInput.focus();
      setter?.call(rotateInput, "x 45deg");
      rotateInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      rotateInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(committed).toEqual([]);

    // Entering `none` resets the existing `45deg` rotate
    act(() => {
      rotateInput.focus();
      setter?.call(rotateInput, "none");
      rotateInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      rotateInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(committed).toHaveLength(1);
    expect(committed[0][0].styles.rotate).toBeUndefined();
  });

  test("EasingInput validates non-var easing functions, CSS Values 4 math, and var-bearing structural constraints in Chromium", () => {
    const invalidCases = [
      // Unbalanced / malformed token streams
      "var(--ease",
      'var(--ease, "unterminated)',
      "var(--ease, 'unterminated",
      "var(--ease, /* unclosed",
      "ease /*/",
      "linear(0, 1) /*/",
      "cubic-bezier(calc(var(--a) + 1), 0, 0.8, 1) /*/",
      "var(--ease) /*/",
      "var(--ease, url(foo",
      "cubic-bezier(var(--a), 0, 0.8, 1",
      "steps(var(--n)",
      "linear(0, var(--mid)",
      "var(--ease))",
      "var(--ease); color: red",
      // Invalid var() names and invalid nested var/fallbacks
      "var(not-a-var)",
      "var(--)",
      "var()",
      "var(--ease ease)",
      "var(--ease, ;)",
      "var(--ease, !important)",
      "var(--ease, var(not-a-var))",
      "var(--ease, var(--b, var(not-a-var)))",
      "var(--ease, foo: var(not-a-var))",
      "var(--ease, { var(not-a-var) })",
      "cubic-bezier(var(bad), var(--ok, 0.5), 0.8, 1)",
      "cubic-bezier(0.2, 0.8, 0.2, var(not-a-var))",
      "linear(0, var(not-a-var))",
      // Non-var cubic-bezier() invalid syntax, arity, range, and math
      "cubic-bezier()",
      "cubic-bezier(0.1, , 0.2, 1)",
      "cubic-bezier(0.1, 0.2, 0.3, 1, )",
      "cubic-bezier(0.1 0.2 0.3 1)",
      "cubic-bezier(0.2, 0, 0.8, 1, 2)",
      "cubic-bezier(1.5, 0, 0.8, 1)",
      "cubic-bezier(-0.1, 0, 0.8, 1)",
      "cubic-bezier(0.2, 0, 1.5, 1)",
      "cubic-bezier(calc(0.2, 0.4), 0, 0.8, 1)",
      "cubic-bezier(round(50%), 0, 0.8, 1)",
      "cubic-bezier(round(up), 0, 0.8, 1)",
      "cubic-bezier(round(50%, 10%), 0, 0.8, 1)",
      "cubic-bezier(pow(2), 0, 0.8, 1)",
      "cubic-bezier(pow(2, 3, 4), 0, 0.8, 1)",
      "cubic-bezier(pow(50%, 2), 0, 0.8, 1)",
      "cubic-bezier(calc(10px), 0, 0.8, 1)",
      "cubic-bezier(calc(50%), 0, 0.8, 1)",
      "cubic-bezier(calc(90deg), 0, 0.8, 1)",
      "cubic-bezier(sin(50%), 0, 0.8, 1)",
      "cubic-bezier(sin(10px), 0, 0.8, 1)",
      "cubic-bezier(sin(1, 2), 0, 0.8, 1)",
      "cubic-bezier(calc(0.2 + 0.1), 0, 1.5, 1)",
      // Non-var steps() invalid syntax, arity, range, and math
      "steps()",
      "steps(0)",
      "steps(-1)",
      "steps(1, jump-none)",
      "steps(2.0, end)",
      "steps(1.5, end)",
      "steps(4 jump-end)",
      "steps(4, jump-end, extra)",
      "steps(4, bogus)",
      "steps(calc(2, 3))",
      "steps(calc(2, 3), end)",
      "steps(round(50%), end)",
      "steps(round(up), end)",
      "steps(round(50%, 10%), end)",
      "steps(pow(2), end)",
      "steps(pow(2, 3, 4), end)",
      "steps(pow(50%, 2), end)",
      "steps(calc(10px), end)",
      "steps(calc(50%), end)",
      "steps(calc(90deg), end)",
      "steps(sin(50%), end)",
      "steps(sin(10px), end)",
      "steps(sin(1, 2), end)",
      "steps(calc(1 + 1), bogus)",
      // Non-var linear() invalid syntax, arity, and math
      "linear()",
      "linear(0)",
      "linear(0, )",
      "linear(0, 50%, 1)",
      "linear(0, 10% 0.5 20%, 1)",
      "linear(0, 0.5 calc(10%/*c*/+ 5%), 1)",
      "linear(0, 0.5 calc(10% +/*c*/5%), 1)",
      "linear(0, 0.5 calc((10%)- 5%), 1)",
      "linear(0, 0.5 calc(10% -(5%)), 1)",
      "linear(0, 0.5 calc(10%, 20%), 1)",
      "linear(0, calc(0.2, 0.5) 50%, 1)",
      "linear(0, 0.5 calc(10% + 20%, 30%), 1)",
      "linear(0, 0.5 round(50%), 1)",
      "linear(0, 0.5 round(up, 50%), 1)",
      "linear(0, 0.5 round(nearest, 50%), 1)",
      "linear(0, 0.5 round(down, 50%), 1)",
      "linear(0, 0.5 round(to-zero, 50%), 1)",
      "linear(0, round(50%) 50%, 1)",
      "linear(0, round(up, 50%) 50%, 1)",
      "linear(0, 0.5 round(50%, 1), 1)",
      "linear(0, round(up) 50%, 1)",
      "linear(0, pow(2) 50%, 1)",
      "linear(0, pow(2, 3, 4) 50%, 1)",
      "linear(0, pow(50%, 2) 50%, 1)",
      "linear(0, 0.5 pow(2, 1), 1)",
      "linear(0, sqrt(4, 2) 50%, 1)",
      "linear(0, sqrt(50%) 50%, 1)",
      "linear(0, exp(1, 2) 50%, 1)",
      "linear(0, exp(50%) 50%, 1)",
      "linear(0, log(10, 2, 3) 50%, 1)",
      "linear(0, log(50%) 50%, 1)",
      "linear(0, log(10, 50%) 50%, 1)",
      "linear(0, sin(1, 2) 50%, 1)",
      "linear(0, sin(50%) 50%, 1)",
      "linear(0, cos(50%) 50%, 1)",
      "linear(0, tan(50%) 50%, 1)",
      "linear(0, sin(45deg + 1) 50%, 1)",
      "linear(0, sin(45deg * 45deg) 50%, 1)",
      "linear(0, sin(round(45deg)) 50%, 1)",
      "linear(0, sin(10px) 50%, 1)",
      "linear(0, 90deg 50%, 1)",
      "linear(0, pow(90deg, 2) 50%, 1)",
      "linear(0, 0.5 sin(90deg), 1)",
      "linear(0, asin(0.5) 50%, 1)",
      "linear(0, acos(0.5) 50%, 1)",
      "linear(0, atan(1) 50%, 1)",
      "linear(0, atan2(1, 2) 50%, 1)",
      "linear(0, sin(asin(45deg)) 50%, 1)",
      "linear(0, sin(acos(50%)) 50%, 1)",
      "linear(0, sin(atan(1, 2)) 50%, 1)",
      "linear(0, sin(atan2(1)) 50%, 1)",
      "linear(0, sin(atan2(1, 2, 3)) 50%, 1)",
      "linear(0, sin(atan2(1, 45deg)) 50%, 1)",
      // Var-bearing structural errors (malformed arg lists, arity, calc operators)
      "cubic-bezier(var(--a), bogus)",
      "cubic-bezier(0.2, 0, 0.8, 1, var(--extra))",
      "cubic-bezier(var(--a) bogus, 0, 0.8, 1)",
      "cubic-bezier(0.1, , var(--x), 1)",
      "cubic-bezier(0.1, 0.2, 0.3, var(--y), )",
      "cubic-bezier(0.1 0.2 var(--x) 1)",
      "cubic-bezier(1.5, 0, var(--x2), 1)",
      "cubic-bezier(0.2, 0, 1.5, var(--y2))",
      "cubic-bezier(1.5, var(--rest))",
      "cubic-bezier(calc(var(--a)), 0.2, 1)",
      "cubic-bezier(calc(var(--a) bogus), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a), var(--b)), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) +var(--y)), 0, 1, 1)",
      "cubic-bezier(calc((var(--x))- var(--y)), 0, 1, 1)",
      "steps(var(--n), bogus)",
      "steps(4, var(--pos), extra)",
      "steps(1.5, var(--pos))",
      "steps(2.0, var(--pos))",
      "steps(0, var(--pos))",
      "steps(var(--n) extra, end)",
      "steps(var(--n) jump-end)",
      "steps(var(--n), )",
      "steps(calc(var(--n)+ 1))",
      "steps(calc(var(--n) +1))",
      "steps(calc(var(--n), 2), end)",
      "linear(0, var(--mid), )",
      "linear(0, var(--a) bogus garbage)",
      "linear(0, var(--a) 10% 20% 30%, 1)",
      "linear(0, var(--y) var(--p1) var(--p2) var(--extra), 1)",
      "linear(0, 10% 0.5 20%, var(--end))",
      "linear(0, 50%, var(--end))",
      "linear(0, var(--a) 10px, 1)",
      "linear(0, 0.5 calc(var(--a)+var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)- var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) -var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)-var(--b)), 1)",
      "linear(0, 0.5 calc((var(--a))- (var(--b))), 1)",
      "linear(0, 0.5 calc(var(--a)/*c*/+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +/*c*/var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +10%), 1)",
      "linear(0, 0.5 calc(var(--a) -10%), 1)",
      "linear(0, 0.5 calc(var(--a), var(--b)), 1)",
      "linear(0, calc(var(--a), 0.5) 50%, 1)",
      // Var-bearing nested easing functions and arbitrary unknown functions
      "cubic-bezier(linear(0, 1), var(--y), 0.8, 1)",
      "cubic-bezier(cubic-bezier(0.2, 0, 0.8, 1), var(--y), 0.8, 1)",
      "cubic-bezier(steps(2, end), var(--y), 0.8, 1)",
      "cubic-bezier(bogus(var(--x)), 0, 0.8, 1)",
      "cubic-bezier(rgb(0, 0, 0), var(--y), 0.8, 1)",
      "cubic-bezier(calc(foo(var(--x)) + 1), 0, 0.8, 1)",
      "cubic-bezier(sin(linear(0, 1)), var(--y), 0.8, 1)",
      "steps(linear(0, var(--a)), end)",
      "steps(steps(2), var(--pos))",
      "steps(foo(var(--n)), end)",
      "linear(0, linear(0, 1), var(--end))",
      "linear(0, cubic-bezier(0.2, 0.8, 0.2, 1), var(--end))",
      "linear(0, steps(2, end), var(--end))",
      "linear(0, bogus(var(--a)) 50%, 1)",
      "linear(0, 0.5 foo(var(--p)), 1)",
      "linear(0, calc(foo(var(--a)) + 1) 50%, 1)",
      // Var-bearing invalid CSS math operands and identifiers
      "cubic-bezier(calc(var(--a) + bogus), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + up), 0, 0.8, 1)",
      'cubic-bezier(calc(var(--a) + "foo"), 0, 0.8, 1)',
      "cubic-bezier(calc(var(--a) + #fff), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + [1]), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + url(foo)), 0, 0.8, 1)",
      "cubic-bezier(calc((bogus) + var(--a)), 0, 0.8, 1)",
      "cubic-bezier(min(var(--a), bogus), 0, 0.8, 1)",
      "steps(calc(var(--n) + foo), end)",
      "linear(0, 0.5 calc(var(--p) + foo), 1)",
      "linear(0, round(up) 50%, var(--end))",
      "linear(0, round(var(--y), up) 50%, 1)",
      "linear(0, round(0.5, 0.1, var(--step)) 50%, 1)",
      "linear(0, 0.5 round(up, var(--p), 10%, 20%), 1)",
      // Non-var substitution functions env()/attr() outside var() fallbacks
      "cubic-bezier(env(--x), bogus)",
      "cubic-bezier(env(--x), 0, 0.8, 1)",
      "steps(env(--n), bogus)",
      "linear(0, env(--a) bogus garbage)",
      "cubic-bezier(attr(data-x), bogus)",
      "cubic-bezier(calc(env(--x) + 1), 0, 0.8, 1)",
      // Var-bearing fixed-arity CSS math functions exceeding max arity
      "cubic-bezier(sin(var(--a), 2), 0, 0.8, 1)",
      "cubic-bezier(cos(var(--a), 2), 0, 0.8, 1)",
      "cubic-bezier(abs(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(sign(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(sqrt(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(exp(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--a), 2, 3), 0, 0.8, 1)",
      "cubic-bezier(mod(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(rem(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(log(var(--a), 2, 3), 0, 0.8, 1)",
      "cubic-bezier(atan2(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--a), 0, 1, 2), 0, 0.8, 1)",
      // Var-bearing fixed-arity CSS math functions under min arity without direct var()
      "cubic-bezier(pow(2), var(--y), 0.8, 1)",
      "cubic-bezier(pow(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(pow((var(--a))), 0, 0.8, 1)",
      "cubic-bezier(mod(2), var(--y), 0.8, 1)",
      "cubic-bezier(mod(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(rem(2), var(--y), 0.8, 1)",
      "cubic-bezier(atan2(1), var(--y), 0.8, 1)",
      "cubic-bezier(sin(atan2(1)), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0, 0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(calc(var(--a)), 0.5), 0, 0.8, 1)",
      "linear(0, pow(2) 50%, var(--end))",
      "linear(0, clamp(0.2, 0.5) 50%, var(--end))",
      "linear(0, sin(atan2(1)) 50%, var(--end))",
      // Var-bearing linear() stops with multiple Numbers or Percentage + math-fn + Percentage
      "linear(0, 0.5 0.2, var(--end))",
      "linear(0, 0.5 50% 0.2, var(--end))",
      "linear(0, 0.5 0.2 50%, var(--end))",
      "linear(0, 0.5 0.2 var(--p), 1)",
      "linear(0, 0.5 0.5, var(--end))",
      "linear(0, 10% calc(var(--y)) 90%, 1)",
      "linear(0, 10% sin(var(--y)) 90%, 1)",
      "linear(0, 10% min(var(--y), 0.5) 90%, 1)",
    ];

    const validCases = [
      // Closed comments, valid empty/declaration-value var() fallbacks (including arbitrary functions inside var())
      "ease /**/",
      "linear(0, 1) /**/",
      "var(--ease,)",
      "var(--ease, )",
      "var(--ease, /* comment */)",
      "var(--ease, var(--b,))",
      "var(--ease, var(--b, ))",
      "var(--ease, var(--b, /* comment */))",
      "var(--ease, {})",
      "var(--ease, foo:bar)",
      "var(--ease, env(--fallback))",
      "var(--ease, foo())",
      "cubic-bezier(var(--a,), 0, 0.8, 1)",
      "cubic-bezier(var(--x, env(--fallback)), 0, 0.8, 1)",
      "cubic-bezier(var(--x, foo()), 0, 0.8, 1)",
      // cubic-bezier() with var() and CSS Values 4 math (including variadic, optional-arg, and direct-var expansion)
      "cubic-bezier(min(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(max(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(hypot(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(min(var(--a), 0.2, 0.5, 0.8), 0, 0.8, 1)",
      "cubic-bezier(hypot(var(--a), 0.2, 0.3, 0.4), 0, 0.8, 1)",
      "cubic-bezier(log(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(log(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--args)), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--a) + 1), 0, 0.8, 1)",
      "cubic-bezier(mod(var(--args)), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--bounds), 0.5), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--all)), 0, 0.8, 1)",
      "cubic-bezier(var(--x1), 0, 0.8, 1)",
      "cubic-bezier(0.2, var(--y1), var(--x2), var(--y2))",
      "cubic-bezier(var(--points))",
      "cubic-bezier(var(--p1), 0.2, 1.5)",
      "cubic-bezier(var(--p1), 0.2, -0.5)",
      "cubic-bezier(var(--p12), 1.5)",
      "cubic-bezier(0.2, var(--mid), 1.5)",
      "cubic-bezier(var(--x1), 1.5, var(--p2))",
      "cubic-bezier(calc(var(--x1) * 0.5), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + 1), var(--y), 0.8, 1)",
      "cubic-bezier(calc(var(--x) + pi), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + e), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + infinity), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + -infinity), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + nan), 0, 0.8, 1)",
      "cubic-bezier(abs(var(--x)), 0, sign(var(--y)), 1)",
      "cubic-bezier(mod(var(--x), 1), 0, rem(var(--y), 1), 1)",
      "cubic-bezier(hypot(var(--x), 0.5), 0, sqrt(var(--y)), 1)",
      "cubic-bezier(exp(var(--x)), 0, log(var(--y), 2), 1)",
      "cubic-bezier(0.2, 0, calc(var(--x) - 2), 1)",
      "cubic-bezier(calc(var(--x) * 3), 0, calc(2 - var(--y)), 1)",
      "cubic-bezier(calc(sin(calc(var(--a) + 45deg)) + 2), 0, 0.8, 1)",
      "cubic-bezier(sin(calc(var(--a) + 45deg)), 0, 0.8, 1)",
      "cubic-bezier(sin(atan2(var(--a), 45deg)), 0, 0.8, 1)",
      "cubic-bezier(calc(0.2 + 0.3), 0, 0.8, 1)",
      "cubic-bezier(sin(30deg), 0, cos(0deg), 1)",
      "cubic-bezier(sin(90deg), 0, cos(90deg), 1)",
      "cubic-bezier(sin(360deg), 0, 0.8, 1)",
      "cubic-bezier(round(0.5, 0.1), 0, 0.8, 1)",
      "cubic-bezier(pow(0.5, 2), 0, 0.8, 1)",
      // steps() with var() and CSS Values 4 math
      "steps(var(--n))",
      "steps(var(--n), end)",
      "steps(4, var(--pos))",
      "steps(var(--n), var(--pos))",
      "steps(calc(var(--n) + 1), jump-end)",
      "steps(calc(var(--n) - 1), jump-none)",
      "steps(calc(var(--n) * 0.5), jump-none)",
      "steps(round(up, var(--n)), end)",
      "steps(round(nearest, var(--n), 2), jump-end)",
      "steps(calc(sin(calc(var(--a) + 45deg)) + 2), jump-none)",
      "steps(sin(90deg), end)",
      "steps(calc(round(sin(90deg)) + 1), end)",
      "steps(pow(2, 2), end)",
      "steps(round(2.4), end)",
      "steps(calc(1 + 1), jump-none)",
      "steps(calc(1.5), jump-none)",
      "steps(pow(2, 1), jump-none)",
      "steps(calc(sin(90deg) + 1), jump-none)",
      "steps(round(up, 1.1), jump-none)",
      "steps(var(--x, 2), var(--x, end))",
      // linear() with var() and CSS Values 4 math
      "linear(var(--stops))",
      "linear(0, var(--mid), 1)",
      "linear(0, var(--a) 50%, 1)",
      "linear(0, var(--a) 25% 75%, 1)",
      "linear(0, 0.5 25% 75%, var(--end))",
      "linear(0, 25% 75% 0.5, var(--end))",
      "linear(0, var(--y) var(--p), 1)",
      "linear(0, var(--y) var(--p1) var(--p2), 1)",
      "linear(0, var(--y) 25% var(--p2), 1)",
      "linear(0, 25% var(--p2) var(--y), 1)",
      "linear(0, 10% var(--y) 90%, 1)",
      "linear(0, 0.5 var(--stop), 1)",
      "linear(0, 0.5 var(--p1) var(--p2), 1)",
      "linear(0, abs(var(--y)) calc(var(--p) + 10%), 1)",
      "linear(0, round(var(--strategy), var(--y), 0.1) 50%, 1)",
      "linear(0, 0.5 calc(var(--p) + 10%) 90%, 1)",
      "linear(0, calc(var(--a) * 0.5) 50%, 1)",
      "linear(0, calc(var(--y) * 0.5) var(--p), 1)",
      "linear(0, min(var(--a), 0.8) 50%, 1)",
      "linear(0, max(var(--a), 0.2) 50%, 1)",
      "linear(0, 0.5 calc(var(--p) + 10%), 1)",
      "linear(0, 0.5 min(var(--p), 80%), 1)",
      "linear(0, 0.5 max(var(--p), 20%), 1)",
      "linear(0, 0.5 clamp(10%, var(--p), 80%), 1)",
      "linear(0, 0.5 calc(var(--n) * 10%), 1)",
      "linear(0, calc(var(--p) + 10%) 0.5, 1)",
      "linear(0, var(--y) calc(var(--p) + 10%), 1)",
      "linear(0, calc(0.5 + var(--a)) calc(var(--p) + 10%), 1)",
      "linear(0, 0.5 calc(var(--p, 25%)), 1)",
      "linear(0, 0.5 calc(var(--p) * 2), 1)",
      "linear(0, 0.5 min(var(--p), var(--q)), 1)",
      "linear(0, 0.5 clamp(var(--a), var(--p), var(--b)), 1)",
      "linear(0, 0.5 calc(var(--n) * 10% + var(--p)), 1)",
      "linear(0, 0.5 calc(var(--a) + var(--b)), 1)",
      "linear(0, 0.5 calc((var(--a)) - (var(--b))), 1)",
      "linear(0, 0.5 calc(var(--a) /*c*/ + /*c*/ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) /*c*/+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +/*c*/ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)/*c*/ + /*c*/var(--b)), 1)",
      "linear(0, 0.5 calc(10% /*c*/+ 5%), 1)",
      "linear(0, 0.5 calc(10% +/*c*/ 5%), 1)",
      "linear(0, 0.5 calc(var(--a) + -10%), 1)",
      "linear(0, round(0.5) 50%, 1)",
      "linear(0, round(up, 0.5) 50%, 1)",
      "linear(0, round(var(--y)) 50%, 1)",
      "linear(0, round(to-zero, var(--y)) 50%, 1)",
      "linear(0, 0.5 round(50%, 10%), 1)",
      "linear(0, 0.5 round(up, 50%, 10%), 1)",
      "linear(0, 0.5 round(var(--p), 10%), 1)",
      "linear(0, 0.5 round(down, var(--p), var(--step)), 1)",
      "linear(0, pow(2, 1) 50%, 1)",
      "linear(0, sqrt(4) 50%, 1)",
      "linear(0, exp(0) 50%, 1)",
      "linear(0, log(1) 50%, 1)",
      "linear(0, log(8, 2) 50%, 1)",
      "linear(0, sin(0) 50%, 1)",
      "linear(0, cos(0) 50%, 1)",
      "linear(0, tan(0) 50%, 1)",
      "linear(0, sin(90deg) 50%, 1)",
      "linear(0, cos(1rad) 50%, 1)",
      "linear(0, tan(0.1turn) 50%, 1)",
      "linear(0, sin(100grad) 50%, 1)",
      "linear(0, sin(calc(45deg + 45deg)) 50%, 1)",
      "linear(0, sin(calc(2 * 45deg)) 50%, 1)",
      "linear(0, sin(calc(90deg / 2)) 50%, 1)",
      "linear(0, sin(min(45deg, 90deg)) 50%, 1)",
      "linear(0, sin(round(45deg, 15deg)) 50%, 1)",
      "linear(0, sin(calc(var(--a) * 45deg)) 50%, 1)",
      "linear(0, sin(calc(var(--a) + 45deg)) 50%, 1)",
      "linear(0, sin(asin(0.5)) 50%, 1)",
      "linear(0, sin(acos(0.5)) 50%, 1)",
      "linear(0, sin(atan(1)) 50%, 1)",
      "linear(0, sin(atan2(1, 2)) 50%, 1)",
      "linear(0, sin(atan2(45deg, 90deg)) 50%, 1)",
      "linear(0, sin(atan2(50%, 100%)) 50%, 1)",
      "linear(0, sin(atan2(var(--p), 50%)) 50%, 0.5 var(--p), 1)",
    ];

    for (const invalid of invalidCases) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
    for (const valid of validCases) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }
  });

  test("EasingInput commits valid math and nested var() unmodified and rejects malformed inputs at the DOM boundary", () => {
    const committed: Array<string | undefined> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <EasingInput
            aria-label="Easing"
            value="linear"
            onChange={(value, isEphemeral) => {
              if (!isEphemeral) {
                committed.push(value);
              }
            }}
          />
        </TooltipProvider>
      );
    });

    const input = container.querySelector<HTMLInputElement>("input")!;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    const typeAndCommit = (text: string) => {
      act(() => {
        input.focus();
        setter?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
    };

    const validDomExpressions = [
      "cubic-bezier(calc(var(--x) + 1), var(--y), 0.8, 1)",
      "steps(calc(var(--n) + 1), jump-end)",
      "cubic-bezier(0.2, 0.8, 0.2, 1)",
      "cubic-bezier(var(--x1), 0, 0.8, 1)",
      "cubic-bezier(sin(30deg), 0, cos(0deg), 1)",
      "cubic-bezier(round(0.5, 0.1), 0, 0.8, 1)",
      "cubic-bezier(pow(0.5, 2), 0, 0.8, 1)",
      "cubic-bezier(sin(atan2(var(--a), 45deg)), 0, 0.8, 1)",
      "steps(pow(2, 2), end)",
      "steps(round(2.4), end)",
      "steps(var(--n), jump-end)",
      "linear(0, 0.5 calc(var(--p) + 10%), 1)",
      "linear(0, 0.5 min(var(--p), 80%), 1)",
      "linear(0, 0.5 calc(var(--p, 25%)), 1)",
      "linear(0, 0.5 round(up, 50%, 10%), 1)",
      "linear(0, sin(90deg) 50%, 1)",
      "linear(0, pow(0.5, 2) 50%, 1)",
      "linear(0, sin(atan2(var(--p), 50%)) 50%, 1)",
      "var(--ease)",
      "var(--ease, )",
      "var(--ease, /* comment */)",
      "var(--ease, var(--b,))",
      "var(--ease, {})",
      "var(--ease, foo:bar)",
      "var(--ease, env(--fallback))",
      "var(--ease, foo())",
      "cubic-bezier(var(--x, env(--fallback)), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--args)), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--bounds), 0.5), 0, 0.8, 1)",
      "cubic-bezier(log(var(--a)), 0, 0.8, 1)",
      "linear(0, 10% var(--y) 90%, 1)",
      "linear(0, 1) /**/",
      "var(--ease, ease-out)",
      "var(--ease, cubic-bezier(0.2, 0.8, 0.2, 1))",
    ];

    for (const expr of validDomExpressions) {
      typeAndCommit(expr);
    }
    expect(committed).toEqual(validDomExpressions);

    // Valid empty fallback normalization and camelCase keyword normalization at the DOM boundary
    committed.length = 0;
    typeAndCommit("var(--ease,)");
    typeAndCommit("easeOut");
    expect(committed).toEqual(["var(--ease, )", "ease-out"]);

    committed.length = 0;

    const invalidDomExpressions = [
      // Malformed text that must not be coerced to keywords via kebabCase
      "linear()",
      "linear(,)",
      "ease,",
      "ease, out",
      "--ease",
      "(ease)",
      '"ease"',
      "ease /*",
      "ease /*/",
      "linear(0, 1) /*/",
      "cubic-bezier(calc(var(--a) + 1), 0, 0.8, 1) /*/",
      // Non-var substitution functions env()/attr() outside var() fallbacks
      "cubic-bezier(env(--x), bogus)",
      "steps(env(--n), bogus)",
      "linear(0, env(--a) bogus garbage)",
      "cubic-bezier(attr(data-x), bogus)",
      // Fixed-arity math over/under-arity and Percentage + math-fn + Percentage linear() stops
      "cubic-bezier(sin(var(--a), 2), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--a), 2, 3), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--a), 0, 1, 2), 0, 0.8, 1)",
      "cubic-bezier(pow(2), var(--y), 0.8, 1)",
      "cubic-bezier(pow(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(mod(2), var(--y), 0.8, 1)",
      "cubic-bezier(rem(2), var(--y), 0.8, 1)",
      "cubic-bezier(atan2(1), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0, 0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(calc(var(--a)), 0.5), 0, 0.8, 1)",
      "linear(0, pow(2) 50%, var(--end))",
      "linear(0, sin(atan2(1)) 50%, var(--end))",
      "linear(0, 10% calc(var(--y)) 90%, 1)",
      "linear(0, 10% sin(var(--y)) 90%, 1)",
      // Invalid var() and fallbacks
      "var(not-a-var)",
      "var(--)",
      "var()",
      "var(--ease ease)",
      "var(--ease, ;)",
      "var(--ease, var(not-a-var))",
      "var(--ease, var(--b, var(not-a-var)))",
      "var(--ease, foo: var(not-a-var))",
      "var(--ease, { var(not-a-var) })",
      "cubic-bezier(0.2, 0.8, 0.2, var(not-a-var))",
      "cubic-bezier(var(bad), var(--ok, 0.5), 0.8, 1)",
      "cubic-bezier(0.1, , 0.2, 1)",
      "cubic-bezier(0.1, , var(--x), 1)",
      "cubic-bezier(0.1, 0.2, 0.3, 1, )",
      "cubic-bezier(0.1, 0.2, 0.3, var(--y), )",
      "cubic-bezier(0.2, 0, 0.8, 1, 2)",
      "cubic-bezier(0.2, 0, 0.8, 1, var(--extra))",
      "cubic-bezier(linear(0, 1), var(--y), 0.8, 1)",
      "cubic-bezier(bogus(var(--x)), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + bogus), 0, 0.8, 1)",
      "steps(4, jump-end, extra)",
      "steps(4, var(--pos), extra)",
      "cubic-bezier(0.1 0.2 0.3 1)",
      "cubic-bezier(0.1 0.2 var(--x) 1)",
      "steps(4 jump-end)",
      "steps(var(--n) jump-end)",
      "steps(2.0, end)",
      "steps(2.0, var(--pos))",
      "steps(1, jump-none)",
      "steps(foo(var(--n)), end)",
      "bogus(var(--x))",
      "ease, linear",
      "inherit",
      "linear(0, )",
      "linear(0, var(--mid), )",
      "linear(0, 0.5 0.2, var(--end))",
      "linear(0, 0.5 50% 0.2, var(--end))",
      "linear(0, linear(0, 1), var(--end))",
    ];

    for (const expr of invalidDomExpressions) {
      typeAndCommit(expr);
      expect(committed, `must reject at DOM boundary: ${expr}`).toEqual([]);
    }

    // Stylesheet safety: rejected unclosed `/*/` would swallow subsequent rules,
    // whereas accepted closed `/**/` preserves subsequent stops and rules.
    const unsafeStyle = document.createElement("style");
    unsafeStyle.textContent =
      "@keyframes k { 0% { animation-timing-function: linear(0, 1) /*/; opacity: 0; } 100% { opacity: 1; } } .after { color: red; }";
    document.body.appendChild(unsafeStyle);
    expect(unsafeStyle.sheet?.cssRules).toHaveLength(1);

    const safeStyle = document.createElement("style");
    safeStyle.textContent =
      "@keyframes k { 0% { animation-timing-function: linear(0, 1) /**/; opacity: 0; } 100% { opacity: 1; } } .after { color: red; }";
    document.body.appendChild(safeStyle);
    expect(safeStyle.sheet?.cssRules).toHaveLength(2);
    expect(
      (safeStyle.sheet?.cssRules[0] as CSSKeyframesRule).cssRules
    ).toHaveLength(2);
  });

  test("blocks disabled CssValueInput and CssValueInputContainer programmatic events without mutating intermediate state or calling callbacks", async () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={populatedKeyframes}
            disabled
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => [{ type: "var", value: "space" }]}
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(keyframeTrigger).not.toBeNull();
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    // Test OffsetInput (direct CssValueInput: inputs[0]) and AnimationTransforms (CssValueInputContainer: inputs[1], inputs[6])
    for (const input of [inputs[0], inputs[1], inputs[6]]) {
      act(() => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
        );
        setter?.call(input, "42");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
        setter?.call(input, "not-a-valid-value");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
        setter?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Backspace", bubbles: true })
        );
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
        input.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
      });
    }

    expect(onChange).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();

    // Also verify a direct disabled CssValueInput blocks all callbacks (including highlight and abort)
    const callbacks = {
      onChange: vi.fn(),
      onChangeComplete: vi.fn(),
      onHighlight: vi.fn(),
      onAbort: vi.fn(),
      onReset: vi.fn(),
    };
    const directContainer = document.createElement("div");
    document.body.appendChild(directContainer);
    const directRoot = createRoot(directContainer);
    act(() => {
      directRoot.render(
        <TooltipProvider>
          <CssValueInput
            disabled
            property="opacity"
            styleSource="default"
            value={undefined}
            intermediateValue={undefined}
            getOptions={() => [{ type: "var", value: "space" }]}
            {...callbacks}
          />
        </TooltipProvider>
      );
    });
    const directInput =
      directContainer.querySelector<HTMLInputElement>("input")!;
    act(() => {
      directInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
      setter?.call(directInput, "50%");
      directInput.dispatchEvent(new Event("input", { bubbles: true }));
      directInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
      setter?.call(directInput, "");
      directInput.dispatchEvent(new Event("input", { bubbles: true }));
      directInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Backspace", bubbles: true })
      );
      directInput.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    });
    expect(callbacks.onChange).not.toHaveBeenCalled();
    expect(callbacks.onChangeComplete).not.toHaveBeenCalled();
    expect(callbacks.onHighlight).not.toHaveBeenCalled();
    expect(callbacks.onAbort).not.toHaveBeenCalled();
    expect(callbacks.onReset).not.toHaveBeenCalled();
    act(() => directRoot.unmount());
  });

  test("closes open menu and clears active highlight when CssValueInput transitions to disabled without reopening on re-enable", () => {
    const callbacks = {
      onChange: vi.fn(),
      onChangeComplete: vi.fn(),
      onHighlight: vi.fn(),
      onAbort: vi.fn(),
      onReset: vi.fn(),
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const renderInput = (disabled: boolean) =>
      act(() => {
        root!.render(
          <TooltipProvider>
            <CssValueInput
              disabled={disabled}
              property="animation-timing-function"
              styleSource="default"
              value={{ type: "keyword", value: "ease" }}
              intermediateValue={undefined}
              getOptions={() => [
                { type: "keyword", value: "ease" },
                { type: "keyword", value: "linear" },
                { type: "var", value: "brand-ease" },
              ]}
              {...callbacks}
            />
          </TooltipProvider>
        );
      });

    renderInput(false);
    const input = container.querySelector<HTMLInputElement>("input")!;
    act(() => {
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(document.body.querySelector('[role="listbox"]')).not.toBeNull();
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(callbacks.onHighlight).toHaveBeenCalledWith(
      expect.objectContaining({ type: "keyword" })
    );

    callbacks.onHighlight.mockClear();
    renderInput(true);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
    expect(callbacks.onHighlight).toHaveBeenCalledTimes(1);
    expect(callbacks.onHighlight).toHaveBeenCalledWith(undefined);

    callbacks.onHighlight.mockClear();
    renderInput(false);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
    expect(callbacks.onHighlight).not.toHaveBeenCalled();
  });

  test("clears highlighted ephemeral preview when EasingInput transitions to disabled", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const renderEasing = (disabled: boolean) =>
      act(() => {
        root!.render(
          <TooltipProvider>
            <EasingInput
              disabled={disabled}
              value="ease"
              getAvailableUnitVariables={() => []}
              onChange={onChange}
            />
          </TooltipProvider>
        );
      });

    renderEasing(false);
    const input = container.querySelector<HTMLInputElement>("input")!;
    act(() => {
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(document.body.querySelector('[role="listbox"]')).not.toBeNull();
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(onChange).toHaveBeenCalledWith(expect.any(String), true);

    onChange.mockClear();
    renderEasing(true);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(undefined, true);

    onChange.mockClear();
    renderEasing(false);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  test("LocalStyleBlockEditor still deletes an existing declaration after an intermediate invalid edit", () => {
    const applied: Array<Map<string, unknown>> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const initial = new Map<
      "color" | "opacity",
      | { type: "keyword"; value: string }
      | { type: "unit"; unit: "number"; value: number }
    >([
      ["color", { type: "keyword", value: "red" }],
      ["opacity", { type: "unit", unit: "number", value: 0.5 }],
    ]);
    act(() => {
      root!.render(
        <LocalStyleBlockEditor
          styles={initial}
          cssVars={new Map()}
          availableVariables={[]}
          onApply={(next) => {
            applied.push(new Map(next));
          }}
        />
      );
    });
    const editor = container.querySelector<HTMLElement>(".cm-content")!;
    const setEditorTextAndBlur = (text: string) => {
      const view = (
        editor as HTMLElement & {
          cmView?: {
            view?: {
              dispatch: (spec: unknown) => void;
              state: { doc: { length: number } };
            };
          };
        }
      ).cmView?.view;
      expect(view).toBeDefined();
      act(() => {
        editor.focus();
        view!.dispatch({
          changes: { from: 0, to: view!.state.doc.length, insert: text },
        });
        editor.blur();
      });
    };

    // 1. Typo makes `color` invalid on blur
    setEditorTextAndBlur("color: re;\nopacity: 0.5");
    expect(applied.at(-1)?.has("color")).toBe(true);

    // 2. Deleting the broken line and blurring must delete `color`
    setEditorTextAndBlur("opacity: 0.5");
    expect(applied.at(-1)?.has("color")).toBe(false);
    expect(applied.at(-1)?.has("opacity")).toBe(true);
  });

  test("exposes accessible names from visible labels/tooltips and syncs AnimationTransforms scale link on external updates and resets", async () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const renderKeyframes = (keyframes: AnimationKeyframe[]) =>
      act(() => {
        root!.render(
          <TooltipProvider>
            <Keyframes
              value={keyframes}
              getCssVars={() => new Map()}
              getAvailableVariables={() => []}
              getAvailableUnitVariables={() => []}
              onChange={onChange}
            />
          </TooltipProvider>
        );
      });

    renderKeyframes([
      {
        offset: 0,
        styles: {
          scale: {
            type: "tuple",
            value: [{ type: "unit", unit: "number", value: 1 }],
          },
        },
      },
    ]);

    // Add keyframe stop and Remove keyframe buttons expose accessible names
    const addButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe stop"]'
    );
    expect(addButton).not.toBeNull();
    const removeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove keyframe"]'
    );
    expect(removeButton).not.toBeNull();

    // Open stop floating panel
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    )!;
    await act(async () => {
      trigger.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Offset, Translate X/Y, Scale X/Y, and Scale link toggle expose accessible names
    expect(
      document.body.querySelector('input[aria-label="Offset"]')
    ).not.toBeNull();
    expect(
      document.body.querySelector('input[aria-label="Translate X"]')
    ).not.toBeNull();
    expect(
      document.body.querySelector('input[aria-label="Translate Y"]')
    ).not.toBeNull();
    const scaleXInput = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Scale X"]'
    );
    const scaleYInput = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Scale Y"]'
    );
    expect(scaleXInput).not.toBeNull();
    expect(scaleYInput).not.toBeNull();
    const linkToggle = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Unlink scale axes"]'
    );
    expect(linkToggle).not.toBeNull();
    expect(linkToggle!.getAttribute("aria-pressed")).toBe("true");

    // External update to asymmetric 2-axis scale (e.g. via CSS editor or undo) must automatically unlink
    renderKeyframes([
      {
        offset: 0,
        styles: {
          scale: {
            type: "tuple",
            value: [
              { type: "unit", unit: "number", value: 1 },
              { type: "unit", unit: "number", value: 2 },
            ],
          },
        },
      },
    ]);
    const unlinkedToggle = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Link scale axes"]'
    );
    expect(unlinkedToggle).not.toBeNull();
    expect(unlinkedToggle!.getAttribute("aria-pressed")).toBe("false");

    // External reset of scale to undefined must automatically re-link
    renderKeyframes([{ offset: 0, styles: {} }]);
    const relinkedToggle = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Unlink scale axes"]'
    );
    expect(relinkedToggle).not.toBeNull();
    expect(relinkedToggle!.getAttribute("aria-pressed")).toBe("true");

    // Rotate and Opacity inputs are associated with their visible <label> elements
    const labels = Array.from(document.body.querySelectorAll("label"));
    const rotateLabel = labels.find((el) => el.textContent === "Rotate");
    const opacityLabel = labels.find((el) => el.textContent === "Opacity");
    expect(rotateLabel?.htmlFor).toBeTruthy();
    expect(opacityLabel?.htmlFor).toBeTruthy();
    expect(
      document.getElementById(rotateLabel!.htmlFor)?.getAttribute("name")
    ).toBe("rotate");
    expect(
      document.getElementById(opacityLabel!.htmlFor)?.getAttribute("name")
    ).toBe("opacity");

    // Label association persists when rotate and opacity are locally set (resettable)
    renderKeyframes([
      {
        offset: 0,
        styles: {
          rotate: {
            type: "tuple",
            value: [{ type: "unit", unit: "deg", value: 45 }],
          },
          opacity: { type: "unit", unit: "%", value: 50 },
        },
      },
    ]);
    const resettableLabels = Array.from(
      document.body.querySelectorAll("label")
    );
    const resettableRotateLabel = resettableLabels.find(
      (el) => el.textContent === "Rotate"
    );
    const resettableOpacityLabel = resettableLabels.find(
      (el) => el.textContent === "Opacity"
    );
    expect(resettableRotateLabel?.htmlFor).toBeTruthy();
    expect(resettableOpacityLabel?.htmlFor).toBeTruthy();
    expect(
      document
        .getElementById(resettableRotateLabel!.htmlFor)
        ?.getAttribute("name")
    ).toBe("rotate");
    expect(
      document
        .getElementById(resettableOpacityLabel!.htmlFor)
        ?.getAttribute("name")
    ).toBe("opacity");
  });
});
