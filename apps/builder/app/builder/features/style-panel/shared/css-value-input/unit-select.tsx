import { useEffect, useState, useMemo, type JSX } from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import type { CssProperty, Unit } from "@webstudio-is/css-engine";
import {
  SelectScrollUpButton,
  SelectScrollDownButton,
  SelectViewport,
  SelectItem,
  SelectContent,
  NestedInputButton,
  nestedSelectButtonUnitless,
} from "@webstudio-is/design-system";
import { ChevronDownIcon, ChevronUpIcon } from "@webstudio-is/icons";
import type { CssValueInputValue } from "./css-value-input";
import { buildOptions } from "./unit-select-options";

export type UnitOption =
  | {
      id: Unit;
      label: string;
      type: "unit";
    }
  | { id: string; label: string; type: "keyword" };

type UseUnitSelectType = {
  property: CssProperty;
  value: CssValueInputValue;
  disabled?: boolean;
  onChange: (
    value: { type: "unit"; value: Unit } | { type: "keyword"; value: string }
  ) => void;
  onCloseAutoFocus: (event: Event) => void;
  options?: UnitOption[];
};

export const useUnitSelect = ({
  property,
  value,
  disabled = false,
  onChange,
  onCloseAutoFocus,
  options: unitOptions,
}: UseUnitSelectType): [boolean, JSX.Element | undefined] => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

  const options = useMemo(
    () =>
      unitOptions ?? buildOptions(property, value, nestedSelectButtonUnitless),
    [property, value, unitOptions]
  );

  const unit =
    value.type === "unit" || value.type === "intermediate"
      ? value.unit
      : undefined;

  const unitOrKeywordValue: string | undefined =
    unit ?? (value.type === "keyword" ? value.value : undefined);

  if (
    options.length === 0 ||
    value.type === "var" ||
    value.type === "unparsed" ||
    value.type === "invalid" ||
    unitOrKeywordValue === undefined
  ) {
    return [isOpen, undefined];
  }

  const select = (
    <UnitSelect
      value={unitOrKeywordValue}
      label={unit ?? nestedSelectButtonUnitless}
      disabled={disabled}
      options={options}
      open={isOpen}
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenChange={setIsOpen}
      onChange={(option) => {
        if (option.type === "keyword") {
          onChange({ type: "keyword", value: option.id });
          return;
        }

        onChange({ type: "unit", value: option.id });
      }}
    />
  );

  return [isOpen, select];
};

type UnitSelectProps = {
  options: Array<UnitOption>;
  value?: string | undefined;
  label?: string | undefined;
  disabled?: boolean;
  onChange: (value: UnitOption) => void;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  open: boolean;
};

const UnitSelect = ({
  options,
  value,
  label,
  disabled = false,
  onChange,
  onOpenChange,
  onCloseAutoFocus,
  open,
}: UnitSelectProps) => {
  return (
    <SelectPrimitive.Root
      value={value}
      onValueChange={(value) => {
        const optionValue = options.find((option) => option.id === value);
        if (optionValue === undefined) {
          return;
        }
        onChange(optionValue);
      }}
      onOpenChange={onOpenChange}
      open={disabled ? false : open}
    >
      <SelectPrimitive.SelectTrigger asChild>
        <NestedInputButton tabIndex={-1} disabled={disabled}>
          <SelectPrimitive.Value>
            {value === "number" ? nestedSelectButtonUnitless : label}
          </SelectPrimitive.Value>
        </NestedInputButton>
      </SelectPrimitive.SelectTrigger>
      <SelectPrimitive.Portal>
        <SelectContent
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={() => {
            // We need to use onEscapeKeyDown and close explicitly as we prevented default at onKeyDown
            // We can't prevent this event here as it's too late and the non-prevented event is already dispatched
            // to the ancestors
            onOpenChange(false);
          }}
          onKeyDown={(event) => {
            // Prevent Esc key to be processed at the parent Component
            if (event.key === "Escape") {
              event.preventDefault();
            }
          }}
        >
          <SelectScrollUpButton>
            <ChevronUpIcon />
          </SelectScrollUpButton>
          <SelectViewport>
            {options.map(({ id, label }) => (
              <SelectItem key={id} value={id} text="sentence">
                {label}
              </SelectItem>
            ))}
          </SelectViewport>
          <SelectScrollDownButton>
            <ChevronDownIcon />
          </SelectScrollDownButton>
        </SelectContent>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
};
