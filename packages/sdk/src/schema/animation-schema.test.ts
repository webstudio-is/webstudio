import { expect, test } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
import { createAnimationActionInput } from "./animation-schema";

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

test("accepts infinitely repeating view animations", () => {
  const animationActionInput = createAnimationActionInput({ parseCssValue });

  expect(
    animationActionInput.parse({
      type: "view",
      animations: [
        {
          timing: {
            duration: { type: "unit", value: 11, unit: "s" },
            iterations: "infinite",
          },
          keyframes: [
            { styles: { transform: "translateX(0%)" } },
            { styles: { transform: "translateX(-50%)" } },
          ],
        },
      ],
    })
  ).toMatchObject({
    type: "view",
    animations: [
      {
        timing: {
          duration: { type: "unit", value: 11, unit: "s" },
          iterations: "infinite",
        },
        keyframes: [
          {
            styles: {
              transform: parseCssValue("transform", "translateX(0%)"),
            },
          },
          {
            styles: {
              transform: parseCssValue("transform", "translateX(-50%)"),
            },
          },
        ],
      },
    ],
  });
});
