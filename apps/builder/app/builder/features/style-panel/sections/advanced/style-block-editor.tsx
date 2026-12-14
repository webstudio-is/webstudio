import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { createRoot } from "react-dom/client";
import type { CompletionSource } from "@codemirror/autocomplete";
import { linter } from "@codemirror/lint";
import {
  findNext,
  findPrevious,
  getSearchQuery,
  search,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import {
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  hoverTooltip,
  placeholder,
  showTooltip,
  type Tooltip as CodeMirrorTooltip,
  type ViewUpdate,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import {
  Box,
  Button,
  Flex,
  Kbd,
  MenuList,
  PanelContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  rawTheme,
  SearchField,
  SmallIconButton,
  styleSourceColor,
  Text,
  theme,
  Tooltip,
  tooltipContentCss,
  cssVar,
} from "@webstudio-is/design-system";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  SearchIcon,
} from "@webstudio-is/icons";
import {
  camelCaseProperty,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import {
  hyphenateProperty,
  type CssProperty,
  type CssStyleMap,
  type StyleValue,
} from "@webstudio-is/css-engine";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import {
  EditorDialog,
  EditorDialogButton,
  EditorDialogControl,
  ExternalChange,
  linterTooltipTheme,
} from "~/shared/code-editor-base";
import { declarationLineBreak } from "~/builder/shared/css-editor/declaration-line-break";
import { CssFragmentEditorContent } from "../../shared/css-fragment";
import {
  $availableKeyframeNames,
  $availableVariables,
  $cssVarsMap,
} from "../../shared/model";
import { PropertyInfo } from "../../property-label";
import { ReadonlyProvider } from "../../shared/readonly";
import { createColorSwatches } from "~/builder/shared/css-editor/style-block-colors";
import { preserveAssetLayers } from "~/builder/shared/css-editor/preserve-asset-layers";
import {
  blockCompletionSource,
  cssBlockLanguage,
  parseBlock,
  type ApplyChanges,
} from "~/builder/shared/css-editor/style-block-parse";
import {
  formatStyleSources,
  getStyleSourceGroups,
  getStyleSourcePropertyRanges,
  getProtectedStyleSourceRanges,
  parseLocalStyleGroup,
} from "./style-block-sources";
import { formatStyleBlock } from "~/builder/shared/css-editor/style-block-format";

const blockedEditMessage =
  "This declaration comes from another source. Add a local declaration to override it.";
const blockedHeadingMessage =
  "This heading marks a style source and cannot be changed.";
class ReadonlyDivider extends WidgetType {
  toDOM() {
    const element = document.createElement("div");
    element.className = "cm-style-block-readonly-divider";
    return element;
  }
}
const readonlyDivider = new ReadonlyDivider();
const renderTooltip = (className: string, content: ReactNode) => {
  const dom = document.createElement("div");
  dom.className = className;
  const root = createRoot(dom);
  root.render(content);
  return { dom, destroy: () => root.unmount() };
};
const blockedEdit = StateEffect.define<{ pos: number; message: string }>();
const sourceDeclarationsChanged = StateEffect.define<void>();
const searchMatches = StateField.define({
  create: (state) => getSearchDecorations(state),
  update: (decorations, transaction) =>
    transaction.docChanged ||
    transaction.selection !== undefined ||
    transaction.effects.some((effect) => effect.is(setSearchQuery))
      ? getSearchDecorations(transaction.state)
      : decorations,
  provide: (field) => EditorView.decorations.from(field),
});

const getSearchDecorations = (state: EditorState) => {
  const query = getSearchQuery(state);
  if (!query.valid) {
    return Decoration.none;
  }
  const { from, to } = state.selection.main;
  const matches = [];
  const cursor = query.getCursor(state);
  for (let match = cursor.next(); !match.done; match = cursor.next()) {
    matches.push(
      Decoration.mark({
        class:
          match.value.from === from && match.value.to === to
            ? "cm-style-searchMatch cm-style-searchMatch-selected"
            : "cm-style-searchMatch",
      }).range(match.value.from, match.value.to)
    );
  }
  return Decoration.set(matches, true);
};
const blockedEditTooltip = StateField.define<CodeMirrorTooltip | null>({
  create: () => null,
  update: (tooltip, transaction) => {
    const blocked = transaction.effects.find((effect) =>
      effect.is(blockedEdit)
    );
    if (blocked) {
      return {
        pos: blocked.value.pos,
        above: true,
        create: () =>
          renderTooltip(
            "cm-style-block-blocked-tooltip",
            <Box
              className={tooltipContentCss({ variant: "wrapped" }).className}
            >
              <Text>{blocked.value.message}</Text>
            </Box>
          ),
      };
    }
    return transaction.docChanged || transaction.selection ? null : tooltip;
  },
  provide: (field) => showTooltip.from(field),
});

const protectedEditFilter = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.docChanged || transaction.annotation(ExternalChange)) {
    return transaction;
  }
  const currentGroups = getStyleSourceGroups(
    transaction.startState.doc.toString()
  );
  const nextGroups = getStyleSourceGroups(transaction.newDoc.toString());
  const changedGroups =
    currentGroups.length !== nextGroups.length ||
    nextGroups[0]?.from !== 0 ||
    currentGroups.some(
      (group, index) => group.source !== nextGroups[index]?.source
    );
  const protectedRanges = getProtectedStyleSourceRanges(currentGroups);
  let blocked = changedGroups;
  let blockedHeading = changedGroups;
  let blockedPos = transaction.startState.selection.main.head;
  transaction.changes.iterChangedRanges((from, to) => {
    if (
      protectedRanges.some(
        (range) =>
          (from === to &&
            (range.inclusive
              ? from >= range.from && from <= range.to
              : from > range.from && from < range.to)) ||
          (from < to && from < range.to && to > range.from)
      )
    ) {
      blocked = true;
      blockedPos = from;
      blockedHeading ||= currentGroups.some(
        (group) =>
          (from === to && from >= group.from && from < group.contentFrom) ||
          (from < to && from < group.contentFrom && to > group.from)
      );
    }
  });
  const message = blockedHeading ? blockedHeadingMessage : blockedEditMessage;
  return blocked
    ? {
        effects: [
          blockedEdit.of({ pos: blockedPos, message }),
          EditorView.announce.of(message),
        ],
      }
    : transaction;
});

type Declaration = { property: CssProperty; value: StyleValue };
type Props = {
  declarations: Declaration[];
  sourceDeclarations: ComputedStyleDecl[];
  readonly: boolean;
  onApply: (changes: ApplyChanges) => CssStyleMap | void;
  onPreview?: (styles?: CssStyleMap) => void;
} & (
  | {
      inline: true;
      searchStickyTop?: string;
      onMaximize?: () => void;
      open?: never;
      onOpenChange?: never;
    }
  | {
      inline?: false;
      open: boolean;
      onOpenChange: (open: boolean) => void;
      searchStickyTop?: never;
      onMaximize?: never;
    }
);

const sourceColorTheme = EditorView.theme({
  ".cm-style-block-local, .cm-style-block-local *": {
    color: `${styleSourceColor.local.foreground} !important`,
  },
  ".cm-style-block-overwritten, .cm-style-block-overwritten *": {
    color: `${styleSourceColor.overwritten.foreground} !important`,
  },
  ".cm-style-block-remote, .cm-style-block-remote *": {
    color: `${styleSourceColor.remote.foreground} !important`,
  },
  ".cm-style-block-preset, .cm-style-block-preset *": {
    color: `${cssVar("--foreground-secondary")} !important`,
  },
  ".cm-style-block-readonly-divider": {
    paddingBlock: rawTheme.spacing[5],
    "&::before": {
      content: '""',
      display: "block",
      borderTop: `1px solid ${cssVar("--border-default")}`,
    },
  },
  ".cm-tooltip-hover:has(> .cm-style-block-property-tooltip), .cm-tooltip.cm-style-block-blocked-tooltip":
    {
      border: 0,
      background: "transparent",
      boxShadow: "none",
      padding: 0,
      pointerEvents: "auto",
    },
  ".cm-overridden-declaration": { textDecoration: "line-through" },
  ".cm-style-searchMatch": {
    backgroundColor: cssVar("--background-warning-subtle"),
  },
  ".cm-style-searchMatch-selected": {
    backgroundColor: cssVar("--background-text-selection"),
  },
  ".cm-style-searchMatch-selected, .cm-style-searchMatch-selected *": {
    color: `${cssVar("--foreground-on-text-selection")} !important`,
  },
});

const getLocalStyles = (declarations: Declaration[]): CssStyleMap =>
  new Map(
    declarations.map(({ property, value }) => [
      hyphenateProperty(property),
      value,
    ])
  );

const styleBlockCompletionSource: CompletionSource = (context) => {
  const end = context.state.doc.length;
  const group = getStyleSourceGroups(context.state.doc.toString()).find(
    ({ contentFrom, to }) =>
      context.pos >= contentFrom &&
      (context.pos < to || (to === end && context.pos === end))
  );
  return group?.source === "local"
    ? blockCompletionSource(
        $availableVariables.get(),
        $cssVarsMap.get(),
        $availableKeyframeNames.get()
      )(context)
    : null;
};

type SearchNavigation = { hasPrevious: boolean; hasNext: boolean };

const useStyleBlockExtensions = ({
  inline,
  readonly,
  colorSwatches,
  sourceDeclarationsRef,
  editorViewRef,
  applyChangesRef,
  setSearchNavigation,
}: {
  inline: boolean;
  readonly: boolean;
  colorSwatches: Extension;
  sourceDeclarationsRef: MutableRefObject<ComputedStyleDecl[]>;
  editorViewRef: MutableRefObject<EditorView | undefined>;
  applyChangesRef: MutableRefObject<() => void>;
  setSearchNavigation: Dispatch<SetStateAction<SearchNavigation>>;
}) => {
  return useMemo(() => {
    const notifySearchUpdate = (view: EditorView) => {
      const query = getSearchQuery(view.state);
      const { from, to } = view.state.selection.main;
      let hasPrevious = false;
      let hasNext = false;
      if (query.valid) {
        const cursor = query.getCursor(view.state);
        for (let match = cursor.next(); !match.done; match = cursor.next()) {
          hasPrevious ||= match.value.to <= from;
          hasNext ||= match.value.from >= to;
          if (hasPrevious && hasNext) {
            break;
          }
        }
      }
      setSearchNavigation((previous) =>
        previous.hasPrevious === hasPrevious && previous.hasNext === hasNext
          ? previous
          : { hasPrevious, hasNext }
      );
    };
    const decorate = (value: string) =>
      Decoration.set(
        [
          ...getStyleSourceGroups(value)
            .slice(1, 2)
            .map(({ from }) =>
              Decoration.widget({
                widget: readonlyDivider,
                block: true,
                side: -1,
              }).range(from)
            ),
          ...getStyleSourcePropertyRanges(value).map((range) => {
            let source = range.source === "preset" ? "preset" : "remote";
            if (range.source === "local") {
              const parsed = parseBlock(
                value.slice(range.declarationFrom, range.declarationTo),
                $cssVarsMap.get()
              ).styleMap;
              const properties = new Set(
                parsed.size > 0 ? parsed.keys() : [range.property]
              );
              source = sourceDeclarationsRef.current.some(
                (declaration) =>
                  properties.has(declaration.property) &&
                  declaration.source.name === "overwritten"
              )
                ? "overwritten"
                : "local";
            }
            return Decoration.mark({ class: `cm-style-block-${source}` }).range(
              range.from,
              range.to
            );
          }),
          ...parseLocalStyleGroup(
            value,
            $cssVarsMap.get()
          ).overriddenRanges.map(({ from, to }) =>
            Decoration.mark({ class: "cm-overridden-declaration" }).range(
              from,
              to
            )
          ),
        ],
        true
      );
    const propertyField = StateField.define<ReturnType<typeof Decoration.set>>({
      create: (state) => decorate(state.doc.toString()),
      update: (decorations, transaction) =>
        transaction.docChanged ||
        transaction.effects.some((effect) =>
          effect.is(sourceDeclarationsChanged)
        )
          ? decorate(transaction.state.doc.toString())
          : decorations,
      provide: (field) => EditorView.decorations.from(field),
    });
    return [
      colorSwatches,
      propertyField,
      search(),
      searchMatches,
      ViewPlugin.fromClass(
        class {
          constructor(view: EditorView) {
            editorViewRef.current = view;
            notifySearchUpdate(view);
          }
          update(update: ViewUpdate) {
            if (
              update.docChanged ||
              update.selectionSet ||
              update.transactions.some((transaction) =>
                transaction.effects.some((effect) => effect.is(setSearchQuery))
              )
            ) {
              notifySearchUpdate(update.view);
            }
          }
          destroy() {
            editorViewRef.current = undefined;
          }
        }
      ),
      sourceColorTheme,
      blockedEditTooltip,
      protectedEditFilter,
      hoverTooltip((view, position) => {
        const range = getStyleSourcePropertyRanges(
          view.state.doc.toString()
        ).find(({ from, to }) => position >= from && position <= to);
        if (range === undefined) {
          return null;
        }
        const line = view.state.doc.sliceString(
          range.declarationFrom,
          range.declarationTo
        );
        const parsed = parseBlock(line, $cssVarsMap.get()).styleMap;
        const source = sourceDeclarationsRef.current.find(
          (declaration) => declaration.property === range.property
        );
        const value = parsed.values().next().value ?? source?.cascadedValue;
        const styleDecl: ComputedStyleDecl | undefined =
          value === undefined
            ? undefined
            : {
                property: range.property,
                source: {
                  ...(source?.source ?? {}),
                  name:
                    range.source === "local"
                      ? source?.source.name === "overwritten"
                        ? "overwritten"
                        : "local"
                      : (source?.source.name ?? "remote"),
                },
                cascadedValue: value,
                computedValue: source?.computedValue ?? value,
                usedValue: source?.usedValue ?? value,
              };
        if (styleDecl === undefined) {
          return null;
        }
        return {
          pos: range.from,
          end: range.to,
          create: () => {
            const isLocal = range.source === "local";
            return renderTooltip(
              "cm-style-block-property-tooltip",
              <ReadonlyProvider value={readonly}>
                <MenuList
                  onPointerDown={(event) => event.preventDefault()}
                  css={{
                    maxWidth: theme.spacing[29],
                    padding: theme.spacing[4],
                  }}
                >
                  <PropertyInfo
                    title={range.property}
                    code={line}
                    property={range.property}
                    description={
                      <>
                        {
                          propertyDescriptions[
                            camelCaseProperty(range.property)
                          ]
                        }
                        {!isLocal && <p>{blockedEditMessage}</p>}
                      </>
                    }
                    styles={[styleDecl]}
                    onReset={
                      isLocal
                        ? () => {
                            const doc = view.state.doc;
                            let from = range.declarationFrom;
                            let to = range.declarationTo;
                            if (doc.sliceString(to, to + 1) === ";") {
                              to += 1;
                            }
                            const firstLine = doc.lineAt(from);
                            const lastLine = doc.lineAt(Math.max(from, to - 1));
                            if (
                              doc.sliceString(firstLine.from, from).trim() ===
                                "" &&
                              doc.sliceString(to, lastLine.to).trim() === ""
                            ) {
                              from = firstLine.from;
                              const local = getStyleSourceGroups(
                                doc.toString()
                              ).find((group) => group.source === "local");
                              const isLastLocalDeclaration =
                                firstLine.from === local?.contentFrom &&
                                lastLine.to + 1 === local.to;
                              to = Math.min(
                                lastLine.to + (isLastLocalDeclaration ? 0 : 1),
                                doc.length
                              );
                            }
                            view.dispatch({
                              changes: { from, to },
                            });
                            applyChangesRef.current();
                          }
                        : undefined
                    }
                  />
                </MenuList>
              </ReadonlyProvider>
            );
          },
        };
      }),
      linter(
        (view) =>
          parseLocalStyleGroup(view.state.doc.toString(), $cssVarsMap.get())
            .diagnostics
      ),
      linterTooltipTheme,
      declarationLineBreak,
      ...(inline ? [placeholder("Add local styles")] : []),
    ];
  }, [
    colorSwatches,
    inline,
    readonly,
    sourceDeclarationsRef,
    editorViewRef,
    applyChangesRef,
    setSearchNavigation,
  ]);
};

export const StyleBlockEditor = ({
  declarations,
  sourceDeclarations,
  readonly,
  onApply,
  onPreview,
  open,
  onOpenChange,
  inline = false,
  searchStickyTop,
  onMaximize,
}: Props) => {
  const editorOpen = inline || open === true;
  const [code, setCode] = useState("");
  const [searchTerm, setSearchTerm] = useState<string>();
  const [searchPopoverOpen, setSearchPopoverOpen] = useState(false);
  const [searchNavigation, setSearchNavigation] = useState({
    hasPrevious: false,
    hasNext: false,
  });
  const codeRef = useRef("");
  const lastValidCodeRef = useRef("");
  const appliedCodeRef = useRef("");
  const oldStylesRef = useRef<CssStyleMap>(new Map());
  const initialParsedRef = useRef<CssStyleMap>(new Map());
  const sourceDeclarationsRef = useRef(sourceDeclarations);
  const editorViewRef = useRef<EditorView>();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const applyChangesRef = useRef<() => void>(() => {});
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;

  useEffect(() => () => onPreviewRef.current?.(undefined), []);

  useEffect(() => {
    if (!inline && !editorOpen) {
      setSearchTerm(undefined);
      setSearchPopoverOpen(false);
    }
  }, [inline, editorOpen]);

  useEffect(() => {
    if (!editorOpen) {
      return;
    }
    const handleSearchShortcut = (event: KeyboardEvent) => {
      const editor = editorViewRef.current?.dom;
      const scope = inline ? editor : editor?.closest("[data-floating-panel]");
      if (
        event.key.toLowerCase() !== "f" ||
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Node) ||
        !scope?.contains(event.target)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (inline) {
        searchInputRef.current?.focus();
      } else {
        setSearchPopoverOpen(true);
      }
    };
    document.addEventListener("keydown", handleSearchShortcut, true);
    return () =>
      document.removeEventListener("keydown", handleSearchShortcut, true);
  }, [editorOpen, inline]);

  const moveSearch = (direction: "previous" | "next") => {
    const view = editorViewRef.current;
    if (
      view === undefined ||
      (direction === "previous"
        ? !searchNavigation.hasPrevious
        : !searchNavigation.hasNext)
    ) {
      return;
    }
    (direction === "previous" ? findPrevious : findNext)(view);
  };

  useEffect(() => {
    const view = editorViewRef.current;
    if (view === undefined) {
      return;
    }
    const query = new SearchQuery({ search: searchTerm ?? "", literal: true });
    view.dispatch({ effects: setSearchQuery.of(query) });
    if (query.valid) {
      const first = query.getCursor(view.state).next();
      if (!first.done) {
        view.dispatch({
          selection: { anchor: first.value.from, head: first.value.to },
          effects: EditorView.scrollIntoView(first.value.from),
        });
      }
    }
  }, [searchTerm]);

  const syncFromDeclarations = useCallback(
    (localStyles: CssStyleMap, nextCode: string) => {
      oldStylesRef.current = localStyles;
      sourceDeclarationsRef.current = sourceDeclarations;
      initialParsedRef.current = parseBlock(
        formatStyleBlock(localStyles, $cssVarsMap.get()),
        $cssVarsMap.get()
      ).styleMap;
      codeRef.current = nextCode;
      lastValidCodeRef.current = nextCode;
      appliedCodeRef.current = nextCode;
      setCode(nextCode);
    },
    [sourceDeclarations]
  );

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = editorOpen;
    if (
      !editorOpen ||
      (wasOpen && (!inline || codeRef.current !== lastValidCodeRef.current))
    ) {
      return;
    }
    const localStyles = getLocalStyles(declarations);
    const nextCode = formatStyleSources(
      localStyles,
      sourceDeclarations,
      $cssVarsMap.get()
    );
    if (!wasOpen || nextCode !== lastValidCodeRef.current) {
      syncFromDeclarations(localStyles, nextCode);
    } else {
      oldStylesRef.current = localStyles;
      sourceDeclarationsRef.current = sourceDeclarations;
      editorViewRef.current?.dispatch({
        effects: sourceDeclarationsChanged.of(),
      });
    }
  }, [
    editorOpen,
    inline,
    declarations,
    sourceDeclarations,
    syncFromDeclarations,
  ]);

  const applyChanges = () => {
    if (codeRef.current === appliedCodeRef.current) {
      onPreview?.(undefined);
      return;
    }
    const parsed = parseLocalStyleGroup(codeRef.current, $cssVarsMap.get());
    const appliedStyles = onApply({
      oldStyles: oldStylesRef.current,
      initialParsedStyles: initialParsedRef.current,
      newStyles: preserveAssetLayers(
        oldStylesRef.current,
        initialParsedRef.current,
        parsed.styleMap
      ),
      mentionedProperties: parsed.mentionedProperties,
      canDelete: parsed.canDelete,
    });
    if (appliedStyles !== undefined) {
      oldStylesRef.current = appliedStyles;
      initialParsedRef.current = parsed.styleMap;
      appliedCodeRef.current = codeRef.current;
      if (parsed.canDelete && parsed.diagnostics.length === 0) {
        lastValidCodeRef.current = codeRef.current;
      }
    }
    onPreview?.(undefined);
  };
  applyChangesRef.current = inline ? applyChanges : () => {};

  const colorSwatches = useMemo(
    () =>
      createColorSwatches(() => applyChangesRef.current(), {
        getVariables: () => $cssVarsMap.get(),
        subscribeVariables: (callback) => $cssVarsMap.listen(callback),
        getEditableRange: (source) => {
          const local = getStyleSourceGroups(source).find(
            ({ source }) => source === "local"
          );
          return local && { from: local.contentFrom, to: local.to };
        },
      }),
    []
  );

  const extensions = useStyleBlockExtensions({
    inline,
    readonly,
    colorSwatches,
    sourceDeclarationsRef,
    editorViewRef,
    applyChangesRef,
    setSearchNavigation,
  });

  const searchControl = (
    <SearchField
      inputRef={searchInputRef}
      value={searchTerm ?? ""}
      suffix={
        searchTerm ? (
          <>
            <SmallIconButton
              aria-label="Previous match"
              icon={<ChevronUpIcon />}
              bleed={false}
              disabled={!searchNavigation.hasPrevious}
              onClick={() => moveSearch("previous")}
            />
            <SmallIconButton
              aria-label="Next match"
              icon={<ChevronDownIcon />}
              bleed={false}
              disabled={!searchNavigation.hasNext}
              onClick={() => moveSearch("next")}
            />
          </>
        ) : undefined
      }
      onChange={(event) => setSearchTerm(event.target.value || undefined)}
      onAbort={() => setSearchTerm(undefined)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          moveSearch(event.shiftKey ? "previous" : "next");
        }
      }}
    />
  );

  const content = (
    <Box
      css={
        inline
          ? {
              paddingInline: `calc(${theme.panel.paddingInline} + ${theme.spacing[2]} + 1px)`,
              paddingBlock: theme.spacing[2],
              "& > div": {
                background: "transparent",
                borderWidth: 0,
                padding: 0,
              },
            }
          : {
              height: "100%",
              "& > div, & .cm-editor, & .cm-scroller": { height: "100%" },
            }
      }
    >
      <CssFragmentEditorContent
        ariaLabel="Styles"
        language={cssBlockLanguage}
        completionSource={styleBlockCompletionSource}
        autoFocus={!inline}
        initialSelection={getStyleSourceGroups(code)[0]?.contentFrom ?? 0}
        chromeless={inline}
        resetHistoryOnExternalChange
        showLineNumbers={!inline}
        readOnly={readonly}
        extensions={extensions}
        value={code}
        onChange={(value) => {
          codeRef.current = value;
          setCode(value);
          onPreview?.(
            preserveAssetLayers(
              oldStylesRef.current,
              initialParsedRef.current,
              parseLocalStyleGroup(value, $cssVarsMap.get()).styleMap
            )
          );
        }}
        onChangeComplete={(_value, event) => {
          if (inline) {
            applyChanges();
          } else if (event === undefined) {
            applyChanges();
            onOpenChange?.(false);
          }
        }}
      />
    </Box>
  );

  if (inline) {
    return (
      <>
        <PanelContent
          css={{
            position: searchStickyTop === undefined ? undefined : "sticky",
            top: searchStickyTop,
            zIndex: 1,
            background: cssVar("--background-primary"),
          }}
        >
          {searchControl}
        </PanelContent>
        <EditorDialogControl>
          {content}
          {onMaximize && (
            <Tooltip
              content={
                <Flex align="center" gap="1">
                  <Text>Edit local styles</Text>
                  <Kbd value={["alt", "shift", "x"]} color="moreSubtle" />
                </Flex>
              }
            >
              <EditorDialogButton
                aria-label="Edit local styles"
                disabled={readonly}
                onClick={onMaximize}
              />
            </Tooltip>
          )}
        </EditorDialogControl>
      </>
    );
  }
  return (
    <EditorDialog
      title="Styles"
      titleSuffix={
        <Popover
          open={searchPopoverOpen}
          onOpenChange={(nextOpen) => {
            setSearchPopoverOpen(nextOpen);
            if (!nextOpen) {
              setSearchTerm(undefined);
            }
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              color="ghost"
              prefix={<SearchIcon />}
              aria-label="Search styles"
            />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            side="bottom"
            css={{ width: theme.sizes.sidebarWidth, maxWidth: "none" }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              searchInputRef.current?.focus();
            }}
          >
            <PanelContent>{searchControl}</PanelContent>
          </PopoverContent>
        </Popover>
      }
      modal
      open={editorOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          applyChanges();
        }
        onOpenChange?.(nextOpen);
      }}
      content={content}
    />
  );
};
