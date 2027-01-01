import { getModifierProperties } from "../shared/input-popover-utils";
import { useRef, useState } from "react";
import { cssVar, Grid, theme } from "@webstudio-is/design-system";
import type { CssProperty } from "@webstudio-is/css-engine";
import { useKeyboardNavigation } from "../shared/keyboard";
import { deleteProperty } from "../../shared/use-style-data";
import { publishScrubValues, useScrub } from "../shared/scrub";
import { ValueText } from "../shared/value-text";
import { useComputedStyles } from "../../shared/model";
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
    movementMap: movementMapInset,
  });

  const activeProperties = [...(popover?.properties ?? scrubStatus.properties)];
  if (keyboardNavigation.activeProperty !== undefined) {
    activeProperties.push(keyboardNavigation.activeProperty);
  }
  const handleHover = (target: HoverTarget | undefined) => {
    setHoverTarget(target);
    keyboardNavigation.handleHover(target?.property);
  };

  const renderCell = (property: InsetProperty) => {
    const styleDecl = styles.find((style) => style.property === property)!;
    const finalValue =
      (scrubStatus.isActive && scrubStatus.values[property]) ||
      styleDecl.cascadedValue;

    return (
      <>
        <InputPopover
          styleSource={styleDecl.source.name}
          value={finalValue}
          isOpen={popover?.property === property}
          property={property}
          activeProperties={activeProperties}
          onClose={() => {
            if (popover?.property === property) {
              setPopover(undefined);
              layoutRef.current?.focus();
            }
          }}
        />
        <InsetTooltip property={property} preventOpen={scrubStatus.isActive}>
          <ValueText
            value={finalValue}
            source={styleDecl.source.name}
            onMouseEnter={(event) =>
              handleHover({ property, element: event.currentTarget })
            }
            onMouseLeave={() => handleHover(undefined)}
          />
        </InsetTooltip>
      </>
    );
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
      {...(readonly ? undefined : keyboardNavigation.handlers)}
      onClick={
        readonly
          ? undefined
          : (event) => {
              const property = hoverTarget?.property;
              const source = styleValue?.source.name;
              if (
                event.altKey &&
                property &&
                (source === "local" || source === "overwritten")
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
        renderCell={renderCell}
        onHover={handleHover}
      />
    </Grid>
  );
};
