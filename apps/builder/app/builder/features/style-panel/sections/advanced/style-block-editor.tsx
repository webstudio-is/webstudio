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
  formatKeyframeOffset,
  resolveKeyframeStops,
  hyphenateProperty,
  isKeyframesProperty,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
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
import { preserveLayerMetadata } from "~/builder/shared/css-editor/preserve-layer-metadata";
import {
  blockCompletionSource,
  cssBlockLanguage,
  parseBlock,
  type ApplyChanges,
} from "~/builder/shared/css-editor/style-block-parse";
import {
  formatStyleSources,
  getGlobalKeyframeRanges,
  getStyleSourceGroups,
  getStyleSourcePropertyRanges,
  getProtectedStyleSourceRanges,
  isEditableStyleSource,
  parseKeyframesStyleGroup,
  parseLocalStyleGroup,
  type StyleSourceGroup,
} from "./style-block-sources";
import {
  parseKeyframesBlock,
  type ApplyKeyframesChanges,
} from "./keyframes-css";

const blockedEditMessage =
  "This declaration comes from another source. Add a local declaration to override it.";
const blockedGlobalKeyframesMessage =
  "Global @keyframes are read-only here. Edit them on Global Root.";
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
  const currentDoc = transaction.startState.doc.toString();
  const nextDoc = transaction.newDoc.toString();
  const currentGroups = getStyleSourceGroups(currentDoc);
  const nextGroups = getStyleSourceGroups(nextDoc);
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
  let blockedMessage: string | undefined;
  transaction.changes.iterChangedRanges((from, to) => {
    for (let index = 0; index < protectedRanges.length; index += 1) {
      const range = protectedRanges[index];
      const group = currentGroups[index];
      const protectedFrom =
        range.protectLeadingNewline && currentDoc[range.from - 1] === "\n"
          ? range.from - 1
          : range.from;
      const hitsRange =
        (from === to &&
          (range.inclusive
            ? from >= range.from && from <= range.to
            : from > range.from && from < range.to)) ||
        (from < to && from < range.to && to > protectedFrom);
      if (!hitsRange) {
        continue;
      }
      blocked = true;
      blockedPos = from;
      const hitsHeading =
        (from === to && from >= group.from && from < group.contentFrom) ||
        (from < to && from < group.contentFrom && to > protectedFrom);
      blockedHeading ||= hitsHeading;
      if (group.source === "globalKeyframes" && !hitsHeading) {
        blockedMessage = blockedGlobalKeyframesMessage;
      }
    }
  });
  const message =
    blockedMessage ??
    (blockedHeading ? blockedHeadingMessage : blockedEditMessage);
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
type KeyframesDeclaration = {
  property: KeyframesProperty;
  value: KeyframesValue;
};
type GlobalKeyframesDeclaration = KeyframesDeclaration & {
  declaration?: ComputedStyleDecl;
};
type Props = {
  declarations: Declaration[];
  keyframes?: KeyframesDeclaration[];
  globalKeyframes?: GlobalKeyframesDeclaration[];
  keyframeSourceDeclarations?: ComputedStyleDecl[];
  allowGlobalKeyframes?: boolean;
  sourceDeclarations: ComputedStyleDecl[];
  readonly: boolean;
  onApplyDocument: (changes: {
    styles: ApplyChanges;
    keyframes?: ApplyKeyframesChanges;
  }) => {
    appliedStyles?: CssStyleMap;
    appliedKeyframes?: Map<KeyframesProperty, KeyframesValue>;
  } | void;
  onPreviewDocument?: (preview?: {
    styles?: CssStyleMap;
    keyframes?: Map<KeyframesProperty, KeyframesValue>;
  }) => void;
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

const getLocalStyles = (declarations: Declaration[]): CssStyleMap => {
  const localStyles: CssStyleMap = new Map();
  for (const { property, value } of declarations) {
    if (isKeyframesProperty(property) || value.type === "keyframes") {
      continue;
    }
    localStyles.set(hyphenateProperty(property), value);
  }
  return localStyles;
};

const getLocalKeyframes = (
  keyframes: KeyframesDeclaration[] | undefined
): Map<KeyframesProperty, KeyframesValue> =>
  new Map((keyframes ?? []).map(({ property, value }) => [property, value]));

// The CSS editor formats uploaded assets as none. Match stops by the
// displayed offset because parsing sorts stops and combines repeated offsets.
const keyframeStylesByOffset = (value: KeyframesValue) => {
  const stops = new Map<string, Map<string, StyleValue>>();
  for (const { offsetLabel, declarations } of resolveKeyframeStops(
    value.value
  )) {
    const styles = stops.get(offsetLabel) ?? new Map<string, StyleValue>();
    for (const [property, declaration] of declarations) {
      styles.set(property, declaration);
    }
    stops.set(offsetLabel, styles);
  }
  return stops;
};

const extendCssVars = (
  baseVars: ReadonlyMap<string, string>,
  styleMap: CssStyleMap
) => {
  const vars = new Map(baseVars);
  for (const [property, value] of styleMap) {
    if (property.startsWith("--")) {
      vars.set(property, toValue(value));
    }
  }
  return vars;
};

type ParsedStyleBlockDocument = {
  groups: StyleSourceGroup[];
  cssVars: Map<string, string>;
  local: ReturnType<typeof parseLocalStyleGroup>;
  keyframes: ReturnType<typeof parseKeyframesStyleGroup>;
};

type ParseStyleBlockDocument = (
  code: string,
  allowGlobalNames: boolean,
  baseCssVars?: Map<string, string>
) => ParsedStyleBlockDocument;

const createStyleBlockDocumentParser = (): ParseStyleBlockDocument => {
  let cached:
    | {
        code: string;
        allowGlobalNames: boolean;
        baseCssVars: Map<string, string>;
        result: ParsedStyleBlockDocument;
      }
    | undefined;

  return (code, allowGlobalNames, baseCssVars = $cssVarsMap.get()) => {
    if (
      cached !== undefined &&
      cached.code === code &&
      cached.allowGlobalNames === allowGlobalNames &&
      cached.baseCssVars === baseCssVars
    ) {
      return cached.result;
    }
    const groups = getStyleSourceGroups(code);
    const local = parseLocalStyleGroup(code, baseCssVars, groups);
    const cssVars = extendCssVars(baseCssVars, local.styleMap);
    const keyframes = parseKeyframesStyleGroup(code, {
      cssVars,
      allowGlobalNames,
      groups,
    });
    const result = { groups, cssVars, local, keyframes };
    cached = { code, allowGlobalNames, baseCssVars, result };
    return result;
  };
};

const isInsideKeyframeStopBlock = (textBeforePos: string) => {
  let depth = 0;
  for (const char of textBeforePos) {
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth = Math.max(0, depth - 1);
    }
  }
  return depth >= 2;
};

const styleBlockCompletionSource: CompletionSource = (context) => {
  const doc = context.state.doc.toString();
  const end = context.state.doc.length;
  const group = getStyleSourceGroups(doc).find(
    ({ contentFrom, to }) =>
      context.pos >= contentFrom &&
      (context.pos < to || (to === end && context.pos === end))
  );
  if (
    group?.source === "local" ||
    (group?.source === "keyframes" &&
      isInsideKeyframeStopBlock(doc.slice(group.contentFrom, context.pos)))
  ) {
    return blockCompletionSource(
      $availableVariables.get(),
      $cssVarsMap.get(),
      $availableKeyframeNames.get()
    )(context);
  }
  return null;
};

const createPropertyInfoTooltip = ({
  pos,
  end,
  property,
  title,
  code,
  value,
  source,
  isEditable,
  readonly,
  description,
  onReset,
}: {
  pos: number;
  end: number;
  property: CssProperty;
  title?: string;
  code: string;
  value: StyleValue | undefined;
  source: ComputedStyleDecl | undefined;
  isEditable: boolean;
  readonly: boolean;
  description: ReactNode;
  onReset?: () => void;
}) => {
  if (value === undefined) {
    return null;
  }
  const styleDecl: ComputedStyleDecl = {
    property,
    source: {
      ...(source?.source ?? {}),
      name: isEditable
        ? source?.source.name === "overwritten"
          ? "overwritten"
          : "local"
        : (source?.source.name ?? "remote"),
    },
    cascadedValue: value,
    computedValue: source?.computedValue ?? value,
    usedValue: source?.usedValue ?? value,
  };
  return {
    pos,
    end,
    create: () =>
      renderTooltip(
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
              title={title ?? property}
              code={code}
              property={property}
              description={description}
              styles={[styleDecl]}
              onReset={onReset}
            />
          </MenuList>
        </ReadonlyProvider>
      ),
  };
};

type SearchNavigation = { hasPrevious: boolean; hasNext: boolean };

const useStyleBlockExtensions = ({
  inline,
  readonly,
  allowGlobalKeyframesRef,
  parseDocument,
  colorSwatches,
  sourceDeclarationsRef,
  globalKeyframesRef,
  keyframeSourceDeclarationsRef,
  editorViewRef,
  applyChangesRef,
  setSearchNavigation,
}: {
  inline: boolean;
  readonly: boolean;
  allowGlobalKeyframesRef: MutableRefObject<boolean>;
  parseDocument: ParseStyleBlockDocument;
  colorSwatches: Extension;
  sourceDeclarationsRef: MutableRefObject<ComputedStyleDecl[]>;
  globalKeyframesRef: MutableRefObject<
    GlobalKeyframesDeclaration[] | undefined
  >;
  keyframeSourceDeclarationsRef: MutableRefObject<
    ComputedStyleDecl[] | undefined
  >;
  editorViewRef: MutableRefObject<EditorView | undefined>;
  applyChangesRef: MutableRefObject<() => void>;
  setSearchNavigation: Dispatch<SetStateAction<SearchNavigation>>;
}) => {
  return useMemo(() => {
    const findEditableKeyframeDeclaration = (property: KeyframesProperty) => {
      if (keyframeSourceDeclarationsRef.current !== undefined) {
        return keyframeSourceDeclarationsRef.current.find(
          (declaration) => declaration.property === property
        );
      }
      if (globalKeyframesRef.current !== undefined) {
        return globalKeyframesRef.current.find(
          (item) => item.property === property
        )?.declaration;
      }
      return sourceDeclarationsRef.current.find(
        (declaration) => declaration.property === property
      );
    };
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
    const decorate = (value: string) => {
      const baseCssVars = $cssVarsMap.get();
      const {
        groups,
        local: localParsed,
        keyframes: parsedKeyframes,
      } = parseDocument(value, allowGlobalKeyframesRef.current, baseCssVars);
      const firstReadOnlyGroup = groups.find(
        (group) => !isEditableStyleSource(group.source)
      );
      return Decoration.set(
        [
          ...(firstReadOnlyGroup !== undefined
            ? [
                Decoration.widget({
                  widget: readonlyDivider,
                  block: true,
                  side: -1,
                }).range(firstReadOnlyGroup.from),
              ]
            : []),
          ...getStyleSourcePropertyRanges(value, groups).map((range) => {
            let source = range.source === "preset" ? "preset" : "remote";
            if (range.source === "local") {
              const parsed = parseBlock(
                value.slice(range.declarationFrom, range.declarationTo),
                baseCssVars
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
          ...parsedKeyframes.ruleRanges.map((range) => {
            const keyframeDeclaration = findEditableKeyframeDeclaration(
              range.property
            );
            const source =
              keyframeDeclaration?.source.name === "overwritten"
                ? "overwritten"
                : "local";
            return Decoration.mark({ class: `cm-style-block-${source}` }).range(
              range.headerFrom,
              range.headerTo
            );
          }),
          ...getGlobalKeyframeRanges(value, groups).map((range) =>
            Decoration.mark({ class: "cm-style-block-remote" }).range(
              range.headerFrom,
              range.headerTo
            )
          ),
          ...localParsed.overriddenRanges.map(({ from, to }) =>
            Decoration.mark({ class: "cm-overridden-declaration" }).range(
              from,
              to
            )
          ),
          ...parsedKeyframes.overriddenRanges.map(({ from, to }) =>
            Decoration.mark({ class: "cm-overridden-declaration" }).range(
              from,
              to
            )
          ),
        ],
        true
      );
    };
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
        const docText = view.state.doc.toString();
        const parsedDoc = parseDocument(
          docText,
          allowGlobalKeyframesRef.current
        );
        const range = getStyleSourcePropertyRanges(
          docText,
          parsedDoc.groups
        ).find(({ from, to }) => position >= from && position <= to);
        if (range !== undefined) {
          const line = view.state.doc.sliceString(
            range.declarationFrom,
            range.declarationTo
          );
          const parsed = parseBlock(line, $cssVarsMap.get()).styleMap;
          const source = sourceDeclarationsRef.current.find(
            (declaration) => declaration.property === range.property
          );
          const isLocal = range.source === "local";
          return createPropertyInfoTooltip({
            pos: range.from,
            end: range.to,
            property: range.property,
            code: line,
            value: parsed.values().next().value ?? source?.cascadedValue,
            source,
            isEditable: isLocal,
            readonly,
            description: (
              <>
                {propertyDescriptions[camelCaseProperty(range.property)]}
                {!isLocal && <p>{blockedEditMessage}</p>}
              </>
            ),
            onReset: isLocal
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
                    doc.sliceString(firstLine.from, from).trim() === "" &&
                    doc.sliceString(to, lastLine.to).trim() === ""
                  ) {
                    from = firstLine.from;
                    const local = getStyleSourceGroups(doc.toString()).find(
                      (group) => group.source === "local"
                    );
                    const hitsNextGroupLeadingNewline =
                      local !== undefined &&
                      local.to < doc.length &&
                      lastLine.to + 1 === local.to;
                    if (hitsNextGroupLeadingNewline) {
                      to = lastLine.to;
                      if (firstLine.from > local.contentFrom) {
                        from = firstLine.from - 1;
                      }
                    } else {
                      to = Math.min(lastLine.to + 1, doc.length);
                    }
                  }
                  view.dispatch({
                    changes: { from, to },
                  });
                  applyChangesRef.current();
                }
              : undefined,
          });
        }

        const editableKeyframeRange = parsedDoc.keyframes.ruleRanges.find(
          ({ headerFrom, headerTo }) =>
            position >= headerFrom && position <= headerTo
        );
        const keyframeRange =
          editableKeyframeRange ??
          getGlobalKeyframeRanges(docText, parsedDoc.groups).find(
            ({ headerFrom, headerTo }) =>
              position >= headerFrom && position <= headerTo
          );
        if (keyframeRange === undefined) {
          return null;
        }
        const isEditableKeyframe = editableKeyframeRange !== undefined;
        const ruleCode = view.state.doc.sliceString(
          keyframeRange.from,
          keyframeRange.to
        );
        const globalEntry = globalKeyframesRef.current?.find(
          (item) => item.property === keyframeRange.property
        );
        const resolvedValue = isEditableKeyframe
          ? parseKeyframesBlock(ruleCode, {
              cssVars: parsedDoc.cssVars,
              allowGlobalNames: allowGlobalKeyframesRef.current,
            }).keyframes.get(keyframeRange.property)
          : globalEntry?.value;
        const rawSource = isEditableKeyframe
          ? findEditableKeyframeDeclaration(keyframeRange.property)
          : globalEntry?.declaration;
        const source =
          isEditableKeyframe || rawSource === undefined
            ? rawSource
            : {
                ...rawSource,
                source: { ...rawSource.source, name: "remote" as const },
              };
        return createPropertyInfoTooltip({
          pos: keyframeRange.headerFrom,
          end: keyframeRange.headerTo,
          property: keyframeRange.property,
          title: toKeyframesProperty(keyframeRange.name),
          code: ruleCode,
          value: resolvedValue ?? source?.cascadedValue,
          source,
          isEditable: isEditableKeyframe,
          readonly,
          description: isEditableKeyframe ? undefined : (
            <p>{blockedGlobalKeyframesMessage}</p>
          ),
          onReset: isEditableKeyframe
            ? () => {
                const doc = view.state.doc;
                const text = doc.toString();
                const group = getStyleSourceGroups(text).find(
                  (item) => item.source === "keyframes"
                );
                if (group === undefined) {
                  return;
                }
                const groupContentEnd =
                  group.to < doc.length ? group.to - 1 : group.to;
                let from = keyframeRange.from;
                let to = keyframeRange.to;
                while (
                  to < groupContentEnd &&
                  (text[to] === " " || text[to] === "\t" || text[to] === "\n")
                ) {
                  to += 1;
                }
                if (to === groupContentEnd) {
                  while (from > group.contentFrom && text[from - 1] === "\n") {
                    from -= 1;
                  }
                }
                view.dispatch({
                  changes: { from, to },
                });
                applyChangesRef.current();
              }
            : undefined,
        });
      }),
      linter((view) => {
        const { local, keyframes } = parseDocument(
          view.state.doc.toString(),
          allowGlobalKeyframesRef.current
        );
        return [...local.diagnostics, ...keyframes.diagnostics];
      }),
      linterTooltipTheme,
      declarationLineBreak,
      ...(inline ? [placeholder("Add local styles")] : []),
    ];
  }, [
    colorSwatches,
    inline,
    readonly,
    allowGlobalKeyframesRef,
    parseDocument,
    sourceDeclarationsRef,
    globalKeyframesRef,
    keyframeSourceDeclarationsRef,
    editorViewRef,
    applyChangesRef,
    setSearchNavigation,
  ]);
};

export const StyleBlockEditor = ({
  declarations,
  keyframes,
  globalKeyframes,
  keyframeSourceDeclarations,
  allowGlobalKeyframes = true,
  sourceDeclarations,
  readonly,
  onApplyDocument,
  onPreviewDocument,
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
  const oldKeyframesRef = useRef<Map<KeyframesProperty, KeyframesValue>>(
    new Map()
  );
  const initialParsedKeyframesRef = useRef<
    Map<KeyframesProperty, KeyframesValue>
  >(new Map());
  const allowGlobalKeyframesRef = useRef(allowGlobalKeyframes);
  allowGlobalKeyframesRef.current = allowGlobalKeyframes;
  const sourceDeclarationsRef = useRef(sourceDeclarations);
  const globalKeyframesRef = useRef(globalKeyframes);
  const keyframeSourceDeclarationsRef = useRef(keyframeSourceDeclarations);
  const editorViewRef = useRef<EditorView>();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const applyChangesRef = useRef<() => void>(() => {});
  const parseDocument = useMemo(createStyleBlockDocumentParser, []);
  const clearPreview = () => {
    onPreviewDocument?.(undefined);
  };
  const clearPreviewRef = useRef(clearPreview);
  clearPreviewRef.current = clearPreview;

  useEffect(() => () => clearPreviewRef.current(), []);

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

  const updateSyncedRefs = useCallback(
    (
      localStyles: CssStyleMap,
      localKeyframes: Map<KeyframesProperty, KeyframesValue>
    ) => {
      oldStylesRef.current = localStyles;
      oldKeyframesRef.current = localKeyframes;
      sourceDeclarationsRef.current = sourceDeclarations;
      globalKeyframesRef.current = globalKeyframes;
      keyframeSourceDeclarationsRef.current = keyframeSourceDeclarations;
    },
    [sourceDeclarations, globalKeyframes, keyframeSourceDeclarations]
  );

  const syncFromDeclarations = useCallback(
    (
      localStyles: CssStyleMap,
      localKeyframes: Map<KeyframesProperty, KeyframesValue>,
      nextCode: string
    ) => {
      updateSyncedRefs(localStyles, localKeyframes);
      const { local, keyframes: parsedKeyframes } = parseDocument(
        nextCode,
        allowGlobalKeyframesRef.current
      );
      initialParsedRef.current = local.styleMap;
      initialParsedKeyframesRef.current = parsedKeyframes.keyframes;
      codeRef.current = nextCode;
      lastValidCodeRef.current = nextCode;
      appliedCodeRef.current = nextCode;
      setCode(nextCode);
    },
    [updateSyncedRefs, parseDocument]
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
    const localKeyframes = getLocalKeyframes(keyframes);
    const nextGlobalKeyframes = getLocalKeyframes(globalKeyframes);
    const nextCode = formatStyleSources(
      localStyles,
      sourceDeclarations,
      $cssVarsMap.get(),
      { localKeyframes, globalKeyframes: nextGlobalKeyframes }
    );
    if (!wasOpen || nextCode !== lastValidCodeRef.current) {
      syncFromDeclarations(localStyles, localKeyframes, nextCode);
    } else {
      updateSyncedRefs(localStyles, localKeyframes);
      editorViewRef.current?.dispatch({
        effects: sourceDeclarationsChanged.of(),
      });
    }
  }, [
    editorOpen,
    inline,
    declarations,
    keyframes,
    globalKeyframes,
    keyframeSourceDeclarations,
    allowGlobalKeyframes,
    sourceDeclarations,
    syncFromDeclarations,
    updateSyncedRefs,
  ]);

  const preserveKeyframeLayers = (
    edited: Map<KeyframesProperty, KeyframesValue>
  ) => {
    const result = new Map(edited);
    for (const [property, value] of edited) {
      const stored = oldKeyframesRef.current.get(property);
      const initial = initialParsedKeyframesRef.current.get(property);
      if (!stored || !initial) {
        continue;
      }
      const originals = keyframeStylesByOffset(stored);
      const parsed = keyframeStylesByOffset(initial);
      result.set(property, {
        ...value,
        value: value.value.map((stop) => {
          if (stop.offset === undefined) {
            return stop;
          }
          const label = formatKeyframeOffset(stop.offset);
          const original = originals.get(label);
          const before = parsed.get(label);
          if (!original || !before) {
            return stop;
          }
          const styles = preserveLayerMetadata(
            original,
            before,
            new Map(Object.entries(stop.styles))
          );
          for (const [name, style] of styles) {
            const saved = original.get(name);
            if (
              saved?.type === "image" &&
              saved.value.type === "asset" &&
              toValue(style) === "none"
            ) {
              styles.set(name, saved);
            }
          }
          return { ...stop, styles: Object.fromEntries(styles) };
        }),
      });
    }
    return result;
  };

  const applyChanges = () => {
    if (codeRef.current === appliedCodeRef.current) {
      clearPreview();
      return;
    }
    const { local: parsed, keyframes: parsedKeyframes } = parseDocument(
      codeRef.current,
      allowGlobalKeyframesRef.current
    );
    const styleChanges: ApplyChanges = {
      oldStyles: oldStylesRef.current,
      initialParsedStyles: initialParsedRef.current,
      newStyles: preserveLayerMetadata(
        oldStylesRef.current,
        initialParsedRef.current,
        parsed.styleMap
      ),
      mentionedProperties: parsed.mentionedProperties,
      canDelete: parsed.canDelete,
    };
    const keyframesValid =
      parsedKeyframes.hasGroup === false ||
      (parsedKeyframes.canDelete && parsedKeyframes.diagnostics.length === 0);
    const keyframeChanges: ApplyKeyframesChanges | undefined =
      parsedKeyframes.hasGroup
        ? {
            oldKeyframes: oldKeyframesRef.current,
            initialParsedKeyframes: initialParsedKeyframesRef.current,
            newKeyframes: preserveKeyframeLayers(parsedKeyframes.keyframes),
            mentionedProperties: parsedKeyframes.mentionedProperties,
            canDelete: parsedKeyframes.canDelete,
          }
        : undefined;

    let appliedAny = false;
    const applied = onApplyDocument({
      styles: styleChanges,
      keyframes: keyframeChanges,
    });
    if (applied?.appliedStyles !== undefined) {
      oldStylesRef.current = applied.appliedStyles;
      initialParsedRef.current = parsed.canDelete
        ? parsed.styleMap
        : new Map([...initialParsedRef.current, ...parsed.styleMap]);
      appliedAny = true;
    }
    if (applied?.appliedKeyframes !== undefined) {
      oldKeyframesRef.current = applied.appliedKeyframes;
      initialParsedKeyframesRef.current = parsedKeyframes.canDelete
        ? parsedKeyframes.keyframes
        : new Map([
            ...initialParsedKeyframesRef.current,
            ...parsedKeyframes.keyframes,
          ]);
      appliedAny = true;
    }

    if (appliedAny) {
      appliedCodeRef.current = codeRef.current;
      if (
        parsed.canDelete &&
        parsed.diagnostics.length === 0 &&
        keyframesValid
      ) {
        lastValidCodeRef.current = codeRef.current;
      }
    }
    clearPreview();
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
    allowGlobalKeyframesRef,
    parseDocument,
    colorSwatches,
    sourceDeclarationsRef,
    globalKeyframesRef,
    keyframeSourceDeclarationsRef,
    editorViewRef,
    applyChangesRef,
    setSearchNavigation,
  });

  const initialSelection = useMemo(
    () => getStyleSourceGroups(code)[0]?.contentFrom ?? 0,
    [code]
  );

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
        initialSelection={initialSelection}
        chromeless={inline}
        resetHistoryOnExternalChange
        showLineNumbers={!inline}
        readOnly={readonly}
        extensions={extensions}
        value={code}
        onChange={(value) => {
          codeRef.current = value;
          setCode(value);
          const { local: localParsed, keyframes: parsedKeyframes } =
            parseDocument(value, allowGlobalKeyframesRef.current);
          const previewStyles = preserveLayerMetadata(
            oldStylesRef.current,
            initialParsedRef.current,
            localParsed.styleMap
          );
          let previewKeyframes;
          if (parsedKeyframes.hasGroup) {
            const edited = preserveKeyframeLayers(parsedKeyframes.keyframes);
            previewKeyframes = parsedKeyframes.canDelete
              ? edited
              : new Map([...oldKeyframesRef.current, ...edited]);
          }
          onPreviewDocument?.({
            styles: previewStyles,
            keyframes: previewKeyframes,
          });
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
