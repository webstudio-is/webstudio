import { useState } from "react";
import * as csstree from "css-tree";
import { isValidDeclaration, keywordValues } from "@webstudio-is/css-data";
import {
  cssWideKeywords,
  toValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  CssValueInput,
  type IntermediateStyleValue,
} from "~/builder/features/style-panel/shared/css-value-input/css-value-input";
import { $availableUnitVariables } from "~/builder/features/style-panel/shared/model";

const easingKeywords = new Set(
  keywordValues["animation-timing-function"].filter(
    (keyword) => !cssWideKeywords.has(keyword)
  )
);

export const isValidSingleEasingValue = (rawValue: string): boolean => {
  const trimmed = rawValue.trim();
  if (trimmed === "" || cssWideKeywords.has(trimmed.toLowerCase())) {
    return false;
  }
  if (isValidDeclaration("animation-timing-function", trimmed) === false) {
    return false;
  }
  let hasParseError = false;
  try {
    const ast = csstree.parse(trimmed, {
      context: "value",
      onParseError: () => {
        hasParseError = true;
      },
    });
    if (hasParseError || ast.type !== "Value") {
      return false;
    }
    const meaningfulChildren = Array.from(ast.children).filter(
      (child) => child.type !== "WhiteSpace" && child.type !== "Comment"
    );
    if (meaningfulChildren.length !== 1) {
      return false;
    }
    const [node] = meaningfulChildren;
    if (node.type === "Function" && node.name.toLowerCase() === "steps") {
      const firstArg = Array.from(node.children).find(
        (child) => child.type !== "WhiteSpace" && child.type !== "Comment"
      );
      if (firstArg?.type === "Number" && Number(firstArg.value) <= 0) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
};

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
    value={
      value === undefined
        ? { type: "keyword", value: defaultValue }
        : easingKeywords.has(value)
          ? { type: "keyword", value }
          : { type: "unparsed", value }
    }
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
