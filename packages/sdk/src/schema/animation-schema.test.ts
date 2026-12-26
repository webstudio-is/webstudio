import { getAnimationEntryIndex } from "../runtime";
import { expect, test } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
import {
  animationAction,
  animationKeyframe,
  collectGlobalRootAnimationKeyframes,
  collectKeyframeNamesInAnimationAction,
  convertKeyframesValueToAnimationKeyframes,
  countKeyframeReferencesInAnimationAction,
  createAnimationActionInput,
  renameKeyframeNamesInAnimationAction,
  ROOT_INSTANCE_ID,
  toRuntimeBreakpoints,
} from "../index";

test("accepts nonnegative scroll smoothing times and CSS variables", () => {
  const input = createAnimationActionInput({ parseCssValue });
  const parse = (smoothing: unknown) =>
    input.safeParse({
      type: "scroll",
      animations: [{ timing: { smoothing } }],
    });
  for (const smoothing of [
    { type: "unit", value: 0, unit: "ms" },
    { type: "unit", value: 0.3, unit: "s" },
    { type: "var", value: "lag" },
  ]) {
    expect(parse(smoothing).data?.animations[0].timing).toEqual({ smoothing });
  }
  for (const value of [-1, Infinity, NaN]) {
    expect(parse({ type: "unit", value, unit: "ms" }).success).toBe(false);
  }
  expect(parse({ type: "unit", value: 12, unit: "px" }).success).toBe(false);
});

test("normalizes authored animation actions", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  expect(
    animationActionInput.parse({
      type: "scroll",
      animations: [
        {
          keyframes: [
            {
              styles: {
                transform: "translateX(-75%)",
              },
            },
          ],
        },
      ],
    })
  ).toEqual({
    type: "scroll",
    animations: [
      {
        timing: {},
        keyframes: [
          {
            styles: {
              transform: parseCssValue("transform", "translateX(-75%)"),
            },
          },
        ],
      },
    ],
  });
});

test("preserves optional per-keyframe easing distinct from effect-level timing easing", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  const normalized = animationActionInput.parse({
    type: "view",
    animations: [
      {
        timing: {
          easing: "ease-out",
        },
        keyframes: [
          {
            offset: 0,
            easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            styles: {
              opacity: "0",
            },
          },
          {
            offset: 0.5,
            easing: "steps(4, end)",
            styles: {
              opacity: "0.5",
            },
          },
          {
            offset: 1,
            styles: {
              opacity: "1",
            },
          },
        ],
      },
    ],
  });

  expect(normalized).toEqual({
    type: "view",
    animations: [
      {
        timing: {
          easing: "ease-out",
        },
        keyframes: [
          {
            offset: 0,
            easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            styles: {
              opacity: parseCssValue("opacity", "0"),
            },
          },
          {
            offset: 0.5,
            easing: "steps(4, end)",
            styles: {
              opacity: parseCssValue("opacity", "0.5"),
            },
          },
          {
            offset: 1,
            styles: {
              opacity: parseCssValue("opacity", "1"),
            },
          },
        ],
      },
    ],
  });
  expect("easing" in normalized.animations[0].keyframes[2]).toBe(false);
  expect(animationAction.parse(normalized)).toEqual(normalized);
});

test("validates optional keyframe easing type and preserves omission", () => {
  const omitted = animationKeyframe.parse({ styles: {} });
  expect(omitted).toEqual({ styles: {} });
  expect("easing" in omitted).toBe(false);

  expect(
    animationKeyframe.parse({ offset: 0, easing: "ease-in", styles: {} })
  ).toEqual({ offset: 0, easing: "ease-in", styles: {} });

  expect(
    animationKeyframe.safeParse({ offset: 0, easing: 123, styles: {} }).success
  ).toBe(false);
});

test("strips final-stop easing before validating while still rejecting invalid timing or non-final easing", () => {
  const animationActionInput = createAnimationActionInput({
    parseCssValue,
    isValidEasingValue: (value) => value === "ease-in" || value === "linear",
  });

  const normalized = animationActionInput.parse({
    type: "view",
    animations: [
      {
        timing: { easing: " linear " },
        keyframes: [
          { offset: 0, easing: " ease-in ", styles: { opacity: "0" } },
          { offset: 1, easing: "invalid-final-stop", styles: { opacity: "1" } },
        ],
      },
    ],
  });
  expect(normalized.animations[0].timing.easing).toBe("linear");
  expect(normalized.animations[0].keyframes[0].easing).toBe("ease-in");
  expect("easing" in normalized.animations[0].keyframes[1]).toBe(false);

  const emptyFinal = animationActionInput.parse({
    type: "view",
    animations: [
      {
        keyframes: [
          { offset: 0, styles: {} },
          { offset: 1, easing: "", styles: {} },
        ],
      },
    ],
  });
  expect("easing" in emptyFinal.animations[0].keyframes[1]).toBe(false);

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          keyframes: [
            { offset: 0, easing: "invalid-stop", styles: {} },
            { offset: 1, styles: {} },
          ],
        },
      ],
    }).success
  ).toBe(false);

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          timing: { easing: "invalid-timing" },
          keyframes: [
            { offset: 0, styles: {} },
            { offset: 1, styles: {} },
          ],
        },
      ],
    }).success
  ).toBe(false);
});

test("rejects @keyframes sentinels and keyframes values inside animation keyframe styles", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          keyframes: [
            {
              styles: {
                "@keyframes fadeIn": "0% { opacity: 0 }",
              },
            },
          ],
        },
      ],
    }).success
  ).toBe(false);

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          keyframes: [
            {
              styles: {
                "@keyframes fadeIn": {
                  type: "keyword",
                  value: "none",
                },
              },
            },
          ],
        },
      ],
    }).success
  ).toBe(false);

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          keyframes: [
            {
              styles: {
                opacity: {
                  type: "keyframes",
                  value: [],
                },
              },
            },
          ],
        },
      ],
    }).success
  ).toBe(false);
});

test("supports Global Root keyframeName references with backward-compatible empty keyframes default", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  const parsed = animationActionInput.parse({
    type: "view",
    animations: [
      {
        keyframeName: "  fade-up  ",
        timing: { fill: "both" },
      },
    ],
  });

  expect(parsed).toEqual({
    type: "view",
    animations: [
      {
        keyframeName: "fade-up",
        timing: { fill: "both" },
        keyframes: [],
      },
    ],
  });

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ keyframeName: "none" }],
    }).success
  ).toBe(false);

  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ keyframeName: "invalid name" }],
    }).success
  ).toBe(false);

  expect(Array.from(collectKeyframeNamesInAnimationAction(parsed))).toEqual([
    "fade-up",
  ]);
  expect(countKeyframeReferencesInAnimationAction(parsed, "fade-up")).toBe(1);
  expect(
    renameKeyframeNamesInAnimationAction(
      parsed,
      new Map([["fade-up", "slide-up"]])
    )
  ).toEqual({
    type: "view",
    animations: [
      {
        keyframeName: "slide-up",
        timing: { fill: "both" },
        keyframes: [],
      },
    ],
  });
});

test("resolves implicit offsets before ordering Global Root stops and discarding final easing", () => {
  const stop = (value: string, offset?: number) => ({
    offset,
    styles: { animationTimingFunction: { type: "keyword" as const, value } },
  });
  const converted = convertKeyframesValueToAnimationKeyframes({
    type: "keyframes",
    value: [stop("ease-out", 1), stop("linear"), stop("ease-in", 0)],
  });
  expect(converted).toEqual([
    { offset: 0, easing: "ease-in", styles: {} },
    { offset: 0.5, easing: "linear", styles: {} },
    { offset: 1, styles: {} },
  ]);
});
test("converts Global Root KeyframesValue to WAAPI AnimationKeyframe[] mapping per-stop animation-timing-function to easing", () => {
  const converted = convertKeyframesValueToAnimationKeyframes({
    type: "keyframes",
    value: [
      {
        offset: 0,
        styles: {
          opacity: { type: "unit", unit: "number", value: 0 },
          animationTimingFunction: { type: "keyword", value: "ease-in" },
        },
      },
      {
        offset: 0.5,
        styles: {
          opacity: { type: "unit", unit: "number", value: 0.6 },
          "animation-timing-function": {
            type: "unparsed",
            value: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit", unit: "number", value: 1 },
          "animation-timing-function": { type: "keyword", value: "ease-out" },
        },
      },
    ],
  });

  expect(converted).toEqual([
    {
      offset: 0,
      easing: "ease-in",
      styles: { opacity: { type: "unit", unit: "number", value: 0 } },
    },
    {
      offset: 0.5,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      styles: { opacity: { type: "unit", unit: "number", value: 0.6 } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: 1 } },
    },
  ]);
});

test("collectGlobalRootAnimationKeyframes orders breakpoints by compareMedia, omits hidden declarations, and excludes non-root sources", () => {
  const breakpoints = new Map([
    ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ["base", { id: "base", label: "Base" }],
    ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
    [
      "coarse",
      { id: "coarse", label: "Coarse", condition: "(pointer: coarse)" },
    ],
  ]);
  const styleSources = new Map([
    ["root-local", { id: "root-local", type: "local" as const }],
    ["other-local", { id: "other-local", type: "local" as const }],
  ]);
  const styleSourceSelections = new Map([
    [
      ROOT_INSTANCE_ID,
      { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
    ],
    ["box-1", { instanceId: "box-1", values: ["other-local"] }],
  ]);

  const result = collectGlobalRootAnimationKeyframes({
    breakpoints,
    styleSources,
    styleSourceSelections,
    styles: [
      {
        styleSourceId: "root-local",
        breakpointId: "desktop",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      {
        styleSourceId: "root-local",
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
      },
      {
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          hidden: true,
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "coarse",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      {
        styleSourceId: "other-local",
        breakpointId: "base",
        property: "@keyframes ignoredNonRoot",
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
      },
    ],
  });

  expect(Object.keys(result)).toEqual(["fadeIn"]);
  // compareMedia order: base -> condition (coarse) -> maxWidth (omitted because hidden) -> minWidth (desktop)
  expect(result.fadeIn.map(([bpId]) => bpId)).toEqual([
    "base",
    "coarse",
    "desktop",
  ]);
});

test("toRuntimeBreakpoints normalizes bare feature conditions, orders reduced-motion breakpoints after width breakpoints, and sets reducedMotion only for reduce breakpoints", () => {
  const result = toRuntimeBreakpoints([
    { id: "mobile", maxWidth: 767 },
    { id: "bare-hover", condition: "hover:hover" },
    { id: "bare-rm", condition: "prefers-reduced-motion:reduce" },
    {
      id: "negated-no-pref-rm",
      condition: "not (prefers-reduced-motion: no-preference)",
    },
    {
      id: "no-pref",
      condition: "(prefers-reduced-motion: no-preference)",
    },
    {
      id: "compound-rm",
      condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
    },
    {
      id: "mixed-rm",
      condition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
    },
    { id: "paren", condition: "(pointer: coarse)" },
    {
      id: "logical",
      condition: "prefers-color-scheme:dark and (hover: hover)",
    },
    { id: "list", condition: "(hover: hover), (pointer: fine)" },
    { id: "negated", condition: "not (hover: none)" },
    { id: "base" },
  ]);

  expect(result[0]).toEqual({ id: "base" });
  const ids = result.map((bp) => bp.id);
  expect(ids.indexOf("mobile")).toBeLessThan(ids.indexOf("bare-rm"));
  expect(ids.indexOf("bare-rm")).toBeLessThan(ids.indexOf("compound-rm"));
  expect(ids.indexOf("negated-no-pref-rm")).toBeLessThan(
    ids.indexOf("compound-rm")
  );
  expect(ids.indexOf("no-pref")).toBeLessThan(ids.indexOf("bare-rm"));
  expect(ids.indexOf("mixed-rm")).toBeLessThan(ids.indexOf("mobile"));
  const byId = new Map(result.map((bp) => [bp.id, bp]));
  expect(byId.get("bare-hover")).toEqual({
    id: "bare-hover",
    condition: "all and (hover:hover)",
  });
  expect(byId.get("no-pref")).toEqual({
    id: "no-pref",
    condition: "(prefers-reduced-motion: no-preference)",
  });
  expect(byId.get("mixed-rm")).toEqual({
    id: "mixed-rm",
    condition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
  });
  expect(byId.get("bare-rm")).toEqual({
    id: "bare-rm",
    condition: "all and (prefers-reduced-motion:reduce)",
    reducedMotion: "unconditional",
  });
  expect(byId.get("negated-no-pref-rm")).toEqual({
    id: "negated-no-pref-rm",
    condition: "not (prefers-reduced-motion: no-preference)",
    reducedMotion: "unconditional",
  });
  expect(byId.get("compound-rm")).toEqual({
    id: "compound-rm",
    condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
    reducedMotion: "conditional",
  });
  for (const nonReducedId of [
    "base",
    "mobile",
    "bare-hover",
    "no-pref",
    "mixed-rm",
    "paren",
    "logical",
    "list",
    "negated",
  ]) {
    expect("reducedMotion" in (byId.get(nonReducedId) ?? {})).toBe(false);
  }
  expect(byId.get("paren")?.condition).toBe("(pointer: coarse)");
  expect(byId.get("logical")?.condition).toBe(
    "(prefers-color-scheme:dark) and (hover:hover)"
  );
  expect(byId.get("list")?.condition).toBe("(hover: hover), (pointer: fine)");
  expect(byId.get("negated")?.condition).toBe("not (hover: none)");
});

test("collectGlobalRootAnimationKeyframes orders pure reduced-motion variants after width breakpoints and omits hidden ones", () => {
  const breakpoints = new Map([
    ["base", { id: "base", label: "Base" }],
    ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    [
      "reduced",
      {
        id: "reduced",
        label: "Reduced",
        condition: "prefers-reduced-motion:reduce",
      },
    ],
    [
      "desktop-reduced",
      {
        id: "desktop-reduced",
        label: "Desktop Reduced",
        condition: "(min-width: 1280px) and (prefers-reduced-motion: reduce)",
      },
    ],
    [
      "hidden-reduced",
      {
        id: "hidden-reduced",
        label: "Hidden Reduced",
        condition: "(max-width: 480px) and (prefers-reduced-motion: reduce)",
      },
    ],
  ]);
  const styleSources = new Map([
    ["root-local", { id: "root-local", type: "local" as const }],
  ]);
  const styleSourceSelections = new Map([
    [
      ROOT_INSTANCE_ID,
      { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
    ],
  ]);

  const stop = (opacity: number) => ({
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: {
            type: "unit" as const,
            unit: "number" as const,
            value: opacity,
          },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  });

  const result = collectGlobalRootAnimationKeyframes({
    breakpoints,
    styleSources,
    styleSourceSelections,
    styles: [
      {
        styleSourceId: "root-local",
        breakpointId: "reduced",
        property: "@keyframes hero",
        value: stop(0.5),
      },
      {
        styleSourceId: "root-local",
        breakpointId: "desktop-reduced",
        property: "@keyframes hero",
        value: stop(0.75),
      },
      {
        styleSourceId: "root-local",
        breakpointId: "hidden-reduced",
        property: "@keyframes hero",
        value: { ...stop(0.9), hidden: true },
      },
      {
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes hero",
        value: stop(0.25),
      },
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes hero",
        value: stop(0),
      },
    ],
  });

  expect(result.hero.map(([bpId]) => bpId)).toEqual([
    "base",
    "mobile",
    "reduced",
    "desktop-reduced",
  ]);
});

test("validates optional WAAPI timing direction, endDelay, iterationStart, composite and per-keyframe composite while preserving omitted defaults", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  const omitted = animationAction.parse({
    type: "view",
    animations: [{ timing: {}, keyframes: [{ styles: {} }] }],
  });
  expect("direction" in omitted.animations[0].timing).toBe(false);
  expect("endDelay" in omitted.animations[0].timing).toBe(false);
  expect("iterationStart" in omitted.animations[0].timing).toBe(false);
  expect("composite" in omitted.animations[0].timing).toBe(false);
  expect("composite" in omitted.animations[0].keyframes[0]).toBe(false);

  const parsed = animationActionInput.parse({
    type: "scroll",
    animations: [
      {
        timing: {
          direction: "alternate-reverse",
          endDelay: { type: "unit", value: 250, unit: "ms" },
          iterationStart: 0.5,
          composite: "add",
        },
        keyframes: [
          {
            offset: 0,
            easing: "ease-in",
            composite: "accumulate",
            styles: { opacity: "0" },
          },
          {
            offset: 1,
            easing: "ignored-final",
            composite: "add",
            styles: { opacity: "1" },
          },
        ],
      },
      {
        timing: {
          direction: "reverse",
          endDelay: { type: "var", value: "end-delay" },
          iterationStart: 0,
          composite: "accumulate",
        },
        keyframes: [
          { offset: 0, composite: "auto", styles: {} },
          { offset: 1, composite: "replace", styles: {} },
        ],
      },
    ],
  });

  expect(parsed.animations[0].timing).toEqual({
    direction: "alternate-reverse",
    endDelay: { type: "unit", value: 250, unit: "ms" },
    iterationStart: 0.5,
    composite: "add",
  });
  expect(parsed.animations[0].keyframes[0]).toEqual({
    offset: 0,
    easing: "ease-in",
    composite: "accumulate",
    styles: { opacity: { type: "unit", unit: "number", value: 0 } },
  });
  // Final-stop easing is stripped, but final-stop composite is preserved
  expect(parsed.animations[0].keyframes[1]).toEqual({
    offset: 1,
    composite: "add",
    styles: { opacity: { type: "unit", unit: "number", value: 1 } },
  });
  expect(parsed.animations[1].timing).toEqual({
    direction: "reverse",
    endDelay: { type: "var", value: "end-delay" },
    iterationStart: 0,
    composite: "accumulate",
  });
  expect(parsed.animations[1].keyframes[0].composite).toBe("auto");
  expect(parsed.animations[1].keyframes[1].composite).toBe("replace");
  expect(animationAction.parse(parsed)).toEqual(parsed);

  // Invalid values rejected
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ timing: { direction: "backwards" }, keyframes: [] }],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ timing: { iterationStart: -0.1 }, keyframes: [] }],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ timing: { iterationStart: Number.NaN }, keyframes: [] }],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        { timing: { iterationStart: Number.POSITIVE_INFINITY }, keyframes: [] },
      ],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [{ timing: { composite: "auto" }, keyframes: [] }],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        { timing: {}, keyframes: [{ composite: "invalid", styles: {} }] },
      ],
    }).success
  ).toBe(false);
  expect(
    animationActionInput.safeParse({
      type: "view",
      animations: [
        {
          timing: { endDelay: { type: "unit", value: 100, unit: "px" } },
          keyframes: [],
        },
      ],
    }).success
  ).toBe(false);
});

test("preserves duplicate names in saved actions but rejects new duplicates", () => {
  const input = createAnimationActionInput({ parseCssValue });
  const animation = { name: "Fade", timing: {}, keyframes: [] };
  const duplicate = {
    type: "view",
    animations: [animation, { ...animation, name: " Fade " }],
  };
  expect(animationAction.parse(duplicate)).toEqual(duplicate);
  expect(input.safeParse(duplicate).error?.issues[0]).toMatchObject({
    path: ["animations", 1, "name"],
    message: "An animation with this name already exists in this group.",
  });
  expect(
    input.safeParse({
      type: "scroll",
      animations: [animation, { name: "fade" }, {}, { name: " " }, {}],
    }).success
  ).toBe(true);
});

test("resolves animation names before breakpoint filtering and defaults to the first", () => {
  const action = animationAction.parse({
    type: "scroll",
    animations: [
      { name: "Intro", timing: {}, keyframes: [] },
      {
        name: " Outro ",
        enabled: [["base", false]],
        timing: {},
        keyframes: [],
      },
    ],
  });
  expect(getAnimationEntryIndex(action.animations, "Outro")).toBe(1);
  expect(getAnimationEntryIndex(action.animations, "missing")).toBe(0);
  expect(getAnimationEntryIndex(action.animations, undefined)).toBe(0);
});
