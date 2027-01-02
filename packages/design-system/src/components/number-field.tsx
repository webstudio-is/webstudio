import { clamp, mergeRefs } from "@react-aria/utils";
import {
  forwardRef,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { InputField } from "./input-field";
import { useScrub } from "./primitives/use-scrub";
import { getNumericInputMultiplier } from "./primitives/numeric-input-arrow-keys";

type Limits = { min?: number; max?: number; step?: number | "any" };
type Value = number | "";
type Props = Omit<
  ComponentPropsWithoutRef<typeof InputField>,
  "type" | "value" | "defaultValue" | keyof Limits
> &
  Limits & {
    value: Value;
    /** Keep out-of-range drafts for forms with their own validation. */
    clampOnCommit?: boolean;
    distanceThreshold?: number;
    /** Adjust unrestricted decimals without snapping values typed by hand. */
    increment?: number;
    scrubStep?: number;
    onValueChange?: (value: Value, source: "input" | "arrow" | "scrub") => void;
    onChangeComplete?: (value: Value) => void;
  };

// Use the browser's decimal representation without grouping or exponent notation.
const decimal = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumSignificantDigits: 21,
});

export const constrainNumber = (
  value: number,
  { min, max, step = "any" }: Limits,
  { increment = 0, tenths = 10, initialDirection = 0 } = {}
) => {
  const size = step === "any" ? 0 : step;
  if (size === 0 && increment === 0) {
    return clamp(value, min, max);
  }

  // Align decimal places before stepping. Rounding to a fixed number of significant
  // digits would change valid large integers and fractional offsets.
  const numbers = [value, min ?? 0, max ?? 0, size, increment];
  if (!numbers.every(Number.isFinite) || !Number.isSafeInteger(tenths)) {
    return value;
  }
  const parts = numbers.map((number) => {
    const digits = decimal.formatToParts(Math.abs(number));
    const whole = digits[0].value;
    const fraction =
      digits.find(({ type }) => type === "fraction")?.value ?? "";
    return { whole, fraction, sign: number < 0 ? -1n : 1n };
  });
  // Keep one extra decimal place for Alt without rounding the increment.
  const places = Math.max(...parts.map(({ fraction }) => fraction.length)) + 1;
  const [start, base, limit, stride, delta] = parts.map(
    ({ whole, fraction, sign }) =>
      sign * BigInt(whole + fraction.padEnd(places, "0"))
  );
  let next = start + (delta * BigInt(tenths)) / 10n;
  const remainder = (number: bigint) =>
    (((number - base) % stride) + stride) % stride;
  // The first step picks the adjacent valid value. Keep that alignment on reversal.
  if (stride > 0n && delta === stride && remainder(start) !== 0n) {
    const direction = initialDirection || tenths;
    next += (direction < 0 ? stride : 0n) - remainder(start);
  }
  const finite = BigInt(Number.MAX_VALUE) * 10n ** BigInt(places);
  const lower = min === undefined ? -finite : base;
  const upper = max === undefined ? finite : limit;
  if (next < lower) {
    next = lower;
  }
  if (next > upper) {
    next = upper;
  }
  if (stride > 0n) {
    const offset = remainder(next);
    next -= offset;
    if (next < lower || (offset * 2n >= stride && next + stride <= upper)) {
      next += stride;
    }
  }
  const result = Number(`${next}e-${places}`);
  return clamp(result, min, max);
};

export const NumberField = forwardRef<HTMLDivElement, Props>(
  (
    {
      value,
      min,
      max,
      step: requestedStep,
      increment: requestedIncrement = 1,
      scrubStep: requestedScrubStep,
      distanceThreshold = 2,
      clampOnCommit = true,
      onValueChange,
      onChangeComplete,
      inputRef,
      onChange,
      onKeyDown,
      onBlur,
      ...props
    },
    ref
  ) => {
    const step =
      typeof requestedStep === "number" &&
      Number.isFinite(requestedStep) &&
      requestedStep > 0
        ? requestedStep
        : "any";
    const increment =
      step !== "any"
        ? step
        : Number.isFinite(requestedIncrement) && requestedIncrement > 0
          ? requestedIncrement
          : 1;
    const scrubStep = requestedScrubStep ?? increment;
    const [draft, setDraft] = useState<{
      base: Value;
      value: Value;
      incomplete?: boolean;
    }>();
    const current = draft?.value ?? (Number.isFinite(value) ? value : "");
    const unit = typeof props.suffix === "string" ? props.suffix : undefined;
    const disabled =
      props.disabled ||
      props.readOnly ||
      props["aria-disabled"] === true ||
      props["aria-disabled"] === "true";
    const emptyRange = (min ?? -Number.MAX_VALUE) > (max ?? Number.MAX_VALUE);
    const limits: Limits = { min, max, step };
    const beforeScrub = useRef<Value>();
    // A parent can echo edits, defer them until commit, or replace them (undo/binding).
    if (draft && (disabled || value !== draft.base)) {
      if (!disabled && value === draft.value) {
        setDraft({ base: value, value });
      } else {
        beforeScrub.current = undefined;
        setDraft(undefined);
      }
    }
    const change = (next: Value, source: "input" | "arrow" | "scrub") => {
      // Cancellation returns to the last typed or keyboard value, even after autosave.
      beforeScrub.current =
        source === "scrub" ? (beforeScrub.current ?? current) : next;
      setDraft({ base: value, value: next });
      onValueChange?.(next, source);
    };
    const complete = (next: Value, normalize = false) => {
      setDraft(undefined);
      if (beforeScrub.current === undefined || disabled) {
        return;
      }
      beforeScrub.current = undefined;
      const result =
        next === "" || !normalize || emptyRange
          ? next
          : constrainNumber(next, limits);
      if (result !== next) {
        onValueChange?.(result, "input");
      }
      onChangeComplete?.(result);
    };

    // Count tenths of a step so switching modifiers never rescales past movement.
    // A fixed step cannot accept finer values, even with Alt.
    const stepTenths = (event: Pick<KeyboardEvent, "altKey" | "shiftKey">) => {
      const multiplier = getNumericInputMultiplier(event);
      return step !== "any" && multiplier < 1 ? 10 : multiplier * 10;
    };
    const origin = useRef({ value: 0, tenths: 0, initialDirection: 0 });
    const start = current === "" ? (min ?? 0) : current;
    const scrub = useScrub({
      disabled: disabled || emptyRange,
      distanceThreshold,
      getValue(_, movement, _options, event) {
        const drag = origin.current;
        drag.initialDirection ||= Math.sign(movement);
        drag.tenths += movement * stepTenths(event);
        const next = constrainNumber(drag.value, limits, {
          increment: scrubStep,
          tenths: drag.tenths,
          initialDirection: drag.initialDirection,
        });
        // Discard overshoot so reversing at a bound responds immediately.
        const raw = drag.value + (drag.tenths / 10) * scrubStep;
        if (
          (drag.tenths > 0 && max !== undefined && raw >= max) ||
          (drag.tenths < 0 && min !== undefined && raw <= min)
        ) {
          origin.current = { value: next, tenths: 0, initialDirection: 0 };
        }
        return next;
      },
      value: start,
      shouldHandleEvent: (node) =>
        node === scrub.inputRef.current || node === scrub.scrubRef.current,
      onStart: () => {
        origin.current = { value: start, tenths: 0, initialDirection: 0 };
      },
      onChange: (next) => change(next, "scrub"),
      onChangeComplete: complete,
      onAbort() {
        if (beforeScrub.current !== undefined) {
          onValueChange?.(beforeScrub.current, "scrub");
          complete(beforeScrub.current);
        }
      },
    });
    return (
      <InputField
        {...props}
        ref={ref}
        containerRef={mergeRefs(scrub.scrubRef, props.containerRef ?? null)}
        inputRef={mergeRefs(scrub.inputRef, inputRef ?? null)}
        type="number"
        readOnly={disabled}
        min={min}
        max={max}
        step={step}
        value={draft?.incomplete ? "" : current}
        aria-valuetext={
          props["aria-valuetext"] ??
          (unit && current !== "" && !draft?.incomplete
            ? `${current}${unit}`
            : undefined)
        }
        onPaste={(event) => {
          props.onPaste?.(event);
          if (disabled || event.defaultPrevented || !unit) {
            return;
          }
          const text = event.clipboardData.getData("text/plain").trim();
          if (text.endsWith(unit)) {
            event.preventDefault();
            const parser = document.createElement("input");
            parser.type = "number";
            parser.value = text.slice(0, -unit.length).trim();
            if (Number.isFinite(parser.valueAsNumber)) {
              event.currentTarget.valueAsNumber = parser.valueAsNumber;
              change(parser.valueAsNumber, "input");
            }
          }
        }}
        onChange={(event) => {
          onChange?.(event);
          if (!disabled && !event.defaultPrevented) {
            // Browsers report both a cleared field and unfinished input like "-" as "".
            if (event.currentTarget.validity.badInput) {
              setDraft({ base: value, value: current, incomplete: true });
              return;
            }
            const number = event.currentTarget.valueAsNumber;
            change(Number.isFinite(number) ? number : "", "input");
          }
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (disabled || event.defaultPrevented) {
            return;
          }
          if (event.key === "Enter") {
            complete(current, clampOnCommit);
          }
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            if (emptyRange) {
              return;
            }
            const next = constrainNumber(Number(current), limits, {
              increment,
              tenths: (event.key === "ArrowUp" ? 1 : -1) * stepTenths(event),
            });
            if (next !== current) {
              change(next, "arrow");
            }
          }
        }}
        onBlur={(event) => {
          // A long scrub makes the document inert and temporarily removes focus.
          if (scrub.scrubbing.current) {
            return;
          }
          complete(current, clampOnCommit);
          onBlur?.(event);
        }}
      />
    );
  }
);
NumberField.displayName = "NumberField";
