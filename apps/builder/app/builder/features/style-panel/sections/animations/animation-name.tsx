import { useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxLabel,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxRoot,
  ComboboxScrollArea,
  ComboboxSeparator,
  InputField,
  NestedInputButton,
  useCombobox,
} from "@webstudio-is/design-system";
import { isLocalKeyframesName } from "@webstudio-is/css-engine";
import { $availableKeyframeNames } from "../../shared/model";

type KeyframeSourceOption =
  | { type: "local"; label: string }
  | { type: "global"; name: string; label: string };

const LOCAL_LABEL = "local";

export const AnimationNameControl = ({
  keyframeName,
  disabled,
  onSelectLocal,
  onSelectName,
}: {
  keyframeName: string;
  disabled?: boolean;
  onSelectLocal: () => void;
  onSelectName: (name: string) => void;
}) => {
  const globalKeyframeNames = useStore($availableKeyframeNames);
  const isLocal = isLocalKeyframesName(keyframeName);
  const displayValue = isLocal ? LOCAL_LABEL : keyframeName;
  const [inputValue, setInputValue] = useState(displayValue);

  useEffect(() => {
    setInputValue(displayValue);
  }, [displayValue]);

  const options: KeyframeSourceOption[] = [
    { type: "local", label: LOCAL_LABEL },
    ...globalKeyframeNames.map((globalName) => ({
      type: "global" as const,
      name: globalName,
      label: globalName,
    })),
  ];

  const commitSelection = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === "" || trimmed === displayValue) {
      setInputValue(displayValue);
      return;
    }
    if (trimmed.toLowerCase() === "local") {
      setInputValue(LOCAL_LABEL);
      onSelectLocal();
      return;
    }
    const matchedGlobal = globalKeyframeNames.find(
      (globalName) => globalName === trimmed
    );
    if (matchedGlobal !== undefined) {
      setInputValue(matchedGlobal);
      onSelectName(matchedGlobal);
      return;
    }
    // Restore current selection instead of overwriting local keyframes
    // or referencing an undefined CSS @keyframes name.
    setInputValue(displayValue);
  };

  const {
    items,
    isOpen,
    getComboboxProps,
    getToggleButtonProps,
    getInputProps,
    getMenuProps,
    getItemProps,
    closeMenu,
  } = useCombobox<KeyframeSourceOption>({
    getItems: () => options,
    value: isLocal
      ? { type: "local", label: inputValue }
      : { type: "global", name: inputValue, label: inputValue },
    selectedItem: undefined,
    itemToString: (item) => item?.label ?? "",
    onItemSelect: (selected) => {
      if (selected.type === "local") {
        setInputValue(LOCAL_LABEL);
        onSelectLocal();
      } else {
        setInputValue(selected.name);
        onSelectName(selected.name);
      }
    },
    onChange: (nextValue) => {
      setInputValue(nextValue ?? "");
    },
    match: (search, itemsToFilter, itemToString) =>
      search === "" || search === displayValue
        ? itemsToFilter
        : matchSorter(itemsToFilter, search, { keys: [itemToString] }),
  });

  const localItems = items.filter((item) => item.type === "local");
  const globalItems = items.filter((item) => item.type === "global");

  const inputProps = getInputProps({
    onBlur: () => {
      if (isOpen === false) {
        commitSelection(inputValue);
      }
    },
    onKeyDown: (event) => {
      event.stopPropagation();
      if (event.key === "Enter" && isOpen === false) {
        commitSelection(inputValue);
      }
      if (event.key === "Escape") {
        setInputValue(displayValue);
        closeMenu();
      }
    },
  });

  return (
    <ComboboxRoot open={isOpen && items.length > 0}>
      <div {...getComboboxProps()}>
        <ComboboxAnchor>
          <InputField
            {...inputProps}
            name="animation-name"
            disabled={disabled}
            suffix={
              <NestedInputButton
                {...(disabled ? {} : getToggleButtonProps())}
                disabled={disabled}
                data-state={isOpen ? "open" : "closed"}
                tabIndex={-1}
              />
            }
          />
        </ComboboxAnchor>
        <ComboboxContent align="end" sideOffset={5}>
          <ComboboxListbox {...getMenuProps()}>
            <ComboboxScrollArea>
              {localItems.map((item, index) => (
                <ComboboxListboxItem
                  {...getItemProps({ item, index })}
                  key="local"
                  selected={isLocal}
                >
                  {item.label}
                </ComboboxListboxItem>
              ))}
              {localItems.length > 0 && globalItems.length > 0 && (
                <ComboboxSeparator />
              )}
              {globalItems.length > 0 && (
                <>
                  <ComboboxLabel>Global</ComboboxLabel>
                  {globalItems.map((item, index) => (
                    <ComboboxListboxItem
                      {...getItemProps({
                        item,
                        index: localItems.length + index,
                      })}
                      key={item.name}
                      selected={!isLocal && item.name === keyframeName}
                    >
                      {item.label}
                    </ComboboxListboxItem>
                  ))}
                </>
              )}
            </ComboboxScrollArea>
          </ComboboxListbox>
        </ComboboxContent>
      </div>
    </ComboboxRoot>
  );
};
