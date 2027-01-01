import { getModifierProperties } from "../shared/input-popover-utils";
import { useRef, useState } from "react";
import { cssVar, Grid, theme } from "@webstudio-is/design-system";
import type { CssProperty, StyleValue } from "@webstudio-is/css-engine";
import { useKeyboardNavigation } from "../shared/keyboard";
import { deleteProperty } from "../../shared/use-style-data";
import { publishScrubValues, useScrub } from "../shared/scrub";
import { ValueText } from "../shared/value-text";
import { useComputedStyleDecl, useComputedStyles } from "../../shared/model";
import { useModifierKeys } from "../../shared/modifier-keys";
import { useReadonly } from "../../shared/readonly";
import { InputPopover } from "../shared/input-popover";
import { InsetLayout, type InsetProperty } from "./inset-layout";
import { InsetTooltip } from "./inset-tooltip";

const movementMapInset = {
  top: ["bottom", "right", "bottom", "left"],
  right: ["top", "left", "bottom", "left"],
  bottom: ["top", "right", "top", "left"],
  left: ["top", "right", "bottom", "right"],
} as const;

const Cell = ({
  scrubStatus,
  property,
  activeProperties,
  onHover,
  isPopoverOpen,
  onPopoverClose,
}: {
  isPopoverOpen: boolean;
  onPopoverClose: () => void;
  scrubStatus: ReturnType<typeof useScrub>;
  property: InsetProperty;
  activeProperties: CssProperty[];
  onHover: (target: HoverTarget | undefined) => void;
}) => {
  const styleDecl = useComputedStyleDecl(property);
  const finalValue: StyleValue | undefined =
    (scrubStatus.isActive && scrubStatus.values[property]) ||
    styleDecl.cascadedValue;

  return (
    <>
      <InputPopover
        styleSource={styleDecl.source.name}
        value={finalValue}
        isOpen={isPopoverOpen}
        property={property}
        activeProperties={activeProperties}
        onClose={onPopoverClose}
      />
      <InsetTooltip property={property} preventOpen={scrubStatus.isActive}>
        <ValueText
          value={finalValue}
          source={styleDecl.source.name}
          onMouseEnter={(event) =>
            onHover({ property, element: event.currentTarget })
          }
          onMouseLeave={() => onHover(undefined)}
        />
      </InsetTooltip>
    </>
  );
};

type HoverTarget = {
  element: HTMLElement;
  property: InsetProperty;
};

export const InsetControl = () => {
  const readonly = useReadonly();
  const styles = useComputedStyles(["top", "right", "bottom", "left"]);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>();
  const styleValue = styles.find(
    (styleDecl) => styleDecl.property === hoverTarget?.property
  );

  const scrubStatus = useScrub({
    value: styleValue?.usedValue,
    target: styleValue?.cascadedValue.type === "unit" ? hoverTarget : undefined,
    onChange: publishScrubValues,
  });

  const [openProperty, setOpenProperty] = useState<InsetProperty>();
  const [activePopoverProperties, setActivePopoverProperties] = useState<
    undefined | CssProperty[]
  >();
  const modifiers = useModifierKeys();
  const handleOpenProperty = (property: undefined | InsetProperty) => {
    setOpenProperty(property);
    setActivePopoverProperties(
      property ? getModifierProperties(property, modifiers) : undefined
    );
  };

  const layoutRef = useRef<HTMLDivElement>(null);

  const keyboardNavigation = useKeyboardNavigation({
    onOpen: handleOpenProperty,
    movementMap: movementMapInset,
  });

  const activeProperties = [
    ...(activePopoverProperties ?? scrubStatus.properties),
  ];
  // if keyboard navigation is active, highlight its active property
  if (keyboardNavigation.isActive) {
    activeProperties.push(keyboardNavigation.activeProperty);
  }
  const handleHover = (target: HoverTarget | undefined) => {
    setHoverTarget(target);
    keyboardNavigation.handleHover(target?.property);
  };

  return (
    <Grid
      ref={layoutRef}
      tabIndex={readonly ? -1 : 0}
      aria-disabled={readonly || undefined}
      css={{
        // Create stacking context to prevent z-index issues with internal z-indexes
        zIndex: 0,
        // InputPopover is not working properly without position relative
        position: "relative",
        width: theme.spacing[22],
        height: theme.spacing[18],
        "&:focus-visible": {
          borderRadius: theme.borderRadius[3],
          outline: `1px solid ${cssVar("--border-focus")}`,
          outlineOffset: -1,
        },
        ...(readonly ? { opacity: 0.5, pointerEvents: "none" } : undefined),
      }}
      onFocus={readonly ? undefined : keyboardNavigation.handleFocus}
      onBlur={readonly ? undefined : keyboardNavigation.handleBlur}
      onKeyDown={readonly ? undefined : keyboardNavigation.handleKeyDown}
      onMouseMove={readonly ? undefined : keyboardNavigation.handleMouseMove}
      onMouseLeave={readonly ? undefined : keyboardNavigation.handleMouseLeave}
      onClick={
        readonly
          ? undefined
          : (event) => {
              const property = hoverTarget?.property;
              const styleValueSource = styleValue?.source.name;
              if (
                event.altKey &&
                property &&
                // reset when the value is set and after try to edit two sides
                (styleValueSource === "local" ||
                  styleValueSource === "overwritten")
              ) {
                deleteProperty(property);
                return;
              }
              handleOpenProperty(property);
            }
      }
    >
      <InsetLayout
        activeProperties={activeProperties}
        renderCell={(property) => (
          <Cell
            scrubStatus={scrubStatus}
            property={property}
            activeProperties={activeProperties}
            onHover={handleHover}
            isPopoverOpen={openProperty === property}
            onPopoverClose={() => {
              if (openProperty === property) {
                handleOpenProperty(undefined);
                layoutRef.current?.focus();
              }
            }}
          />
        )}
        onHover={handleHover}
      />
    </Grid>
  );
};
