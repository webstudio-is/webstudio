import { Fragment, useRef, useState, type Ref } from "react";
import { mergeRefs } from "@react-aria/utils";
import { useCombobox } from "downshift";
import { cssVar } from "../css-var";
import { Box } from "./box";
import { Text } from "./text";
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxOptions,
  ComboboxRoot,
} from "./combobox";
import { SearchField } from "./search-field";
import { getQueryCompletions, type parseQuery } from "./query-input-utils";

export const QueryInput = ({
  query,
  inputRef,
  onChange,
  resetValue = "",
  ...props
}: {
  query: ReturnType<typeof parseQuery>;
  inputRef?: Ref<HTMLInputElement>;
  onChange: (value: string) => void;
  "aria-label": string;
  placeholder?: string;
  resetValue?: string;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const overlay = useRef<HTMLSpanElement>(null);
  const [cursor, setCursor] = useState<number>();
  const items = cursor === undefined ? [] : getQueryCompletions(query, cursor);
  const close = () => setCursor(undefined);
  const accept = (item: (typeof items)[number]) => {
    setCursor(item.continue ? item.cursor : undefined);
    onChange(item.value);
    requestAnimationFrame(() => {
      if (input.current?.value === item.value) {
        input.current.setSelectionRange(item.cursor, item.cursor);
      }
    });
  };
  const combobox = useCombobox({
    items,
    isOpen: items.length > 0,
    selectedItem: null,
    inputValue: query.value,
    defaultHighlightedIndex: 0,
    stateReducer(state, { changes }) {
      // The first arrow key opens suggestions for the current cursor position.
      if (!state.isOpen && changes.isOpen) {
        return { ...changes, highlightedIndex: 0 };
      }
      return changes;
    },
    itemToString: (item) => item?.label ?? "",
    onSelectedItemChange({ selectedItem, type }) {
      if (selectedItem && type !== useCombobox.stateChangeTypes.InputBlur) {
        accept(selectedItem);
      }
    },
  });
  const { value, filters } = query;
  const highlights = [
    ...filters.map(({ from, to, field }) => ({ from, to, field: field.name })),
    ...query.operators.map(({ from, to }) => ({ from, to, field: undefined })),
  ].sort((a, b) => a.from - b.from);
  return (
    <ComboboxRoot open={combobox.isOpen} modal={false} onOpenChange={close}>
      <Box {...combobox.getComboboxProps()} aria-label={props["aria-label"]}>
        <ComboboxAnchor asChild>
          <SearchField
            {...combobox.getInputProps({
              refKey: "inputRef",
              ref: mergeRefs(input, inputRef),
              onChange(event) {
                const target = event.currentTarget;
                setCursor(
                  target.value
                    ? (target.selectionStart ?? undefined)
                    : undefined
                );
                onChange(target.value);
              },
              onKeyDown(event) {
                const item = items[combobox.highlightedIndex];
                if (event.key === "Tab" && !event.shiftKey && item) {
                  event.preventDefault();
                  combobox.setHighlightedIndex(0);
                  accept(item);
                } else if (
                  !combobox.isOpen &&
                  (event.key === "ArrowDown" || event.key === "ArrowUp")
                ) {
                  setCursor(event.currentTarget.selectionStart ?? undefined);
                }
              },
            })}
            {...props}
            aria-labelledby={undefined}
            prefix={null}
            resetValue={resetValue}
            onBlur={() => {
              close();
              if (!value.trim() && resetValue) {
                onChange(resetValue);
              }
            }}
            onSelect={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget;
              if (
                selectionStart !== cursor ||
                selectionStart !== selectionEnd
              ) {
                close();
              }
            }}
            onAbort={() => {
              close();
              onChange(resetValue);
              input.current?.focus();
            }}
            onScroll={(event) => {
              if (overlay.current) {
                overlay.current.scrollLeft = event.currentTarget.scrollLeft;
              }
            }}
            inputOverlay={
              <span ref={overlay} style={{ overflow: "hidden" }}>
                {highlights.map(({ from, to, field }, index) => (
                  <Fragment key={from}>
                    {value.slice(highlights[index - 1]?.to ?? 0, from)}
                    {field === undefined ? (
                      <span style={{ color: cssVar("--foreground-accent") }}>
                        {value.slice(from, to)}
                      </span>
                    ) : (
                      <>
                        <span style={{ color: cssVar("--foreground-accent") }}>
                          {value.slice(from, from + field.length + 1)}
                        </span>
                        <span
                          style={{ color: cssVar("--foreground-positive") }}
                        >
                          {value.slice(from + field.length + 1, to)}
                        </span>
                      </>
                    )}
                  </Fragment>
                ))}
                {value.slice(highlights.at(-1)?.to ?? 0)}
              </span>
            }
          />
        </ComboboxAnchor>
        <ComboboxContent
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
        >
          <ComboboxListbox
            {...combobox.getMenuProps({}, { suppressRefError: true })}
            aria-labelledby={undefined}
            aria-label={props["aria-label"]}
          >
            <ComboboxOptions>
              {items.map((item, index) => (
                <ComboboxListboxItem
                  key={item.label}
                  selectable={false}
                  {...combobox.getItemProps({ item, index })}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  {item.label}
                  {item.description && (
                    <Text as="span" color="subtle" css={{ marginLeft: "auto" }}>
                      {item.description}
                    </Text>
                  )}
                </ComboboxListboxItem>
              ))}
            </ComboboxOptions>
          </ComboboxListbox>
        </ComboboxContent>
      </Box>
    </ComboboxRoot>
  );
};
