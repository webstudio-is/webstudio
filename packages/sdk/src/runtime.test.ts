import { describe, expect, test } from "vitest";
import type { IsEqual } from "type-fest";
import { getTagFromProps, matchMediaBreakpoints, tagProperty } from "./runtime";

test("ignores empty tag overrides", () => {
  expect(getTagFromProps({ [tagProperty]: "" })).toBeUndefined();
  expect(getTagFromProps({ [tagProperty]: "span" })).toBe("span");
});

describe("matchMediaBreakpoints", () => {
  test("returns undefined when values array is undefined or unmatched", () => {
    const matcher = matchMediaBreakpoints(["mobile", "tablet", "desktop"]);
    expect(matcher(undefined)).toBeUndefined();
    expect(
      matcher([
        ["other-breakpoint", 100],
        ["another-breakpoint", 200],
      ])
    ).toBeUndefined();
  });

  test("returns the value of the last matching breakpoint", () => {
    const matcher = matchMediaBreakpoints(["mobile", "tablet"]);
    expect(
      matcher([
        ["mobile", 320],
        ["tablet", 768],
        ["desktop", 1024],
      ])
    ).toBe(768);
  });

  test("preserves explicit undefined-valued tuple overrides at later matching breakpoints", () => {
    const matcher = matchMediaBreakpoints(["base", "tablet", "mobile"]);
    const values: ReadonlyArray<readonly [string, string | undefined]> = [
      ["base", "fade-in"],
      ["mobile", undefined],
    ];
    expect(matcher(values)).toBeUndefined();
  });

  test("preserves value types for mutable and readonly tuple inputs", () => {
    const matcher = matchMediaBreakpoints(["mobile", "tablet", "desktop"]);

    const stringValues: Array<[string, string]> = [["mobile", "small"]];
    const strResult = matcher(stringValues);
    expect(strResult).toBe("small");
    true satisfies IsEqual<string | undefined, typeof strResult>;

    const booleanValues: ReadonlyArray<readonly [string, boolean]> = [
      ["tablet", true],
    ];
    const boolResult = matcher(booleanValues);
    expect(boolResult).toBe(true);
    true satisfies IsEqual<boolean | undefined, typeof boolResult>;

    const objectValues = [["desktop", { width: 1024 }]] as const;
    const objResult = matcher(objectValues);
    expect(objResult).toEqual({ width: 1024 });
    true satisfies IsEqual<
      { readonly width: 1024 } | undefined,
      typeof objResult
    >;
  });
});
