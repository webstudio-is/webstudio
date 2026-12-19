import { expect, test } from "vitest";
import { css } from "./css";

test("parse css", () => {
  expect(css`
    color: red;
  `).toEqual([
    {
      property: "color",
      value: { type: "keyword", value: "red" },
    },
  ]);
});

test("support interpolations in local styles", () => {
  expect(css`
    color: ${"red"};
  `).toEqual([
    {
      property: "color",
      value: { type: "keyword", value: "red" },
    },
  ]);
});

test("parse @keyframes blocks before and after declarations inside css templates", () => {
  expect(css`
    @keyframes fade-in {
      0% {
        opacity: 0;
      }
      100% {
        opacity: 1;
      }
    }
    animation-name: fade-in;
  `).toEqual([
    {
      property: "animation-name",
      value: { type: "unparsed", value: "fade-in" },
    },
    {
      property: "@keyframes fade-in",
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
  ]);
});
