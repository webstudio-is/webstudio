import { describe, test, expect, vi } from "vitest";
import {
  convertToSupportedRangeUnit,
  evaluateCssExpression,
  splitOutsideBrackets,
} from "./css-utils";
import * as scrollPolyfill from "./scroll-polyfill";

describe("convertToSupportedRangeUnit", () => {
  test("returns original value when polyfill is not required", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(
      false
    );

    const input = { type: "unit" as const, value: 10, unit: "vh" as const };
    expect(convertToSupportedRangeUnit(input)).toBe(input);
  });

  test("returns original value for px units", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unit" as const, value: 10, unit: "px" as const };
    expect(convertToSupportedRangeUnit(input)).toEqual(input);
  });

  test("returns original value for percentage units", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unit" as const, value: 10, unit: "%" as const };
    expect(convertToSupportedRangeUnit(input)).toEqual(input);
  });

  test("converts vh to px when polyfill is required", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unit" as const, value: 50, unit: "vh" as const };
    const context = { viewportHeight: 1000 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unit",
      value: 500,
      unit: "px",
    });
  });

  test("converts rem to px when polyfill is required", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unit" as const, value: 2, unit: "rem" as const };
    const context = { rootFontSize: 16 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unit",
      value: 32,
      unit: "px",
    });
  });

  test("converts vw to px when polyfill is required", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unit" as const, value: 50, unit: "vw" as const };
    const context = { viewportWidth: 1000 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unit",
      value: 500,
      unit: "px",
    });
  });
});

describe("convert unparsed To Supported Range Unit", () => {
  test("returns original value for percentage and px units", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unparsed" as const, value: "calc(100% + 90px)" };
    const context = { viewportWidth: 1000 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unparsed",
      value: "calc(100% + 90px)",
    });
  });

  test("converts non % and px units", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unparsed" as const, value: "calc(100% + 10dvh)" };
    const context = { viewportWidth: 1000, viewportHeight: 1000 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unparsed",
      value: "calc(100% + 100px)",
    });
  });

  test("Works with unitless values", () => {
    vi.spyOn(scrollPolyfill, "isPolyfillRequired", "get").mockReturnValue(true);

    const input = { type: "unparsed" as const, value: "calc(100% + 5 * 10%)" };
    const context = { viewportWidth: 1000, viewportHeight: 1000 };

    expect(convertToSupportedRangeUnit(input, context)).toEqual({
      type: "unparsed",
      value: "calc(100% + 5 * 10%)",
    });
  });
});

describe("evaluateCssExpression", () => {
  test("should replace a simple var in a var", () => {
    const cssFunc = "var(--xxx)";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--xxx") {
        return "2";
      }
      return undefined;
    });
    expect(result).toBe("2");
  });

  test("should replace a simple var without fallback", () => {
    const cssFunc = "calc(100px * var(--xxx))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--xxx") {
        return "2";
      }
      return undefined;
    });
    expect(result).toBe("calc(100px * 2)");
  });

  test("should use fallback if primary var is undefined", () => {
    const cssFunc = "calc(100px * var(--xxx, 3))";
    const result = evaluateCssExpression(cssFunc, (_varName) => {
      // --xxx is undefined so fallback should be used.
      return undefined;
    });
    expect(result).toBe("calc(100px * 3)");
  });

  test("should evaluate nested fallback", () => {
    const cssFunc = "calc(100px * var(--xxx, var(--yy)))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--xxx") {
        return undefined;
      }
      if (varName === "--yy") {
        return "3";
      }
      return undefined;
    });
    expect(result).toBe("calc(100px * 3)");
  });

  test("should replace multiple vars", () => {
    const cssFunc = "calc(var(--a) + var(--b, 20px))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--a") {
        return "10px";
      }
      if (varName === "--b") {
        return undefined;
      }
      return undefined;
    });
    expect(result).toBe("calc(10px + 20px)");
  });

  test("should handle strings without vars", () => {
    const cssFunc = "calc(50% - 10px)";
    const result = evaluateCssExpression(cssFunc, () => undefined);
    expect(result).toBe("calc(50% - 10px)");
  });

  test("should handle nested fallback with multiple levels", () => {
    const cssFunc = "calc(100px * var(--xxx, var(--yy, 5)))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--xxx") {
        return undefined;
      }
      if (varName === "--yy") {
        return undefined;
      }
      return undefined;
    });
    expect(result).toBe("calc(100px * 5)");
  });

  test("should handle complex nesting", () => {
    const cssFunc = "calc(100px * var(--xxx, var(--yy, var(--zz, 7))))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "--xxx") {
        return undefined;
      }
      if (varName === "--yy") {
        return undefined;
      }
      if (varName === "--zz") {
        return "9";
      }
      return undefined;
    });
    expect(result).toBe("calc(100px * 9)");
  });

  test("should handle undefined with error variable", () => {
    const cssFunc = "calc(100px * var(--xxx))";
    const result = evaluateCssExpression(cssFunc, () => {
      return undefined;
    });
    expect(result).toBe("calc(100px * var(--error-not-found--xxx))");
  });

  test("should handle error expression", () => {
    const cssFunc = "calc(100px * var(";
    const result = evaluateCssExpression(cssFunc, () => {
      return undefined;
    });
    expect(result).toBe("calc(100px * var(--error-not-found-empty)");
  });

  test("should handle error expression", () => {
    const cssFunc = "calc(40% + var(--index) * 20%)";
    const result = evaluateCssExpression(cssFunc, (variable) => {
      if (variable === "--index") {
        return `2`;
      }
      return undefined;
    });
    expect(result).toBe("calc(40% + 2 * 20%)");
  });
});

describe("splitOutsideBrackets", () => {
  test("should handle simple values", () => {
    const input = "10px 20%";
    expect(splitOutsideBrackets(input)).toEqual(["10px", "20%"]);
  });

  test("should handle multiple spaces", () => {
    const input = "10px   20%";
    expect(splitOutsideBrackets(input)).toEqual(["10px", "20%"]);
  });

  test("should split basic CSS function", () => {
    const input = "translate(10px, 20px) rotate(45deg)";
    expect(splitOutsideBrackets(input)).toEqual([
      "translate(10px, 20px)",
      "rotate(45deg)",
    ]);
  });

  test("should handle nested functions", () => {
    const input = "calc(100% + var(--x)) translate(var(--y, 10px))";
    expect(splitOutsideBrackets(input)).toEqual([
      "calc(100% + var(--x))",
      "translate(var(--y, 10px))",
    ]);
  });

  test("should preserve spaces within functions", () => {
    const input = "clamp(100px, 50vw, 200px) scale(1.5)";
    expect(splitOutsideBrackets(input)).toEqual([
      "clamp(100px, 50vw, 200px)",
      "scale(1.5)",
    ]);
  });

  test("should handle empty input", () => {
    expect(splitOutsideBrackets("")).toEqual([]);
  });

  test("should handle complex nested calculations", () => {
    const input =
      "calc(max(10vh, min(20vw, 30%)) + 40px) rotate(calc(45deg + 90deg))";
    expect(splitOutsideBrackets(input)).toEqual([
      "calc(max(10vh, min(20vw, 30%)) + 40px)",
      "rotate(calc(45deg + 90deg))",
    ]);
  });
});

describe("should handle nested sinbling- functions", () => {
  test("should understands sibling-index() and sibling-count()", () => {
    const cssFunc = "calc(100px * sibling-index() - sibling-count()*1px)";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "sibling-index()") {
        return "5";
      }

      if (varName === "sibling-count()") {
        return "51";
      }

      return undefined;
    });
    expect(result).toBe("calc(100px * 5 - 51*1px)");
  });

  test("should understands sibling-index() and sibling-count()", () => {
    const cssFunc =
      "calc(100px * sibling-index(  )*sibling-count(   )*1 + max(sibling-count(), sibling-index()))";
    const result = evaluateCssExpression(cssFunc, (varName) => {
      if (varName === "sibling-index()") {
        return "5";
      }

      if (varName === "sibling-count()") {
        return "51";
      }

      return undefined;
    });
    expect(result).toBe("calc(100px * 5*51*1 + max(51, 5))");
  });
});
