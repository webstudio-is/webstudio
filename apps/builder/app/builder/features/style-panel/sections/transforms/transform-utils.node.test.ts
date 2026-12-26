import { expect, test } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
import { generateStyleMap, toValue } from "@webstudio-is/css-engine";
import {
  getHumanizedTextFromTransformLayer,
  getTransformDefault,
  getTransformVisibilityUpdate,
  getTransformRemoval,
  updateTransformFunction,
  isTransformPanelPropertyUsed,
} from "./transform-utils";

test("Rotate uses the native property alongside nonuniform scale and skew", () => {
  const skew = parseCssValue("transform", "skewX(20deg) skewY(0deg)");
  const rotation = getTransformDefault("rotate", skew);
  expect(rotation).toEqual({
    property: "rotate",
    value: parseCssValue("rotate", "0deg"),
  });
  const styles = new Map([
    ["scale", parseCssValue("scale", "200% 100%")],
    ["transform", skew],
    [rotation.property, parseCssValue("rotate", "90deg")],
  ]);
  expect(generateStyleMap(styles)).toBe(
    "scale: 200% 100%;\ntransform: skewX(20deg) skewY(0deg);\nrotate: 90deg"
  );
});

test.each(["45deg", "x var(--angle)", "1 0 0 30deg", "var(--angle)"])(
  "native rotate %s can be hidden, restored and removed independently",
  (css) => {
    const value = parseCssValue("rotate", css);
    const hidden = getTransformVisibilityUpdate("rotate", value);
    expect(hidden.property).toBe("rotate");
    expect(toValue(hidden.value)).toBe(value.type === "var" ? "" : "none");
    expect(
      getHumanizedTextFromTransformLayer("rotate", hidden.value)?.label
    ).toBe(`Rotate: ${css}`);
    expect(
      toValue(getTransformVisibilityUpdate("rotate", hidden.value).value)
    ).toBe(css);
    expect(getTransformRemoval("rotate", value)).toEqual({
      operation: "delete",
      property: "rotate",
    });
  }
);

test("saved rotations preserve axis order, variables and adjacent skew", () => {
  const css =
    "rotateX(var(--angle)) rotateY(20deg) rotateZ(30deg) skewX(5deg) skewY(0deg)";
  const value = parseCssValue("transform", css);
  const styles = [
    {
      property: "transform" as const,
      source: { name: "local" as const },
      cascadedValue: value,
      computedValue: value,
      usedValue: value,
    },
  ];
  expect(isTransformPanelPropertyUsed({ panel: "legacyRotate", styles })).toBe(
    true
  );
  expect(isTransformPanelPropertyUsed({ panel: "rotate", styles })).toBe(false);
  expect(
    toValue(
      updateTransformFunction(
        value,
        "rotateY",
        parseCssValue("rotate", "40deg")
      )
    )
  ).toBe(
    "rotateX(var(--angle)) rotateY(40deg) rotateZ(30deg) skewX(5deg) skewY(0deg)"
  );
  expect(getHumanizedTextFromTransformLayer("legacyRotate", value)?.label).toBe(
    "Rotate: var(--angle) 20deg 30deg"
  );
  const hidden = getTransformVisibilityUpdate("legacyRotate", value);
  expect(hidden.property).toBe("transform");
  expect(toValue(hidden.value)).toBe("skewX(5deg) skewY(0deg)");
  expect(
    toValue(getTransformVisibilityUpdate("legacyRotate", hidden.value).value)
  ).toBe(css);
  expect(getTransformRemoval("legacyRotate", value)).toEqual({
    operation: "set",
    property: "transform",
    value: parseCssValue("transform", "skewX(5deg) skewY(0deg)"),
  });
});

test("hiding a scrubbed rotation stops the raw angle from rendering", () => {
  const hidden = getTransformVisibilityUpdate("rotate", {
    type: "unit",
    value: 30,
    unit: "deg",
  });
  expect(toValue(hidden.value)).toBe("none");
  expect(
    toValue(getTransformVisibilityUpdate("rotate", hidden.value).value)
  ).toBe("30deg");
});

test("showing a partially hidden saved rotation restores all three axes", () => {
  const css = "rotateX(10deg) rotateY(20deg) rotateZ(30deg) skewX(15deg)";
  const value = parseCssValue("transform", css);
  if (value.type !== "tuple") {
    throw new Error("Expected transform tuple");
  }
  value.value[0].hidden = true;
  expect(
    toValue(getTransformVisibilityUpdate("legacyRotate", value).value)
  ).toBe(css);
});
