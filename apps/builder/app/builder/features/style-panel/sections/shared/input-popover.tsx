import { useState } from "react";
import {
  cssVar,
  keyframes,
  styled,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Flex,
  theme,
} from "@webstudio-is/design-system";
import type { CssProperty, StyleValue } from "@webstudio-is/css-engine";
import {
  camelCaseProperty,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import {
  CssValueInput,
  type IntermediateStyleValue,
} from "../../shared/css-value-input";
import { updateProperties } from "../../shared/use-style-data";
import type { StyleValueSourceColor } from "~/shared/style-object-model";
import { $availableUnitVariables } from "../../shared/model";
import { PropertyLabel } from "../../property-label";
import { humanizeString } from "~/shared/string-utils";
import { getCommitProperties } from "./input-popover-utils";

const slideUpAndFade = keyframes({
  "0%": { opacity: 0, transform: "scale(0.8)" },
  "100%": { opacity: 1, transform: "scale(1)" },
});

const Input = ({
  styleSource,
  value,
  property,
  activeProperties,
  onClosePopover,
}: {
  styleSource: StyleValueSourceColor;
  property: CssProperty;
  activeProperties: CssProperty[];
  value: StyleValue;
  onClosePopover: () => void;
}) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | IntermediateStyleValue
  >();

  return (
    <CssValueInput
      minWidth="6ch"
      styleSource={styleSource}
      property={property}
      value={value}
      intermediateValue={intermediateValue}
      getOptions={() => $availableUnitVariables.get()}
      fieldSizing="content"
      autoFocus
      onChange={(styleValue) => {
        setIntermediateValue(styleValue);
        if (styleValue?.type !== "intermediate") {
          updateProperties(activeProperties, styleValue, {
            isEphemeral: true,
          });
        }
      }}
      onHighlight={(styleValue) => {
        updateProperties(
          styleValue === undefined ? activeProperties : [property],
          styleValue,
          { isEphemeral: true }
        );
      }}
      onChangeComplete={(event) => {
        setIntermediateValue(undefined);
        updateProperties(
          getCommitProperties(property, activeProperties, event),
          event.value
        );
        if (event.close !== false) {
          onClosePopover();
        }
      }}
      onAbort={() =>
        updateProperties([property], undefined, { isEphemeral: true })
      }
      onReset={() => {
        setIntermediateValue(undefined);
        updateProperties(activeProperties, undefined);
      }}
    />
  );
};

// trigger is used only for positioning
const Trigger = styled("div", { position: "absolute", width: 0, height: 0 });

const PopoverContentStyled = styled(PopoverContent, {
  flexDirection: "row",
  gap: theme.spacing[5],
  minWidth: 0,
  minHeight: 0,
  border: `1px solid ${cssVar("--border-default")}`,
  borderRadius: theme.borderRadius[7],
  padding: theme.spacing[5],
  boxShadow: theme.shadows.menuDropShadow,
  animationDuration: "200ms",
  animationTimingFunction: theme.easing.easeOut,
  '&[data-state="open"]': { animationName: slideUpAndFade },
});

export const InputPopover = ({
  styleSource,
  property,
  activeProperties,
  value,
  isOpen,
  onClose,
}: {
  styleSource: StyleValueSourceColor;
  property: CssProperty;
  activeProperties: CssProperty[];
  value: StyleValue;
  isOpen: boolean;
  onClose: () => void;
}) => {
  return (
    <Popover
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (nextOpen === false) {
          onClose();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Trigger />
      </PopoverTrigger>
      <PopoverContentStyled
        sideOffset={-24}
        // prevent propagating click on input or combobox menu
        // and closing popover before applying changes
        onClick={(event) => event.stopPropagation()}
      >
        <PropertyLabel
          label={humanizeString(property)}
          description={propertyDescriptions[camelCaseProperty(property)]}
          properties={[property]}
        />
        <Flex css={{ maxWidth: theme.spacing[30] }}>
          <Input
            styleSource={styleSource}
            value={value}
            property={property}
            activeProperties={activeProperties}
            onClosePopover={onClose}
          />
        </Flex>
      </PopoverContentStyled>
    </Popover>
  );
};
