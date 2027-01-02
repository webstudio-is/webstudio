import { expect, test } from "vitest";
import { findExamples, examples, presets } from "./query-input.story-data";

const ids = (value: string) => findExamples(value).matches.map(({ id }) => id);

test("the project preview shows all categories in order and each preset has examples", () => {
  expect(findExamples("in:all ").matches).toEqual(examples);
  expect(new Set(ids("")).size).toBe(examples.length);
  for (const value of presets) {
    expect(ids(value).length, value).toBeGreaterThan(0);
  }
  expect(ids("in:instance token:missing")).toEqual([]);
  expect(ids("in:instance keyframe:fade")).toEqual([]);
  expect(ids("in:instance css-variable:brand")).toEqual([]);
});

test("shared names show all references and a stable ID narrows them", () => {
  expect(ids("in:instance token:container")).toEqual([
    "hero",
    "price-card",
    "footer",
  ]);
  expect(ids("in:instance token:shop-container")).toEqual(["price-card"]);
  expect(
    ids(
      "in:instance token:container variable:price css-variable:--brand keyframe:slideUp,fadeIn prc"
    )
  ).toEqual(["price-card"]);
  expect(ids('in:instance token:"Card, large"')).toEqual(["promo"]);
  expect(ids(String.raw`in:instance token:Card\,\ large`)).toEqual(["promo"]);
});

test("empty quoted text keeps the original order while editing", () => {
  for (const value of ['in:token "', 'in:token ""']) {
    expect(ids(value)).toEqual(ids("in:token"));
  }
});

test("a pasted list finds the same references as repeated filters", () => {
  expect(
    ids('in:instance token:container, "Card, large" keyframe:fadeIn, slideUp')
  ).toEqual(["hero", "price-card", "promo"]);
  expect(ids("in:instance variable:price")).toEqual(["price-card", "subtotal"]);
  expect(ids("in:instance variable:total-price")).toEqual(["subtotal"]);
});

test("duplicate names, duplicate declarations and unused entries are distinct", () => {
  expect(ids("in:token is:duplicate")).toEqual(["layout-container", "wrapper"]);
  expect(ids("in:token duplicate-of:container")).toEqual(["wrapper"]);
  expect(ids("in:token is:unused")).toEqual(["wrapper", "legacy"]);
  expect(ids("in:component action:wrap")).toEqual(["box", "link"]);
  expect(ids("in:component action:convert")).toEqual(["link", "heading"]);
});

test("boolean operators combine terms and grouped filters", () => {
  expect(
    ids("in:instance AND (token:shop-container OR variable:total-price)")
  ).toEqual(["price-card", "subtotal"]);
  expect(ids("in:component AND (action:wrap OR action:convert)")).toEqual([
    "box",
    "link",
    "heading",
  ]);
  expect(ids("in:instance AND (Hero OR Footer)")).toEqual(["hero", "footer"]);
  expect(ids("in:all in:instance AND (Hero OR Footer)")).toEqual([
    "hero",
    "footer",
  ]);
  expect(
    ids("in:instance AND token:shop-container OR in:component AND action:wrap")
  ).toEqual(["box", "link", "price-card"]);
  expect(
    ids("in:instance AND token:container AND token:shop-container")
  ).toEqual(["price-card"]);
  expect(ids("in:instance AND token:container,shop-container")).toEqual([
    "hero",
    "price-card",
    "footer",
  ]);
});
