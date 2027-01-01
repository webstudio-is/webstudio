import { useState, useEffect, useRef } from "react";
import type { CssProperty, StyleValue, Unit } from "@webstudio-is/css-engine";
import {
  numericScrubControl,
  type NumericScrubEvent,
} from "@webstudio-is/design-system";
import {
  getScrubMinimum,
  getScrubValue,
  unitSteps,
} from "../../shared/scrub-utils";
import { useModifierKeys } from "../../shared/modifier-keys";
import { useReadonly } from "../../shared/readonly";
import {
  createBatchUpdate,
  type StyleUpdateOptions,
} from "../../shared/use-style-data";

type ScrubValues<P extends CssProperty> = Partial<Record<P, StyleValue>>;

export const publishScrubValues = <P extends CssProperty>(
  values: ScrubValues<P>,
  options: StyleUpdateOptions
) => {
  const batch = createBatchUpdate();
  for (const property in values) {
    const value = values[property];
    if (value !== undefined) {
      batch.setProperty(property)(value);
    }
  }
  batch.publish(options);
};

type HoverTarget<P> = {
  property: P;
  element: HTMLElement | SVGElement;
};

export const useScrub = <P extends CssProperty>(props: {
  value?: StyleValue;
  target: HoverTarget<P> | undefined;
  getModifiersGroup: (
    property: P,
    modifiers: { shiftKey: boolean; altKey: boolean }
  ) => ReadonlyArray<P>;
  onChange: (values: ScrubValues<P>, options: StyleUpdateOptions) => void;
}) => {
  const readonly = useReadonly();
  // we want to hold on to the target while scrub is active even if hover changes
  const [activeTarget, setActiveTarget] = useState<HoverTarget<P>>();
  const finalTarget = readonly ? undefined : (activeTarget ?? props.target);

  const modifiers = useModifierKeys();

  const properties =
    finalTarget === undefined
      ? []
      : props.getModifiersGroup(finalTarget.property, modifiers);

  // Keep all sides touched during this drag if modifier keys change.
  const [values, setValues] = useState<ScrubValues<P>>({});

  // we need these in useEffect, but don't want as dependencies
  const nonDependencies = useRef({ props, values, properties });
  nonDependencies.current = { props, values, properties };

  useEffect(() => {
    if (!finalTarget || props.value?.type === "keyword") {
      return;
    }

    const property = finalTarget.property;
    let unit: Unit = "px";

    const handleChange = (event: NumericScrubEvent) => {
      const isEphemeral = event.type === "scrubbing";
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
      onValueInput: handleChange,
      onValueChange: handleChange,
      onStatusChange(status) {
        setActiveTarget(status === "scrubbing" ? finalTarget : undefined);
      },
    });
  }, [finalTarget, props.value?.type]);

  return {
    isActive: activeTarget !== undefined,
    properties,
    values,
  };
};
