import { useState } from "react";
import {
  easingKeywords,
  isValidSingleEasingValue,
  parseCssValue,
} from "@webstudio-is/css-data";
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
      validateValue={(styleValue) =>
        onValidate(styleValue, toValue(styleValue)).success
      }
      onChange={(styleValue) => {
        setIntermediateValue(styleValue);
      }}
      onHighlight={
        onHighlight
          ? (styleValue) => {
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
        const rawValue = toValue(event.value);
        const result = onValidate(event.value, rawValue);

        if (result.success) {
          onChange(undefined, true);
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
        onChange(undefined, true);
      }}
      onReset={() => {
        setIntermediateValue(undefined);
        onChange(undefined, false);
      }}
    />
  );
};

const toEasingStyleValue = (
  value: string | undefined,
  defaultValue: string | undefined
): StyleValue | undefined => {
  if (value === undefined) {
    return defaultValue === undefined
      ? undefined
      : { type: "keyword", value: defaultValue };
  }
  if (easingKeywords.has(value)) {
    return { type: "keyword", value };
  }
  const parsed = parseCssValue("animation-timing-function", value.trim());
  if (parsed.type === "var" && parsed.fallback === undefined) {
    return parsed;
  }
  return { type: "unparsed", value };
};

export const easingPresets = [
  { type: "unparsed", value: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  {
    type: "unparsed",
    value: "linear(0, 0.55, 1.08, 1.15, 1.03, 0.97, 0.99, 1)",
  },
] as const;

export const EasingInput = ({
  id,
  "aria-label": ariaLabel,
  value,
  defaultValue,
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
    placeholder={defaultValue === undefined ? "" : undefined}
    property="animation-timing-function"
    getOptions={() => [
      ...Array.from(easingKeywords, (keyword) => ({
        type: "keyword" as const,
        value: keyword,
      })),
      ...easingPresets,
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
