import { useMemo, useState, type ComponentProps } from "react";
import { matchSorter } from "match-sorter";
import {
  toValue,
  type CssProperty,
  type KeywordValue,
  type StyleValue,
  type VarValue,
  type Unit,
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

type StyleValueControlProps = {
  inputProps?: ComponentProps<typeof ColorPickerControl>["inputProps"];
  property: CssProperty;
  type?: CssVariableType;
  value?: StyleValue;
  computedValue?: StyleValue;
  colorPreview?: string;
  styleSource?: StyleValueSourceColor;
  disabled?: boolean;
  "aria-label": string;
  placeholder?: string;
  variables: VarValue[];
  onChangeComplete: (value: StyleValue) => void;
  onReset?: () => void;
};

const colorCssProperties = new Set<string>([
  "color",
  "background-color",
  "border-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "text-decoration-color",
  "fill",
  "stroke",
  "caret-color",
  "accent-color",
]);

const unitOptions = (...units: Unit[]): UnitOption[] =>
  units.map((id) => ({
    id,
    type: "unit",
    label: id === "number" ? nestedSelectButtonUnitless : id,
  }));

const keywords = (...values: string[]): KeywordValue[] =>
  values.map((value) => ({ type: "keyword", value }));

// Validate typed variables using the same grammar as the corresponding CSS property.
const editors: Partial<
  Record<
    CssVariableType,
    {
      property: CssProperty;
      units?: UnitOption[];
      keywords?: KeywordValue[];
    }
  >
> = {
  dimension: {
    property: "margin-top",
    units: unitOptions(
      "px",
      "rem",
      "em",
      "%",
      "ch",
      "svw",
      "svh",
      "lvw",
      "lvh",
      "dvw",
      "dvh"
    ),
  },
  number: { property: "--number", units: unitOptions("number") },
  duration: { property: "transition-duration", units: unitOptions("ms", "s") },
  cubicBezier: {
    property: "transition-timing-function",
    keywords: keywords(
      "linear",
      "ease",
      "ease-in",
      "ease-out",
      "ease-in-out",
      "step-start",
      "step-end"
    ),
  },
  strokeStyle: {
    property: "border-top-style",
    keywords: keywords(
      "solid",
      "dashed",
      "dotted",
      "double",
      "groove",
      "ridge",
      "outset",
      "inset"
    ),
  },
};

const noop = () => {};

const transparentFallback: StyleValue = {
  type: "keyword",
  value: "transparent",
};

const emptyStyleValue: StyleValue = {
  type: "unparsed",
  value: "",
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
  type,
  colorPreview,
  value,
  styleSource = "default",
  disabled,
  "aria-label": label,
  placeholder,
  variables,
  onChangeComplete,
  onReset,
}: StyleValueControlProps) => {
  const editor = type && editors[type];
  return (
    <CssValueInputContainer
      key={editor?.property}
      fieldSizing="content"
      {...inputProps}
      variant="chromeless"
      prefix={colorPreview && <ColorThumb color={colorPreview} />}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      styleSource={styleSource}
      property={editor?.property ?? property}
      value={value}
      unitOptions={editor?.units}
      getOptions={() =>
        editor?.keywords ? [...editor.keywords, ...variables] : variables
      }
      onUpdate={(next, options) => {
        if (options?.isEphemeral) {
          return;
        }
        // Transition controls return layers even for a single value.
        if (
          (type === "duration" || type === "cubicBezier") &&
          next.type === "layers" &&
          next.value.length === 1
        ) {
          onChangeComplete(next.value[0]);
          return;
        }
        onChangeComplete(next);
      }}
      onDelete={(options) => {
        if (!options?.isEphemeral) {
          onReset?.();
        }
      }}
    />
  );
};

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
  const { value, disabled, "aria-label": ariaLabel, onChangeComplete } = props;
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

  return (
    <Combobox<FontFamilyItem>
      aria-label={ariaLabel}
      disabled={disabled}
      getItems={() => items}
      itemToString={(item) => item?.label ?? item?.value ?? ""}
      onItemSelect={(item) => {
        setIntermediateValue(undefined);
        onChangeComplete(parseCssValue("font-family", item.value));
      }}
      value={{ value: intermediateValue ?? itemValue }}
      onChange={setIntermediateValue}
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
const FontWeightValueControl = (props: StyleValueControlProps) => {
  const { value, disabled, "aria-label": ariaLabel, onChangeComplete } = props;

  const weightCss = value === undefined ? "" : toValue(value);
  const selectedWeight = (fontWeightNames.get(weightCss) ??
    weightCss) as FontWeight;
  if (weightCss !== "" && allFontWeights.includes(selectedWeight) === false) {
    return <GenericStyleValueControl {...props} />;
  }

  return (
    <Select
      aria-label={ariaLabel}
      disabled={disabled}
      placeholder=""
      options={allFontWeights}
      getLabel={(weight: FontWeight) => (
        <Text>{`${weight} - ${fontWeights[weight].label}`}</Text>
      )}
      value={weightCss === "" ? undefined : selectedWeight}
      onChange={(nextWeight: FontWeight) => {
        onChangeComplete({ type: "keyword", value: nextWeight });
      }}
    />
  );
};

export const StyleManagerValueControl = (props: StyleValueControlProps) => {
  const {
    type,
    property,
    value,
    computedValue,
    disabled,
    variables,
    inputProps,
    onChangeComplete,
    onReset,
  } = props;
  if (
    type === "color" ||
    (type === undefined && colorCssProperties.has(property))
  ) {
    return (
      <ColorPickerControl
        inputProps={inputProps}
        variant="chromeless"
        aria-label={props["aria-label"]}
        disabled={disabled}
        property={property}
        value={value ?? emptyStyleValue}
        currentColor={resolveCurrentColor(value, computedValue)}
        getOptions={() => variables}
        onChange={noop}
        onChangeComplete={onChangeComplete}
        onAbort={noop}
        onReset={onReset ?? noop}
      />
    );
  }
  if (type === "fontFamily" && value?.type !== "var") {
    return <FontFamilyValueControl {...props} />;
  }
  if (type === "fontWeight" && value?.type !== "var") {
    return <FontWeightValueControl {...props} />;
  }
  return <GenericStyleValueControl {...props} />;
};
