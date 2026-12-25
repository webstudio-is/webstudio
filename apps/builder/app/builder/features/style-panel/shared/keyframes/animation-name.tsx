import { useEffect, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  Box,
  ComboboxAnchor,
  ComboboxContent,
  ComboboxItemDescription,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxRoot,
  ComboboxScrollArea,
  comboboxStateChangeTypes,
  InputErrorsTooltip,
  InputField,
  Link,
  NestedInputButton,
  theme,
  useCombobox,
} from "@webstudio-is/design-system";
import {
  parseAnimationNameValue,
  validateKeyframesName,
} from "@webstudio-is/css-data";
import { $availableKeyframeNames, jumpToGlobalRootKeyframes } from "../model";
import { useCommitOnUnmount } from "../use-commit-on-unmount";

export const AnimationNameControl = ({
  keyframeName,
  draftKey,
  disabled,
  onSelectName,
  onClearName,
}: {
  keyframeName: string;
  draftKey?: number;
  disabled?: boolean;
  onSelectName: (name: string) => boolean | void;
  onClearName: () => boolean | void;
}) => {
  const globalKeyframeNames = useStore($availableKeyframeNames);
  const [inputValue, setInputValue] = useState(keyframeName);
  const [error, setError] = useState<string>();
  const [isEmptyMenuOpen, setIsEmptyMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const globalRootLinkRef = useRef<HTMLAnchorElement>(null);
  const movingFocusToMenuRef = useRef(false);

  const commitSelection = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === "" || trimmed.toLowerCase() === "none") {
      setError(undefined);
      if (keyframeName !== "none") {
        const cleared = onClearName() !== false;
        setInputValue(cleared ? "none" : keyframeName);
      } else {
        setInputValue("none");
      }
      return;
    }
    if (trimmed === keyframeName) {
      setError(undefined);
      setInputValue(keyframeName);
      return;
    }
    const candidateName = parseAnimationNameValue(trimmed) ?? trimmed;
    if (candidateName === keyframeName) {
      setError(undefined);
      setInputValue(keyframeName);
      return;
    }
    const matchedGlobal = globalKeyframeNames.find(
      (globalName) => globalName === candidateName
    );
    if (matchedGlobal !== undefined) {
      setError(undefined);
      const selected = onSelectName(matchedGlobal) !== false;
      setInputValue(selected ? matchedGlobal : keyframeName);
      return;
    }
    const validation = validateKeyframesName(candidateName);
    setError(
      validation.success
        ? "Choose a keyframe defined on Global Root."
        : validation.error
    );
    setInputValue(keyframeName);
  };

  const {
    commitNow: commitDraft,
    cancel: cancelDraft,
    targetKey,
  } = useCommitOnUnmount(
    disabled || inputValue === keyframeName
      ? undefined
      : () => commitSelection(inputValue)
  );

  const [synced, setSynced] = useState({
    targetKey,
    value: keyframeName,
    draftKey,
    disabled,
  });
  if (
    synced.targetKey !== targetKey ||
    synced.draftKey !== draftKey ||
    synced.value !== keyframeName ||
    synced.disabled !== disabled
  ) {
    setSynced({ targetKey, value: keyframeName, draftKey, disabled });
    setInputValue(keyframeName);
    setError(undefined);
    setIsEmptyMenuOpen(false);
  }

  const hasMatchingItems =
    globalKeyframeNames.length > 0 &&
    (inputValue === "" ||
      inputValue === keyframeName ||
      matchSorter(globalKeyframeNames, inputValue).length > 0);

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
    value: disabled ? keyframeName : inputValue,
    selectedItem: undefined,
    itemToString: (item) => item ?? "",
    onItemSelect: (selected) => {
      if (disabled) {
        return;
      }
      cancelDraft();
      setError(undefined);
      setIsEmptyMenuOpen(false);
      const updated = onSelectName(selected) !== false;
      setInputValue(updated ? selected : keyframeName);
    },
    onChange: (nextValue) => {
      if (nextValue !== undefined) {
        setInputValue(nextValue);
        setError(undefined);
        setIsEmptyMenuOpen(disabled !== true);
      }
    },
    stateReducer: (state, { type, changes }) => {
      if (
        type === comboboxStateChangeTypes.InputBlur &&
        (movingFocusToMenuRef.current ||
          (document.activeElement !== null &&
            contentRef.current?.contains(document.activeElement) === true))
      ) {
        return state;
      }
      if (
        (type === comboboxStateChangeTypes.InputKeyDownArrowDown ||
          type === comboboxStateChangeTypes.InputKeyDownArrowUp) &&
        hasMatchingItems === false
      ) {
        return { ...state, isOpen: false, highlightedIndex: -1 };
      }
      return changes;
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

  useEffect(() => {
    if (disabled) {
      setIsEmptyMenuOpen(false);
      if (isOpen) {
        closeMenu();
      }
    }
  }, [disabled, isOpen, closeMenu]);

  const emptyMenuOpen =
    isEmptyMenuOpen &&
    hasMatchingItems === false &&
    items.length === 0 &&
    disabled !== true;
  const menuOpen =
    disabled !== true && ((isOpen && items.length > 0) || emptyMenuOpen);

  const highlightedKeyframe =
    highlightedIndex >= 0 ? items[highlightedIndex] : undefined;
  const resolvedCurrentKeyframe = parseAnimationNameValue(keyframeName);
  const targetGlobalKeyframe =
    highlightedKeyframe ??
    (resolvedCurrentKeyframe !== undefined &&
    globalKeyframeNames.includes(resolvedCurrentKeyframe)
      ? resolvedCurrentKeyframe
      : undefined);

  const commitPendingDraft = () => {
    if (targetKey === undefined) {
      commitSelection(inputValue);
      return;
    }
    commitDraft();
  };

  const dismissMenu = ({ commit }: { commit: boolean }) => {
    if (commit) {
      commitPendingDraft();
    } else {
      cancelDraft();
      setInputValue(keyframeName);
      setError(undefined);
    }
    setIsEmptyMenuOpen(false);
    if (isOpen) {
      closeMenu();
    }
  };

  const activateGlobalRootLink = () => {
    cancelDraft();
    setIsEmptyMenuOpen(false);
    if (isOpen) {
      closeMenu();
    }
    jumpToGlobalRootKeyframes(targetGlobalKeyframe);
  };

  const menuProps = getMenuProps({
    onMouseDown: (event) => event.preventDefault(),
  });

  const inputProps = getInputProps({
    onBlur: (event) => {
      if (disabled) {
        return;
      }
      const nextFocused = event.relatedTarget;
      if (
        movingFocusToMenuRef.current ||
        (nextFocused instanceof Node &&
          contentRef.current?.contains(nextFocused) === true)
      ) {
        return;
      }
      dismissMenu({ commit: true });
    },
    onKeyDown: (event) => {
      event.stopPropagation();
      if (
        event.key === "Tab" &&
        event.shiftKey === false &&
        menuOpen &&
        globalRootLinkRef.current !== null
      ) {
        event.preventDefault();
        movingFocusToMenuRef.current = true;
        globalRootLinkRef.current.focus();
        movingFocusToMenuRef.current = false;
        return;
      }
      if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        hasMatchingItems === false &&
        disabled !== true
      ) {
        event.preventDefault();
        (
          event.nativeEvent as KeyboardEvent & {
            preventDownshiftDefault?: boolean;
          }
        ).preventDownshiftDefault = true;
        setIsEmptyMenuOpen(true);
        return;
      }
      if (
        event.key === "Enter" &&
        (isOpen === false || items.length === 0 || highlightedIndex === -1)
      ) {
        if (inputValue === keyframeName) {
          setError(undefined);
        } else {
          commitPendingDraft();
        }
        setIsEmptyMenuOpen(false);
        if (isOpen) {
          closeMenu();
        }
      }
      if (event.key === "Escape") {
        if (menuOpen) {
          event.preventDefault();
        }
        dismissMenu({ commit: false });
      }
    },
  });

  const toggleButtonProps = disabled
    ? {}
    : emptyMenuOpen
      ? {
          ref: toggleButtonRef,
          onClick: () => {
            setIsEmptyMenuOpen(false);
            if (isOpen) {
              closeMenu();
            }
          },
        }
      : hasMatchingItems
        ? getToggleButtonProps({
            ref: toggleButtonRef,
            onClick: () => {
              if (isOpen) {
                setIsEmptyMenuOpen(false);
              } else {
                inputRef.current?.focus();
              }
            },
          })
        : {
            ref: toggleButtonRef,
            onClick: () => {
              const nextOpen = !isEmptyMenuOpen;
              setIsEmptyMenuOpen(nextOpen);
              if (nextOpen) {
                inputRef.current?.focus();
              } else if (isOpen) {
                closeMenu();
              }
            },
          };

  return (
    <InputErrorsTooltip errors={error ? [error] : undefined}>
      <ComboboxRoot
        open={menuOpen}
        modal={false}
        onOpenChange={(open) => {
          if (open === false) {
            dismissMenu({ commit: true });
          }
        }}
      >
        <div {...getComboboxProps()} aria-expanded={menuOpen}>
          <ComboboxAnchor>
            <InputField
              {...inputProps}
              inputRef={inputRef}
              containerRef={inputContainerRef}
              aria-label="Name"
              name="animation-name"
              color={error ? "error" : undefined}
              disabled={disabled}
              suffix={
                <NestedInputButton
                  {...toggleButtonProps}
                  type="button"
                  aria-label="Toggle menu"
                  aria-expanded={menuOpen}
                  aria-controls={menuProps.id}
                  disabled={disabled}
                  data-state={menuOpen ? "open" : "closed"}
                  tabIndex={-1}
                />
              }
            />
          </ComboboxAnchor>
          <ComboboxContent
            ref={contentRef}
            align="end"
            sideOffset={5}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              dismissMenu({ commit: false });
              inputRef.current?.focus();
            }}
            onInteractOutside={(event) => {
              const target = event.target;
              if (
                target instanceof Node &&
                (toggleButtonRef.current?.contains(target) === true ||
                  inputContainerRef.current?.contains(target) === true)
              ) {
                event.preventDefault();
              }
            }}
          >
            <ComboboxListbox
              {...menuProps}
              state={menuOpen ? "open" : "closed"}
              empty={false}
              css={
                items.length === 0
                  ? {
                      '[data-side] & > li[data-combobox-description$="separator"]':
                        {
                          display: "none",
                        },
                    }
                  : undefined
              }
            >
              {items.length > 0 && (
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
              )}
              <ComboboxItemDescription descriptions={[]}>
                <Box css={{ width: theme.spacing[27] }}>
                  Defined on{" "}
                  <Link
                    ref={globalRootLinkRef}
                    href="#global-root-keyframes"
                    variant="inherit"
                    onClick={(event) => {
                      event.preventDefault();
                      activateGlobalRootLink();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        activateGlobalRootLink();
                        return;
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        dismissMenu({ commit: false });
                        inputRef.current?.focus();
                        return;
                      }
                      if (event.key === "Tab") {
                        if (event.shiftKey) {
                          event.preventDefault();
                          inputRef.current?.focus();
                          return;
                        }
                        dismissMenu({ commit: true });
                        const dialog =
                          inputRef.current?.closest('[role="dialog"]');
                        if (
                          dialog !== null &&
                          dialog !== undefined &&
                          inputRef.current !== null
                        ) {
                          const tabbables = Array.from(
                            dialog.querySelectorAll<HTMLElement>(
                              'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
                            )
                          ).filter((el) => el.tabIndex >= 0);
                          const inputIndex = tabbables.indexOf(
                            inputRef.current
                          );
                          const nextElement =
                            inputIndex >= 0
                              ? tabbables[inputIndex + 1]
                              : undefined;
                          if (nextElement !== undefined) {
                            event.preventDefault();
                            nextElement.focus();
                          }
                        }
                      }
                    }}
                    onBlur={(event) => {
                      const nextFocused = event.relatedTarget;
                      if (
                        nextFocused instanceof Node &&
                        (inputContainerRef.current?.contains(nextFocused) ===
                          true ||
                          contentRef.current?.contains(nextFocused) === true)
                      ) {
                        return;
                      }
                      dismissMenu({ commit: true });
                    }}
                  >
                    Global Root
                  </Link>{" "}
                  and available across the project.
                </Box>
              </ComboboxItemDescription>
            </ComboboxListbox>
          </ComboboxContent>
        </div>
      </ComboboxRoot>
    </InputErrorsTooltip>
  );
};
