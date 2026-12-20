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

test("parse nested state selectors and comma selector lists inside @media", () => {
  expect(css`
    animation-duration: 200ms;
    &[data-state="open"] {
      animation-name: fade-in;
    }
    &[data-state="closed"] {
      animation-name: fade-out;
    }
    @media (prefers-reduced-motion: reduce) {
      &[data-state="open"],
      &[data-state="closed"] {
        animation-name: none;
      }
      &[data-state="open"][data-side="top"],
      &[data-state="closed"]:hover,
      &[data-state="closed"]::before {
        animation-name: none;
      }
    }
  `).toEqual([
    {
      property: "animation-duration",
      value: { type: "unit", unit: "ms", value: 200 },
    },
    {
      state: '[data-state="open"]',
      property: "animation-name",
      value: { type: "unparsed", value: "fade-in" },
    },
    {
      state: '[data-state="closed"]',
      property: "animation-name",
      value: { type: "unparsed", value: "fade-out" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: '[data-state="open"]',
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: '[data-state="closed"]',
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: '[data-state="open"][data-side="top"]',
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: '[data-state="closed"]:hover',
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: '[data-state="closed"]::before',
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
  ]);
});

test("deduplicates & base declarations and preserves descendant & selectors inside @media", () => {
  expect(css`
    @media (prefers-reduced-motion: reduce) {
      animation-name: fade-in;
      & {
        animation-name: none;
      }
      & a,
      & > span:hover {
        animation-name: none;
      }
    }
  `).toEqual([
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: " a",
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
    {
      breakpoint: "(prefers-reduced-motion:reduce)",
      state: " > span:hover",
      property: "animation-name",
      value: { type: "keyword", value: "none" },
    },
  ]);
});

test("preserves state for non-& pseudo-element selectors in selector lists", () => {
  expect(css`
    &:hover,
    ::before,
    .icon::after {
      color: red;
    }
  `).toEqual([
    {
      state: ":hover",
      property: "color",
      value: { type: "keyword", value: "red" },
    },
    {
      state: "::before",
      property: "color",
      value: { type: "keyword", value: "red" },
    },
    {
      state: "::after",
      property: "color",
      value: { type: "keyword", value: "red" },
    },
  ]);
});
