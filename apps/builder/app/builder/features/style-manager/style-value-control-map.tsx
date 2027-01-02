import {
  useMemo,
  useState,
  type ComponentProps,
  type ComponentType,
} from "react";
import { matchSorter } from "match-sorter";
import {
  toValue,
  type CssProperty,
  type KeywordValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import { keywordValues, parseCssValue } from "@webstudio-is/css-data";
import {
  ColorThumb,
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
import type { CssVariableType } from "@webstudio-is/sdk";
import { ColorPickerControl } from "~/builder/features/style-panel/shared/color-picker";
import { CssValueInputContainer } from "~/builder/features/style-panel/shared/css-value-input";
import type { UnitOption } from "~/builder/features/style-panel/shared/css-value-input/unit-select";
import { useAssets } from "~/builder/shared/assets";
import { toItems } from "~/builder/shared/fonts-manager";
import type { StyleValueSourceColor } from "~/shared/style-object-model";
import {
  colorCssProperties,
  validationProperties,
} from "./token-type-inventory";

/**
 * Stable, instance-independent control contract for Style Manager value editors.
 */
type StyleValueControlProps = {
  inputProps?: ComponentProps<typeof ColorPickerControl>["inputProps"];
  property?: CssProperty;
  value: StyleValue | undefined;
  computedValue?: StyleValue;
  colorPreview?: string;
  styleSource?: StyleValueSourceColor;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  placeholder?: string;
  getOptions?: () => Array<KeywordValue | VarValue>;
  onPreview?: (value: StyleValue | undefined) => void;
  onChangeComplete: (value: StyleValue) => void;
  onAbort?: () => void;
  onReset?: () => void;
};

type StyleValueControlComponent = ComponentType<StyleValueControlProps>;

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

const GenericStyleValueControl = ({
  inputProps,
  property,
  defaultProperty = "--value",
  colorPreview,
  value,
  styleSource = "default",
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
}: StyleValueControlProps & {
  unitOptions?: UnitOption[];
  defaultProperty?: CssProperty;
}) => {
  const effectiveProperty = property ?? defaultProperty;
  return (
    <CssValueInputContainer
      fieldSizing="content"
      {...inputProps}
      variant="chromeless"
      prefix={colorPreview && <ColorThumb color={colorPreview} />}
      id={id}
      aria-label={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      styleSource={styleSource}
      property={effectiveProperty}
      value={value}
      unitOptions={unitOptions}
      getOptions={getOptions ?? (() => [])}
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

const ColorValueControl = ({
  inputProps,
  property = "color",
  value,
  computedValue,
  disabled,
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
      inputProps={inputProps}
      variant="chromeless"
      aria-label={ariaLabel}
      disabled={disabled}
      property={property}
      value={value ?? emptyStyleValue}
      currentColor={currentColor}
      getOptions={
        getOptions ??
        (() =>
          (keywordValues.color ?? []).map((item) => ({
            type: "keyword" as const,
            value: item,
          })))
      }
      onChange={(nextValue) => onPreview?.(nextValue)}
      onChangeComplete={onChangeComplete}
      onAbort={() => onAbort?.()}
      onReset={() => onReset?.()}
    />
  );
};

const DimensionValueControl = (props: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={validationProperties.dimension}
    unitOptions={dimensionUnitOptions}
  />
);

const DurationValueControl = ({
  onPreview,
  onChangeComplete,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={validationProperties.duration}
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

const NumberValueControl = (props: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={validationProperties.number}
    unitOptions={numberUnitOptions}
  />
);

const CubicBezierValueControl = ({
  getOptions,
  onPreview,
  onChangeComplete,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={validationProperties.cubicBezier}
    getOptions={() => [...cubicBezierKeywordOptions, ...(getOptions?.() ?? [])]}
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

const StrokeStyleValueControl = ({
  getOptions,
  ...props
}: StyleValueControlProps) => (
  <GenericStyleValueControl
    {...props}
    property={validationProperties.strokeStyle}
    getOptions={() => [...strokeStyleKeywordOptions, ...(getOptions?.() ?? [])]}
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

const FontFamilyValueControl = (props: StyleValueControlProps) => {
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
      onChange={(next) => setIntermediateValue(next)}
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

const FontWeightValueControl = (props: StyleValueControlProps) => {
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

const tokenTypeControlMap: Readonly<
  Record<CssVariableType, StyleValueControlComponent>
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

export const StyleManagerValueControl = ({
  type,
  property,
  ...props
}: StyleValueControlProps & { type?: CssVariableType }) => {
  if (type !== undefined) {
    const Control = tokenTypeControlMap[type];
    return <Control {...props} property={property} />;
  }
  if (property !== undefined && colorCssProperties.has(property)) {
    return <ColorValueControl {...props} property={property} />;
  }
  return <GenericStyleValueControl {...props} property={property} />;
};
