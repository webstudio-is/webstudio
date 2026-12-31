import { expect, test } from "vitest";
import { constrainNumber } from "./number-field";

test("keeps a nonzero step base and stops at the last valid step", () => {
  const limits = { min: 0.05, max: 1, step: 0.2 };
  expect(constrainNumber(-2, limits)).toBe(0.05);
  expect(constrainNumber(0.24, limits)).toBe(0.25);
  expect(constrainNumber(2, limits)).toBe(0.85);
});

test("supports negative and fine fractional steps without rounding drift", () => {
  expect(constrainNumber(-1.6, { step: 1 })).toBe(-2);
  expect(constrainNumber(0.1 + 0.2, { step: 0.001 })).toBe(0.3);
  expect(constrainNumber(0.0000027, { step: 0.000001 })).toBe(0.000003);
});

test("any step keeps typed precision within bounds", () => {
  const limits = { min: -2, max: 2, step: "any" } as const;
  expect(constrainNumber(1.234567890123456, limits)).toBe(1.234567890123456);
  expect(constrainNumber(3, limits)).toBe(2);
});

test("keeps precise steps, including when a step count exceeds the safe integer range", () => {
  expect(constrainNumber(123456789012345.67, { step: 0.01 })).toBe(
    123456789012345.67
  );
  expect(constrainNumber(Number.MAX_VALUE, { step: 0.1 })).toBe(
    Number.MAX_VALUE
  );
});

test("does not round values below the midpoint up or exceed a precise maximum", () => {
  expect(constrainNumber(0.49999999999999994, { step: 1 })).toBe(0);
  expect(constrainNumber(1, { step: 0.1, max: 0.29999999999999993 })).toBe(0.2);
});

test("steps near numeric overflow stay on a finite step in either direction", () => {
  expect(constrainNumber(Number.MAX_VALUE, { step: 1e308 })).toBe(1e308);
  expect(constrainNumber(-Number.MAX_VALUE, { step: 1e308 })).toBe(-1e308);
});

test("uses a finite bound if no representable step fits", () => {
  expect(constrainNumber(0, { max: -1.5e308, step: 1e308 })).toBe(-1.5e308);
});
