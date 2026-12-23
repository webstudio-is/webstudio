import { describe, test, expect } from "vitest";
import type { CssProperty, KeyframesProperty, StyleProperty } from "../schema";
import { hyphenateProperty } from "./to-property";

const acceptsCssProperty: (
  property: Exclude<StyleProperty, KeyframesProperty>
) => Exclude<CssProperty, KeyframesProperty> = hyphenateProperty;
void acceptsCssProperty;

const acceptsKnownHyphenated: Exclude<CssProperty, KeyframesProperty> =
  hyphenateProperty("backgroundColor");
void acceptsKnownHyphenated;

const acceptsCustomProperty: Exclude<CssProperty, KeyframesProperty> =
  hyphenateProperty("--customColor");
void acceptsCustomProperty;

const acceptsRawString: (property: string) => string = hyphenateProperty;
void acceptsRawString;

// @ts-expect-error arbitrary strings must return string, not CssProperty
const rejectsRawStringAsCssProperty: (
  property: string
) => Exclude<CssProperty, KeyframesProperty> = hyphenateProperty;
void rejectsRawStringAsCssProperty;

// @ts-expect-error unknown property literals must return string, not CssProperty
const rejectsUnknownLiteralAsCssProperty: Exclude<
  CssProperty,
  KeyframesProperty
> = hyphenateProperty("MozTransition");
void rejectsUnknownLiteralAsCssProperty;

// @ts-expect-error keyframes sentinels are not CSS properties
const rejectsKeyframesProperty: (property: KeyframesProperty) => unknown =
  hyphenateProperty;
void rejectsKeyframesProperty;

// @ts-expect-error raw @keyframes literals are not CSS properties
const rejectsKeyframesLiteral: (property: "@keyframes fadeIn") => unknown =
  hyphenateProperty;
void rejectsKeyframesLiteral;

// @ts-expect-error unnarrowed StyleProperty includes KeyframesProperty
const rejectsStyleProperty: (property: StyleProperty) => unknown =
  hyphenateProperty;
void rejectsStyleProperty;

// @ts-expect-error unnarrowed CssProperty includes KeyframesProperty
const rejectsCssProperty: (property: CssProperty) => unknown =
  hyphenateProperty;
void rejectsCssProperty;

describe("hyphenateProperty", () => {
  test("hyphenates regular css", () => {
    expect(hyphenateProperty("backgroundColor")).toEqual("background-color");
    expect(hyphenateProperty("fontSize")).toEqual("font-size");
    expect(hyphenateProperty("color")).toEqual("color");
    expect(hyphenateProperty("borderTopLeftRadius")).toEqual(
      "border-top-left-radius"
    );
  });

  test("hyphenates vendor prefixes correctly", () => {
    expect(hyphenateProperty("MozTransition")).toEqual("-moz-transition");
    expect(hyphenateProperty("WebkitTransition")).toEqual("-webkit-transition");
  });

  test("preserves css custom properties", () => {
    expect(hyphenateProperty("--customColor")).toEqual("--customColor");
    expect(hyphenateProperty("--My_Var-1")).toEqual("--My_Var-1");
    expect(hyphenateProperty(hyphenateProperty("--customColor"))).toEqual(
      "--customColor"
    );
  });

  test("hyphenating is idempotent", () => {
    expect(hyphenateProperty(hyphenateProperty("-moz-transition"))).toEqual(
      "-moz-transition"
    );
  });
});
