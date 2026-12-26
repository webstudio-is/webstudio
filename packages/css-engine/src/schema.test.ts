import { expect, test } from "vitest";
import {
  isLayerValueItem,
  isTupleValueItem,
  layersValue,
  tupleValueItem,
  type StyleValue,
} from "./schema";

test("item guards agree with the tuple and layer schemas for every style value type", () => {
  const offset = { type: "unit", value: 0, unit: "px" } as const;
  const samples = {
    unit: offset,
    keyword: { type: "keyword", value: "none" },
    unparsed: { type: "unparsed", value: "1fr" },
    image: { type: "image", value: { type: "asset", value: "logo" } },
    color: {
      type: "color",
      colorSpace: "srgb",
      components: [0, 0, 0],
      alpha: 1,
    },
    rgb: { type: "rgb", r: 0, g: 0, b: 0, alpha: 1 },
    function: { type: "function", name: "translateX", args: offset },
    var: { type: "var", value: "size" },
    tuple: { type: "tuple", value: [offset] },
    shadow: {
      type: "shadow",
      position: "inset",
      offsetX: offset,
      offsetY: offset,
    },
    invalid: { type: "invalid", value: "bad" },
    layers: { type: "layers", value: [offset] },
    fontFamily: { type: "fontFamily", value: ["Inter"] },
    guaranteedInvalid: { type: "guaranteedInvalid" },
    unset: { type: "unset", value: "" },
    keyframes: { type: "keyframes", value: [] },
  } satisfies { [K in StyleValue["type"]]: Extract<StyleValue, { type: K }> };
  for (const value of Object.values(samples)) {
    expect(isTupleValueItem(value), value.type).toBe(
      tupleValueItem.safeParse(value).success
    );
    expect(isLayerValueItem(value), value.type).toBe(
      layersValue.safeParse({ type: "layers", value: [value] }).success
    );
  }
});
