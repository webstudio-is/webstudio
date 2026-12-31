import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import type { AnimationKeyframe } from "@webstudio-is/sdk";
import { CssValueInput } from "../css-value-input";
import { Keyframes } from "./animation-keyframes";
import { LocalStyleBlockEditor } from "~/builder/shared/css-editor/local-style-block-editor";
import { EasingInput } from "./easing-input";
import { isValidSingleEasingValue } from "@webstudio-is/css-data";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

const cleanupDom = () => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
};

afterEach(cleanupDom);

const renderInTooltip = (element: React.ReactNode) => {
  cleanupDom();
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<TooltipProvider>{element}</TooltipProvider>);
  });
  return container;
};

const openKeyframeDialog = async (container: HTMLElement, index = 0) => {
  const triggers = Array.from(
    container.querySelectorAll<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    )
  );
  const trigger = triggers[index];
  expect(trigger).toBeDefined();
  await act(async () => {
    trigger!.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

const commitInputValue = (input: HTMLInputElement, text: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    input.focus();
    setter?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
  });
};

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
  value,
  disabled,
  showEasing = false,
  onChange = vi.fn(),
}: {
  value?: AnimationKeyframe[];
  disabled?: boolean;
  showEasing?: boolean;
  onChange?: (
    value: AnimationKeyframe[] | undefined,
    isEphemeral?: boolean
  ) => void;
} = {}) =>
  renderInTooltip(
    <Keyframes
      value={
        value ??
        (showEasing
          ? [...populatedKeyframes, { offset: 1, styles: {} }]
          : populatedKeyframes)
      }
      disabled={disabled}
      showEasing={showEasing}
      getCssVars={() => new Map()}
      getAvailableVariables={() => []}
      getAvailableUnitVariables={() => []}
      onChange={onChange}
    />
  );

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
    await openKeyframeDialog(container);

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

    await openKeyframeDialog(container);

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

    const addStopButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe stop"]'
    );
    expect(addStopButton).not.toBeNull();
    expect(addStopButton!.disabled).toBe(false);
    act(() => {
      addStopButton!.click();
    });

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenNthCalledWith(
      2,
      [...populatedKeyframes, { offset: undefined, styles: {} }],
      false
    );
  });

  test("edits and resets individual axes and mirrors linked scale edits", async () => {
    const committed: AnimationKeyframe[] = [];
    const container = renderKeyframes({
      onChange: (next, isEphemeral) => {
        if (next !== undefined && !isEphemeral) {
          committed.push(next[0]);
        }
      },
    });
    await openKeyframeDialog(container);
    const edit = (name: string, value: string) => {
      const field = document.body.querySelector<HTMLInputElement>(
        `input[aria-label="${name}"]`
      )!;
      commitInputValue(field, value);
      return committed.at(-1)?.styles;
    };
    const px = (value: number) => ({ type: "unit", unit: "px", value });
    const percent = (value: number) => ({ type: "unit", unit: "%", value });
    expect(edit("Translate Y", "30px")?.translate).toEqual({
      type: "tuple",
      value: [px(10), px(30)],
    });
    expect(edit("Translate X", "")?.translate).toEqual({
      type: "tuple",
      value: [px(0), px(20)],
    });
    expect(edit("Scale X", "90%")?.scale).toEqual({
      type: "tuple",
      value: [percent(90), percent(80)],
    });
    act(() => {
      document.body
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Link scale axes"]'
        )!
        .click();
    });
    expect(edit("Scale Y", "75%")?.scale).toEqual({
      type: "tuple",
      value: [percent(75), percent(75)],
    });
  });

  test("disables easing input when keyframes are read-only", async () => {
    const container = renderKeyframes({
      disabled: true,
      showEasing: true,
      onChange: vi.fn(),
    });

    await openKeyframeDialog(container);

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    expect(inputs).toHaveLength(8);
    expect(inputs[1].disabled).toBe(true);
  });

  test.each(["cubic-bezier(", "linear("])(
    "selects the %s easing suggestion",
    (prefix) => {
      const onChange = vi.fn();
      const container = renderInTooltip(
        <EasingInput value="ease" onChange={onChange} />
      );
      const input = container.querySelector("input")!;
      act(() => {
        input.focus();
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
      });
      const option = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      ).find((item) => item.textContent?.startsWith(prefix));
      expect(option).toBeDefined();
      act(() => option!.click());
      expect(onChange).toHaveBeenCalledWith(option!.textContent, false);
    }
  );

  test("EasingInput preserves keyword dropdown chevron", () => {
    const container = renderInTooltip(
      <EasingInput
        aria-label="Easing"
        value="ease-out"
        defaultValue="linear"
        onChange={vi.fn()}
      />
    );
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
    const container = renderKeyframes({
      value: singleScaleAndVarRotate,
      onChange,
    });

    await openKeyframeDialog(container);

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
    commitInputValue(inputs[1], "");
    const nonEphemeralTranslateWrites = onChange.mock.calls.filter(
      ([next, isEphemeral]) =>
        isEphemeral === false && next?.[0]?.styles?.translate !== undefined
    );
    expect(nonEphemeralTranslateWrites).toHaveLength(0);
  });

  test("strips stale easing when a stop becomes the final stop via delete or offset reorder", async () => {
    const committed: AnimationKeyframe[][] = [];
    const onCommit = (
      next: AnimationKeyframe[] | undefined,
      isEphemeral?: boolean
    ) => {
      if (next !== undefined && !isEphemeral) {
        committed.push(next);
      }
    };
    const container = renderKeyframes({
      value: [
        { offset: 0, easing: "ease-in", styles: {} },
        { offset: 0.5, easing: "steps(4, end)", styles: {} },
        { offset: 1, styles: {} },
      ],
      showEasing: true,
      onChange: onCommit,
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
    committed.length = 0;

    const reorderContainer = renderKeyframes({
      value: [
        { offset: 0, easing: "ease-in", styles: {} },
        { offset: 0.5, easing: "steps(4, end)", styles: {} },
        { offset: 0.8, styles: {} },
      ],
      showEasing: true,
      onChange: onCommit,
    });

    await openKeyframeDialog(reorderContainer, 1);

    const offsetInput = document.body.querySelector<HTMLInputElement>("input");
    expect(offsetInput).not.toBeNull();
    commitInputValue(offsetInput!, "100%");

    expect(committed.at(-1)).toEqual([
      { offset: 0, easing: "ease-in", styles: {} },
      { offset: 0.8, styles: {} },
      { offset: 1, styles: {} },
    ]);
  });

  test("EasingInput strips var() preview fallbacks and blocks disabled dialog editing", () => {
    const onChange = vi.fn();
    const container = renderInTooltip(
      <EasingInput
        aria-label="Easing"
        value="cubic-bezier(0.2, 0.8, 0.2, 1)"
        disabled
        onChange={onChange}
      />
    );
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
    const container = renderKeyframes({
      value: [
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
      ],
      onChange,
    });

    await openKeyframeDialog(container);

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
    for (const input of [inputs[1], inputs[3], inputs[5]]) {
      commitInputValue(input, "");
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
    const varAndVectorContainer = renderKeyframes({
      value: [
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
      ],
    });
    await openKeyframeDialog(varAndVectorContainer);
    const varCmContent =
      document.body.querySelector<HTMLElement>(".cm-content");
    expect(varCmContent?.textContent).toContain("translate: var(--offset)");
    expect(varCmContent?.textContent).toContain("scale: var(--zoom)");
    expect(varCmContent?.textContent).toContain("rotate: 1 0 0 45deg");
  });

  test("does not commit spurious delete on unset scale X reset and treats 1 and 100% scale identity defaults consistently", async () => {
    const onChange = vi.fn();
    const container = renderKeyframes({
      value: [{ offset: 0, styles: {} }],
      onChange,
    });

    await openKeyframeDialog(container);

    const inputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    // Resetting unset Scale X, Rotate, and Opacity must not commit spurious deletes
    for (const input of [inputs[3], inputs[5], inputs[6]]) {
      commitInputValue(input, "");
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
    const committed: AnimationKeyframe[][] = [];
    const container2 = renderKeyframes({
      value: [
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
      ],
      onChange: (next, isEphemeral) => {
        if (next !== undefined && !isEphemeral) {
          committed.push(next);
        }
      },
    });

    await openKeyframeDialog(container2);

    const inputs2 = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    );
    commitInputValue(inputs2[4], "");
    expect(committed.at(-1)?.[0]?.styles).toEqual({});

    // scale: 1 100% must initialize as linked
    const container3 = renderKeyframes({
      value: [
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
      ],
    });
    await openKeyframeDialog(container3);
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

  test("isValidSingleEasingValue enforces CSS Values 4 math unit types via browser CSS.supports", () => {
    const browserRejectedUnitCases = [
      // Dimension/percentage mismatches that require real browser CSS Values 4 type checking
      "cubic-bezier(round(50%), 0, 0.8, 1)",
      "cubic-bezier(round(50%, 10%), 0, 0.8, 1)",
      "cubic-bezier(pow(50%, 2), 0, 0.8, 1)",
      "cubic-bezier(calc(10px), 0, 0.8, 1)",
      "cubic-bezier(calc(50%), 0, 0.8, 1)",
      "cubic-bezier(calc(90deg), 0, 0.8, 1)",
      "cubic-bezier(sin(50%), 0, 0.8, 1)",
      "cubic-bezier(sin(10px), 0, 0.8, 1)",
      "steps(round(50%), end)",
      "steps(round(50%, 10%), end)",
      "steps(pow(50%, 2), end)",
      "steps(calc(10px), end)",
      "steps(calc(50%), end)",
      "steps(calc(90deg), end)",
      "steps(sin(50%), end)",
      "steps(sin(10px), end)",
      "linear(0, 0.5 round(50%), 1)",
      "linear(0, 0.5 round(up, 50%), 1)",
      "linear(0, round(50%) 50%, 1)",
      "linear(0, 0.5 round(50%, 1), 1)",
      "linear(0, pow(50%, 2) 50%, 1)",
      "linear(0, 0.5 pow(2, 1), 1)",
      "linear(0, sqrt(50%) 50%, 1)",
      "linear(0, exp(50%) 50%, 1)",
      "linear(0, log(50%) 50%, 1)",
      "linear(0, log(10, 50%) 50%, 1)",
      "linear(0, sin(50%) 50%, 1)",
      "linear(0, cos(50%) 50%, 1)",
      "linear(0, tan(50%) 50%, 1)",
      "linear(0, sin(45deg + 1) 50%, 1)",
      "linear(0, sin(45deg * 45deg) 50%, 1)",
      "linear(0, sin(round(45deg)) 50%, 1)",
      "linear(0, sin(10px) 50%, 1)",
      "linear(0, pow(90deg, 2) 50%, 1)",
      "linear(0, 0.5 sin(90deg), 1)",
      "linear(0, asin(0.5) 50%, 1)",
      "linear(0, acos(0.5) 50%, 1)",
      "linear(0, atan(1) 50%, 1)",
      "linear(0, atan2(1, 2) 50%, 1)",
      "linear(0, sin(asin(45deg)) 50%, 1)",
      "linear(0, sin(acos(50%)) 50%, 1)",
      "linear(0, sin(atan2(1, 45deg)) 50%, 1)",
    ];

    const browserAcceptedMathCases = [
      "cubic-bezier(sin(30deg), 0, cos(0deg), 1)",
      "steps(round(up, 1.1), jump-none)",
      "linear(0, sin(atan2(45deg, 90deg)) 50%, 1)",
      "linear(0, 0.5 round(up, 50%, 10%), 1)",
    ];

    for (const invalid of browserRejectedUnitCases) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
    for (const valid of browserAcceptedMathCases) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }
  });

  test("EasingInput commits valid values, normalizes empty var() fallback and camelCase keywords, and rejects malformed inputs at the DOM boundary", () => {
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
      "cubic-bezier(0.2, 0.8, 0.2, 1)",
      "cubic-bezier(calc(var(--x) + 1), var(--y), 0.8, 1)",
      "steps(var(--n), jump-end)",
      "linear(0, 0.5 calc(var(--p) + 10%), 1)",
      "var(--ease)",
      "var(--ease, ease-out)",
      "linear(0, 1) /**/",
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
      "ease,",
      "--ease",
      "(ease)",
      '"ease"',
      "ease /*/",
      "linear(0, 1) /*/",
      // Validator & browser CSS.supports rejections through the input boundary
      "ease, linear",
      "inherit",
      "steps(1, jump-none)",
      "var(not-a-var)",
      "cubic-bezier(calc(10px), 0, 0.8, 1)",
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

  test("EasingInput validates before commit in both CssValueInput and ValueEditorDialog", async () => {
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
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    const input = container.querySelector<HTMLInputElement>("input")!;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;

    // Values that pass generic animation-timing-function parsing (lists, CSS-wide keywords,
    // malformed var()-bearing functions) must fail inside CssValueInput before commit,
    // without firing spurious ephemeral or non-ephemeral onChange callbacks.
    for (const invalid of [
      "ease, linear",
      "inherit",
      "cubic-bezier(var(--a), bogus)",
    ]) {
      act(() => {
        input.focus();
        setter?.call(input, invalid);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
    }
    expect(onChange).not.toHaveBeenCalled();

    // Restore valid complex value so ValueEditorDialog trigger is visible, then open it.
    act(() => {
      root!.render(
        <TooltipProvider>
          <EasingInput
            key="dialog"
            aria-label="Easing"
            value="cubic-bezier(0.2, 0.8, 0.2, 1)"
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    const maximizeButton = container.querySelector<HTMLButtonElement>("button");
    expect(maximizeButton).not.toBeNull();
    await act(async () => {
      maximizeButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const editor = document.body.querySelector<HTMLElement>(".cm-content")!;
    expect(editor).not.toBeNull();
    const setDialogText = (text: string) => {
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

    for (const invalid of [
      "ease, linear",
      "inherit",
      "cubic-bezier(var(--a), bogus)",
    ]) {
      setDialogText(invalid);
      expect(editor.getAttribute("aria-invalid"), invalid).toBe("true");
      expect(onChange, invalid).not.toHaveBeenCalled();
    }

    setDialogText("cubic-bezier(0.1, 0.7, 0.3, 1)");
    expect(editor.getAttribute("aria-invalid")).toBeNull();
    expect(onChange).toHaveBeenCalledWith(
      "cubic-bezier(0.1, 0.7, 0.3, 1)",
      false
    );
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

  test("LocalStyleBlockEditor does not write untouched expanded longhands for an existing unexpanded shorthand on unrelated edits", () => {
    const applied: Array<Map<string, unknown>> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const initial = new Map<
      string,
      | { type: "unparsed"; value: string }
      | { type: "unit"; unit: "number"; value: number }
    >([["border", { type: "unparsed", value: "1px solid red" }]]);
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
    const view = (
      editor as HTMLElement & {
        cmView?: {
          view?: {
            dispatch: (spec: unknown) => void;
            state: { doc: { length: number; toString: () => string } };
          };
        };
      }
    ).cmView?.view;
    expect(view).toBeDefined();
    act(() => {
      editor.focus();
      view!.dispatch({
        changes: {
          from: 0,
          to: view!.state.doc.length,
          insert: "border: 1px solid red;\nopacity: 0.5",
        },
      });
      editor.blur();
    });

    const latest = applied.at(-1);
    expect(latest).toBeDefined();
    expect(Array.from(latest!.keys())).toEqual(["border", "opacity"]);
    expect(latest!.get("border")).toEqual({
      type: "unparsed",
      value: "1px solid red",
    });
    expect(latest!.get("opacity")).toEqual({
      type: "unit",
      unit: "number",
      value: 0.5,
    });
    expect(latest!.has("border-top-width")).toBe(false);
    expect(latest!.has("border-top-style")).toBe(false);
    expect(latest!.has("border-top-color")).toBe(false);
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

  test("easingStorage='style' edits animation-timing-function in stop styles, hides handled easing from Add styles, preserves non-single raw values, and preserves authored final-stop CSS easing on edits and stop deletes", async () => {
    const committed: AnimationKeyframe[][] = [];
    const renderCssKeyframes = (value: AnimationKeyframe[]) =>
      renderInTooltip(
        <Keyframes
          value={value}
          showEasing
          easingStorage="style"
          getCssVars={() => new Map()}
          getAvailableVariables={() => []}
          getAvailableUnitVariables={() => []}
          onChange={(next, isEphemeral) => {
            if (next !== undefined && !isEphemeral) {
              committed.push(next);
            }
          }}
        />
      );

    // 1. Handled single easing edits styles["animation-timing-function"] without .easing,
    //    hides the declaration from Add styles, and preserves final-stop CSS easing on edits/clears.
    const container = renderCssKeyframes([
      {
        offset: 0,
        styles: {
          opacity: { type: "unit", unit: "number", value: 0 },
          "animation-timing-function": { type: "keyword", value: "ease-in" },
        },
      },
      {
        offset: 0.5,
        styles: {
          "animation-timing-function": {
            type: "unparsed",
            value: "ease, linear",
          },
        },
      },
      {
        offset: 1,
        styles: {
          "animation-timing-function": { type: "keyword", value: "ease-out" },
        },
      },
    ]);

    await openKeyframeDialog(container, 0);
    const firstEasing = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(firstEasing).not.toBeNull();
    expect(firstEasing!.value).toBe("ease-in");
    // Handled single easing is not duplicated in Add styles
    expect(
      document.body.querySelector<HTMLElement>(".cm-content")?.textContent
    ).not.toContain("animation-timing-function");

    commitInputValue(firstEasing!, "cubic-bezier(0.2, 0.8, 0.2, 1)");
    const afterSet = committed.at(-1)!;
    expect("easing" in afterSet[0]).toBe(false);
    expect(afterSet[0].styles["animation-timing-function"]).toEqual({
      type: "function",
      name: "cubic-bezier",
      args: {
        type: "layers",
        value: [
          { type: "unit", unit: "number", value: 0.2 },
          { type: "unit", unit: "number", value: 0.8 },
          { type: "unit", unit: "number", value: 0.2 },
          { type: "unit", unit: "number", value: 1 },
        ],
      },
    });
    // Authored final-stop CSS animation-timing-function is preserved on unrelated edits
    expect(afterSet[2].styles["animation-timing-function"]).toEqual({
      type: "keyword",
      value: "ease-out",
    });

    // Clearing omits styles["animation-timing-function"] on the edited stop only
    commitInputValue(firstEasing!, "");
    const afterClear = committed.at(-1)!;
    expect("animation-timing-function" in afterClear[0].styles).toBe(false);
    expect(afterClear[2].styles["animation-timing-function"]).toEqual({
      type: "keyword",
      value: "ease-out",
    });

    // 2. Non-single raw animation-timing-function stays visible in Add styles (no silent data loss)
    await openKeyframeDialog(container, 0); // close 0%
    await openKeyframeDialog(container, 1); // open 50%
    const secondEasing = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(secondEasing!.value).toBe("");
    expect(secondEasing!.placeholder).toBe("");
    expect(
      document.body.querySelector<HTMLElement>(".cm-content")?.textContent
    ).toContain("animation-timing-function: ease, linear");

    // Clearing an already-unset Easing input must not delete an unhandled raw declaration in Add styles
    const commitsBeforeNoopClear = committed.length;
    commitInputValue(secondEasing!, "");
    expect(committed.length).toBe(commitsBeforeNoopClear);
    expect(
      document.body.querySelector<HTMLElement>(".cm-content")?.textContent
    ).toContain("animation-timing-function: ease, linear");

    // 3. Final stop hides Easing control while keeping its authored CSS declaration visible in Add styles
    await openKeyframeDialog(container, 1); // close 50%
    await openKeyframeDialog(container, 2); // open 100%
    expect(
      document.body.querySelector<HTMLInputElement>(
        'input[aria-label="Easing"]'
      )
    ).toBeNull();
    expect(
      document.body.querySelector<HTMLElement>(".cm-content")?.textContent
    ).toContain("animation-timing-function: ease-out");

    // 4. Deleting final stop preserves authored animation-timing-function on the stop that becomes final
    committed.length = 0;
    const deleteContainer = renderCssKeyframes([
      {
        offset: 0,
        styles: {
          "animation-timing-function": { type: "keyword", value: "ease-in" },
        },
      },
      {
        offset: 0.5,
        styles: {
          "animation-timing-function": {
            type: "unparsed",
            value: "steps(4, end)",
          },
        },
      },
      { offset: 1, styles: {} },
    ]);
    const deleteButtons = Array.from(
      deleteContainer.querySelectorAll<HTMLButtonElement>("button")
    ).filter((button) => button.getAttribute("aria-haspopup") !== "dialog");
    act(() => {
      deleteButtons.at(-1)!.click();
    });
    expect(committed.at(-1)).toEqual([
      {
        offset: 0,
        styles: {
          "animation-timing-function": { type: "keyword", value: "ease-in" },
        },
      },
      {
        offset: 0.5,
        styles: {
          "animation-timing-function": {
            type: "unparsed",
            value: "steps(4, end)",
          },
        },
      },
    ]);

    // 5. CSS Animations 1 §3.1: omitted easing stays blank (inherits consuming animation),
    //    explicitly authoring "ease" persists styles["animation-timing-function"],
    //    last authored stop with offset < 100% (e.g. 50% -> implicit 100%) keeps Easing editable,
    //    while duplicate 100% stops hide Easing.
    committed.length = 0;
    const partialContainer = renderCssKeyframes([
      { offset: 0, styles: {} },
      {
        offset: 0.5,
        styles: {
          "animation-timing-function": {
            type: "unparsed",
            value: "steps(4, end)",
          },
        },
      },
    ]);
    await openKeyframeDialog(partialContainer, 0);
    const omittedEasing = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(omittedEasing).not.toBeNull();
    expect(omittedEasing!.value).toBe("");
    expect(omittedEasing!.placeholder).toBe("");
    commitInputValue(omittedEasing!, "ease");
    expect(committed.at(-1)?.[0].styles["animation-timing-function"]).toEqual({
      type: "keyword",
      value: "ease",
    });
    await openKeyframeDialog(partialContainer, 0); // close 0%
    await openKeyframeDialog(partialContainer, 1);
    const partialFinalEasing = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(partialFinalEasing).not.toBeNull();
    expect(partialFinalEasing!.value).toBe("steps(4, end)");

    const duplicateEndContainer = renderCssKeyframes([
      { offset: 0, styles: {} },
      { offset: 1, styles: {} },
      { offset: 1, styles: {} },
    ]);
    await openKeyframeDialog(duplicateEndContainer, 1);
    expect(
      document.body.querySelector<HTMLInputElement>(
        'input[aria-label="Easing"]'
      )
    ).toBeNull();
  });

  test("marks explicit CSS keyframe Offset/Easing labels and resets only the targeted field", async () => {
    const committed: AnimationKeyframe[][] = [];
    const container = renderInTooltip(
      <Keyframes
        showEasing
        easingStorage="style"
        value={[
          {
            offset: 0,
            styles: {
              "animation-timing-function": {
                type: "keyword",
                value: "ease-in",
              },
              opacity: { type: "unit", value: 0, unit: "number" },
            },
          },
          { offset: 1, styles: {} },
        ]}
        getCssVars={() => new Map()}
        getAvailableVariables={() => []}
        getAvailableUnitVariables={() => []}
        onChange={(next, isEphemeral) => {
          if (!isEphemeral && next !== undefined) {
            committed.push(next);
          }
        }}
      />
    );

    await openKeyframeDialog(container, 0);
    const findLabel = (text: string) =>
      Array.from(
        document.body.querySelectorAll<HTMLElement>("label, button")
      ).find((el) => el.textContent?.trim() === text)!;

    const easingLabel = findLabel("Easing");
    const offsetLabel = findLabel("Offset");
    expect(
      Array.from(easingLabel.classList).some((name) =>
        name.includes("color-local")
      )
    ).toBe(true);
    expect(
      Array.from(offsetLabel.classList).some((name) =>
        name.includes("color-local")
      )
    ).toBe(true);

    act(() => {
      easingLabel.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect(committed.at(-1)?.[0]).toEqual({
      offset: 0,
      styles: { opacity: { type: "unit", value: 0, unit: "number" } },
    });
  });
});
