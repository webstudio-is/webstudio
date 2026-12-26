import { expect, test } from "vitest";
import type { StyleProperty } from "@webstudio-is/css-engine";
import type { StyleDecl, Styles } from "@webstudio-is/sdk";
import { migrateStylesMutable } from "./styles";

test("expands overflow shorthand", () => {
  const styles: Styles = new Map([
    [
      "base:local:overflow::hover",
      {
        breakpointId: "base",
        styleSourceId: "local",
        state: ":hover",
        property: "overflow" as StyleProperty,
        value: {
          type: "tuple",
          value: [
            { type: "keyword", value: "auto" },
            { type: "keyword", value: "hidden" },
          ],
        },
      },
    ],
  ]);

  migrateStylesMutable(styles);

  expect(Array.from(styles.values())).toEqual([
    {
      breakpointId: "base",
      property: "overflowX",
      state: ":hover",
      styleSourceId: "local",
      value: { type: "keyword", value: "auto" },
    },
    {
      breakpointId: "base",
      property: "overflowY",
      state: ":hover",
      styleSourceId: "local",
      value: { type: "keyword", value: "hidden" },
    },
  ]);
});

test("preserves keyframe definitions and custom properties during style migration", () => {
  const keyframeDecl: StyleDecl = {
    breakpointId: "base",
    styleSourceId: "root-local",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: 0 },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: { type: "unit", unit: "number", value: 1 },
          },
        },
      ],
    },
  };
  const customPropDecl: StyleDecl = {
    breakpointId: "base",
    styleSourceId: "root-local",
    property: "--brandColor",
    value: { type: "keyword", value: "red" },
  };
  const styles: Styles = new Map([
    ["root-local:base:@keyframes fadeIn:", keyframeDecl],
    ["root-local:base:--brandColor:", customPropDecl],
    [
      "local:base:overflow:",
      {
        breakpointId: "base",
        styleSourceId: "local",
        property: "overflow" as StyleProperty,
        value: {
          type: "tuple",
          value: [
            { type: "keyword", value: "auto" },
            { type: "keyword", value: "hidden" },
          ],
        },
      },
    ],
  ]);

  migrateStylesMutable(styles);

  expect(styles.get("root-local:base:@keyframes fadeIn:")).toEqual(
    keyframeDecl
  );
  expect(styles.get("root-local:base:--brandColor:")).toEqual(customPropDecl);
  expect(styles.get("local:base:overflowX:")).toEqual({
    breakpointId: "base",
    styleSourceId: "local",
    property: "overflowX",
    value: { type: "keyword", value: "auto" },
  });
  expect(styles.get("local:base:overflowY:")).toEqual({
    breakpointId: "base",
    styleSourceId: "local",
    property: "overflowY",
    value: { type: "keyword", value: "hidden" },
  });
});
