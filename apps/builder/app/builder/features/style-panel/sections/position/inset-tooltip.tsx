import { getModifierProperties } from "../shared/input-popover-utils";
import { useState, type ReactElement } from "react";
import { Tooltip } from "@webstudio-is/design-system";
import type { CssProperty } from "@webstudio-is/css-engine";
import { useModifierKeys } from "../../shared/modifier-keys";
import { updateProperties } from "../../shared/use-style-data";
import type { InsetProperty } from "./inset-layout";
import { PropertyInfo } from "../../property-label";
import { useComputedStyles } from "../../shared/model";

const sides = {
  top: "top",
  right: "left",
  bottom: "bottom",
  left: "left",
} as const;

const propertyContents: {
  properties: CssProperty[];
  label: string;
  description: string;
}[] = [
  {
    properties: ["top", "bottom"],
    label: "Vertical position",
    description:
      "Sets the top and bottom position of an element relative to its nearest positioned ancestor.",
  },

  {
    properties: ["left", "right"],
    label: "Horizontal position",
    description:
      "Sets the left and right position of an element relative to its nearest positioned ancestor.",
  },

  {
    properties: ["top", "right", "bottom", "left"],
    label: "Inset position",
    description:
      "Sets the top, right, bottom and left position of an element relative to its nearest positioned ancestor.",
  },
];

export const InsetTooltip = ({
  property,
  children,
  preventOpen,
}: {
  property: InsetProperty;
  children: ReactElement;
  preventOpen: boolean;
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const modifiers = useModifierKeys();

  const properties = getModifierProperties(property, modifiers);
  const styles = useComputedStyles(properties);

  const resetProperties = () => updateProperties(properties, undefined);

  const propertyContent = propertyContents.find(
    ({ properties: group }) =>
      group.length === properties.length && group.includes(property)
  );

  const handleOpenChange = (value: boolean) => {
    if (preventOpen && value === true) {
      return;
    }
    setIsOpen(value);
  };

  return (
    <Tooltip
      open={isOpen}
      onOpenChange={handleOpenChange}
      side={sides[property]}
      // prevent closing tooltip on content click
      onPointerDown={(event) => event.preventDefault()}
      triggerProps={{
        onClick: (event) => {
          if (event.altKey) {
            event.preventDefault();
            resetProperties();
            return;
          }
        },
      }}
      content={
        <PropertyInfo
          title={propertyContent?.label ?? ""}
          property={property}
          description={propertyContent?.description}
          styles={styles}
          onReset={() => {
            resetProperties();
            handleOpenChange(false);
          }}
        />
      }
    >
      {/* @todo show tooltip on focus */}
      <div style={{ maxWidth: "100%" }}>{children}</div>
    </Tooltip>
  );
};
