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
  isGlobalKeyframesValue,
  isLocalKeyframesValue,
  hyphenateProperty,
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
  getStyleSourceGroups,
  getStyleSourceKeyframeRanges,
  getStyleSourcePropertyRanges,
  getProtectedStyleSourceRanges,
  isEditableStyleSource,
  parseKeyframesStyleGroup,
  parseLocalStyleGroup,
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
const generatedKeyframesNameMessage =
  "This animation uses a unique generated name. Create reusable global keyframes on Global Root.";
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

const createProtectedEditFilter = (
  localKeyframePropertiesRef: MutableRefObject<ReadonlySet<KeyframesProperty>>
) =>
  EditorState.transactionFilter.of((transaction) => {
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
    const generatedKeyframeNameRanges = getStyleSourceKeyframeRanges(
      currentDoc,
      {
        allowGlobalNames: true,
        localKeyframeProperties: localKeyframePropertiesRef.current,
        sources: ["keyframes"],
      }
    ).filter(({ property }) =>
      localKeyframePropertiesRef.current.has(property)
    );
    let blocked = changedGroups;
    let blockedHeading = changedGroups;
    let blockedPos = transaction.startState.selection.main.head;
    let blockedMessage: string | undefined;
    transaction.changes.iterChangedRanges((from, to, newFrom, newTo) => {
      for (const range of generatedKeyframeNameRanges) {
        const hitsHeaderOrBrace =
          (from === to &&
            from >= range.headerFrom &&
            from <= range.blockFrom) ||
          (from < to && from < range.blockFrom + 1 && to > range.headerFrom);
        const deletesWholeRule =
          newFrom === newTo && from <= range.from && to >= range.to;
        const insertedText = nextDoc.slice(newFrom, newTo);
        const insertsBeforeRule =
          from === to && from === range.headerFrom && /\s$/.test(insertedText);
        const editsHeaderWhitespace =
          from >= range.headerTo &&
          to <= range.blockFrom &&
          /^\s*$/.test(insertedText);
        if (
          hitsHeaderOrBrace &&
          !deletesWholeRule &&
          !insertsBeforeRule &&
          !editsHeaderWhitespace
        ) {
          blocked = true;
          blockedPos = from;
          blockedMessage = generatedKeyframesNameMessage;
        }
      }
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
  localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
  globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
  globalIdNamespace?: string;
  globalKeyframes?: GlobalKeyframesDeclaration[];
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

const getLocalStyles = (declarations: Declaration[]): CssStyleMap =>
  new Map(
    declarations.map(({ property, value }) => [
      hyphenateProperty(property),
      value,
    ])
  );

const getLocalKeyframes = (
  keyframes: KeyframesDeclaration[] | undefined
): Map<KeyframesProperty, KeyframesValue> =>
  new Map((keyframes ?? []).map(({ property, value }) => [property, value]));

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

const parseLocalGroupWithCssVars = (code: string) => {
  const baseCssVars = $cssVarsMap.get();
  const local = parseLocalStyleGroup(code, baseCssVars);
  const cssVars = extendCssVars(baseCssVars, local.styleMap);
  return { cssVars, local };
};

const parseStyleBlockDocument = (
  code: string,
  allowGlobalNames: boolean,
  localKeyframeProperties: ReadonlySet<KeyframesProperty>,
  globalKeyframePropertiesByName: ReadonlyMap<string, KeyframesProperty>,
  globalIdNamespace?: string
) => {
  const { cssVars, local } = parseLocalGroupWithCssVars(code);
  const keyframes = parseKeyframesStyleGroup(code, {
    cssVars,
    allowGlobalNames,
    localKeyframeProperties,
    globalKeyframePropertiesByName,
    globalIdNamespace,
  });
  return { cssVars, local, keyframes };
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
  localKeyframePropertiesRef,
  globalKeyframePropertiesByNameRef,
  globalIdNamespaceRef,
  colorSwatches,
  sourceDeclarationsRef,
  globalKeyframesRef,
  editorViewRef,
  applyChangesRef,
  setSearchNavigation,
}: {
  inline: boolean;
  readonly: boolean;
  allowGlobalKeyframesRef: MutableRefObject<boolean>;
  localKeyframePropertiesRef: MutableRefObject<ReadonlySet<KeyframesProperty>>;
  globalKeyframePropertiesByNameRef: MutableRefObject<
    ReadonlyMap<string, KeyframesProperty>
  >;
  globalIdNamespaceRef: MutableRefObject<string | undefined>;
  colorSwatches: Extension;
  sourceDeclarationsRef: MutableRefObject<ComputedStyleDecl[]>;
  globalKeyframesRef: MutableRefObject<
    GlobalKeyframesDeclaration[] | undefined
  >;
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
    const decorate = (value: string) => {
      const groups = getStyleSourceGroups(value);
      const firstReadOnlyGroup = groups.find(
        (group) => !isEditableStyleSource(group.source)
      );
      const { local: localParsed, keyframes: parsedKeyframes } =
        parseStyleBlockDocument(
          value,
          allowGlobalKeyframesRef.current,
          localKeyframePropertiesRef.current,
          globalKeyframePropertiesByNameRef.current,
          globalIdNamespaceRef.current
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
          ...parsedKeyframes.ruleRanges.map((range) => {
            const source = sourceDeclarationsRef.current.some(
              (declaration) =>
                declaration.property === range.property &&
                declaration.source.name === "overwritten"
            )
              ? "overwritten"
              : "local";
            return Decoration.mark({ class: `cm-style-block-${source}` }).range(
              range.headerFrom,
              range.headerTo
            );
          }),
          ...getStyleSourceKeyframeRanges(value, {
            sources: ["globalKeyframes"],
          }).map((range) =>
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
      createProtectedEditFilter(localKeyframePropertiesRef),
      hoverTooltip((view, position) => {
        const docText = view.state.doc.toString();
        const range = getStyleSourcePropertyRanges(docText).find(
          ({ from, to }) => position >= from && position <= to
        );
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
              : undefined,
          });
        }

        const keyframeRange = getStyleSourceKeyframeRanges(docText, {
          allowGlobalNames: allowGlobalKeyframesRef.current,
          localKeyframeProperties: localKeyframePropertiesRef.current,
          globalKeyframePropertiesByName:
            globalKeyframePropertiesByNameRef.current,
          globalIdNamespace: globalIdNamespaceRef.current,
          sources: ["keyframes", "globalKeyframes"],
        }).find(
          ({ headerFrom, headerTo }) =>
            position >= headerFrom && position <= headerTo
        );
        if (keyframeRange === undefined) {
          return null;
        }
        const isEditableKeyframe = keyframeRange.source === "keyframes";
        const ruleCode = view.state.doc.sliceString(
          keyframeRange.from,
          keyframeRange.to
        );
        const parsedRule = parseKeyframesBlock(ruleCode, {
          cssVars: parseLocalGroupWithCssVars(docText).cssVars,
          allowGlobalNames: isEditableKeyframe
            ? allowGlobalKeyframesRef.current
            : true,
          localKeyframeProperties: isEditableKeyframe
            ? localKeyframePropertiesRef.current
            : undefined,
          globalKeyframePropertiesByName:
            globalKeyframePropertiesByNameRef.current,
          globalIdNamespace: globalIdNamespaceRef.current,
        }).keyframes.get(keyframeRange.property);
        const rawSource = isEditableKeyframe
          ? sourceDeclarationsRef.current.find(
              (declaration) => declaration.property === keyframeRange.property
            )
          : globalKeyframesRef.current?.find(
              (item) =>
                item.property === keyframeRange.property ||
                (isGlobalKeyframesValue(item.value) &&
                  item.value.name === keyframeRange.name)
            )?.declaration;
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
          value: parsedRule ?? source?.cascadedValue,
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
        const { local, keyframes } = parseStyleBlockDocument(
          view.state.doc.toString(),
          allowGlobalKeyframesRef.current,
          localKeyframePropertiesRef.current,
          globalKeyframePropertiesByNameRef.current,
          globalIdNamespaceRef.current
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
    localKeyframePropertiesRef,
    globalKeyframePropertiesByNameRef,
    globalIdNamespaceRef,
    sourceDeclarationsRef,
    globalKeyframesRef,
    editorViewRef,
    applyChangesRef,
    setSearchNavigation,
  ]);
};

export const StyleBlockEditor = ({
  declarations,
  keyframes,
  localKeyframeProperties,
  globalKeyframePropertiesByName,
  globalIdNamespace,
  globalKeyframes,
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
  const resolvedLocalKeyframeProperties = useMemo(() => {
    const properties = new Set<KeyframesProperty>(localKeyframeProperties);
    for (const { property, value } of keyframes ?? []) {
      if (isLocalKeyframesValue(value)) {
        properties.add(property);
      }
    }
    return properties;
  }, [keyframes, localKeyframeProperties]);
  const localKeyframePropertiesRef = useRef<ReadonlySet<KeyframesProperty>>(
    resolvedLocalKeyframeProperties
  );
  localKeyframePropertiesRef.current = resolvedLocalKeyframeProperties;
  const resolvedGlobalKeyframePropertiesByName = useMemo(() => {
    const map = new Map<string, KeyframesProperty>(
      globalKeyframePropertiesByName
    );
    for (const { property, value } of keyframes ?? []) {
      if (isGlobalKeyframesValue(value)) {
        map.set(value.name, property);
      }
    }
    return map;
  }, [keyframes, globalKeyframePropertiesByName]);
  const globalKeyframePropertiesByNameRef = useRef<
    ReadonlyMap<string, KeyframesProperty>
  >(resolvedGlobalKeyframePropertiesByName);
  globalKeyframePropertiesByNameRef.current =
    resolvedGlobalKeyframePropertiesByName;
  const globalIdNamespaceRef = useRef(globalIdNamespace);
  globalIdNamespaceRef.current = globalIdNamespace;
  const sourceDeclarationsRef = useRef(sourceDeclarations);
  const globalKeyframesRef = useRef(globalKeyframes);
  const editorViewRef = useRef<EditorView>();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const applyChangesRef = useRef<() => void>(() => {});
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

  const syncFromDeclarations = useCallback(
    (
      localStyles: CssStyleMap,
      localKeyframes: Map<KeyframesProperty, KeyframesValue>,
      nextCode: string
    ) => {
      oldStylesRef.current = localStyles;
      oldKeyframesRef.current = localKeyframes;
      sourceDeclarationsRef.current = sourceDeclarations;
      globalKeyframesRef.current = globalKeyframes;
      const { local, keyframes: parsedKeyframes } = parseStyleBlockDocument(
        nextCode,
        allowGlobalKeyframesRef.current,
        localKeyframePropertiesRef.current,
        globalKeyframePropertiesByNameRef.current,
        globalIdNamespaceRef.current
      );
      initialParsedRef.current = local.styleMap;
      initialParsedKeyframesRef.current = parsedKeyframes.keyframes;
      codeRef.current = nextCode;
      lastValidCodeRef.current = nextCode;
      appliedCodeRef.current = nextCode;
      setCode(nextCode);
    },
    [sourceDeclarations, globalKeyframes]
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
      oldStylesRef.current = localStyles;
      oldKeyframesRef.current = localKeyframes;
      sourceDeclarationsRef.current = sourceDeclarations;
      globalKeyframesRef.current = globalKeyframes;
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
    allowGlobalKeyframes,
    sourceDeclarations,
    syncFromDeclarations,
  ]);

  const applyChanges = () => {
    if (codeRef.current === appliedCodeRef.current) {
      clearPreview();
      return;
    }
    const { local: parsed, keyframes: parsedKeyframes } =
      parseStyleBlockDocument(
        codeRef.current,
        allowGlobalKeyframesRef.current,
        localKeyframePropertiesRef.current,
        globalKeyframePropertiesByNameRef.current,
        globalIdNamespaceRef.current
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
            newKeyframes: parsedKeyframes.keyframes,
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
      initialParsedRef.current = parsed.styleMap;
      appliedAny = true;
    }
    if (applied?.appliedKeyframes !== undefined) {
      oldKeyframesRef.current = applied.appliedKeyframes;
      initialParsedKeyframesRef.current = parsedKeyframes.keyframes;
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
    localKeyframePropertiesRef,
    globalKeyframePropertiesByNameRef,
    globalIdNamespaceRef,
    colorSwatches,
    sourceDeclarationsRef,
    globalKeyframesRef,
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
          const { local: localParsed, keyframes: parsedKeyframes } =
            parseStyleBlockDocument(
              value,
              allowGlobalKeyframesRef.current,
              localKeyframePropertiesRef.current,
              globalKeyframePropertiesByNameRef.current,
              globalIdNamespaceRef.current
            );
          const previewStyles = preserveLayerMetadata(
            oldStylesRef.current,
            initialParsedRef.current,
            localParsed.styleMap
          );
          const previewKeyframes =
            parsedKeyframes.hasGroup === false
              ? undefined
              : parsedKeyframes.canDelete
                ? parsedKeyframes.keyframes
                : new Map([
                    ...oldKeyframesRef.current,
                    ...parsedKeyframes.keyframes,
                  ]);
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
