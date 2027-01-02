import { getModifierProperties } from "../shared/input-popover-utils";
import { Flex, theme } from "@webstudio-is/design-system";
import { useState, useRef } from "react";
import type { CssProperty } from "@webstudio-is/css-engine";
import { SpaceLayout } from "./layout";
import { ValueText } from "../shared/value-text";
import { publishScrubValues, useScrub } from "../shared/scrub";
import {
  spaceProperties,
  type HoverTarget,
  type SpaceStyleProperty,
} from "./properties";
import { InputPopover } from "../shared/input-popover";
import { StyleSection } from "../../shared/style-section";
import { useKeyboardNavigation } from "../shared/keyboard";
import { useComputedStyles } from "../../shared/model";
import { updateProperties, deleteProperty } from "../../shared/use-style-data";
import { useModifierKeys } from "../../shared/modifier-keys";
import { useReadonly } from "../../shared/readonly";
import { getComputedValuePreview } from "../../shared/computed-value-preview";

const movementMapSpace = {
  "margin-top": ["margin-bottom", "margin-right", "padding-top", "margin-left"],
  "margin-right": [
    "margin-top",
    "margin-left",
    "margin-bottom",
    "padding-right",
  ],
  "margin-bottom": [
    "padding-bottom",
    "margin-right",
    "margin-top",
    "margin-left",
  ],
  "margin-left": [
    "margin-top",
    "padding-left",
    "margin-bottom",
    "margin-right",
  ],
  "padding-top": [
    "margin-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
  ],
  "padding-right": [
    "padding-top",
    "margin-right",
    "padding-bottom",
    "padding-bottom",
  ],
  "padding-bottom": [
    "padding-top",
    "padding-right",
    "margin-bottom",
    "padding-left",
  ],
  "padding-left": [
    "padding-top",
    "padding-top",
    "padding-bottom",
    "margin-left",
  ],
} as const satisfies Record<SpaceStyleProperty, SpaceStyleProperty[]>;

export const label = "Space";

export { spaceProperties as properties };

export const Section = () => {
  const readonly = useReadonly();
  const styles = useComputedStyles(spaceProperties);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>();
  const styleValue = styles.find(
    (styleDecl) => styleDecl.property === hoverTarget?.property
  );
  const scrubStatus = useScrub({
    value: styleValue?.usedValue,
    target: styleValue?.cascadedValue.type === "unit" ? hoverTarget : undefined,
    onChange: publishScrubValues,
  });

  const [popover, setPopover] = useState<{
    property: CssProperty;
    properties: CssProperty[];
  }>();
  const modifiers = useModifierKeys();
  const handleOpenProperty = (property?: CssProperty) => {
    setPopover(
      property
        ? { property, properties: getModifierProperties(property, modifiers) }
        : undefined
    );
  };
  const layoutRef = useRef<HTMLDivElement>(null);

  const keyboardNavigation = useKeyboardNavigation({
    onOpen: handleOpenProperty,
    movementMap: movementMapSpace,
  });

  const activeProperties = [...(popover?.properties ?? scrubStatus.properties)];
  if (keyboardNavigation.activeProperty !== undefined) {
    activeProperties.push(keyboardNavigation.activeProperty);
  }

  const handleHover = (target: HoverTarget | undefined) => {
    setHoverTarget(target);
    keyboardNavigation.handleHover(target?.property);
  };

  const renderCell = ({ property }: { property: SpaceStyleProperty }) => {
    const styleDecl = styles.find((style) => style.property === property)!;
    const finalValue =
      (scrubStatus.isActive && scrubStatus.values[property]) ||
      styleDecl.cascadedValue;
    const preview =
      modifiers.altKey &&
      hoverTarget?.property === property &&
      !scrubStatus.isActive
        ? getComputedValuePreview(property, finalValue, styleDecl)
        : undefined;

    return (
      <>
        <InputPopover
          styleSource={styleDecl.source.name}
          value={finalValue}
          isOpen={!readonly && popover?.property === property}
          property={property}
          activeProperties={activeProperties}
          onClose={() => {
            if (popover?.property === property) {
              setPopover(undefined);
              layoutRef.current?.focus();
            }
          }}
        />
        <ValueText
          value={preview ? { type: "unparsed", value: preview } : finalValue}
          source={styleDecl.source.name}
          onMouseEnter={(event) =>
            handleHover({ property, element: event.currentTarget })
          }
          onMouseLeave={() => handleHover(undefined)}
          onClick={(event) => {
            if (!readonly && event.altKey) {
              deleteProperty(property);
            }
          }}
        />
      </>
    );
  };

  return (
    <StyleSection label={label} properties={spaceProperties}>
      <Flex
        direction="column"
        gap="2"
        css={{ paddingInline: theme.panel.paddingInline }}
      >
        <SpaceLayout
          disabled={readonly}
          ref={layoutRef}
          onClick={(event) => {
            if (readonly) {
              return;
            }
            const property = hoverTarget?.property;
            const source = styleValue?.source.name;
            if (
              event.altKey &&
              property &&
              (source === "local" || source === "overwritten")
            ) {
              if (event.shiftKey) {
                updateProperties(
                  getModifierProperties(property, event),
                  undefined
                );
              }
              return;
            }
            handleOpenProperty(property);
          }}
          onHover={readonly ? () => undefined : handleHover}
          {...(readonly ? undefined : keyboardNavigation.handlers)}
          activeProperties={activeProperties}
          renderCell={renderCell}
        />
      </Flex>
    </StyleSection>
  );
};
