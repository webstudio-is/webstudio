import { useEffect, useMemo, useRef, useState } from "react";
import { completionKeymap } from "@codemirror/autocomplete";
import { linter } from "@codemirror/lint";
import { Decoration, EditorView, keymap, placeholder } from "@codemirror/view";
import { StateField } from "@codemirror/state";
import { Box, theme } from "@webstudio-is/design-system";
import { toValue, type StyleValue } from "@webstudio-is/css-engine";
import { EditorContent, linterTooltipTheme } from "~/shared/code-editor-base";
import { declarationLineBreak } from "./declaration-line-break";
import {
  blockCompletionSource,
  cssBlockLanguage,
  parseBlock,
} from "./style-block-parse";
import { formatStyleBlock, sameStyles } from "./style-block-format";
import { createColorSwatches } from "./style-block-colors";
import { cssAutocomplete } from "./css-autocomplete";
import { preserveLayerMetadata } from "./preserve-layer-metadata";

type LocalStyleMap = Map<string, StyleValue>;

type Props = {
  styles: LocalStyleMap;
  cssVars: Map<string, string>;
  availableVariables: ReadonlyArray<{ value: string }>;
  placeholderText?: string;
  readonly?: boolean;
  onApply: (styles: LocalStyleMap) => void;
  onPreview?: (styles?: LocalStyleMap) => void;
};

export const LocalStyleBlockEditor = ({
  styles,
  cssVars,
  availableVariables,
  placeholderText = "Add local styles",
  readonly = false,
  onApply,
  onPreview,
}: Props) => {
  const [code, setCode] = useState(() => formatStyleBlock(styles, cssVars));
  const codeRef = useRef(code);
  const appliedCodeRef = useRef(code);
  const savedStylesRef = useRef<LocalStyleMap>(styles);
  const parsedSavedRef = useRef<LocalStyleMap>(
    new Map(parseBlock(code, cssVars).styleMap)
  );
  const onApplyRef = useRef(onApply);
  const onPreviewRef = useRef(onPreview);
  const previewStylesRef = useRef<LocalStyleMap>();
  onApplyRef.current = onApply;
  onPreviewRef.current = onPreview;

  useEffect(() => () => onPreviewRef.current?.(undefined), []);

  useEffect(() => {
    if (
      sameStyles(styles, savedStylesRef.current) ||
      (previewStylesRef.current !== undefined &&
        sameStyles(styles, previewStylesRef.current))
    ) {
      return;
    }
    savedStylesRef.current = styles;
    if (codeRef.current === appliedCodeRef.current) {
      const nextCode = formatStyleBlock(styles, cssVars);
      codeRef.current = nextCode;
      appliedCodeRef.current = nextCode;
      parsedSavedRef.current = new Map(parseBlock(nextCode, cssVars).styleMap);
      setCode(nextCode);
    }
  }, [styles, cssVars]);

  const mergeStyles = (source: string) => {
    const parsed = parseBlock(source, cssVars);
    const parsedStyleMap: LocalStyleMap = new Map(parsed.styleMap);
    const mentionedProperties = new Set<string>(parsed.mentionedProperties);
    const result: LocalStyleMap = new Map(savedStylesRef.current);
    for (const [property] of savedStylesRef.current) {
      if (
        parsed.canDelete &&
        parsedSavedRef.current.has(property) &&
        !parsedStyleMap.has(property) &&
        !mentionedProperties.has(property)
      ) {
        result.delete(property);
      }
    }
    const edited = preserveLayerMetadata(
      savedStylesRef.current,
      parsedSavedRef.current,
      parsed.styleMap
    );
    for (const [property, value] of edited) {
      const roundTripped = parsedSavedRef.current.get(property);
      if (
        roundTripped === undefined ||
        toValue(roundTripped) !== toValue(value)
      ) {
        result.set(property, value);
      }
    }
    return { styles: result, parsed };
  };

  const applyChanges = () => {
    onPreviewRef.current?.(undefined);
    if (codeRef.current === appliedCodeRef.current) {
      return;
    }
    const { styles: nextStyles, parsed } = mergeStyles(codeRef.current);
    onApplyRef.current(nextStyles);
    savedStylesRef.current = nextStyles;
    previewStylesRef.current = undefined;
    parsedSavedRef.current = parsed.canDelete
      ? new Map(parsed.styleMap)
      : new Map([...parsedSavedRef.current, ...parsed.styleMap]);
    appliedCodeRef.current = codeRef.current;
  };
  const applyRef = useRef(applyChanges);
  applyRef.current = applyChanges;

  const extensions = useMemo(() => {
    const overridden = StateField.define<ReturnType<typeof Decoration.set>>({
      create: (state) =>
        Decoration.set(
          parseBlock(state.doc.toString(), cssVars).overriddenRanges.map(
            ({ from, to }) =>
              Decoration.mark({ class: "cm-overridden-declaration" }).range(
                from,
                to
              )
          ),
          true
        ),
      update: (decorations, transaction) =>
        transaction.docChanged
          ? Decoration.set(
              parseBlock(
                transaction.state.doc.toString(),
                cssVars
              ).overriddenRanges.map(({ from, to }) =>
                Decoration.mark({ class: "cm-overridden-declaration" }).range(
                  from,
                  to
                )
              ),
              true
            )
          : decorations,
      provide: (field) => EditorView.decorations.from(field),
    });
    return [
      cssBlockLanguage,
      createColorSwatches(() => applyRef.current(), {
        getVariables: () => cssVars,
      }),
      ...cssAutocomplete(blockCompletionSource(availableVariables, cssVars)),
      keymap.of(completionKeymap),
      linter(
        (view) => parseBlock(view.state.doc.toString(), cssVars).diagnostics
      ),
      linterTooltipTheme,
      declarationLineBreak,
      placeholder(placeholderText),
      overridden,
      EditorView.theme({
        ".cm-overridden-declaration": { textDecoration: "line-through" },
      }),
    ];
  }, [availableVariables, cssVars, placeholderText]);

  return (
    <Box
      css={{
        paddingInline: theme.panel.paddingInline,
        paddingBlock: theme.spacing[2],
      }}
    >
      <EditorContent
        ariaLabel="Styles"
        readOnly={readonly}
        showLineNumbers={false}
        extensions={extensions}
        value={code}
        onChange={(nextCode) => {
          codeRef.current = nextCode;
          setCode(nextCode);
          const { styles: previewStyles } = mergeStyles(nextCode);
          previewStylesRef.current = previewStyles;
          onPreview?.(previewStyles);
        }}
        onChangeComplete={applyChanges}
      />
    </Box>
  );
};
