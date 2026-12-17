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
  InputErrorsTooltip,
  InputField,
  NestedInputButton,
  useCombobox,
} from "@webstudio-is/design-system";
import {
  isLocalKeyframesName,
  isValidKeyframesName,
} from "@webstudio-is/css-engine";
import { invalidKeyframeNameError } from "~/builder/shared/keyframes/keyframe-helpers";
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
  const [error, setError] = useState<string>();

  useEffect(() => {
    setInputValue(displayValue);
    setError(undefined);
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
      setError(undefined);
      setInputValue(displayValue);
      return;
    }
    if (trimmed === "") {
      setError(undefined);
      if (isLocal && canRenameLocal) {
        onSelectLocalLabel("");
      }
      setInputValue(displayValue);
      return;
    }
    if (trimmed === localLabel) {
      setError(undefined);
      setInputValue(localLabel);
      onSelectLocal();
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
    if (isLocal && canRenameLocal && isValidKeyframesName(trimmed)) {
      setError(undefined);
      const renamed = onSelectLocalLabel(trimmed);
      setInputValue(renamed === false ? displayValue : trimmed);
      return;
    }
    // Restore current selection instead of overwriting local keyframes
    // or referencing an undefined CSS @keyframes name.
    setError(
      isValidKeyframesName(trimmed) === false
        ? invalidKeyframeNameError
        : undefined
    );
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
      setError(undefined);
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
        setError(undefined);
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
        if (inputValue === displayValue) {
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
        setInputValue(displayValue);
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
    </InputErrorsTooltip>
  );
};
