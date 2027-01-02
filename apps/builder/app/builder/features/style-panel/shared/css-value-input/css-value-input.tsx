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
  ComboboxOptions,
  numericScrubControl,
  NestedInputButton,
  NestedIconLabel,
  InputField,
  getNumericInputMultiplier,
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
  UnitValue,
  UnparsedValue,
  VarValue,
} from "@webstudio-is/css-engine";
import {
  type FocusEventHandler,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useMemo,
  type ComponentProps,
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
import { clamp, mergeRefs } from "@react-aria/utils";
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
import { getScrubMinimum, getScrubValue, unitSteps } from "../scrub-utils";

const unitlessSteps = new Map<CssProperty, number>([
  ["line-height", 0.1],
  ["opacity", 0.01],
  ["scale", 0.01],
  ["aspect-ratio", 0.1],
  ["flex-grow", 0.1],
  ["flex-shrink", 0.1],
]);

const getCssStep = (
  property: CssProperty,
  unit: Unit,
  modifiers: Modifiers
) => {
  const step =
    (unit === "number" ? unitlessSteps.get(property) : unitSteps.get(unit)) ??
    1;
  const multiplier = getNumericInputMultiplier(modifiers);
  // Integer-only properties such as z-index cannot accept a fractional step.
  if (
    unit === "number" &&
    multiplier < 1 &&
    !isValidDeclaration(property, "0.5")
  ) {
    return step;
  }
  return step * multiplier;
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
  modal?: boolean;
  commitUnselectedOnBlur?: boolean;
  unitOptions?: UnitOption[];
  defaultUnit?: Unit;
  id?: string;
  placeholder?: string;
  minWidth?: string;
  minValue?: number;
  maxValue?: number;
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
  modal = true,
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
  const numericValue: UnitValue | undefined =
    value.type === "unit"
      ? value
      : value.type === "intermediate" &&
          value.unit !== undefined &&
          isNumericString(value.value)
        ? { type: "unit", unit: value.unit, value: Number(value.value) }
        : undefined;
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

    const draft = value.type === "intermediate" || value.type === "invalid";
    let next = draft
      ? parseIntermediateOrInvalidValue(property, value, defaultUnit)
      : value;
    if (next.type === "invalid") {
      props.onChange(next);
      return false;
    }
    // Autocomplete uses the fallback for preview only.
    if (value.type === "var" && event.type === "keyword-select") {
      next = { ...value };
      delete next.fallback;
    }
    if (validateValue?.(next) === false) {
      props.onChange({
        type: "invalid",
        value: draft ? value.value : toValue(next),
      });
      return false;
    }
    closeMenu();
    props.onChangeComplete({ ...defaultProps, ...event, value: next });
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
    onChange,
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
  const closeMenuOnDisable = useEffectEvent(closeMenu);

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

      if (
        value.type === "unit" ||
        value.type === "keyword" ||
        value.type === "intermediate"
      ) {
        // Keywords and nonnumeric drafts use the browser's measured size.
        const styleValue =
          value.type === "unit" ? value : propertySizes[property];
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

  const inputRef = useRef<HTMLInputElement>(null);
  const minValue =
    props.minValue ??
    (numericValue ? getScrubMinimum(property, numericValue.unit) : -Infinity);
  const maxValue =
    props.maxValue ??
    (property === "opacity"
      ? numericValue?.unit === "%"
        ? 100
        : 1
      : Infinity);
  // A unitless zero can become a length mid-drag. Read the latest value
  // and handlers without detaching the active pointer listeners.
  const canScrub = !disabled && numericValue !== undefined;
  const getNumericValue = useEffectEvent(() => numericValue);
  const getDraft = useEffectEvent(() => props.intermediateValue);
  const preview = useEffectEvent(props.onChange);
  const commit = useEffectEvent((value: StyleValue) =>
    onChangeComplete({ value, type: "scrub-end" })
  );
  const cancel = useEffectEvent(onAbort);
  useEffect(() => {
    const input = inputRef.current;
    if (!canScrub || !input) {
      return;
    }
    let draft: CssValueInputValue | undefined;
    const getUnit = () => getNumericValue()?.unit ?? "number";
    const restoreFocus = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    };
    return numericScrubControl(input, {
      minValue,
      maxValue,
      adaptive: true,
      distanceThreshold: { pixels: 2 },
      getAcceleration: (event) => getCssStep(property, getUnit(), event),
      getInitialValue: () => getNumericValue()?.value ?? 0,
      onStart() {
        draft = getDraft();
      },
      onAbort() {
        cancel();
        preview(draft);
        restoreFocus();
      },
      onValueInput(event) {
        input.focus();
        preview(getScrubValue(property, getUnit(), event.value));
      },
      onValueChange(event) {
        commit(getScrubValue(property, getUnit(), event.value));
        restoreFocus();
      },
    });
  }, [property, canScrub, minValue, maxValue]);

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
  const optionsContent = useRef<HTMLDivElement>(null);
  const handleOnBlur: FocusEventHandler = (event) => {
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

    // Moving focus into the suggestions must let the selected item finish first.
    if (
      isOpen &&
      !menuProps.empty &&
      (!props.commitUnselectedOnBlur ||
        optionsContent.current?.contains(event.relatedTarget))
    ) {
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
      numericValue !== undefined &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      const meta = { altKey: event.altKey, shiftKey: event.shiftKey };
      const newValue = {
        ...numericValue,
        value: clamp(
          handleNumericInputArrowKeys(
            numericValue.value,
            event,
            getCssStep(property, numericValue.unit, event)
          ),
          minValue,
          maxValue
        ),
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

  const { abort, ...autoScrollProps } = useMemo(scrollByPointer, []);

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
    // Once typing starts, selection changes belong to the edit.
    inputRef.current.addEventListener(
      "input",
      () => {
        focusTime = 0;
      },
      options
    );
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

        focusTime = inputRef.current.value === "" ? 0 : Date.now();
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
    <ComboboxRoot open={!disabled && isOpen} modal={modal}>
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
              // Tabbing can focus the portaled menu before the next field.
              // Finish the highlighted choice or the typed text first.
              if (
                event.key === "Tab" &&
                props.commitUnselectedOnBlur &&
                !isUnitsOpen &&
                isOpen &&
                !menuProps.empty
              ) {
                const choice = items[highlightedIndex];
                onChangeComplete(
                  choice
                    ? { type: "keyword-select", value: choice }
                    : { type: "tab", value }
                );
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
            inputRef={mergeRefs(inputRef, props.inputRef)}
            name={property}
            color={value.type === "invalid" ? "error" : undefined}
            prefix={finalPrefix}
            suffix={<Flex align="center">{suffixElement}</Flex>}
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
          <ComboboxContent
            ref={optionsContent}
            align="start"
            sideOffset={2}
            collisionPadding={10}
          >
            <ComboboxListbox {...menuProps}>
              <ComboboxOptions>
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
              </ComboboxOptions>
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
