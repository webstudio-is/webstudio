import { expect, test } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
import {
  animationAction,
  animationKeyframe,
  createAnimationActionInput,
} from "./animation-schema";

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
