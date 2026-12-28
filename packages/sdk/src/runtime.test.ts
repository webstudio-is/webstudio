import { describe, expect, test } from "vitest";
import type { IsEqual } from "type-fest";
import {
  createAnimationBreakpointMatcher,
  getTagFromProps,
  getPropRowField,
  matchMediaBreakpoints,
  tagProperty,
} from "./runtime";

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

describe("createAnimationBreakpointMatcher", () => {
  const baseStops = [{ offset: 0, prop: "translate" }];
  const reducedStops = [{ offset: 0, prop: "opacity" }];
  const globalKeyframes = {
    hero: [
      ["base", baseStops],
      ["reduced", reducedStops],
    ] as const,
    baseOnly: [["base", baseStops]] as const,
  };

  test.each(["constructor", "toString", "__proto__"])(
    "resolves only own keyframe entries for %s",
    (keyframeName) => {
      for (const prefersReducedMotion of [true, false]) {
        const matcher = createAnimationBreakpointMatcher({
          matchingBreakpointIds: prefersReducedMotion
            ? ["base", "reduced"]
            : ["base"],
          reducedMotionBreakpointIds: new Set(["reduced"]),
          prefersReducedMotion,
        });
        const animation = { keyframes: [], keyframeName };
        expect(matcher.resolveKeyframes(animation, {})).toBeUndefined();
        expect(
          matcher.resolveKeyframes(animation, {
            [keyframeName]: globalKeyframes.hero,
          })
        ).toBe(prefersReducedMotion ? reducedStops : baseStops);
      }
    }
  );
  test("resolves enabled state and keyframes consistently for normal and reduced-motion modes", () => {
    const normal = createAnimationBreakpointMatcher({
      matchingBreakpointIds: ["base", "mobile"],
      reducedMotionBreakpointIds: new Set(["reduced"]),
      prefersReducedMotion: false,
    });
    expect(normal.isEnabled(undefined)).toBeUndefined();
    expect(
      normal.isEnabled([
        ["base", false],
        ["reduced", true],
      ])
    ).toBe(false);
    expect(
      normal.resolveKeyframes(
        { keyframeName: "hero", keyframes: [] },
        globalKeyframes
      )
    ).toBe(baseStops);

    const reduced = createAnimationBreakpointMatcher({
      matchingBreakpointIds: ["base", "mobile", "reduced"],
      reducedMotionBreakpointIds: new Set(["reduced"]),
      prefersReducedMotion: true,
    });
    // Off by default under reduced motion
    expect(reduced.isEnabled(undefined, false)).toBe(false);
    expect(
      reduced.resolveKeyframes({ keyframes: baseStops }, globalKeyframes)
    ).toBeUndefined();
    expect(
      reduced.resolveKeyframes(
        { keyframeName: "baseOnly", keyframes: [] },
        globalKeyframes
      )
    ).toBeUndefined();

    // Global Root reduced-motion variant opts in and replaces base stops
    expect(reduced.isEnabled(undefined, true)).toBe(true);
    expect(
      reduced.resolveKeyframes(
        { keyframeName: "hero", keyframes: [] },
        globalKeyframes
      )
    ).toBe(reducedStops);

    // Explicit false at reduce or base wins over Global Root reduced variant
    expect(reduced.isEnabled([["reduced", false]], true)).toBe(false);
    expect(
      reduced.resolveKeyframes(
        { keyframeName: "hero", enabled: [["reduced", false]], keyframes: [] },
        globalKeyframes
      )
    ).toBeUndefined();
    expect(reduced.isEnabled([["base", false]], true)).toBe(false);
    expect(
      reduced.resolveKeyframes(
        { keyframeName: "hero", enabled: [["base", false]], keyframes: [] },
        globalKeyframes
      )
    ).toBeUndefined();

    // Reduce-only inline entry runs under reduced motion
    expect(
      reduced.isEnabled([
        ["base", false],
        ["reduced", true],
      ])
    ).toBe(true);
    expect(
      reduced.resolveKeyframes(
        {
          enabled: [
            ["base", false],
            ["reduced", true],
          ],
          keyframes: reducedStops,
        },
        globalKeyframes
      )
    ).toBe(reducedStops);
  });
});

test("identifies a repeated prop without splitting hyphenated row IDs", () => {
  expect(getPropRowField("item-a-b_C3-title")).toEqual({
    namespace: "item",
    prefix: "item-a-b_C3-",
    field: "title",
  });
  for (const name of [
    "item-title",
    "item--title",
    "item-a!b-title",
    "item-a-",
    "item-a-field/other",
  ]) {
    expect(getPropRowField(name)).toBeUndefined();
  }
});
