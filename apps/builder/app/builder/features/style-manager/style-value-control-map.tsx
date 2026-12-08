import { useMemo, useState, type ComponentType } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  toValue,
  type CssProperty,
  type CustomProperty,
  type KeywordValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import { keywordValues, parseCssValue } from "@webstudio-is/css-data";
import {
  Combobox,
  Select,
  Text,
  nestedSelectButtonUnitless,
} from "@webstudio-is/design-system";
import {
  fontWeightNames,
  fontWeights,
  type FontWeight,
} from "@webstudio-is/fonts";
import type {
  CssVariableType,
  Instance,
  StyleDecl,
  StyleSource,
} from "@webstudio-is/sdk";
import { ColorPickerControl } from "~/builder/features/style-panel/shared/color-picker";
import { CssValueInputContainer } from "~/builder/features/style-panel/shared/css-value-input";
import type { UnitOption } from "~/builder/features/style-panel/shared/css-value-input/unit-select";
import { LocalStyleBlockEditor } from "~/builder/shared/css-editor/local-style-block-editor";
import { useAssets } from "~/builder/shared/assets";
import { toItems } from "~/builder/shared/fonts-manager";
import { $styles } from "~/shared/sync/data-stores";
import {
  applyTokenStyleBlockChanges,
  clearStyleManagerPreview,
  deleteCssVariableDefinition,
  deleteTokenStyleDecl,
  previewStyleManagerDecl,
  previewStyleManagerStyleMap,
  setCssVariableDefinitionType,
  setTokenStyleDecl,
  updateCssVariableDefinition,
} from "./style-manager-actions";
import {
  $styleManagerAvailableColorVariables,
  $styleManagerAvailableVariables,
  $styleManagerBaseBreakpointId,
  $styleManagerCssVariables,
  $styleManagerCssVarsTextMap,
  getCssVariableDeclaration,
  getStyleDeclaration,
  getTokenCssStyleMap,
  resolveStyleManagerValuePreview,
} from "./style-manager-state";
import {
  STYLE_MANAGER_TOKEN_TYPE_INVENTORY,
  inferCssVariableType,
  type OptionalStyleManagerTokenType,
  type StyleManagerTokenType,
} from "./token-type-inventory";

/**
 * Stable, instance-independent control contract for Style Manager token and
 * CSS variable value editors.
 */
export type StyleValueControlProps = {
  /**
   * Optional CSS property context (e.g. a custom property "--brand-color" or
   * standard CSS property). Typed controls may use a canonical CSS property for
   * parsing/validation while generic inputs default to "--value".
   */
  property?: CssProperty;
  value: StyleValue | undefined;
  /**
   * Optional resolved/computed value used for visual previews (for example,
   * showing the resolved color swatch when `value` is a `var(--...)` alias).
   */
  computedValue?: StyleValue;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  placeholder?: string;
  getOptions?: () => Array<KeywordValue | VarValue>;
  /** Live/ephemeral preview while typing, scrubbing, or dragging pickers. */
  onPreview?: (value: StyleValue | undefined) => void;
  /** Commit a completed value. */
  onChangeComplete: (value: StyleValue) => void;
  /** Cancel an in-progress ephemeral preview. */
  onAbort?: () => void;
  /** Reset/clear the value. */
  onReset?: () => void;
};

export type StyleValueControlComponent = ComponentType<StyleValueControlProps>;

const dimensionUnitOptions: UnitOption[] = [
  { id: "px", type: "unit", label: "px" },
  { id: "rem", type: "unit", label: "rem" },
  { id: "em", type: "unit", label: "em" },
  { id: "%", type: "unit", label: "%" },
  { id: "ch", type: "unit", label: "ch" },
  { id: "svw", type: "unit", label: "svw" },
  { id: "svh", type: "unit", label: "svh" },
  { id: "lvw", type: "unit", label: "lvw" },
  { id: "lvh", type: "unit", label: "lvh" },
  { id: "dvw", type: "unit", label: "dvw" },
  { id: "dvh", type: "unit", label: "dvh" },
];

const durationUnitOptions: UnitOption[] = [
  { id: "ms", type: "unit", label: "ms" },
  { id: "s", type: "unit", label: "s" },
];

const numberUnitOptions: UnitOption[] = [
  { id: "number", type: "unit", label: nestedSelectButtonUnitless },
];

const cubicBezierKeywordOptions: KeywordValue[] = [
  { type: "keyword", value: "linear" },
  { type: "keyword", value: "ease" },
  { type: "keyword", value: "ease-in" },
  { type: "keyword", value: "ease-out" },
  { type: "keyword", value: "ease-in-out" },
  { type: "keyword", value: "step-start" },
  { type: "keyword", value: "step-end" },
];

const strokeStyleKeywordOptions: KeywordValue[] = [
  { type: "keyword", value: "solid" },
  { type: "keyword", value: "dashed" },
  { type: "keyword", value: "dotted" },
  { type: "keyword", value: "double" },
  { type: "keyword", value: "groove" },
  { type: "keyword", value: "ridge" },
  { type: "keyword", value: "outset" },
  { type: "keyword", value: "inset" },
];

const transparentFallback: StyleValue = {
  type: "keyword",
  value: "transparent",
};

const emptyStyleValue: StyleValue = {
  type: "unparsed",
  value: "",
};

const unwrapSingleLayerValue = (
  value: StyleValue | undefined
): StyleValue | undefined => {
  if (value?.type === "layers" && value.value.length === 1) {
    return value.value[0];
  }
  return value;
};

const resolveCurrentColor = (
  value: StyleValue | undefined,
  computedValue: StyleValue | undefined
): StyleValue => {
  const candidate = computedValue ?? value ?? transparentFallback;
  if (candidate.type === "color" && typeof candidate.alpha !== "number") {
    return {
      ...candidate,
      alpha:
        candidate.alpha.fallback?.type === "unit"
          ? candidate.alpha.fallback.value
          : 1,
    };
  }
  return candidate;
};

type GenericStyleValueControlInternalProps = StyleValueControlProps & {
  unitOptions?: UnitOption[];
  defaultProperty?: CssProperty;
};

/**
 * Generic Style Value Input used when token type is unset (`undefined`) or when
 * a specialized editor is not yet available.
 */
export const GenericStyleValueControl = ({
  property,
  defaultProperty = "--value",
  value,
  disabled,
  id,
  "aria-label": ariaLabel,
  placeholder,
  getOptions,
  unitOptions,
  onPreview,
  onChangeComplete,
  onAbort,
  onReset,
}: GenericStyleValueControlInternalProps) => {
  const effectiveProperty = property ?? defaultProperty;
  return (
    <CssValueInputContainer
      id={id}
      aria-label={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      styleSource="default"
      property={effectiveProperty}
      value={value}
      unitOptions={unitOptions}
      getOptions={getOptions ?? (() => $styleManagerAvailableVariables.get())}
      onUpdate={(nextValue, options) => {
        if (options?.isEphemeral) {
          onPreview?.(nextValue);
          return;
        }
        onChangeComplete(nextValue);
      }}
      onDelete={(options) => {
        if (options?.isEphemeral) {
          onAbort?.();
          return;
        }
        onReset?.();
      }}
    />
  );
};

export const ColorValueControl = ({
  value,
  computedValue,
  disabled,
  id,
  "aria-label": ariaLabel,
  getOptions,
  onPreview,
  onChangeComplete,
  onAbort,
  onReset,
}: StyleValueControlProps) => {
  const currentColor = resolveCurrentColor(value, computedValue);
  return (
    <ColorPickerControl
      id={id}
      aria-label={ariaLabel}
      disabled={disabled}
      property="color"
      value={value ?? emptyStyleValue}
      currentColor={currentColor}
      getOptions={
        getOptions ??
        (() => [
          ...(keywordValues.color ?? []).map((item) => ({
            type: "keyword" as const,
            value: item,
          })),
          ...$styleManagerAvailableColorVariables.get(),
        ])
      }
      onChange={(nextValue) => onPreview?.(nextValue)}
      onChangeComplete={onChangeComplete}
      onAbort={() => onAbort?.()}
      onReset={() => onReset?.()}
    />
  );
};

export const DimensionValueControl = (props: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={STYLE_MANAGER_TOKEN_TYPE_INVENTORY.dimension.validationProperty}
    unitOptions={dimensionUnitOptions}
  />
);

export const DurationValueControl = ({
  onPreview,
  onChangeComplete,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={STYLE_MANAGER_TOKEN_TYPE_INVENTORY.duration.validationProperty}
    unitOptions={durationUnitOptions}
    onPreview={
      onPreview
        ? (nextValue) => onPreview(unwrapSingleLayerValue(nextValue))
        : undefined
    }
    onChangeComplete={(nextValue) => {
      const unwrapped = unwrapSingleLayerValue(nextValue);
      if (unwrapped !== undefined) {
        onChangeComplete(unwrapped);
      }
    }}
  />
);

export const NumberValueControl = (props: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={STYLE_MANAGER_TOKEN_TYPE_INVENTORY.number.validationProperty}
    unitOptions={numberUnitOptions}
  />
);

export const CubicBezierValueControl = ({
  getOptions,
  onPreview,
  onChangeComplete,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={STYLE_MANAGER_TOKEN_TYPE_INVENTORY.cubicBezier.validationProperty}
    getOptions={
      getOptions ??
      (() => [
        ...cubicBezierKeywordOptions,
        ...$styleManagerAvailableVariables.get(),
      ])
    }
    onPreview={
      onPreview
        ? (nextValue) => onPreview(unwrapSingleLayerValue(nextValue))
        : undefined
    }
    onChangeComplete={(nextValue) => {
      const unwrapped = unwrapSingleLayerValue(nextValue);
      if (unwrapped !== undefined) {
        onChangeComplete(unwrapped);
      }
    }}
  />
);

export const StrokeStyleValueControl = ({
  getOptions,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={STYLE_MANAGER_TOKEN_TYPE_INVENTORY.strokeStyle.validationProperty}
    getOptions={
      getOptions ??
      (() => [
        ...strokeStyleKeywordOptions,
        ...$styleManagerAvailableVariables.get(),
      ])
    }
  />
);

type FontFamilyItem = { value: string; label?: string };

const matchFontFamily = (
  search: string,
  items: FontFamilyItem[],
  itemToString: (item: FontFamilyItem) => string
): FontFamilyItem[] => {
  const matched = matchSorter(items, search, { keys: [itemToString] });
  const trimmed = search.trim();
  if (
    trimmed !== "" &&
    itemToString(matched[0])?.toLocaleLowerCase() !==
      trimmed.toLocaleLowerCase()
  ) {
    matched.unshift({ value: trimmed, label: trimmed });
  }
  return matched;
};

export const FontFamilyValueControl = (props: StyleValueControlProps) => {
  const {
    value,
    disabled,
    id,
    "aria-label": ariaLabel,
    onPreview,
    onChangeComplete,
    onAbort,
  } = props;
  const [intermediateValue, setIntermediateValue] = useState<
    string | undefined
  >();
  const { assetContainers } = useAssets("font");
  const items = useMemo<FontFamilyItem[]>(() => {
    const fallbacks = keywordValues["font-family"] ?? [];
    return [
      ...toItems(assetContainers).map(({ label }) => ({ value: label })),
      ...fallbacks.map((fallback) => ({ value: fallback })),
    ];
  }, [assetContainers]);

  const itemValue = useMemo(() => {
    if (value === undefined) {
      return "";
    }
    return toValue(value, (next) => next).replace(/"/g, "");
  }, [value]);

  if (value?.type === "var") {
    return <GenericStyleValueControl {...props} />;
  }

  return (
    <Combobox<FontFamilyItem>
      id={id}
      aria-label={ariaLabel}
      disabled={disabled}
      getItems={() => items}
      itemToString={(item) => item?.label ?? item?.value ?? ""}
      onItemHighlight={(item) => {
        if (item === null) {
          onAbort?.();
          return;
        }
        onPreview?.({ type: "fontFamily", value: [item.value] });
      }}
      onItemSelect={(item) => {
        setIntermediateValue(undefined);
        onChangeComplete(parseCssValue("font-family", item.value));
      }}
      value={{ value: intermediateValue ?? itemValue }}
      onChange={(next) => {
        setIntermediateValue(next);
      }}
      onBlur={() => {
        const nextText = (intermediateValue ?? itemValue).trim();
        setIntermediateValue(undefined);
        if (nextText.length > 0 && nextText !== itemValue) {
          onChangeComplete(parseCssValue("font-family", nextText));
        }
      }}
      match={matchFontFamily}
    />
  );
};

const allFontWeights = Object.keys(fontWeights) as FontWeight[];

const fontWeightLabels = new Map(
  allFontWeights.map((weight) => [
    weight,
    `${weight} - ${fontWeights[weight].label}`,
  ])
);

export const FontWeightValueControl = (props: StyleValueControlProps) => {
  const {
    value,
    disabled,
    id,
    "aria-label": ariaLabel,
    onPreview,
    onChangeComplete,
    onAbort,
  } = props;
  if (value?.type === "var") {
    return <GenericStyleValueControl {...props} />;
  }
  const weightCss = value === undefined ? "" : toValue(value);
  const selectedWeight = (fontWeightNames.get(weightCss) ??
    weightCss) as FontWeight;
  if (weightCss !== "" && allFontWeights.includes(selectedWeight) === false) {
    return <GenericStyleValueControl {...props} />;
  }

  return (
    <Select
      id={id}
      aria-label={ariaLabel}
      disabled={disabled}
      placeholder=""
      options={allFontWeights}
      getLabel={(weight: FontWeight) => (
        <Text>{fontWeightLabels.get(weight)}</Text>
      )}
      value={weightCss === "" ? undefined : selectedWeight}
      onChange={(nextWeight: FontWeight) => {
        onChangeComplete({ type: "keyword", value: nextWeight });
      }}
      onItemHighlight={(nextWeight) => {
        if (nextWeight === undefined) {
          onAbort?.();
          return;
        }
        onPreview?.({ type: "keyword", value: nextWeight });
      }}
      onOpenChange={(isOpen) => {
        if (isOpen === false) {
          onAbort?.();
        }
      }}
    />
  );
};

/**
 * Fixed type-to-control map for all Style Manager token types.
 *
 * Composite types without standalone editors yet (`border`, `transition`,
 * `shadow`, `gradient`, `typography`) map to `GenericStyleValueControl` until
 * extracted/implemented — see `STYLE_MANAGER_TOKEN_TYPE_INVENTORY` in
 * `token-type-inventory.ts`.
 */
export const tokenTypeControlMap: Readonly<
  Record<StyleManagerTokenType, StyleValueControlComponent>
> = {
  color: ColorValueControl,
  dimension: DimensionValueControl,
  fontFamily: FontFamilyValueControl,
  fontWeight: FontWeightValueControl,
  duration: DurationValueControl,
  cubicBezier: CubicBezierValueControl,
  number: NumberValueControl,
  strokeStyle: StrokeStyleValueControl,
  border: GenericStyleValueControl,
  transition: GenericStyleValueControl,
  shadow: GenericStyleValueControl,
  gradient: GenericStyleValueControl,
  typography: GenericStyleValueControl,
};

/**
 * Resolve the Style Manager value editor for an optional token type.
 * When `type` is unset (`undefined`), returns the generic Style Value Input.
 */
export const getStyleValueControl = (
  type?: OptionalStyleManagerTokenType
): StyleValueControlComponent => {
  if (type === undefined) {
    return GenericStyleValueControl;
  }
  return tokenTypeControlMap[type];
};

export type StyleValueControlEntryProps = StyleValueControlProps & {
  type?: OptionalStyleManagerTokenType;
};

/**
 * Entrypoint component rendering the fixed type-to-control mapping with
 * generic Style Value Input fallback when `type` is unset.
 */
export const StyleValueControl = ({
  type,
  property,
  ...props
}: StyleValueControlEntryProps) => {
  const Control = getStyleValueControl(type);
  const resolvedProperty =
    property ??
    (type === undefined
      ? "--value"
      : STYLE_MANAGER_TOKEN_TYPE_INVENTORY[type].validationProperty);
  return <Control {...props} property={resolvedProperty} />;
};

export type TokenDeclarationValueEditorProps = {
  tokenId: StyleSource["id"];
  property: CssProperty;
  breakpointId?: StyleDecl["breakpointId"];
  state?: StyleDecl["state"];
  type?: OptionalStyleManagerTokenType;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
};

/**
 * Integrated value editor for a declaration on any Webstudio Token (including
 * locked tokens, without requiring an unlock step). Reuses existing `$styles`
 * store, `$ephemeralStyles` preview, and `designTokens.updateStyles`/
 * `designTokens.deleteStyles` runtime mutations.
 */
export const TokenDeclarationValueEditor = ({
  tokenId,
  property,
  breakpointId,
  state,
  type,
  disabled,
  id,
  "aria-label": ariaLabel,
}: TokenDeclarationValueEditorProps) => {
  const styles = useStore($styles);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);
  const cssVariables = useStore($styleManagerCssVariables);
  const effectiveBreakpointId = breakpointId ?? baseBreakpointId;

  const declaration = getStyleDeclaration(styles, {
    styleSourceId: tokenId,
    property,
    breakpointId: effectiveBreakpointId,
    state,
  });
  const value = declaration?.value;
  // Type metadata belongs only to CSS variable declarations (`--*`), never to tokens.
  const effectiveType =
    type ?? (property.startsWith("--") ? declaration?.type : undefined);
  const computedValue = useMemo(
    () => resolveStyleManagerValuePreview(value, cssVariables),
    [value, cssVariables]
  );

  return (
    <StyleValueControl
      type={effectiveType}
      property={property}
      value={value}
      computedValue={computedValue}
      disabled={disabled}
      id={id}
      aria-label={ariaLabel}
      onPreview={(nextValue) => {
        previewStyleManagerDecl({
          styleSourceId: tokenId,
          breakpointId: effectiveBreakpointId,
          property,
          value: nextValue,
          state,
        });
      }}
      onChangeComplete={(nextValue) => {
        setTokenStyleDecl({
          tokenId,
          property,
          value: nextValue,
          breakpointId: effectiveBreakpointId,
          state,
        });
      }}
      onAbort={clearStyleManagerPreview}
      onReset={() => {
        deleteTokenStyleDecl({
          tokenId,
          property,
          breakpointId: effectiveBreakpointId,
          state,
        });
      }}
    />
  );
};

export type UseCssVariableDefinitionEditorInput = {
  property: CustomProperty;
  styleSourceId: StyleSource["id"];
  instanceId?: Instance["id"];
  breakpointId?: StyleDecl["breakpointId"];
  state?: StyleDecl["state"];
};

export type UseCssVariableDefinitionEditorResult = {
  declaration: StyleDecl | undefined;
  value: StyleValue | undefined;
  computedValue: StyleValue | undefined;
  /** Optional persisted type metadata on this CSS variable definition (unset => generic Style Value Input). */
  type: CssVariableType | undefined;
  /** Derived default type suggestion based on this definition's value/resolved value. */
  suggestedType: CssVariableType | undefined;
  previewValue: (nextValue: StyleValue | undefined) => void;
  setValue: (nextValue: StyleValue) => void;
  abortPreview: () => void;
  resetValue: () => void;
  /** Set a fixed type from `cssVariableTypes`, or pass `undefined`/`null` to unset back to generic input. */
  setType: (nextType: CssVariableType | null | undefined) => void;
  /** Persist the inferred `suggestedType` onto this CSS variable definition when available. */
  applySuggestedType: () => void;
};

/**
 * Headless editor API connecting a persisted CSS variable definition's value,
 * optional `StyleDecl.type` metadata, and derived default `suggestedType`.
 */
export const useCssVariableDefinitionEditor = ({
  property,
  styleSourceId,
  instanceId,
  breakpointId,
  state,
}: UseCssVariableDefinitionEditorInput): UseCssVariableDefinitionEditorResult => {
  const styles = useStore($styles);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);
  const cssVariables = useStore($styleManagerCssVariables);
  const effectiveBreakpointId = breakpointId ?? baseBreakpointId;

  const declaration = getCssVariableDeclaration(styles, {
    styleSourceId,
    property,
    breakpointId: effectiveBreakpointId,
    state,
  });
  const value = declaration?.value;
  const computedValue = useMemo(
    () => resolveStyleManagerValuePreview(value, cssVariables),
    [value, cssVariables]
  );
  const suggestedType = useMemo(
    () => inferCssVariableType({ value, resolvedValue: computedValue }),
    [value, computedValue]
  );

  return {
    declaration,
    value,
    computedValue,
    type: declaration?.type,
    suggestedType,
    previewValue: (nextValue) => {
      previewStyleManagerDecl({
        styleSourceId,
        breakpointId: effectiveBreakpointId,
        property,
        value: nextValue,
        state,
      });
    },
    setValue: (nextValue) => {
      updateCssVariableDefinition({
        property,
        value: nextValue,
        styleSourceId,
        instanceId,
        breakpointId: effectiveBreakpointId,
        state,
      });
    },
    abortPreview: clearStyleManagerPreview,
    resetValue: () => {
      deleteCssVariableDefinition({
        property,
        styleSourceId,
        instanceId,
        breakpointId: effectiveBreakpointId,
        state,
      });
    },
    setType: (nextType) => {
      setCssVariableDefinitionType({
        property,
        styleSourceId,
        type: nextType,
        instanceId,
        breakpointId: effectiveBreakpointId,
        state,
      });
    },
    applySuggestedType: () => {
      if (suggestedType === undefined) {
        return;
      }
      setCssVariableDefinitionType({
        property,
        styleSourceId,
        type: suggestedType,
        instanceId,
        breakpointId: effectiveBreakpointId,
        state,
      });
    },
  };
};

export type CssVariableDefinitionValueEditorProps =
  UseCssVariableDefinitionEditorInput & {
    /**
     * Optional override; when omitted, uses persisted `StyleDecl.type` and falls
     * back to the generic Style Value Input whenever `type` is unset.
     */
    type?: OptionalStyleManagerTokenType;
    disabled?: boolean;
    id?: string;
    "aria-label"?: string;
  };

/**
 * Integrated value editor for a CSS custom property definition wherever it is
 * defined (`:root`, local instance, tag style, or locked/unlocked token).
 *
 * Uses persisted `StyleDecl.type` when set and keeps the generic Style Value
 * Input fallback when unset.
 */
export const CssVariableDefinitionValueEditor = ({
  property,
  styleSourceId,
  instanceId,
  breakpointId,
  state,
  type,
  disabled,
  id,
  "aria-label": ariaLabel,
}: CssVariableDefinitionValueEditorProps) => {
  const editor = useCssVariableDefinitionEditor({
    property,
    styleSourceId,
    instanceId,
    breakpointId,
    state,
  });

  return (
    <StyleValueControl
      type={type ?? editor.type}
      property={property}
      value={editor.value}
      computedValue={editor.computedValue}
      disabled={disabled}
      id={id}
      aria-label={ariaLabel}
      onPreview={editor.previewValue}
      onChangeComplete={editor.setValue}
      onAbort={editor.abortPreview}
      onReset={editor.resetValue}
    />
  );
};

export type TokenStyleBlockEditorProps = {
  tokenId: StyleSource["id"];
  breakpointId?: StyleDecl["breakpointId"];
  state?: StyleDecl["state"];
};

/**
 * Integrated CSS declaration block editor for any Webstudio Token (including
 * locked tokens), reusing `LocalStyleBlockEditor` without introducing new copy.
 */
export const TokenStyleBlockEditor = ({
  tokenId,
  breakpointId,
  state,
}: TokenStyleBlockEditorProps) => {
  const styles = useStore($styles);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);
  const cssVars = useStore($styleManagerCssVarsTextMap);
  const availableVariables = useStore($styleManagerAvailableVariables);
  const effectiveBreakpointId = breakpointId ?? baseBreakpointId;

  const tokenStyles = useMemo(
    () =>
      getTokenCssStyleMap(styles, {
        tokenId,
        breakpointId: effectiveBreakpointId,
        state,
      }),
    [styles, tokenId, effectiveBreakpointId, state]
  );

  return (
    <LocalStyleBlockEditor
      styles={tokenStyles}
      cssVars={cssVars}
      availableVariables={availableVariables}
      placeholderText=""
      onApply={(nextStyles) => {
        applyTokenStyleBlockChanges({
          tokenId,
          breakpointId: effectiveBreakpointId,
          state,
          oldStyles: tokenStyles,
          newStyles: nextStyles,
        });
      }}
      onPreview={(previewStyles) => {
        previewStyleManagerStyleMap({
          styleSourceId: tokenId,
          breakpointId: effectiveBreakpointId,
          state,
          styles: previewStyles,
        });
      }}
    />
  );
};
