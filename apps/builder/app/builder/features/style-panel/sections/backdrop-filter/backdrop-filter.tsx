import { toValue, type CssProperty } from "@webstudio-is/css-engine";
import { InfoTooltip, Flex, Text } from "@webstudio-is/design-system";
import { RepeatedStyleSection } from "../../shared/style-section";
import {
  FilterSectionContent,
  getFilterItemProps,
} from "../../shared/filter-content";
import { parseCssFragment } from "../../shared/css-fragment";
import {
  addRepeatedStyleItem,
  editRepeatedStyleItem,
  RepeatedStyle,
} from "../../shared/repeated-style";
import { useComputedStyleDecl } from "../../shared/model";

export const properties = ["backdrop-filter"] satisfies [
  CssProperty,
  ...CssProperty[],
];

export const label = "Backdrop filters";
const initialBackdropFilter = "blur(0px)";

export const Section = () => {
  const styleDecl = useComputedStyleDecl("backdrop-filter");

  return (
    <RepeatedStyleSection
      label={label}
      description="Backdrop filters are similar to filters, but are applied to the area behind an element. This can be useful for creating frosted glass effects."
      properties={properties}
      onAdd={() => {
        addRepeatedStyleItem(
          [styleDecl],
          parseCssFragment(initialBackdropFilter, ["backdrop-filter"]).styles
        );
      }}
    >
      <RepeatedStyle
        label={label}
        styles={[styleDecl]}
        getItemProps={getFilterItemProps}
        renderItemContent={(index, primaryValue) => (
          <FilterSectionContent
            index={index}
            property="backdrop-filter"
            propertyValue={toValue(primaryValue)}
            layer={primaryValue}
            onEditLayer={(index, value, options) => {
              editRepeatedStyleItem(
                [styleDecl],
                index,
                new Map([["backdrop-filter", value]]),
                options
              );
            }}
            tooltip={
              <InfoTooltip
                label="About backdrop filters"
                content={
                  <Flex gap="2" direction="column">
                    <Text variant="regularBold">{label}</Text>
                    <Text variant="monoBold">backdrop-filter</Text>
                    <Text>
                      Applies graphical effects like blur or color shift to the
                      area behind an element
                      <br /> <br />
                      <Text variant="mono">{initialBackdropFilter}</Text>
                    </Text>
                  </Flex>
                }
              />
            }
          />
        )}
      />
    </RepeatedStyleSection>
  );
};
