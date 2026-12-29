import { humanizeAttribute, type ControlProps } from "../shared";
import { useBindableControl } from "./use-bindable-control";

export const useStringOptions = ({
  meta,
  prop,
  propName,
  computedValue,
  normalizeOption,
  onChange,
  allowEmptyValue = false,
}: Omit<ControlProps<"radio" | "inline-radio" | "select">, "instanceId"> & {
  allowEmptyValue?: boolean;
}) => {
  const normalize = (input: unknown) =>
    normalizeOption && typeof input === "string"
      ? normalizeOption(input)
      : input;
  const normalized = normalize(computedValue);
  const value = normalized === undefined ? undefined : String(normalized);
  const options =
    value === undefined ||
    (allowEmptyValue && value.length === 0) ||
    meta.options.includes(value)
      ? meta.options
      : [value, ...meta.options];
  const label = humanizeAttribute(meta.label || propName);
  const binding = useBindableControl({
    boundExpression: prop?.type === "expression" ? prop : undefined,
    fallbackExpression: JSON.stringify(normalized),
  });

  return {
    value,
    options,
    overwritable: binding.bindingState.overwritable,
    binding: {
      ...binding,
      value,
      validate: (value: unknown) => {
        if (
          value !== undefined &&
          meta.options.includes(String(normalize(value))) === false
        ) {
          const formatter = new Intl.ListFormat(undefined, {
            type: "disjunction",
          });
          return `${label} expects one of ${formatter.format(meta.options)}`;
        }
      },
      onChangeValue: (value: string | undefined) =>
        onChange({ type: "string", value: value ?? "" }),
      onChangeExpression: (value: string) =>
        onChange({ type: "expression", value }),
      onRemove: (value: unknown) =>
        onChange({ type: "string", value: String(normalize(value)) }),
    },
  };
};
