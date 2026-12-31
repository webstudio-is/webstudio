import { parseCssValue } from "@webstudio-is/css-data";
import {
  type CssProperty,
  type LayersValue,
  type StyleValue,
  toValue,
} from "@webstudio-is/css-engine";
import type { StyleUpdate } from "../../shared/use-style-data";
import {
  extractRotatePropertiesFromTransform,
  extractSkewPropertiesFromTransform,
} from "./transform-extractors";
import type { ComputedStyleDecl } from "~/shared/style-object-model";

export const transformPanels = [
  "translate",
  "rotate",
  "scale",
  "skew",
] as const;
type NewPanel = (typeof transformPanels)[number];
// Saved X/Y/Z functions represent three independent angles, not one CSS axis-angle.
export type TransformPanel = NewPanel | "legacyRotate";

export const getTransformProperty = (panel: TransformPanel) =>
  panel === "legacyRotate" || panel === "skew" ? "transform" : panel;

const defaults = {
  translate: "0px 0px 0px",
  rotate: "0deg",
  scale: "100% 100% 100%",
  skew: "skewX(0deg) skewY(0deg)",
};

export const getTransformDefault = (
  panel: NewPanel,
  transform?: StyleValue
): { property: CssProperty; value: StyleValue } => {
  const property = getTransformProperty(panel);
  const value = parseCssValue(property, defaults[panel]);
  if (
    panel === "skew" &&
    transform?.type === "tuple" &&
    value.type === "tuple"
  ) {
    const remaining = transform.value.filter(
      (item) => !matchesFunction(panel, item)
    );
    return {
      property,
      value: { ...transform, value: [...value.value, ...remaining] },
    };
  }
  return { property, value };
};

export const getHumanizedTextFromTransformLayer = (
  panel: TransformPanel,
  value: StyleValue
): { label: string; value: StyleValue } | undefined => {
  switch (panel) {
    case "translate":
    case "rotate":
    case "scale": {
      const label = {
        translate: "Translate",
        rotate: "Rotate",
        scale: "Scale",
      }[panel];
      return {
        label: `${label}: ${toValue({ ...value, hidden: false })}`,
        value,
      };
    }
    case "legacyRotate": {
      const { rotateX, rotateY, rotateZ } =
        extractRotatePropertiesFromTransform(value);
      if (!rotateX || !rotateY || !rotateZ) {
        return;
      }
      return {
        label: `Rotate: ${toValue(rotateX.args)} ${toValue(rotateY.args)} ${toValue(rotateZ.args)}`,
        value: {
          type: "tuple",
          value: [rotateX, rotateY, rotateZ],
          hidden: rotateX.hidden || rotateY.hidden || rotateZ.hidden,
        },
      };
    }
    case "skew": {
      const { skewX, skewY } = extractSkewPropertiesFromTransform(value);
      if (!skewX || !skewY) {
        return;
      }
      return {
        label: `Skew: ${toValue(skewX.args)} ${toValue(skewY.args)}`,
        value: {
          type: "tuple",
          value: [skewX, skewY],
          hidden: skewX.hidden || skewY.hidden,
        },
      };
    }
  }
};

export const isTransformPanelPropertyUsed = ({
  panel,
  styles,
}: {
  panel: TransformPanel;
  styles: ComputedStyleDecl[];
}) => {
  const style = styles.find(
    (style) => style.property === getTransformProperty(panel)
  );
  if (!style) {
    return false;
  }
  if (panel === "rotate") {
    return style.source.name !== "default";
  }
  if (panel === "legacyRotate" || panel === "skew") {
    return (
      getHumanizedTextFromTransformLayer(panel, style.cascadedValue) !==
      undefined
    );
  }
  return style.cascadedValue.type === "tuple";
};

const matchesFunction = (panel: TransformPanel, item: StyleValue) =>
  item.type === "function" &&
  (panel === "legacyRotate"
    ? ["rotateX", "rotateY", "rotateZ"].includes(item.name)
    : ["skewX", "skewY"].includes(item.name));

export const getTransformRemoval = (
  panel: TransformPanel,
  value: StyleValue
): StyleUpdate => {
  const property = getTransformProperty(panel);
  if (property === "transform" && value.type === "tuple") {
    const remaining = value.value.filter(
      (item) => !matchesFunction(panel, item)
    );
    if (remaining.length > 0) {
      return {
        operation: "set",
        property,
        value: { ...value, value: remaining },
      };
    }
  }
  return { operation: "delete", property };
};

export const getTransformVisibilityUpdate = (
  panel: TransformPanel,
  value: StyleValue
): { property: CssProperty; value: StyleValue } => {
  const property = getTransformProperty(panel);
  // Scrubbing can return a bare angle. CSS serialization respects visibility
  // on the rotation tuple, not on the number inside it.
  if (panel === "rotate" && value.type === "unit") {
    const { hidden, ...angle } = value;
    return {
      property,
      value: { type: "tuple", value: [angle], hidden: !hidden },
    };
  }
  if (property === "transform" && value.type === "tuple") {
    const hidden = !value.value.some(
      (item) => matchesFunction(panel, item) && item.hidden
    );
    return {
      property,
      value: {
        ...value,
        value: value.value.map((item) =>
          matchesFunction(panel, item) ? { ...item, hidden } : item
        ),
      },
    };
  }
  return { property, value: { ...value, hidden: !value.hidden } };
};

export const updateTransformFunction = (
  transform: StyleValue,
  name: string,
  newValue: StyleValue
): StyleValue => {
  if (transform.type !== "tuple") {
    return transform;
  }
  const angle = newValue.type === "tuple" ? newValue.value[0] : newValue;
  const args: LayersValue = {
    type: "layers",
    value: [
      angle?.type === "unit" || angle?.type === "var"
        ? angle
        : { type: "unit", value: 0, unit: "deg" },
    ],
  };
  return {
    ...transform,
    value: transform.value.map((item) =>
      item.type === "function" && item.name === name ? { ...item, args } : item
    ),
  };
};
