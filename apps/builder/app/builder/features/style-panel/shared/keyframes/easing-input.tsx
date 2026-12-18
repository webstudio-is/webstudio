import { useState } from "react";
import { isValidDeclaration, keywordValues } from "@webstudio-is/css-data";
import {
  cssWideKeywords,
  toValue,
  type StyleValue,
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
              const rawValue = toValue(styleValue);
              const result = onValidate(styleValue, rawValue);
              if (result.success) {
                onHighlight(result.data, true);
              }
            }
          : () => {}
      }
      onChangeComplete={(event) => {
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
        onChange(undefined, true);
      }}
      onReset={() => {
        setIntermediateValue(undefined);
        onChange(undefined, false);
      }}
    />
  );
};

export const EasingInput = ({
  id,
  "aria-label": ariaLabel,
  value,
  defaultValue = "ease",
  disabled,
  onChange,
}: {
  id?: string;
  "aria-label"?: string;
  value: string | undefined;
  defaultValue?: string;
  disabled?: boolean;
  onChange: (value: string | undefined, isEphemeral: boolean) => void;
}) => (
  <ValidatedCssValueInput
    id={id}
    aria-label={ariaLabel}
    disabled={disabled}
    value={
      value === undefined
        ? { type: "keyword", value: defaultValue }
        : { type: "unparsed", value }
    }
    property="animation-timing-function"
    getOptions={() => [
      ...keywordValues["animation-timing-function"]
        .filter((value) => !cssWideKeywords.has(value))
        .map((value) => ({
          type: "keyword" as const,
          value,
        })),
      ...$availableUnitVariables.get(),
    ]}
    onValidate={(_, rawValue) =>
      isValidDeclaration("animation-timing-function", rawValue)
        ? { success: true, data: rawValue }
        : { success: false }
    }
    onChange={onChange}
    onHighlight={onChange}
  />
);
