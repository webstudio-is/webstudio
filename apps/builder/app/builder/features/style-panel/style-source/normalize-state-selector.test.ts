import { expect, test } from "vitest";
import { validateSelector } from "@webstudio-is/css-data";
import { normalizeStateSelector } from "./normalize-state-selector";

test.each([
  ["[a=123]", '[a="123"]'],
  ["[a=00123]", '[a="00123"]'],
  ["[a=-12.5]", '[a="-12.5"]'],
  ["[a=123px]", '[a="123px"]'],
  ["[a=50%]", '[a="50%"]'],
  ["[a=hello]", '[a="hello"]'],
  ["[a~=123 i]", '[a~="123" i]'],
  ["[a|=123 s]", '[a|="123" s]'],
  ["[a^=123][b$=456][c*=789]", '[a^="123"][b$="456"][c*="789"]'],
  [String.raw`[a=hello\ world]`, '[a="hello world"]'],
  [String.raw`[a=foo\"bar]`, String.raw`[a="foo\"bar"]`],
  [":not([a=00123]):hover > [b=abc]", ':not([a="00123"]):hover > [b="abc"]'],
])("normalizes %s without changing its value", (input, expected) => {
  expect(normalizeStateSelector(input)).toBe(expected);
  expect(validateSelector(expected).success).toBe(true);
  expect(normalizeStateSelector(expected)).toBe(expected);
});

test.each([
  ":hover",
  "[a]",
  '[a="123"]',
  "[a='123']",
  '[a="[b=123]"]',
  "[a=]",
  "[a=two words]",
  "[a=123",
  "[a==123]",
  "[a=123 unknown]",
])(
  "preserves quoted values and leaves ambiguous syntax for validation: %s",
  (input) => {
    expect(normalizeStateSelector(input)).toBe(input);
  }
);
