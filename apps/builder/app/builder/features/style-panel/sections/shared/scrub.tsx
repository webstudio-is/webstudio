import { useState, useEffect, useRef } from "react";
import type { CssProperty, StyleValue, Unit } from "@webstudio-is/css-engine";
import { numericScrubControl } from "@webstudio-is/design-system";
import {
  getScrubMinimum,
  getScrubValue,
  unitSteps,
} from "../../shared/scrub-utils";
import { useModifierKeys } from "../../shared/modifier-keys";
import type { StyleUpdateOptions } from "../../shared/use-style-data";

type ScrubStatus<P extends string> = {
  isActive: boolean;

  // Properties that should be affected on the next pointer move.
  // We keep track of these properties even when scrub is not active.
  properties: ReadonlyArray<P>;

  // When scrub is active, this contains ephemeral values for all properties
  // that have been affected during current scrub.
  //
  // Note that Object.keys(values) != properties above,
  // because user can press and release modifier keys multiple times during scrub.
  values: Partial<Record<P, StyleValue>>;
};

type HoverTarget<P> = {
  property: P;
  element: HTMLElement | SVGElement;
};

/**
 * Scrub hook for visual spacing diagram (box model UI)
 * - Works on any HTML/SVG element via hover target
 * - Supports multi-property editing with modifier keys (Shift/Alt)
 * - Has direction awareness (horizontal/vertical based on property)
 * - Returns status object with isActive, properties, and values
 * - Used in space.tsx for drag-to-adjust on the visual box model
 */
export const useScrub = <P extends CssProperty>(props: {
  value?: StyleValue;
  target: HoverTarget<P> | undefined;
  getModifiersGroup: (
    property: P,
    modifiers: { shiftKey: boolean; altKey: boolean }
  ) => ReadonlyArray<P>;
  onChange: (
    values: Partial<Record<P, StyleValue>>,
    options: StyleUpdateOptions
  ) => void;
}): ScrubStatus<P> => {
  // we want to hold on to the target while scrub is active even if hover changes
  const [activeTarget, setActiveTarget] = useState<HoverTarget<P>>();
  const finalTarget = activeTarget ?? props.target;

  const modifiers = useModifierKeys();

  const properties =
    finalTarget === undefined
      ? []
      : props.getModifiersGroup(finalTarget.property, modifiers);

  const [values, setValues] = useState<Partial<Record<P, StyleValue>>>({});

  // we need these in useEffect, but don't want as dependencies
  const nonDependencies = useRef({ props, values, properties });
  nonDependencies.current = { props, values, properties };

  useEffect(() => {
    if (finalTarget === undefined) {
      return;
    }

    // Don't activate scrub for keyword values
    if (props.value?.type === "keyword") {
      return;
    }

    const property = finalTarget.property;
    let unit: Unit = "px";

    const handleChange = (event: { value: number }, isEphemeral: boolean) => {
      const { values, properties, props } = nonDependencies.current;
      const value = getScrubValue(property, unit, event.value);
      const nextValues = { ...values };
      for (const property of properties) {
        nextValues[property] = value;
      }

      props.onChange(nextValues, { isEphemeral });

      setValues(isEphemeral ? nextValues : {});
    };

    return numericScrubControl(finalTarget.element, {
      minValue: getScrubMinimum(property, "px"),
      nativeHoverCursor: true,
      adaptive: true,
      distanceThreshold: { pixels: 2 },
      getAcceleration: () => unitSteps.get(unit),
      direction:
        property.toLowerCase().endsWith("left") ||
        property.toLowerCase().endsWith("right")
          ? "horizontal"
          : "vertical",
      getInitialValue() {
        const { value } = nonDependencies.current.props;
        if (value?.type === "unit") {
          unit = value.unit;
          return value.value;
        }
        // In case of Auto value
        unit = "px";
        return 0;
      },
      onValueInput(event) {
        handleChange(event, true);
      },
      onValueChange(event) {
        handleChange(event, false);
      },
      onStatusChange(status) {
        setActiveTarget(
          status === "scrubbing"
            ? nonDependencies.current.props.target
            : undefined
        );
      },
    });
  }, [finalTarget, props.value?.type]);

  return {
    isActive: activeTarget !== undefined,
    properties,
    values,
  };
};
