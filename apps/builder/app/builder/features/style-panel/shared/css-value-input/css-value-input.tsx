import {
  Box,
  Text,
  useCombobox,
  ComboboxRoot,
  ComboboxContent,
  ComboboxAnchor,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxItemDescription,
  ComboboxScrollArea,
  numericScrubControl,
  NestedInputButton,
  NestedIconLabel,
  InputField,
  handleNumericInputArrowKeys,
  theme,
  Flex,
  styled,
  ColorThumb,
  cssVar,
} from "@webstudio-is/design-system";
import type {
  CssProperty,
  KeywordValue,
  StyleValue,
  Unit,
  UnparsedValue,
  VarValue,
} from "@webstudio-is/css-engine";
import {
  type KeyboardEventHandler,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
  type ComponentProps,
  type RefObject,
} from "react";
import { useUnitSelect, type UnitOption } from "./unit-select";
import { parseIntermediateOrInvalidValue } from "./parse-intermediate-or-invalid-value";
import { toValue } from "@webstudio-is/css-engine";
import {
  camelCaseProperty,
  declarationDescriptions,
  isValidDeclaration,
  parseColor,
  parseConicGradient,
  parseLinearGradient,
  parseRadialGradient,
} from "@webstudio-is/css-data";
import { $selectedInstanceSizes } from "~/shared/nano-states";
import { convertUnits } from "./convert-units";
import { mergeRefs } from "@react-aria/utils";
import { composeEventHandlers } from "~/shared/event-utils";
import type { StyleValueSourceColor } from "~/shared/style-object-model";
import {
  cssValueInputMaximizeButtonDisplay,
  isComplexValue,
  ValueEditorDialog,
} from "./value-editor-dialog";
import { useEffectEvent } from "~/shared/hook-utils/effect-event";
import { scrollByPointer } from "../scroll-by-pointer";
import { useStore } from "@nanostores/react";
import { $availableVariables, createComputedStyleDeclStore } from "../model";
import { $isAltPressed } from "../modifier-keys";
import { getComputedValuePreview } from "../computed-value-preview";

// Subjective adjust ment based on how it feels on macbook/trackpad.
// It won't be ideal for everyone with different input devices and preferences.
// Ideally we also need some kind of acceleration setting with 1 value.
const scrubUnitAcceleration = new Map<Unit, number>([
  ["rem", 1 / 16],
  ["em", 1 / 16],
  ["%", 1 / 10],
  ["dvw", 1 / 10],
  ["dvh", 1 / 10],
  ["number", 1 / 20],
]);

/**
 * Scrub hook for numeric input fields
 * - Works specifically on <input> elements (returns refs to attach)
 * - Handles single property at a time
 * - Manages intermediate values during typing
 * - Has abort functionality (ESC key restores original)
 * - Integrates with input focus/blur/selection behavior
 * - Custom shouldHandleEvent for preventing scrub on vars/unit selects
 */
const useScrub = ({
  value,
  intermediateValue,
  defaultUnit,
  property,
  disabled,
  onChange,
  onChangeComplete,
  onAbort,
  shouldHandleEvent,
}: {
  defaultUnit: Unit | undefined;
  value: CssValueInputValue;
  intermediateValue: CssValueInputValue | undefined;
  property: CssProperty;
  disabled: boolean | undefined;
  onChange: (value: CssValueInputValue | undefined) => void;
  onChangeComplete: (value: StyleValue) => void;
  onAbort: () => void;
  shouldHandleEvent?: (node: Node) => boolean;
}): [
  RefObject<HTMLInputElement | null>,
  RefObject<HTMLInputElement | null>,
] => {
  const scrubRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const onChangeRef = useRef(onChange);
  const onChangeCompleteRef = useRef(onChangeComplete);
  const valueRef = useRef(value);

  const intermediateValueRef = useRef(intermediateValue);

  onChangeCompleteRef.current = onChangeComplete;
  onChangeRef.current = onChange;

  valueRef.current = value;

  const updateIntermediateValue = useEffectEvent(() => {
    intermediateValueRef.current = intermediateValue;
  });

  const onAbortStable = useEffectEvent(onAbort);

  // const type = valueRef.current.type;

  // Since scrub is going to call onChange and onChangeComplete callbacks, it will result in a new value and potentially new callback refs.
  // We need this effect to ONLY run when type or unit changes, but not when callbacks or value.value changes.
  useEffect(() => {
    const inputRefCurrent = inputRef.current;
    const scrubRefCurrent = scrubRef.current;

    // Support only auto keyword to be scrubbable
    if (inputRefCurrent === null || scrubRefCurrent === null) {
      return;
    }

    if (disabled) {
      return;
    }

    // Don't activate scrub for keyword values
    if (valueRef.current.type === "keyword") {
      return;
    }

    // Don't activate scrub for non-numeric intermediate values
    if (valueRef.current.type === "intermediate") {
      const numericValue = Number.parseFloat(valueRef.current.value);
      if (Number.isNaN(numericValue)) {
        return;
      }
    }

    let unit: Unit = defaultUnit ?? "number";

    const validateValue = (numericValue: number) => {
      let value: CssValueInputValue = {
        type: "unit",
        unit,
        value: numericValue,
      };

      if (
        value.type === "unit" &&
        isValidDeclaration(property, toValue(value)) === false
      ) {
        value = parseIntermediateOrInvalidValue(property, {
          type: "intermediate",
          value: `${value.value}`,
          unit: value.unit,
        });

        // In case of negative values for some properties, we might end up with invalid value.
        if (value.type === "invalid") {
          // Try 0 with same unit
          if (isValidDeclaration(property, `0${unit}`)) {
            return {
              type: "unit",
              unit,
              value: 0,
            } as const;
          }

          // Try unitless (in case of unit above was `number`
          if (isValidDeclaration(property, "0")) {
            return {
              type: "unit",
              unit: "number",
              value: 0,
            } as const;
          }
        }
      }
      return value;
    };

    const cleanup = numericScrubControl(scrubRefCurrent, {
      distanceThreshold: 2,
      getAcceleration() {
        if (valueRef.current.type === "unit") {
          return scrubUnitAcceleration.get(valueRef.current.unit);
        }
      },
      // @todo: after this https://github.com/webstudio-is/webstudio/issues/564
      // we can switch back on using just initial value
      //
      // For now we are reusing controls for different selectedInstanceData,
      // and the best here is to call useEffect every time selectedInstanceData changes
      // and recreate numericScrubControl.
      // Until we have decision do we use key properties for this or not,
      // on of the solution to get value inside scrub is to use ref and lazy getter.
      // Getter to avoid recreating scrub on every value change
      getInitialValue() {
        if (valueRef.current.type === "unit") {
          return valueRef.current.value;
        }
        return 0;
      },
      onStart() {
        if (valueRef.current.type === "unit") {
          unit = valueRef.current.unit;
        }

        updateIntermediateValue();
      },
      onAbort() {
        onAbortStable();
        // Returning focus that we've moved above
        scrubRef.current?.removeAttribute("tabindex");
        onChangeRef.current(intermediateValueRef.current);

        // Otherwise selectionchange event can be triggered after 300-1000ms after focus
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      },
      onValueInput(event) {
        // Moving focus to container of the input to hide the caret
        // (it makes text harder to read and may jump around as you scrub)
        scrubRef.current?.setAttribute("tabindex", "-1");
        scrubRef.current?.focus();
        const value = validateValue(event.value);

        onChangeRef.current(value);
      },
      onValueChange(event) {
        // Will work without but depends on order of setState updates
        // at text-control, now fixed in both places (order of updates is right, and batched here)
        const value = validateValue(event.value);

        onChangeCompleteRef.current(value);

        // Returning focus that we've moved above
        scrubRef.current?.removeAttribute("tabindex");

        // Otherwise selectionchange event can be triggered after 300-1000ms after focus
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      },
      shouldHandleEvent,
    });
    return () => {
      cleanup();
      scrubRefCurrent.removeAttribute("tabindex");
    };
    // value.type and value.unit are intentionally in the dependency array
    // to re-setup scrub when the value type changes (e.g., from keyword to unit)
  }, [
    shouldHandleEvent,
    property,
    defaultUnit,
    disabled,
    value.type,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    "unit" in value ? value.unit : undefined,
  ]);

  return [scrubRef, inputRef];
};

export const isNumericString = (input: string) =>
  String(input).trim().length !== 0 && Number.isNaN(Number(input)) === false;

export type IntermediateStyleValue = {
  type: "intermediate";
  value: string;
  unit?: Unit;
};

export type CssValueInputValue = StyleValue | IntermediateStyleValue;

type Modifiers = {
  altKey: boolean;
  shiftKey: boolean;
};

type ChangeCompleteEvent = {
  type:
    | "enter"
    | "tab"
    | "blur"
    | "scrub-end"
    | "unit-select"
    | "keyword-select"
    | "delta"
    | "dialog-change-complete";
  value: StyleValue;
  close?: boolean;
} & Modifiers;

type CssValueInputProps = Pick<
  ComponentProps<typeof InputField>,
  | "variant"
  | "text"
  | "autoFocus"
  | "disabled"
  | "aria-disabled"
  | "aria-label"
  | "fieldSizing"
  | "prefix"
  | "inputRef"
> & {
  styleSource: StyleValueSourceColor;
  property: CssProperty;
  value: StyleValue | undefined;
  intermediateValue: CssValueInputValue | undefined;
  /**
   * Selected item in the dropdown
   */
  getOptions?: () => Array<
    VarValue | UnparsedValue | (KeywordValue & { description?: string })
  >;
  onChange: (value: CssValueInputValue | undefined) => void;
  onChangeComplete: (event: ChangeCompleteEvent) => void;
  validateValue?: (value: StyleValue) => boolean;
  onEnter?: (event: KeyboardEvent<HTMLInputElement>) => boolean;
  onTab?: (event: KeyboardEvent<HTMLInputElement>) => boolean;
  onShiftEnter?: (event: KeyboardEvent<HTMLInputElement>) => void;
  onHighlight: (value: StyleValue | undefined) => void;
  // Does not reset intermediate changes.
  onAbort: () => void;
  // Resets the value to default even if it has intermediate changes.
  onReset: (reason?: ChangeCompleteEvent["type"]) => void;
  icon?: ReactNode;
  showSuffix?: boolean;
  unitOptions?: UnitOption[];
  defaultUnit?: Unit;
  id?: string;
  placeholder?: string;
  minWidth?: string;
};

const initialValue: IntermediateStyleValue = {
  type: "intermediate",
  value: "",
};

const itemToString = (item: CssValueInputValue | null) => {
  if (item === null) {
    return "";
  }
  if (item.type === "var") {
    return `--${item.value}`;
  }
  if (item.type === "keyword") {
    // E.g. we want currentcolor to be lower case
    return toValue(item).toLocaleLowerCase();
  }
  if (item.type === "intermediate" || item.type === "unit") {
    return String(item.value);
  }
  return toValue(item);
};

const Description = styled(Box, { width: theme.spacing[27] });

// Returns the CSS color string to show as a color swatch for a dropdown item,
// or undefined if the item has no meaningful color preview.
const getItemColor = (item: CssValueInputValue): string | undefined => {
  let colorString: string | undefined;
  if (item.type === "var" && item.fallback !== undefined) {
    colorString = toValue(item.fallback);
  } else if (item.type === "keyword") {
    colorString = item.value;
  }
  if (colorString !== undefined && parseColor(colorString) !== undefined) {
    return colorString;
  }
};

const getItemGradient = (item: CssValueInputValue): string | undefined => {
  if (item.type !== "var" || item.fallback === undefined) {
    return;
  }
  const value = toValue(item.fallback);
  if (
    value.includes("gradient(") &&
    (parseLinearGradient(value) ||
      parseConicGradient(value) ||
      parseRadialGradient(value))
  ) {
    return value;
  }
};

/**
 * Common:
 * - Free text editing
 * - Enter or blur calls onChangeComplete
 * - Value prop can be of type "invalid" and render invalid mode of the input (red outline)
 *
 * Unit mode:
 * - When entire text is a number we automatically switch to unit mode on keydown
 * - Unit selection on unit button click or focus+enter
 * - When selecting unit arrow keys are used to navigate unit items
 * - When selecting unit Enter key or click is used to select item
 * - When selecting unit Escape key is used to close list
 * - Key up and down on focused input increment/decrement the value
 *   - shift key modifier increases/decreases value by 10
 *   - option/alt key modifier increases/decreases value by 0.1
 *   - no modifier increases/decreases value by 1
 *   - does not open the combobox when the input is a number (CSS root variables can include numbers in their names)
 * - Scrub interaction
 * - Click outside, unit selection or escape when list is open should unfocus the unit select trigger
 *
 * Options mode:
 * - When any character in the input is not a number we automatically switch to keywords mode on keydown
 * - Filterable keywords list (click on chevron or arrow down to show the list)
 * - Arrow keys are used to navigate keyword items
 * - Enter key or click is used to select item when list is open
 * - Escape key is used to close list
 * - When hovering over keywords list, onItemHighlight is called
 *
 * Features outside of this input (non standard):
 * - Typing number + unit (e.g. "12px") in unit mode will change the selected unit on blur/enter
 * - Evaluated math expression: "2px + 3em" (like CSS calc())
 */
export const CssValueInput = ({
  id,
  autoFocus,
  icon,
  prefix,
  showSuffix = true,
  styleSource,
  property,
  getOptions = () => [],
  validateValue,
  onHighlight,
  onAbort,
  onReset,
  disabled,
  ["aria-disabled"]: ariaDisabled,
  fieldSizing,
  variant,
  text,
  unitOptions,
  defaultUnit = unitOptions?.[0]?.type === "unit"
    ? unitOptions[0].id
    : undefined,
  placeholder,
  minWidth = "2ch",
  ...props
}: CssValueInputProps) => {
  const isAltPressed = useStore($isAltPressed);
  const $computedStyleDecl = useMemo(
    () => createComputedStyleDeclStore(property),
    [property]
  );
  const value = props.intermediateValue ?? props.value ?? initialValue;
  const valueRef = useRef(value);
  valueRef.current = value;
  // Used to show description
  const [highlightedValue, setHighlighedValue] = useState<
    StyleValue | undefined
  >();

  const onChange = (input: string | undefined) => {
    if (disabled) {
      return;
    }
    if (input === undefined) {
      props.onChange(undefined);
      return;
    }
    // We don't know what's inside the input,
    // preserve current unit value if exists
    props.onChange({
      type: "intermediate",
      value: input,
      unit: "unit" in value ? value.unit : undefined,
    });
  };

  const onChangeComplete = (
    event: {
      type: ChangeCompleteEvent["type"];
      value: CssValueInputValue;
      close?: boolean;
    } & Partial<Modifiers>
  ) => {
    if (disabled) {
      return false;
    }
    const { value } = event;
    const defaultProps = { altKey: false, shiftKey: false };

    // We are resetting by setting the value to an empty string
    if (value.type === "intermediate" && value.value === "") {
      closeMenu();
      onReset(event.type);
      return event.type === "tab";
    }

    if (value.type !== "intermediate" && value.type !== "invalid") {
      // variables fallback is used for preview value while autocompleting
      // removed fallback when select variable to not pollute values
      let newValue = value;
      if (value.type === "var" && event.type === "keyword-select") {
        newValue = { ...value };
        delete newValue.fallback;
      }
      if (validateValue?.(newValue) === false) {
        props.onChange({ type: "invalid", value: toValue(newValue) });
        return false;
      }
      // The value might be valid but not selected from the combo menu. Close the menu.
      closeMenu();
      props.onChangeComplete({ ...defaultProps, ...event, value: newValue });
      return true;
    }

    const parsedValue = parseIntermediateOrInvalidValue(
      property,
      value,
      defaultUnit
    );

    if (
      parsedValue.type === "invalid" ||
      validateValue?.(parsedValue) === false
    ) {
      props.onChange(
        parsedValue.type === "invalid"
          ? parsedValue
          : { type: "invalid", value: value.value }
      );
      return false;
    }

    // The value might be valid but not selected from the combo menu. Close the menu.
    closeMenu();
    props.onChangeComplete({
      ...defaultProps,
      ...event,
      value: parsedValue,
    });
    return true;
  };

  const {
    items,
    getInputProps,
    getComboboxProps,
    getToggleButtonProps,
    getMenuProps,
    getItemProps,
    isOpen,
    highlightedIndex,
    closeMenu,
  } = useCombobox<CssValueInputValue>({
    inputId: id,
    // Used for description to match the item when nothing is highlighted yet and value is still in non keyword mode
    getItems: getOptions,
    value,
    selectedItem: props.value,
    itemToString,
    onChange: (inputValue) => {
      onChange(inputValue);
    },
    onItemSelect: (value) => {
      onChangeComplete({ value, type: "keyword-select" });
    },
    onItemHighlight: (value) => {
      if (disabled) {
        return;
      }
      if (value == null) {
        onHighlight(undefined);
        setHighlighedValue(undefined);
        return;
      }

      if (value.type !== "intermediate") {
        onHighlight(value);
        setHighlighedValue(value);
      }
    },
  });

  const clearHighlightOnDisable = useEffectEvent(() => {
    setHighlighedValue(undefined);
    onHighlight(undefined);
  });
  const closeMenuOnDisable = useEffectEvent(() => {
    closeMenu();
  });

  useEffect(() => {
    if (!disabled) {
      return;
    }
    if (isOpen) {
      closeMenuOnDisable();
    }
    if (highlightedValue !== undefined) {
      clearHighlightOnDisable();
    }
  }, [disabled, isOpen, highlightedValue]);

  const inputProps = getInputProps();

  const [isUnitsOpen, unitSelectElement] = useUnitSelect({
    options: unitOptions,
    property,
    value,
    disabled,
    onChange: (unitOrKeyword) => {
      if (unitOrKeyword.type === "keyword") {
        onChangeComplete({ value: unitOrKeyword, type: "unit-select" });
        return;
      }

      const unit = unitOrKeyword.value;

      // value looks like a number and just edited (type === "intermediate")
      // no additional conversions are necessary
      if (
        value.type === "intermediate" &&
        Number.isNaN(Number.parseFloat(value.value)) === false
      ) {
        onChangeComplete({ value: { ...value, unit }, type: "unit-select" });
        return;
      }

      const { unitSizes, propertySizes } = $selectedInstanceSizes.get();

      // Value not edited by the user, we need to convert it to the new unit
      if (value.type === "unit") {
        const convertedValue = convertUnits(unitSizes)(
          value.value,
          value.unit,
          unit
        );

        onChangeComplete({
          value: {
            type: "unit",
            value: Number.parseFloat(convertedValue.toFixed(2)),
            unit,
          },
          type: "unit-select",
        });
        return;
      }

      // value is a keyword or non numeric, try get browser style value and convert it
      if (value.type === "keyword" || value.type === "intermediate") {
        const styleValue = propertySizes[property];
        const convertedValue = convertUnits(unitSizes)(
          styleValue?.value ?? 0,
          styleValue?.unit ?? "number",
          unit
        );

        onChangeComplete({
          value: {
            type: "unit",
            value: Number.parseFloat(convertedValue.toFixed(2)),
            unit,
          },
          type: "unit-select",
        });
        return;
      }

      onChangeComplete({
        value: {
          type: "intermediate",
          value: toValue(value),
          unit,
        },
        type: "unit-select",
      });
    },
    onCloseAutoFocus(event) {
      // We don't want to focus the unit trigger when closing the select (no matter if unit was selected, clicked outside or esc was pressed)
      event.preventDefault();
      // Instead we want to focus the input
      inputRef.current?.focus();
    },
  });

  const shouldHandleEvent = useCallback((node: Node) => {
    // prevent scrubbing when css variable is selected
    if (valueRef.current.type === "var") {
      return false;
    }
    // prevent scrubbing when unit select is in use
    if (suffixRef.current?.contains?.(node)) {
      return false;
    }
    return true;
  }, []);

  const [scrubRef, inputRef] = useScrub({
    defaultUnit,
    value,
    property,
    disabled,
    intermediateValue: props.intermediateValue,
    onChange: props.onChange,
    onChangeComplete: (value) => onChangeComplete({ value, type: "scrub-end" }),
    shouldHandleEvent,
    onAbort,
  });

  const menuProps = getMenuProps();

  const getInputValue = () => {
    const isFocused = document.activeElement === inputRef.current;
    if (
      isAltPressed &&
      isFocused &&
      props.intermediateValue === undefined &&
      props.value !== undefined
    ) {
      const preview = getComputedValuePreview(
        property,
        props.value,
        $computedStyleDecl.get()
      );
      if (preview !== undefined) {
        return preview;
      }
    }
    if (value.type === "var") {
      if (isAltPressed && isFocused) {
        const variable = $availableVariables
          .get()
          .find((item) => item.value === value.value);
        const resolved = variable?.fallback ?? value.fallback;
        if (resolved !== undefined) {
          return toValue(resolved);
        }
      }
      if (isFocused) {
        return toValue(value);
      }
      // Remove var() to fit more into the small unfocused inputs.
      return `--${value.value}`;
    }
    return inputProps.value;
  };
  const handleOnBlur: KeyboardEventHandler = (event) => {
    if (disabled) {
      return;
    }
    inputProps.onBlur(event);

    // Restore the value without var()
    if (event.target instanceof HTMLInputElement) {
      event.target.value = getInputValue();
    }
    // When unit select is open, onBlur is triggered,though we don't want a change event in this case.
    if (isUnitsOpen) {
      return;
    }

    // If the menu is open and visible we don't want to trigger onChangeComplete
    // as it will be done by Downshift
    if (isOpen && menuProps.empty === false) {
      return;
    }

    // Probably no changes have been made at this point
    // In that case we will call onAbort instead of onChangeComplete
    if (props.intermediateValue === undefined) {
      if (props.value === undefined) {
        onAbort();
      }
      return;
    }

    onChangeComplete({ value, type: "blur" });
  };

  const finalPrefix =
    prefix ||
    (icon && <NestedIconLabel color={styleSource}>{icon}</NestedIconLabel>);

  const keywordButtonElement =
    value.type === "keyword" && items.length !== 0 ? (
      <NestedInputButton
        {...(disabled ? {} : getToggleButtonProps())}
        disabled={disabled}
        data-state={!disabled && isOpen ? "open" : "closed"}
        tabIndex={-1}
      />
    ) : undefined;

  let description;
  // When user hovers or focuses an item in the combobox list we want to show the description of the item and otherwise show the description of the current value
  const valueForDescription =
    highlightedValue?.type === "keyword"
      ? highlightedValue
      : highlightedValue?.type === "var"
        ? undefined
        : props.value?.type === "keyword"
          ? props.value
          : items[0]?.type === "keyword"
            ? items[0]
            : undefined;

  if (valueForDescription) {
    const option = getOptions().find(
      (item) =>
        item.type === "keyword" && item.value === valueForDescription.value
    );
    if (
      option !== undefined &&
      "description" in option &&
      option?.description
    ) {
      description = option.description;
    } else {
      const key = `${camelCaseProperty(property)}:${toValue(
        valueForDescription
      )}` as keyof typeof declarationDescriptions;
      description = declarationDescriptions[key];
    }
  } else if (highlightedValue?.type === "var") {
    description = "CSS custom property (variable)";
  } else if (highlightedValue === undefined) {
    description = "Select item";
  }

  // Init with non breaking space to avoid jumping when description is empty
  description = description ?? "\u00A0";

  const descriptions = items
    .map((item) =>
      item.type === "keyword"
        ? declarationDescriptions[
            `${camelCaseProperty(property)}:${toValue(
              item
            )}` as keyof typeof declarationDescriptions
          ]
        : undefined
    )
    .filter(Boolean)
    .map((descr) => <Description>{descr}</Description>);

  const handleUpDownNumeric = (event: KeyboardEvent<HTMLInputElement>) => {
    const isComboOpen = isOpen && !menuProps.empty;

    if (isUnitsOpen || isComboOpen) {
      return;
    }

    if (
      (value.type === "unit" ||
        (value.type === "intermediate" && isNumericString(value.value))) &&
      value.unit !== undefined &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      const inputValue =
        value.type === "unit" ? value.value : Number(value.value.trim());

      const meta = { altKey: event.altKey, shiftKey: event.shiftKey };

      const newValue = {
        type: "unit" as const,
        value: handleNumericInputArrowKeys(inputValue, event),
        unit: value.unit,
      };

      onChangeComplete({
        value: newValue,
        ...meta,
        type: "delta",
        close: false,
      });
      event.preventDefault();
    }
  };

  const handleEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      isUnitsOpen ||
      (isOpen && !menuProps.empty && highlightedIndex !== -1)
    ) {
      return;
    }

    const meta = { altKey: event.altKey, shiftKey: event.shiftKey };

    if (event.key === "Enter") {
      onChangeComplete({ type: "enter", value, ...meta });
    }
  };

  const handleDelete = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && inputProps.value === "") {
      // - allows to close the menu
      // - prevents baspace from deleting the value AFTER its already reseted to default, e.g. we get "aut" instead of "auto"
      event.preventDefault();
      closeMenu();
      onReset();
    }
  };

  const { abort, ...autoScrollProps } = useMemo(() => {
    return scrollByPointer();
  }, []);

  useEffect(() => {
    return () => abort("unmount");
  }, [abort]);

  useEffect(() => {
    if (inputRef.current === null) {
      return;
    }

    const abortController = new AbortController();

    const options = {
      signal: abortController.signal,
    };

    let focusTime = 0;
    inputRef.current.addEventListener(
      "selectionchange",
      () => {
        if (Date.now() - focusTime < 150) {
          inputRef.current?.select();
        }
      },
      options
    );
    inputRef.current.addEventListener(
      "focus",
      () => {
        if (inputRef.current === null) {
          return;
        }

        focusTime = Date.now();
      },
      options
    );

    return () => {
      abortController.abort();
    };
  }, [inputRef]);

  const inputPropsHandleKeyDown = composeEventHandlers(
    [
      handleUpDownNumeric,
      inputProps.onKeyDown,
      handleEnter,
      handleDelete,
      (event: KeyboardEvent) => {
        // When dropdown is open - we are loosing focus to the combobox.
        // When menu gets closed via Escape - we want to restore the focus.
        if (event.key === "Escape" && isOpen) {
          requestAnimationFrame(() => {
            inputRef.current?.focus();
          });
        }
      },
    ],
    {
      // Pass prevented events to the combobox (e.g., the Escape key doesn't work otherwise, as it's blocked by Radix)
      checkForDefaultPrevented: false,
    }
  );

  const suffixRef = useRef<HTMLDivElement | null>(null);
  const valueEditorButtonElement =
    !disabled && isComplexValue(value) ? (
      <ValueEditorDialog
        property={property}
        value={inputProps.value}
        validateValue={validateValue}
        onChangeComplete={(value) => {
          onChangeComplete({
            type: "dialog-change-complete",
            value,
            close: false,
          });
        }}
      />
    ) : undefined;
  const invalidValueElement = value.type === "invalid" ? <></> : undefined;
  const suffixElement =
    invalidValueElement ??
    unitSelectElement ??
    keywordButtonElement ??
    valueEditorButtonElement;

  return (
    <ComboboxRoot open={!disabled && isOpen}>
      <Box {...getComboboxProps()}>
        <ComboboxAnchor asChild>
          <InputField
            id={id}
            variant={variant}
            disabled={disabled}
            aria-disabled={ariaDisabled}
            aria-label={props["aria-label"] ?? property}
            fieldSizing={fieldSizing}
            placeholder={placeholder}
            {...inputProps}
            {...autoScrollProps}
            value={getInputValue()}
            onChange={(event) => {
              if (disabled) {
                return;
              }
              inputProps.onChange?.(event);
            }}
            onFocus={(event) => {
              if (disabled) {
                return;
              }
              if (event.target instanceof HTMLInputElement) {
                // Keep the Alt preview or the full var() value when focus changes.
                event.target.value = getInputValue();
              }
            }}
            autoFocus={autoFocus}
            onBlur={handleOnBlur}
            onKeyDown={(event) => {
              if (disabled) {
                return;
              }
              if (
                event.key === "Enter" &&
                event.shiftKey &&
                props.onShiftEnter
              ) {
                event.preventDefault();
                props.onShiftEnter(event);
                return;
              }
              if (
                event.key === "Enter" &&
                !isUnitsOpen &&
                !(isOpen && !menuProps.empty) &&
                props.onEnter?.(event)
              ) {
                event.preventDefault();
                onChangeComplete({
                  type: "enter",
                  value,
                  altKey: event.altKey,
                  shiftKey: event.shiftKey,
                });
                return;
              }
              if (
                event.key === "Tab" &&
                !event.shiftKey &&
                !isUnitsOpen &&
                !(isOpen && !menuProps.empty) &&
                props.onTab?.(event)
              ) {
                if (onChangeComplete({ type: "tab", value })) {
                  event.preventDefault();
                }
                return;
              }
              inputPropsHandleKeyDown(event);
            }}
            inputRef={mergeRefs(inputRef, props.inputRef, scrubRef)}
            name={property}
            color={value.type === "invalid" ? "error" : undefined}
            prefix={finalPrefix}
            suffix={
              <Flex align="center" ref={suffixRef}>
                {suffixElement}
              </Flex>
            }
            css={{
              cursor: "default",
              minWidth,
              "&:hover": {
                [cssValueInputMaximizeButtonDisplay]: "block",
              },
            }}
            text={text}
          />
        </ComboboxAnchor>
        {!disabled && isOpen && (
          <ComboboxContent align="start" sideOffset={2} collisionPadding={10}>
            <ComboboxListbox {...menuProps}>
              <ComboboxScrollArea>
                {items.map((item, index) => (
                  <ComboboxListboxItem
                    {...getItemProps({ item, index })}
                    key={index}
                  >
                    {(() => {
                      const label = itemToString(item);
                      const colorValue = getItemColor(item);
                      const gradientValue = getItemGradient(item);
                      const labelElement = (
                        <Text truncate css={{ maxWidth: theme.spacing[30] }}>
                          {label}
                        </Text>
                      );
                      if (
                        colorValue === undefined &&
                        gradientValue === undefined
                      ) {
                        return labelElement;
                      }
                      return (
                        <Flex justify="between" align="center" grow gap={2}>
                          {labelElement}
                          {colorValue ? (
                            <ColorThumb color={colorValue} />
                          ) : (
                            <Box
                              as="span"
                              aria-hidden
                              css={{
                                display: "block",
                                flexShrink: 0,
                                width: theme.spacing[9],
                                height: theme.spacing[9],
                                borderRadius: theme.borderRadius[2],
                                border: `1px solid ${cssVar("--border-default")}`,
                                backgroundImage: gradientValue,
                              }}
                            />
                          )}
                        </Flex>
                      );
                    })()}
                  </ComboboxListboxItem>
                ))}
              </ComboboxScrollArea>
              {descriptions.length > 0 && (
                <ComboboxItemDescription descriptions={descriptions}>
                  <Description>{description}</Description>
                </ComboboxItemDescription>
              )}
            </ComboboxListbox>
          </ComboboxContent>
        )}
      </Box>
    </ComboboxRoot>
  );
};

export const __testing__ = { getItemColor };
