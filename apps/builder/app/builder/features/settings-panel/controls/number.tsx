import { useId, useRef, useState } from "react";
import { NumberField, Tooltip } from "@webstudio-is/design-system";
import { useDraftValue } from "~/builder/shared/use-draft-value";
import { BindableExpressionControl } from "~/builder/shared/bindable-expression";
import {
  type ControlProps,
  ResponsiveLayout,
  humanizeAttribute,
} from "../shared";
import { PropertyLabel } from "../property-label";
import { useBindableControl } from "./use-bindable-control";

// Shift the shortest decimal representation so 0.29 displays as 29, not 28.999999999999996.
const shiftDecimal = (value: number, places: number) => {
  const [digits, exponent] = value.toExponential().split("e");
  return Number(`${digits}e${Number(exponent) + places}`);
};

export const NumberControl = ({
  meta,
  prop,
  propName,
  computedValue,
  onChange,
  renderInput,
  numberProps,
}: ControlProps<"number"> & {
  renderInput?: (id: string, readOnly: boolean) => React.ReactElement;
}) => {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [isInvalid, setIsInvalid] = useState(false);
  const number = Number(computedValue);
  const binding = useBindableControl({
    boundExpression: prop?.type === "expression" ? prop : undefined,
    fallbackExpression: JSON.stringify(computedValue),
  });
  const localValue = useDraftValue<number | "">(
    Number.isFinite(number) ? number : "",
    (value) => {
      if (binding.bindingState.overwritable === false) {
        return;
      }
      if (typeof value === "number") {
        onChange({ type: "number", value });
      }
      if (value === "") {
        setIsInvalid(true);
      }
    }
  );

  const label = humanizeAttribute(meta.label || propName);
  const { percent, min, max, increment, step } = numberProps ?? {};
  const display = (value?: number) =>
    percent && value !== undefined ? shiftDecimal(value, 2) : value;
  const stored = (value: number | "") =>
    percent && value !== "" ? shiftDecimal(value, -2) : value;
  const shown = localValue.value === "" ? "" : display(localValue.value)!;
  return (
    <ResponsiveLayout
      label={
        <PropertyLabel
          name={propName}
          readOnly={binding.bindingState.overwritable === false}
        />
      }
    >
      <BindableExpressionControl
        {...binding}
        value={localValue.value}
        validate={(value) => {
          if (value !== undefined && typeof value !== "number") {
            return `${label} expects a number value`;
          }
        }}
        onChangeValue={(value) => {
          if (typeof value === "number") {
            onChange({ type: "number", value });
          }
        }}
        onChangeExpression={(value) => onChange({ type: "expression", value })}
        onRemove={(value) => {
          const number = Number(value);
          onChange({
            type: "number",
            value: Number.isNaN(number) ? 0 : number,
          });
        }}
        renderControl={({ readOnly }) =>
          renderInput ? (
            renderInput(id, Boolean(readOnly))
          ) : (
            <Tooltip
              content={binding.fieldError ?? ""}
              open={binding.fieldError === undefined ? false : undefined}
            >
              <NumberField
                id={id}
                disabled={readOnly}
                inputRef={inputRef}
                min={display(min)}
                max={display(max)}
                step={step === "any" ? step : display(step)}
                increment={display(increment)}
                scrubStep={numberProps ? undefined : 0.05}
                value={shown}
                suffix={percent ? "%" : undefined}
                color={
                  isInvalid || binding.fieldError !== undefined
                    ? "error"
                    : undefined
                }
                aria-invalid={
                  isInvalid || binding.fieldError !== undefined || undefined
                }
                onValueChange={(value, source) => {
                  // A scrub stays in the field's draft until release, even during a pause.
                  // A typed value may still be outside its bounds until Enter or blur.
                  if (
                    source !== "scrub" &&
                    (source !== "input" || inputRef.current?.validity.valid)
                  ) {
                    localValue.set(stored(value));
                  }
                  setIsInvalid(false);
                }}
                onChangeComplete={(value) => {
                  if (value !== shown) {
                    localValue.set(stored(value));
                  }
                  localValue.flush();
                }}
              />
            </Tooltip>
          )
        }
      />
    </ResponsiveLayout>
  );
};
