import { describe, expect, test, vi } from "vitest";
import { easingKeywords, isValidSingleEasingValue } from "./easing-validation";

describe("easing validation", () => {
  test("easingKeywords includes standard easing keywords and excludes CSS-wide keywords", () => {
    for (const keyword of [
      "ease",
      "ease-in",
      "ease-out",
      "ease-in-out",
      "linear",
      "step-start",
      "step-end",
    ]) {
      expect(easingKeywords.has(keyword)).toBe(true);
    }

    for (const wide of [
      "inherit",
      "initial",
      "unset",
      "revert",
      "revert-layer",
    ]) {
      expect(easingKeywords.has(wide)).toBe(false);
    }
  });

  test("validates keywords, comments, lists, and malformed token streams", () => {
    for (const valid of [
      "ease",
      "ease-out",
      "linear",
      "step-end",
      "ease /**/",
      "linear(0, 1) /**/",
    ]) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }

    for (const invalid of [
      "",
      "   ",
      "not-an-easing",
      "inherit",
      "initial",
      "unset",
      "revert",
      "ease, linear",
      "bogus(var(--x))",
      "rgb(from red r g b)",
      "var(--ease",
      'var(--ease, "unterminated)',
      "var(--ease, 'unterminated",
      "var(--ease, /* unclosed",
      "ease /*/",
      "linear(0, 1) /*/",
      "cubic-bezier(calc(var(--a) + 1), 0, 0.8, 1) /*/",
      "var(--ease) /*/",
      "var(--ease, url(foo",
      "cubic-bezier(var(--a), 0, 0.8, 1",
      "steps(var(--n)",
      "linear(0, var(--mid)",
      "var(--ease))",
      "var(--ease); color: red",
    ]) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
  });

  test("validates var() syntax and recursive fallbacks", () => {
    for (const valid of [
      "var(--ease)",
      "var(--ease,)",
      "var(--ease, )",
      "var(--ease, /* comment */)",
      "var(--ease, var(--b,))",
      "var(--ease, var(--b, ))",
      "var(--ease, var(--b, /* comment */))",
      "var(--ease, {})",
      "var(--ease, foo:bar)",
      'var(--ease, "var(not-a-var)")',
      "var(--ease, env(--fallback))",
      "var(--ease, foo())",
      "var(--custom, fallback)",
      "var(--ease, ease-out)",
      "var(--ease, cubic-bezier(0.2, 0.8, 0.2, 1))",
      "var(--ease, var(--fallback, linear))",
      "cubic-bezier(var(--a,), 0, 0.8, 1)",
      "cubic-bezier(var(--x, env(--fallback)), 0, 0.8, 1)",
      "cubic-bezier(var(--x, foo()), 0, 0.8, 1)",
    ]) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }

    for (const invalid of [
      "var(not-a-var)",
      "var(--)",
      "var()",
      "var(--ease ease)",
      "var(--ease, ;)",
      "var(--ease, !important)",
      "var(--ease, var(not-a-var))",
      "var(--ease, var(--b, var(not-a-var)))",
      "var(--ease, foo: var(not-a-var))",
      "var(--ease, { var(not-a-var) })",
      "var(--ease, foo: var(--b, bar: var(not-a-var)))",
      "cubic-bezier(var(bad), var(--ok, 0.5), 0.8, 1)",
      "cubic-bezier(0.2, 0.8, 0.2, var(not-a-var))",
      "linear(0, var(not-a-var))",
    ]) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
  });

  test("validates cubic-bezier(), steps(), and linear() structure", () => {
    for (const valid of [
      "cubic-bezier(0.2, 0.8, 0.2, 1)",
      "cubic-bezier(var(--x1), 0, 0.8, 1)",
      "cubic-bezier(0.2, var(--y1), var(--x2), var(--y2))",
      "cubic-bezier(var(--points))",
      "cubic-bezier(var(--p1), 0.2, 1.5)",
      "cubic-bezier(var(--p1), 0.2, -0.5)",
      "cubic-bezier(var(--p12), 1.5)",
      "cubic-bezier(0.2, var(--mid), 1.5)",
      "cubic-bezier(var(--x1), 1.5, var(--p2))",
      "steps(4, end)",
      "steps(2, jump-none)",
      "steps(var(--n))",
      "steps(var(--n), end)",
      "steps(4, var(--pos))",
      "steps(var(--n), var(--pos))",
      "steps(var(--x, 2), var(--x, end))",
      "linear(0, 1)",
      "linear(0, 0.25 75%, 1)",
      "linear(0, var(--mid))",
      "linear(var(--stops))",
      "linear(0, var(--mid), 1)",
      "linear(0, var(--a) 50%, 1)",
      "linear(0, var(--a) 25% 75%, 1)",
      "linear(0, 0.5 25% 75%, var(--end))",
      "linear(0, 25% 75% 0.5, var(--end))",
      "linear(0, var(--y) var(--p), 1)",
      "linear(0, var(--y) var(--p1) var(--p2), 1)",
      "linear(0, var(--y) 25% var(--p2), 1)",
      "linear(0, 25% var(--p2) var(--y), 1)",
      "linear(0, 10% var(--y) 90%, 1)",
      "linear(0, 0.5 var(--stop), 1)",
      "linear(0, 0.5 var(--p1) var(--p2), 1)",
    ]) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }

    for (const invalid of [
      "cubic-bezier()",
      "cubic-bezier(0.1, , 0.2, 1)",
      "cubic-bezier(0.1, 0.2, 0.3, 1, )",
      "cubic-bezier(0.1 0.2 0.3 1)",
      "cubic-bezier(0.2, 0, 0.8, 1, 2)",
      "cubic-bezier(1.5, 0, 0.8, 1)",
      "cubic-bezier(-0.1, 0, 0.8, 1)",
      "cubic-bezier(0.2, 0, 1.5, 1)",
      "cubic-bezier(calc(0.2 + 0.1), 0, 1.5, 1)",
      "cubic-bezier(var(--a), bogus)",
      "cubic-bezier(0.2, 0, 0.8, 1, var(--extra))",
      "cubic-bezier(var(--a) bogus, 0, 0.8, 1)",
      "cubic-bezier(0.1, , var(--x), 1)",
      "cubic-bezier(0.1, 0.2, 0.3, var(--y), )",
      "cubic-bezier(0.1 0.2 var(--x) 1)",
      "cubic-bezier(1.5, 0, var(--x2), 1)",
      "cubic-bezier(0.2, 0, 1.5, var(--y2))",
      "cubic-bezier(1.5, var(--rest))",
      "cubic-bezier(calc(var(--a)), 0.2, 1)",
      "steps()",
      "steps(0)",
      "steps(-1)",
      "steps(1, jump-none)",
      "steps(2.0, end)",
      "steps(1.5, end)",
      "steps(4 jump-end)",
      "steps(4, jump-end, extra)",
      "steps(4, bogus)",
      "steps(calc(1 + 1), bogus)",
      "steps(var(--n), bogus)",
      "steps(4, var(--pos), extra)",
      "steps(1.5, var(--pos))",
      "steps(2.0, var(--pos))",
      "steps(0, var(--pos))",
      "steps(var(--n) extra, end)",
      "steps(var(--n) jump-end)",
      "steps(var(--n), )",
      "linear()",
      "linear(0)",
      "linear(0, )",
      "linear(0, 50%, 1)",
      "linear(0, 10% 0.5 20%, 1)",
      "linear(0, 90deg 50%, 1)",
      "linear(0, var(--mid), )",
      "linear(0, var(--a) bogus garbage)",
      "linear(0, var(--a) 10% 20% 30%, 1)",
      "linear(0, var(--y) var(--p1) var(--p2) var(--extra), 1)",
      "linear(0, 10% 0.5 20%, var(--end))",
      "linear(0, 50%, var(--end))",
      "linear(0, var(--a) 10px, 1)",
      "linear(0, 0.5 0.2, var(--end))",
      "linear(0, 0.5 50% 0.2, var(--end))",
      "linear(0, 0.5 0.2 50%, var(--end))",
      "linear(0, 0.5 0.2 var(--p), 1)",
      "linear(0, 0.5 0.5, var(--end))",
      "linear(0, 10% calc(var(--y)) 90%, 1)",
      "linear(0, 10% sin(var(--y)) 90%, 1)",
      "linear(0, 10% min(var(--y), 0.5) 90%, 1)",
    ]) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
  });

  test("validates CSS Values 4 math operators, arity, constants, and disallowed functions", () => {
    for (const valid of [
      "cubic-bezier(min(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(max(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(hypot(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(min(var(--a), 0.2, 0.5, 0.8), 0, 0.8, 1)",
      "cubic-bezier(hypot(var(--a), 0.2, 0.3, 0.4), 0, 0.8, 1)",
      "cubic-bezier(log(var(--a)), 0, 0.8, 1)",
      "cubic-bezier(log(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--args)), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--a) + 1), 0, 0.8, 1)",
      "cubic-bezier(mod(var(--args)), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--bounds), 0.5), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--all)), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x1) * 0.5), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + 1), var(--y), 0.8, 1)",
      "cubic-bezier(calc(var(--x) + pi), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + e), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + infinity), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + -infinity), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) + nan), 0, 0.8, 1)",
      "cubic-bezier(abs(var(--x)), 0, sign(var(--y)), 1)",
      "cubic-bezier(mod(var(--x), 1), 0, rem(var(--y), 1), 1)",
      "cubic-bezier(hypot(var(--x), 0.5), 0, sqrt(var(--y)), 1)",
      "cubic-bezier(exp(var(--x)), 0, log(var(--y), 2), 1)",
      "cubic-bezier(0.2, 0, calc(var(--x) - 2), 1)",
      "cubic-bezier(calc(var(--x) * 3), 0, calc(2 - var(--y)), 1)",
      "cubic-bezier(calc(sin(calc(var(--a) + 45deg)) + 2), 0, 0.8, 1)",
      "cubic-bezier(sin(calc(var(--a) + 45deg)), 0, 0.8, 1)",
      "cubic-bezier(sin(atan2(var(--a), 45deg)), 0, 0.8, 1)",
      "cubic-bezier(calc(0.2 + 0.3), 0, 0.8, 1)",
      "cubic-bezier(sin(30deg), 0, cos(0deg), 1)",
      "cubic-bezier(round(0.5, 0.1), 0, 0.8, 1)",
      "cubic-bezier(pow(0.5, 2), 0, 0.8, 1)",
      "steps(calc(var(--n) + 1), jump-end)",
      "steps(calc(var(--n) - 1), jump-none)",
      "steps(calc(var(--n) * 0.5), jump-none)",
      "steps(round(up, var(--n)), end)",
      "steps(round(nearest, var(--n), 2), jump-end)",
      "steps(calc(sin(calc(var(--a) + 45deg)) + 2), jump-none)",
      "steps(sin(90deg), end)",
      "steps(calc(round(sin(90deg)) + 1), end)",
      "steps(pow(2, 2), end)",
      "steps(round(2.4), end)",
      "steps(calc(1 + 1), jump-none)",
      "steps(calc(1.5), jump-none)",
      "steps(pow(2, 1), jump-none)",
      "steps(calc(sin(90deg) + 1), jump-none)",
      "steps(round(up, 1.1), jump-none)",
      "linear(0, abs(var(--y)) calc(var(--p) + 10%), 1)",
      "linear(0, round(var(--strategy), var(--y), 0.1) 50%, 1)",
      "linear(0, 0.5 calc(var(--p) + 10%) 90%, 1)",
      "linear(0, calc(var(--a) * 0.5) 50%, 1)",
      "linear(0, calc(var(--y) * 0.5) var(--p), 1)",
      "linear(0, min(var(--a), 0.8) 50%, 1)",
      "linear(0, max(var(--a), 0.2) 50%, 1)",
      "linear(0, 0.5 calc(var(--p) + 10%), 1)",
      "linear(0, 0.5 min(var(--p), 80%), 1)",
      "linear(0, 0.5 max(var(--p), 20%), 1)",
      "linear(0, 0.5 clamp(10%, var(--p), 80%), 1)",
      "linear(0, 0.5 calc(var(--n) * 10%), 1)",
      "linear(0, calc(var(--p) + 10%) 0.5, 1)",
      "linear(0, var(--y) calc(var(--p) + 10%), 1)",
      "linear(0, calc(0.5 + var(--a)) calc(var(--p) + 10%), 1)",
      "linear(0, 0.5 calc(var(--p, 25%)), 1)",
      "linear(0, 0.5 calc(var(--p) * 2), 1)",
      "linear(0, 0.5 min(var(--p), var(--q)), 1)",
      "linear(0, 0.5 clamp(var(--a), var(--p), var(--b)), 1)",
      "linear(0, 0.5 calc(var(--n) * 10% + var(--p)), 1)",
      "linear(0, 0.5 calc(var(--a) + var(--b)), 1)",
      "linear(0, 0.5 calc((var(--a)) - (var(--b))), 1)",
      "linear(0, 0.5 calc(var(--a) /*c*/ + /*c*/ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) /*c*/+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +/*c*/ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)/*c*/ + /*c*/var(--b)), 1)",
      "linear(0, 0.5 calc(10% /*c*/+ 5%), 1)",
      "linear(0, 0.5 calc(10% +/*c*/ 5%), 1)",
      "linear(0, 0.5 calc(var(--a) + -10%), 1)",
      "linear(0, round(0.5) 50%, 1)",
      "linear(0, round(up, 0.5) 50%, 1)",
      "linear(0, round(var(--y)) 50%, 1)",
      "linear(0, round(to-zero, var(--y)) 50%, 1)",
      "linear(0, 0.5 round(50%, 10%), 1)",
      "linear(0, 0.5 round(up, 50%, 10%), 1)",
      "linear(0, 0.5 round(var(--p), 10%), 1)",
      "linear(0, 0.5 round(down, var(--p), var(--step)), 1)",
      "linear(0, pow(2, 1) 50%, 1)",
      "linear(0, sqrt(4) 50%, 1)",
      "linear(0, exp(0) 50%, 1)",
      "linear(0, log(1) 50%, 1)",
      "linear(0, log(8, 2) 50%, 1)",
      "linear(0, sin(0) 50%, 1)",
      "linear(0, cos(0) 50%, 1)",
      "linear(0, tan(0) 50%, 1)",
      "linear(0, sin(90deg) 50%, 1)",
      "linear(0, cos(1rad) 50%, 1)",
      "linear(0, tan(0.1turn) 50%, 1)",
      "linear(0, sin(100grad) 50%, 1)",
      "linear(0, sin(calc(45deg + 45deg)) 50%, 1)",
      "linear(0, sin(calc(2 * 45deg)) 50%, 1)",
      "linear(0, sin(calc(90deg / 2)) 50%, 1)",
      "linear(0, sin(min(45deg, 90deg)) 50%, 1)",
      "linear(0, sin(round(45deg, 15deg)) 50%, 1)",
      "linear(0, sin(calc(var(--a) * 45deg)) 50%, 1)",
      "linear(0, sin(calc(var(--a) + 45deg)) 50%, 1)",
      "linear(0, sin(asin(0.5)) 50%, 1)",
      "linear(0, sin(acos(0.5)) 50%, 1)",
      "linear(0, sin(atan(1)) 50%, 1)",
      "linear(0, sin(atan2(1, 2)) 50%, 1)",
      "linear(0, sin(atan2(45deg, 90deg)) 50%, 1)",
      "linear(0, sin(atan2(50%, 100%)) 50%, 1)",
      "linear(0, sin(atan2(var(--p), 50%)) 50%, 0.5 var(--p), 1)",
    ]) {
      expect(isValidSingleEasingValue(valid), valid).toBe(true);
    }

    for (const invalid of [
      // Operator whitespace and malformed calc()/math arg lists
      "cubic-bezier(calc(0.2, 0.4), 0, 0.8, 1)",
      "cubic-bezier(round(up), 0, 0.8, 1)",
      "cubic-bezier(pow(2), 0, 0.8, 1)",
      "cubic-bezier(pow(2, 3, 4), 0, 0.8, 1)",
      "cubic-bezier(sin(1, 2), 0, 0.8, 1)",
      "steps(calc(2, 3))",
      "steps(calc(2, 3), end)",
      "steps(round(up), end)",
      "steps(pow(2), end)",
      "steps(pow(2, 3, 4), end)",
      "steps(sin(1, 2), end)",
      "linear(0, 0.5 calc(10%/*c*/+ 5%), 1)",
      "linear(0, 0.5 calc(10% +/*c*/5%), 1)",
      "linear(0, 0.5 calc((10%)- 5%), 1)",
      "linear(0, 0.5 calc(10% -(5%)), 1)",
      "linear(0, 0.5 calc(10%, 20%), 1)",
      "linear(0, calc(0.2, 0.5) 50%, 1)",
      "linear(0, 0.5 calc(10% + 20%, 30%), 1)",
      "linear(0, round(up) 50%, 1)",
      "linear(0, pow(2) 50%, 1)",
      "linear(0, pow(2, 3, 4) 50%, 1)",
      "linear(0, sqrt(4, 2) 50%, 1)",
      "linear(0, exp(1, 2) 50%, 1)",
      "linear(0, log(10, 2, 3) 50%, 1)",
      "linear(0, sin(1, 2) 50%, 1)",
      "linear(0, sin(atan(1, 2)) 50%, 1)",
      "linear(0, sin(atan2(1)) 50%, 1)",
      "linear(0, sin(atan2(1, 2, 3)) 50%, 1)",
      "cubic-bezier(calc(var(--a) bogus), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a), var(--b)), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--x) +var(--y)), 0, 1, 1)",
      "cubic-bezier(calc((var(--x))- var(--y)), 0, 1, 1)",
      "steps(calc(var(--n)+ 1))",
      "steps(calc(var(--n) +1))",
      "steps(calc(var(--n), 2), end)",
      "linear(0, 0.5 calc(var(--a)+var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)- var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) -var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a)-var(--b)), 1)",
      "linear(0, 0.5 calc((var(--a))- (var(--b))), 1)",
      "linear(0, 0.5 calc(var(--a)/*c*/+ var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +/*c*/var(--b)), 1)",
      "linear(0, 0.5 calc(var(--a) +10%), 1)",
      "linear(0, 0.5 calc(var(--a) -10%), 1)",
      "linear(0, 0.5 calc(var(--a), var(--b)), 1)",
      "linear(0, calc(var(--a), 0.5) 50%, 1)",
      // Nested easing functions and unknown/substitution functions outside var() fallbacks
      "cubic-bezier(linear(0, 1), var(--y), 0.8, 1)",
      "cubic-bezier(cubic-bezier(0.2, 0, 0.8, 1), var(--y), 0.8, 1)",
      "cubic-bezier(steps(2, end), var(--y), 0.8, 1)",
      "cubic-bezier(bogus(var(--x)), 0, 0.8, 1)",
      "cubic-bezier(rgb(0, 0, 0), var(--y), 0.8, 1)",
      "cubic-bezier(calc(foo(var(--x)) + 1), 0, 0.8, 1)",
      "cubic-bezier(sin(linear(0, 1)), var(--y), 0.8, 1)",
      "steps(linear(0, var(--a)), end)",
      "steps(steps(2), var(--pos))",
      "steps(foo(var(--n)), end)",
      "linear(0, linear(0, 1), var(--end))",
      "linear(0, cubic-bezier(0.2, 0.8, 0.2, 1), var(--end))",
      "linear(0, steps(2, end), var(--end))",
      "linear(0, bogus(var(--a)) 50%, 1)",
      "linear(0, 0.5 foo(var(--p)), 1)",
      "linear(0, calc(foo(var(--a)) + 1) 50%, 1)",
      "cubic-bezier(env(--x), bogus)",
      "cubic-bezier(env(--x), 0, 0.8, 1)",
      "steps(env(--n), bogus)",
      "linear(0, env(--a) bogus garbage)",
      "cubic-bezier(attr(data-x), bogus)",
      "cubic-bezier(calc(env(--x) + 1), 0, 0.8, 1)",
      // Invalid math operands and round() strategy placement
      "cubic-bezier(calc(var(--a) + bogus), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + up), 0, 0.8, 1)",
      'cubic-bezier(calc(var(--a) + "foo"), 0, 0.8, 1)',
      "cubic-bezier(calc(var(--a) + #fff), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + [1]), 0, 0.8, 1)",
      "cubic-bezier(calc(var(--a) + url(foo)), 0, 0.8, 1)",
      "cubic-bezier(calc((bogus) + var(--a)), 0, 0.8, 1)",
      "cubic-bezier(min(var(--a), bogus), 0, 0.8, 1)",
      "steps(calc(var(--n) + foo), end)",
      "linear(0, 0.5 calc(var(--p) + foo), 1)",
      "linear(0, round(up) 50%, var(--end))",
      "linear(0, round(var(--y), up) 50%, 1)",
      "linear(0, round(0.5, 0.1, var(--step)) 50%, 1)",
      "linear(0, 0.5 round(up, var(--p), 10%, 20%), 1)",
      // Fixed-arity math over-arity and under-arity without direct var()
      "cubic-bezier(sin(var(--a), 2), 0, 0.8, 1)",
      "cubic-bezier(cos(var(--a), 2), 0, 0.8, 1)",
      "cubic-bezier(abs(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(sign(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(sqrt(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(exp(var(--a), 1), 0, 0.8, 1)",
      "cubic-bezier(pow(var(--a), 2, 3), 0, 0.8, 1)",
      "cubic-bezier(mod(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(rem(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(log(var(--a), 2, 3), 0, 0.8, 1)",
      "cubic-bezier(atan2(var(--a), 1, 2), 0, 0.8, 1)",
      "cubic-bezier(clamp(var(--a), 0, 1, 2), 0, 0.8, 1)",
      "cubic-bezier(pow(2), var(--y), 0.8, 1)",
      "cubic-bezier(pow(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(pow((var(--a))), 0, 0.8, 1)",
      "cubic-bezier(mod(2), var(--y), 0.8, 1)",
      "cubic-bezier(mod(calc(var(--a))), 0, 0.8, 1)",
      "cubic-bezier(rem(2), var(--y), 0.8, 1)",
      "cubic-bezier(atan2(1), var(--y), 0.8, 1)",
      "cubic-bezier(sin(atan2(1)), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(0, 0.5), var(--y), 0.8, 1)",
      "cubic-bezier(clamp(calc(var(--a)), 0.5), 0, 0.8, 1)",
      "linear(0, pow(2) 50%, var(--end))",
      "linear(0, clamp(0.2, 0.5) 50%, var(--end))",
      "linear(0, sin(atan2(1)) 50%, var(--end))",
    ]) {
      expect(isValidSingleEasingValue(invalid), invalid).toBe(false);
    }
  });

  test("delegates structurally valid function values to CSS.supports when available", () => {
    const supports = vi
      .fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const originalCss = globalThis.CSS;
    vi.stubGlobal("CSS", { supports });
    try {
      expect(
        isValidSingleEasingValue("cubic-bezier(calc(10px), 0, 0.8, 1)")
      ).toBe(false);
      expect(
        isValidSingleEasingValue("cubic-bezier(sin(30deg), 0, cos(0deg), 1)")
      ).toBe(true);
      expect(supports).toHaveBeenNthCalledWith(
        1,
        "animation-timing-function",
        "cubic-bezier(calc(10px), 0, 0.8, 1)"
      );
      expect(supports).toHaveBeenNthCalledWith(
        2,
        "animation-timing-function",
        "cubic-bezier(sin(30deg), 0, cos(0deg), 1)"
      );
    } finally {
      if (originalCss === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal("CSS", originalCss);
      }
    }
  });
});
