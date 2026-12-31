import { expect, test } from "vitest";
import type { StyleDecl } from "@webstudio-is/sdk";
import { parseGeneratedStyleDeclaration } from "../runtime/style-utils";
import { writableStyles } from "./styles";

const style = (property: string, value = "none"): StyleDecl => ({
  styleSourceId: "source",
  breakpointId: "base",
  property: property as StyleDecl["property"],
  value: { type: "unparsed", value },
});

test("parses CSS emitted from a saved style", () => {
  expect(
    parseGeneratedStyleDeclaration(style("backgroundColor", "red"))
  ).toEqual({
    declaration: { property: "background-color", value: "red" },
    errors: [],
  });
  expect(
    parseGeneratedStyleDeclaration(style("content", '"a; } b"')).errors
  ).toEqual([]);
  expect(
    parseGeneratedStyleDeclaration(style("color", "red /* comment */")).errors
  ).toEqual([]);
});

test("accepts escaped CSS properties used in generated stylesheets", () => {
  expect(
    parseGeneratedStyleDeclaration(
      style("--pE--_WitxzZqY_3KruPxn-\\ \\>\\ \\.figma-block-translate")
    ).errors
  ).toEqual([]);
});

test("rejects CSS values that create additional declarations or rules", () => {
  for (const [property, value] of [
    ["color", "red; width: 10px"],
    ["color", "red } a { width: 10px"],
    ["color", "rgb(1, 2, 3"],
  ]) {
    const result = parseGeneratedStyleDeclaration(style(property, value));
    expect(result.declaration).toBeUndefined();
    expect(result.errors.length).toBeGreaterThan(0);
  }
});

test("rejects malformed writable style maps", () => {
  const invalid = style("color", "red; width: 10px");
  expect(
    writableStyles.safeParse(new Map([["invalid", invalid]])).success
  ).toBe(false);
  expect(
    writableStyles.safeParse(new Map([["valid", style("color", "red")]]))
      .success
  ).toBe(true);
});

test("rejects malformed state selectors before saving styles", () => {
  expect(
    writableStyles.safeParse(
      new Map([["invalid", { ...style("color", "red"), state: "/*" }]])
    ).success
  ).toBe(false);
  expect(
    writableStyles.safeParse(
      new Map([["valid", { ...style("color", "red"), state: ":hover" }]])
    ).success
  ).toBe(true);
  expect(
    writableStyles.safeParse(
      new Map([
        ["legacy", { ...style("color", "red"), state: ":hover .button" }],
      ])
    ).success
  ).toBe(true);
});

test("validates @keyframes declarations and rejects malformed keyframes", () => {
  const validKeyframes: StyleDecl = {
    styleSourceId: "source",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  };
  expect(parseGeneratedStyleDeclaration(validKeyframes).errors).toEqual([]);
  expect(
    writableStyles.safeParse(new Map([["valid", validKeyframes]])).success
  ).toBe(true);

  const invalidName: StyleDecl = {
    ...validKeyframes,
    property: "@keyframes fade;}" as StyleDecl["property"],
  };
  expect(
    writableStyles.safeParse(new Map([["invalidName", invalidName]])).success
  ).toBe(false);

  const invalidOffset: StyleDecl = {
    ...validKeyframes,
    value: {
      type: "keyframes",
      value: [{ offset: 1.5, styles: {} }],
    },
  };
  expect(
    writableStyles.safeParse(new Map([["invalidOffset", invalidOffset]]))
      .success
  ).toBe(false);

  const injectedStop: StyleDecl = {
    ...validKeyframes,
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            color: { type: "unparsed", value: "red; width: 10px" },
          },
        },
      ],
    },
  };
  expect(
    writableStyles.safeParse(new Map([["injectedStop", injectedStop]])).success
  ).toBe(false);

  const statefulKeyframes: StyleDecl = {
    ...validKeyframes,
    state: ":hover",
  };
  expect(parseGeneratedStyleDeclaration(statefulKeyframes).errors).toEqual([
    "Keyframes declarations cannot have a state selector",
  ]);
  expect(
    writableStyles.safeParse(
      new Map([["statefulKeyframes", statefulKeyframes]])
    ).success
  ).toBe(false);

  // Keyframes values are rejected on non-@keyframes properties and inside stops.
  expect(
    parseGeneratedStyleDeclaration({
      property: "color",
      value: {
        type: "keyframes",
        value: [],
      },
    }).errors
  ).toEqual(["Keyframes style value requires a @keyframes property"]);
  expect(
    parseGeneratedStyleDeclaration({
      property: "--foo",
      value: validKeyframes.value,
    }).errors
  ).toEqual(["Keyframes style value requires a @keyframes property"]);
  expect(
    parseGeneratedStyleDeclaration({
      ...validKeyframes,
      value: {
        type: "keyframes",
        value: [{ offset: 0, styles: { "--foo": validKeyframes.value } }],
      },
    }).errors
  ).toEqual(["Keyframes style value requires a @keyframes property"]);
});
