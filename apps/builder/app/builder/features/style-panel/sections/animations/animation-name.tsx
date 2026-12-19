import { useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxRoot,
  ComboboxScrollArea,
  InputErrorsTooltip,
  InputField,
  NestedInputButton,
  useCombobox,
} from "@webstudio-is/design-system";
import { validateKeyframesName } from "@webstudio-is/css-data";
import { $availableKeyframeNames } from "../../shared/model";
import { useCommitOnUnmount } from "../../shared/use-commit-on-unmount";

export const AnimationNameControl = ({
  keyframeName,
  disabled,
  onSelectName,
}: {
  keyframeName: string;
  disabled?: boolean;
  onSelectName: (name: string) => void;
}) => {
  const globalKeyframeNames = useStore($availableKeyframeNames);
  const [inputValue, setInputValue] = useState(keyframeName);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setInputValue(keyframeName);
    setError(undefined);
  }, [keyframeName]);

  const commitSelection = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === keyframeName || trimmed === "") {
      setError(undefined);
      setInputValue(keyframeName);
      return;
    }
    const matchedGlobal = globalKeyframeNames.find(
      (globalName) => globalName === trimmed
    );
    if (matchedGlobal !== undefined) {
      setError(undefined);
      setInputValue(matchedGlobal);
      onSelectName(matchedGlobal);
      return;
    }
    const validation = validateKeyframesName(trimmed);
    setError(
      validation.success
        ? "Choose a keyframe defined on Global Root."
        : validation.error
    );
    setInputValue(keyframeName);
  };

  const { commitNow: commitDraft, cancel: cancelDraft } = useCommitOnUnmount(
    disabled || inputValue === keyframeName
      ? undefined
      : () => commitSelection(inputValue)
  );

  const {
    items,
    isOpen,
    highlightedIndex,
    getComboboxProps,
    getToggleButtonProps,
    getInputProps,
    getMenuProps,
    getItemProps,
    closeMenu,
  } = useCombobox<string>({
    getItems: () => globalKeyframeNames,
    value: inputValue,
    selectedItem: undefined,
    itemToString: (item) => item ?? "",
    onItemSelect: (selected) => {
      cancelDraft();
      setError(undefined);
      setInputValue(selected);
      onSelectName(selected);
    },
    onChange: (nextValue) => {
      if (nextValue !== undefined) {
        setInputValue(nextValue);
        setError(undefined);
      }
    },
    match: (search, itemsToFilter, itemToString) => {
      if (search === "" || search === keyframeName) {
        return itemsToFilter;
      }
      return matchSorter(itemsToFilter, search, {
        keys: [itemToString],
      });
    },
  });

  const inputProps = getInputProps({
    onBlur: () => {
      commitDraft();
      if (isOpen) {
        closeMenu();
      }
    },
    onKeyDown: (event) => {
      event.stopPropagation();
      if (
        event.key === "Enter" &&
        (isOpen === false || items.length === 0 || highlightedIndex === -1)
      ) {
        if (inputValue === keyframeName) {
          setError(undefined);
        } else {
          commitDraft();
        }
        if (isOpen) {
          closeMenu();
        }
      }
      if (event.key === "Escape") {
        cancelDraft();
        setInputValue(keyframeName);
        setError(undefined);
        closeMenu();
      }
    },
  });

  return (
    <InputErrorsTooltip errors={error ? [error] : undefined}>
      <ComboboxRoot open={isOpen && items.length > 0}>
        <div {...getComboboxProps()}>
          <ComboboxAnchor>
            <InputField
              {...inputProps}
              name="animation-name"
              color={error ? "error" : undefined}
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
            <ComboboxListbox
              {...getMenuProps({
                onMouseDown: (event) => event.preventDefault(),
              })}
            >
              <ComboboxScrollArea>
                {items.map((item, index) => (
                  <ComboboxListboxItem
                    {...getItemProps({ item, index })}
                    key={item}
                    selected={item === keyframeName}
                  >
                    {item}
                  </ComboboxListboxItem>
                ))}
              </ComboboxScrollArea>
            </ComboboxListbox>
          </ComboboxContent>
        </div>
      </ComboboxRoot>
    </InputErrorsTooltip>
  );
};
