import { describe, expect, test } from "vitest";
import type { IsEqual } from "type-fest";
import {
  createAnimationBreakpointMatcher,
  getInitialAnimationValues,
  getTagFromProps,
  getPropRowField,
  projectObjectProps,
  matchMediaBreakpoints,
  tagProperty,
} from "./runtime";

test("provides initial progress without inventing an active iteration", () => {
  const values = getInitialAnimationValues({
    type: "scroll",
    animations: [
      { name: "Normal", timing: {}, keyframes: [] },
      { name: "Reverse", timing: { direction: "reverse" }, keyframes: [] },
      {
        name: "Fractional",
        timing: { direction: "alternate", iterationStart: 1.25 },
        keyframes: [],
      },
      {
        name: "Eased",
        timing: { iterationStart: 0.25, easing: "ease-in" },
        keyframes: [],
      },
    ],
  });
  expect(values.Normal.progress).toBe(0);
  expect(values.Reverse.progress).toBe(1);
  expect(values.Fractional.progress).toBe(0.75);
  expect(values.Eased.progress).toBe(0);
  expect(values.Normal.currentIteration).toBeUndefined();
  expect(values.Reverse.currentIteration).toBeUndefined();
});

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
  expect(getPropRowField("item-list-a-b_C3-value", "item-list")).toEqual({
    namespace: "item-list",
    prefix: "item-list-a-b_C3-",
    field: "value",
  });
  for (const name of [
    "item-a-title",
    "item-value",
    "item--value",
    "item-a!b-value",
    "item-a-",
    "item-a-field/other",
  ]) {
    expect(getPropRowField(name, "item")).toBeUndefined();
  }
});

test("projects nested properties without interpreting keys or mutating bound objects", () => {
  const values = new Map<string, unknown>([
    ["settings-a-path", ["a.b", "a/b", "__proto__", "constructor", "a-b"]],
    ["settings-a-value", 0],
    ["settings-b-path", ["a.b", "sibling"]],
    ["settings-b-value", false],
    ["settings-c-path", ["other", "title"]],
    ["settings-c-value", "nested"],
    ["other-attribute-name", "unrelated"],
  ]);
  const project = () =>
    projectObjectProps({
      values,
      metas: {
        settings: {
          type: "object",
          control: "object",
          required: false,
          properties: {},
        },
      },
      render: Object.fromEntries,
    });
  const result = project();
  expect(Object.fromEntries(result)).toEqual({
    settings: {
      "a.b": {
        "a/b": { ["__proto__"]: { constructor: { "a-b": 0 } } },
        sibling: false,
      },
      other: { title: "nested" },
    },
    "other-attribute-name": "unrelated",
  });
  const bound = Object.freeze({ original: true });
  values.set("settings-d-path", ["a.b"]);
  values.set("settings-d-value", bound);
  expect(project().get("settings")).toEqual({
    "a.b": bound,
    other: { title: "nested" },
  });
  values.set("settings", bound);
  expect(project().get("settings")).toBe(bound);
  expect(values.has("settings-a-value")).toBe(true);
});

test("projects explicit empty objects and omits unset leaves", () => {
  const values = new Map<string, unknown>();
  const project = () =>
    Object.fromEntries(
      projectObjectProps({
        metas: {
          settings: {
            type: "object",
            control: "object",
            properties: {},
            required: false,
          },
        },
        values,
        render: Object.fromEntries,
      })
    );
  expect(project()).toEqual({});
  values.set("settings-a-path", []);
  expect(project()).toEqual({ settings: {} });
  values.set("settings-b-path", ["nested"]);
  values.set("settings-b-object", true);
  values.set("settings-c-path", ["unset"]);
  expect(project()).toEqual({ settings: { nested: {} } });
  values.set("settings-d-path", ["nested", "text"]);
  values.set("settings-d-value", "Hello");
  values.delete("settings-a-path");
  values.delete("settings-b-object");
  expect(project()).toEqual({ settings: { nested: { text: "Hello" } } });
});

test("uses literal paths and leaves unrelated attributes alone", () => {
  const values = new Map<string, unknown>([
    ["settings-a-name", "unrelated/key"],
    ["settings-a-path", ["actual/key"]],
    ["settings-a-value", 1],
  ]);
  const projected = projectObjectProps({
    metas: {
      settings: {
        type: "object",
        control: "object",
        required: false,
        properties: {},
      },
    },
    values,
    render: Object.fromEntries,
  });
  expect(projected.get("settings")).toEqual({
    "actual/key": 1,
  });
  expect(projected.get("settings-a-name")).toBe("unrelated/key");
});

test("matches the longest declared namespace before parsing row IDs", () => {
  const object = {
    type: "object",
    control: "object",
    properties: {},
    required: false,
  } as const;
  const values = new Map<string, unknown>([
    ["media_settings-a-path", ["media"]],
    ["media_settings-a-value", true],
    ["settings2-a-path", ["number"]],
    ["settings2-a-value", 2],
    ["data-options-a-b-path", ["long"]],
    ["data-options-a-b-value", "nested"],
    ["data-a-path", ["short"]],
    ["data-a-value", "root"],
  ]);
  const projected = projectObjectProps({
    metas: {
      data: object,
      "data-options": object,
      settings2: object,
      media_settings: object,
    },
    values,
    render: Object.fromEntries,
  });
  expect(Object.fromEntries(projected)).toEqual({
    data: { short: "root" },
    "data-options": { long: "nested" },
    settings2: { number: 2 },
    media_settings: { media: true },
  });
});

test("keeps explicitly declared scalar props separate and respects the first row", () => {
  const values = new Map<string, unknown>([
    ["settings-a-path", ["shadowed"]],
    ["settings-a-value", 8],
    ["settings-b-path", ["cost"]],
    ["settings-b-value", 12],
    ["settings-c-path", ["cost"]],
    ["settings-c-value", 13],
  ]);
  const projected = projectObjectProps({
    metas: {
      settings: {
        type: "object",
        control: "object",
        required: false,
        properties: {},
      },
      "settings-a-value": {
        type: "number",
        control: "number",
        required: false,
      },
    },
    values,
    render: Object.fromEntries,
  });
  expect(Object.fromEntries(projected)).toEqual({
    "settings-a-value": 8,
    settings: { cost: 12 },
  });
});
