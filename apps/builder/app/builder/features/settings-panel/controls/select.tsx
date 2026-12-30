import { useStore } from "@nanostores/react";
import {
  $instancePropOptions,
  $selectedInstanceSelector,
} from "~/shared/nano-states";
import { useId } from "react";
import { Select } from "@webstudio-is/design-system";
import { BindableExpressionControl } from "~/builder/shared/bindable-expression";
import { useUnmount } from "~/shared/hook-utils/use-mount";
import { type ControlProps, ResponsiveLayout } from "../shared";
import { PropertyLabel } from "../property-label";
import { useStringOptions } from "./use-string-options";

// A select without static options is populated by the rendered component.
export const SelectControl = (props: ControlProps<"select">) =>
  props.meta.options.length === 0 ? (
    <InstanceSelect {...props} />
  ) : (
    <OptionsSelect {...props} />
  );

const InstanceSelect = (props: ControlProps<"select">) => {
  const selector = useStore($selectedInstanceSelector);
  const bySelector = useStore($instancePropOptions);
  const choices =
    selector && bySelector.get(selector.join(","))?.[props.propName];
  if (!choices) {
    return null;
  }
  return (
    <OptionsSelect
      {...props}
      meta={{ ...props.meta, options: choices.options }}
      computedValue={choices.value}
    />
  );
};

const OptionsSelect = ({
  meta,
  prop,
  propName,
  computedValue,
  onChange,
  onPreview,
  separatorAfter,
}: ControlProps<"select">) => {
  const id = useId();
  useUnmount(() => onPreview?.(undefined));

  const { options, overwritable, binding } = useStringOptions({
    meta,
    prop,
    propName,
    computedValue,
    onChange,
    allowEmptyValue: true,
  });

  return (
    <ResponsiveLayout
      label={
        <PropertyLabel
          id={id}
          name={propName}
          readOnly={overwritable === false}
        />
      }
    >
      <BindableExpressionControl
        {...binding}
        renderControl={({ value, readOnly, onChangeValue }) => (
          <Select
            aria-labelledby={id}
            fullWidth
            disabled={readOnly}
            value={value}
            options={options}
            separatorAfter={separatorAfter}
            onItemHighlight={onPreview}
            onOpenChange={(open) => {
              if (!open) {
                onPreview?.(undefined);
              }
            }}
            onChange={(option) => {
              onPreview?.(undefined);
              onChangeValue(option);
            }}
          />
        )}
      />
    </ResponsiveLayout>
  );
};
