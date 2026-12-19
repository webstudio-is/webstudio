import { useState } from "react";
import {
  toValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  CssValueInput,
  type IntermediateStyleValue,
} from "~/builder/features/style-panel/shared/css-value-input/css-value-input";
import { $availableUnitVariables } from "~/builder/features/style-panel/shared/model";
import {
  easingKeywords,
  isValidSingleEasingValue,
  parseBareVarName,
} from "./easing-validator";

type ValidatedCssValueInputProps<T> = Omit<
  React.ComponentProps<typeof CssValueInput>,
  | "onChange"
  | "onChangeComplete"
  | "onHighlight"
  | "onAbort"
  | "onReset"
  | "intermediateValue"
  | "styleSource"
  | "getOptions"
  | "placeholder"
> & {
  onValidate: (
    styleValue: StyleValue,
    rawValue: string
  ) => { success: true; data: T | undefined } | { success: false };
  onChange: (value: T | undefined, isEphemeral: boolean) => void;
  onHighlight?: (value: T | undefined, isEphemeral: boolean) => void;
  styleSource?: React.ComponentProps<typeof CssValueInput>["styleSource"];
  getOptions?: React.ComponentProps<typeof CssValueInput>["getOptions"];
  placeholder?: React.ComponentProps<typeof CssValueInput>["placeholder"];
};

/**
 * Generic wrapper component for CssValueInput with validation
 */
export const ValidatedCssValueInput = <T,>({
  onValidate,
  onChange,
  onHighlight,
  styleSource = "default",
  getOptions = () => $availableUnitVariables.get(),
  placeholder = "auto",
  ...cssValueInputProps
}: ValidatedCssValueInputProps<T>) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | IntermediateStyleValue
  >();
  return (
    <CssValueInput
      {...cssValueInputProps}
      styleSource={styleSource}
      getOptions={getOptions}
      placeholder={placeholder}
      intermediateValue={intermediateValue}
      onChange={(styleValue) => {
        if (cssValueInputProps.disabled) {
          return;
        }
        setIntermediateValue(styleValue);
      }}
      onHighlight={
        onHighlight
          ? (styleValue) => {
              if (cssValueInputProps.disabled) {
                return;
              }
              if (styleValue === undefined) {
                onHighlight(undefined, true);
                return;
              }
              const valueForSerialization =
                styleValue.type === "var"
                  ? { type: "var" as const, value: styleValue.value }
                  : styleValue;
              const rawValue = toValue(valueForSerialization);
              const result = onValidate(valueForSerialization, rawValue);
              if (result.success) {
                onHighlight(result.data, true);
              }
            }
          : () => {}
      }
      onChangeComplete={(event) => {
        if (cssValueInputProps.disabled) {
          return;
        }
        onChange(undefined, true);
        const rawValue = toValue(event.value);
        const result = onValidate(event.value, rawValue);

        if (result.success) {
          onChange(result.data, false);
          setIntermediateValue(undefined);
          return;
        }

        setIntermediateValue({
          type: "invalid",
          value: rawValue,
        });
      }}
      onAbort={() => {
        if (cssValueInputProps.disabled) {
          return;
        }
        onChange(undefined, true);
      }}
      onReset={() => {
        if (cssValueInputProps.disabled) {
          return;
        }
        setIntermediateValue(undefined);
        onChange(undefined, false);
      }}
    />
  );
};

const toEasingStyleValue = (
  value: string | undefined,
  defaultValue: string
): StyleValue => {
  if (value === undefined) {
    return { type: "keyword", value: defaultValue };
  }
  if (easingKeywords.has(value)) {
    return { type: "keyword", value };
  }
  const bareVarName = parseBareVarName(value);
  if (bareVarName !== undefined) {
    return { type: "var", value: bareVarName };
  }
  return { type: "unparsed", value };
};

export const EasingInput = ({
  id,
  "aria-label": ariaLabel,
  value,
  defaultValue = "ease",
  disabled,
  getAvailableUnitVariables = () => $availableUnitVariables.get(),
  onChange,
}: {
  id?: string;
  "aria-label"?: string;
  value: string | undefined;
  defaultValue?: string;
  disabled?: boolean;
  getAvailableUnitVariables?: () => VarValue[];
  onChange: (value: string | undefined, isEphemeral: boolean) => void;
}) => (
  <ValidatedCssValueInput
    id={id}
    aria-label={ariaLabel}
    disabled={disabled}
    value={toEasingStyleValue(value, defaultValue)}
    property="animation-timing-function"
    getOptions={() => [
      ...Array.from(easingKeywords, (keyword) => ({
        type: "keyword" as const,
        value: keyword,
      })),
      ...getAvailableUnitVariables(),
    ]}
    onValidate={(_, rawValue) =>
      isValidSingleEasingValue(rawValue)
        ? { success: true, data: rawValue.trim() }
        : { success: false }
    }
    onChange={onChange}
    onHighlight={onChange}
  />
);
