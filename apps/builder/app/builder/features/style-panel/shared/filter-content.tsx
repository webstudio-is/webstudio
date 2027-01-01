import {
  type InvalidValue,
  toValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  PanelContent,
  Flex,
  theme,
  Label,
  TextArea,
  textVariants,
  Separator,
  Select,
  Grid,
  toast,
} from "@webstudio-is/design-system";
import { useEffect, useState, type JSX } from "react";
import {
  CssValueInputContainer,
  type IntermediateStyleValue,
} from "../shared/css-value-input";
import { parseCssValue } from "@webstudio-is/css-data";
import type { StyleUpdateOptions } from "../shared/use-style-data";
import { ShadowContent } from "./shadow-content";
import { parseCssFragment } from "./css-fragment";
import { useReadonly } from "./readonly";
import { $availableUnitVariables } from "./model";
import { humanizeString } from "~/shared/string-utils";

export const getFilterItemProps = (_index: number, value: StyleValue) => ({
  label:
    value.type === "function"
      ? `${humanizeString(value.name)}: ${toValue(value.args)}`
      : value.type === "var"
        ? `--${value.value}`
        : "Unknown filter",
});

// filters can't be validated directly in the css-engine. Because, these are not properties
// but functions that proeprties accept. So, we need to validate them manually using fake proeprties
// which accepts the same values as the filter functions. This is a bit hacky but it works.
//
// https://developer.mozilla.org/en-US/docs/Web/CSS/opacity#syntax
// number  | percentage
//
// https://developer.mozilla.org/en-US/docs/Web/CSS/outline-offset#syntax
// length
// https://developer.mozilla.org/en-US/docs/Web/CSS/rotate#formal_syntax
// angle

const filterFunctions = {
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/blur#syntax
  // length
  blur: { default: "0px", fakeProperty: "outline-offset" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/brightness#formal_syntax
  // number | percentage
  brightness: { default: "0%", fakeProperty: "opacity" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/contrast#formal_syntax
  // number  | percentage
  contrast: { default: "0%", fakeProperty: "opacity" },
  // text-shaodw and drop-shaodow accepts the same args so we can use the same component
  // and pass the args as value and property
  "drop-shadow": {
    default: "0px 2px 5px rgba(0, 0, 0, 0.2)",
    fakeProperty: "text-shadow",
  },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/grayscale#syntax
  // number  | percentage
  grayscale: { default: "0%", fakeProperty: "opacity" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/hue-rotate#syntax
  // angle
  "hue-rotate": { default: "0deg", fakeProperty: "rotate" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/invert#syntax
  // number  | percentage
  invert: { default: "0%", fakeProperty: "opacity" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/opacity#syntax
  // number  | percentage
  opacity: { default: "0%", fakeProperty: "opacity" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/saturate#syntax
  // number | percentage
  saturate: { default: "0%", fakeProperty: "opacity" },
  // https://developer.mozilla.org/en-US/docs/Web/CSS/filter-function/sepia#parameters
  // number | percentage
  sepia: { default: "0%", fakeProperty: "opacity" },
} as const;

type FilterContentProps = {
  index: number;
  property: "filter" | "backdrop-filter";
  layer: StyleValue;
  propertyValue: string;
  tooltip: JSX.Element;
  onEditLayer: (
    index: number,
    value: StyleValue,
    options: StyleUpdateOptions
  ) => void;
};

type FilterFunction = keyof typeof filterFunctions;

const isFilterFunction = (value: string): value is FilterFunction =>
  Object.keys(filterFunctions).includes(value);

export const FilterSectionContent = ({
  index,
  property,
  propertyValue,
  onEditLayer,
  tooltip,
  layer,
}: FilterContentProps) => {
  const readonly = useReadonly();
  const [intermediateValue, setIntermediateValue] = useState<
    IntermediateStyleValue | InvalidValue | undefined
  >();
  const [filterFunction, setFilterFunction] = useState<
    FilterFunction | undefined
  >(undefined);
  const [filterFunctionValue, setFilterFunctionValue] = useState<
    StyleValue | undefined
  >(undefined);

  useEffect(() => {
    setIntermediateValue({ type: "intermediate", value: propertyValue });
    if (layer.type !== "function" || isFilterFunction(layer.name) === false) {
      setFilterFunction(undefined);
      setFilterFunctionValue(undefined);
      return;
    }
    if (layer.args.type !== "tuple" && layer.args.type !== "shadow") {
      return;
    }
    setFilterFunction(layer.name);
    if (layer.args.type === "tuple") {
      setFilterFunctionValue(layer.args.value[0]);
    }
    if (layer.args.type === "shadow") {
      setFilterFunctionValue(layer.args);
    }
  }, [layer, propertyValue]);

  const handleFilterFunctionChange = (filterName: FilterFunction) => {
    const defaultFilterValue = filterFunctions[filterName];
    setFilterFunction(filterName);
    const functionValue = parseCssValue(
      defaultFilterValue.fakeProperty,
      defaultFilterValue.default
    );

    setFilterFunctionValue(functionValue);
    handleComplete(`${filterName}(${toValue(functionValue)})`);
  };

  const handleFilterFunctionValueChange = (
    value: StyleValue,
    options: StyleUpdateOptions = { isEphemeral: false }
  ) => {
    setFilterFunctionValue(value);
    handleComplete(`${filterFunction}(${toValue(value)})`, options);
  };

  const handleComplete = (
    value: string,
    options: StyleUpdateOptions = { isEphemeral: false }
  ) => {
    const { styles: parsed, errors } = parseCssFragment(value, [property]);
    for (const error of errors) {
      toast.error(error);
    }
    const parsedValue = parsed.get(property);
    const invalid = parsedValue === undefined || parsedValue.type === "invalid";
    setIntermediateValue({
      type: invalid ? "invalid" : "intermediate",
      value,
    });
    if (parsedValue?.type === "tuple" || parsedValue?.type === "var") {
      onEditLayer(index, parsedValue, options);
    }
  };

  return (
    <Flex direction="column">
      {layer.type === "function" && (
        <PanelContent as={Flex} direction="column" gap="2">
          <Grid
            gap="2"
            css={{
              gridTemplateColumns: "1fr 3fr",
              alignItems: "center",
            }}
          >
            <Flex align="center">
              <Label>Function</Label>
            </Flex>
            <Select
              disabled={readonly}
              name="filterFunction"
              placeholder="Select filter"
              options={Object.keys(filterFunctions) as FilterFunction[]}
              value={filterFunction ?? "blur"}
              onChange={handleFilterFunctionChange}
            />
          </Grid>
          {filterFunction !== "drop-shadow" ? (
            <Grid
              gap="2"
              css={{
                gridTemplateColumns: "1fr 3fr",
                alignItems: "center",
              }}
            >
              <Flex align="center">
                <Label>Value</Label>
              </Flex>
              <CssValueInputContainer
                disabled={readonly}
                key="functionValue"
                minValue={filterFunction === "blur" ? 0 : undefined}
                maxValue={
                  filterFunction === "brightness" ||
                  filterFunction === "contrast" ||
                  filterFunction === "saturate"
                    ? Infinity
                    : undefined
                }
                property={
                  filterFunction
                    ? filterFunctions[filterFunction].fakeProperty
                    : "outline-offset"
                }
                styleSource="local"
                getOptions={() => $availableUnitVariables.get()}
                value={
                  filterFunctionValue ?? {
                    type: "unit",
                    value: 0,
                    unit: "px",
                  }
                }
                onUpdate={handleFilterFunctionValueChange}
                onDelete={() => {}}
              />
            </Grid>
          ) : undefined}
        </PanelContent>
      )}

      {filterFunction === "drop-shadow" && layer.type === "function" && (
        <ShadowContent
          index={index}
          property="drop-shadow"
          layer={layer.args}
          propertyValue={toValue(layer.args)}
          hideCodeEditor={true}
          onEditLayer={(_, dropShadowLayers, options) => {
            handleComplete(
              `drop-shadow(${toValue(dropShadowLayers)})`,
              options
            );
          }}
        />
      )}

      {layer.type === "function" && (
        <Separator css={{ gridAutoColumns: "span 2" }} />
      )}
      <PanelContent
        as={Flex}
        direction="column"
        css={{
          gap: theme.spacing[3],
          minWidth: theme.spacing[30],
        }}
      >
        <Label>
          <Flex align={"center"} gap={1}>
            Code
            {tooltip}
          </Flex>
        </Label>
        <TextArea
          disabled={readonly}
          rows={3}
          name="description"
          value={intermediateValue?.value ?? ""}
          css={{ minHeight: theme.spacing[14], ...textVariants.mono }}
          color={intermediateValue?.type === "invalid" ? "error" : undefined}
          onChange={(value) =>
            setIntermediateValue({ type: "intermediate", value })
          }
          onBlur={() => {
            if (intermediateValue !== undefined) {
              handleComplete(intermediateValue.value);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && intermediateValue !== undefined) {
              handleComplete(intermediateValue.value);
              // On pressing Enter, the textarea is creating a new line.
              // In-order to prevent it and update the content.
              // We prevent the default behaviour
              event.preventDefault();
            }
          }}
        />
      </PanelContent>
    </Flex>
  );
};
