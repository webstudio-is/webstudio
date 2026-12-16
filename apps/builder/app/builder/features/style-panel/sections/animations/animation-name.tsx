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
import {
  isLocalKeyframesName,
  isValidKeyframesName,
} from "@webstudio-is/css-engine";
import { $availableKeyframeNames } from "../../shared/model";
import { useCommitOnUnmount } from "../../shared/use-commit-on-unmount";

type KeyframeSourceOption =
  | { type: "local"; label: string }
  | { type: "global"; name: string; label: string };

export const AnimationNameControl = ({
  keyframeName,
  localLabel,
  canRenameLocal = true,
  disabled,
  onSelectLocal,
  onSelectLocalLabel,
  onSelectName,
}: {
  keyframeName: string;
  localLabel: string;
  canRenameLocal?: boolean;
  disabled?: boolean;
  onSelectLocal: () => void;
  onSelectLocalLabel: (label: string) => boolean | void;
  onSelectName: (name: string) => void;
}) => {
  const globalKeyframeNames = useStore($availableKeyframeNames);
  const isLocal = isLocalKeyframesName(keyframeName);
  const displayValue = isLocal ? localLabel : keyframeName;
  const [inputValue, setInputValue] = useState(displayValue);

  useEffect(() => {
    setInputValue(displayValue);
  }, [displayValue]);

  const options: KeyframeSourceOption[] = [
    { type: "local", label: localLabel },
    ...globalKeyframeNames.map((globalName) => ({
      type: "global" as const,
      name: globalName,
      label: globalName,
    })),
  ];

  const commitSelection = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === displayValue) {
      setInputValue(displayValue);
      return;
    }
    if (trimmed === "") {
      if (isLocal && canRenameLocal) {
        onSelectLocalLabel("");
      }
      setInputValue(displayValue);
      return;
    }
    if (trimmed === localLabel) {
      setInputValue(localLabel);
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
    if (isLocal && canRenameLocal && isValidKeyframesName(trimmed)) {
      const renamed = onSelectLocalLabel(trimmed);
      setInputValue(renamed === false ? displayValue : trimmed);
      return;
    }
    // Restore current selection instead of overwriting local keyframes
    // or referencing an undefined CSS @keyframes name.
    setInputValue(displayValue);
  };

  const { commitNow: commitDraft, cancel: cancelDraft } = useCommitOnUnmount(
    disabled || inputValue === displayValue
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
  } = useCombobox<KeyframeSourceOption>({
    getItems: () => options,
    value: isLocal
      ? { type: "local", label: inputValue }
      : { type: "global", name: inputValue, label: inputValue },
    selectedItem: undefined,
    itemToString: (item) => item?.label ?? "",
    onItemSelect: (selected) => {
      cancelDraft();
      if (selected.type === "local") {
        setInputValue(localLabel);
        onSelectLocal();
      } else {
        setInputValue(selected.name);
        onSelectName(selected.name);
      }
    },
    onChange: (nextValue) => {
      if (nextValue !== undefined) {
        setInputValue(nextValue);
      }
    },
    match: (search, itemsToFilter, itemToString) => {
      if (search === "" || search === displayValue) {
        return itemsToFilter;
      }
      const matched = matchSorter(itemsToFilter, search, {
        keys: [itemToString],
      });
      return [
        ...matched.filter((item) => item.type === "local"),
        ...matched.filter((item) => item.type === "global"),
      ];
    },
  });

  const localItems = items.filter((item) => item.type === "local");
  const globalItems = items.filter((item) => item.type === "global");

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
        commitDraft();
        if (isOpen) {
          closeMenu();
        }
      }
      if (event.key === "Escape") {
        cancelDraft();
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
          <ComboboxListbox
            {...getMenuProps({
              onMouseDown: (event) => event.preventDefault(),
            })}
          >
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
