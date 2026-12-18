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
