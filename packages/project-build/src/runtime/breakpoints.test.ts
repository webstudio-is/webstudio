import { describe, expect, test, vi } from "vitest";
import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";
import {
  breakpointLimitWarning,
  breakpointPasteLimitWarning,
  buildMergedBreakpointIds,
  findClosestBreakpoint,
  groupBreakpoints,
  hasReachedBreakpointLimit,
  isBaseBreakpoint,
  isBaseWidthBreakpoint,
  maxBreakpoints,
  normalizeMediaCondition,
  parseMediaQueryToBreakpointOptions,
} from "./breakpoints";

const breakpoint = (id: string, value: Partial<Breakpoint> = {}): Breakpoint =>
  ({ id, label: id, ...value }) satisfies Breakpoint;

describe("breakpoint limits", () => {
  test("describes and checks the maximum breakpoint count", () => {
    expect(maxBreakpoints).toBe(8);
    expect(breakpointLimitWarning).toContain("up to 8 breakpoints");
    expect(breakpointPasteLimitWarning).toContain(breakpointLimitWarning);
    expect(hasReachedBreakpointLimit(7)).toBe(false);
    expect(hasReachedBreakpointLimit(7, 1)).toBe(true);
  });
});

describe("breakpoint grouping and matching", () => {
  test("detects base breakpoints", () => {
    expect(isBaseBreakpoint({})).toBe(true);
    expect(isBaseBreakpoint({ minWidth: 768 })).toBe(false);
    expect(isBaseBreakpoint({ maxWidth: 767 })).toBe(false);
    expect(isBaseWidthBreakpoint({})).toBe(true);
    expect(
      isBaseWidthBreakpoint({ condition: "(prefers-reduced-motion)" })
    ).toBe(false);
  });

  test("groups width-based breakpoints separately from custom conditions", () => {
    const custom = { id: "motion", condition: "(prefers-reduced-motion)" };
    const grouped = groupBreakpoints([
      breakpoint("max", { maxWidth: 767 }),
      custom,
      breakpoint("base"),
      breakpoint("desktop", { minWidth: 1280 }),
      breakpoint("tablet", { minWidth: 768 }),
    ]);

    expect(grouped.widthBased.map(({ id }) => id)).toEqual([
      "desktop",
      "tablet",
      "base",
      "max",
    ]);
    expect(grouped.custom).toEqual([custom]);
  });

  test("groups max-width-only and empty breakpoint lists", () => {
    expect(
      groupBreakpoints([
        breakpoint("mobile", { maxWidth: 479 }),
        breakpoint("tablet", { maxWidth: 991 }),
      ]).widthBased.map(({ id }) => id)
    ).toEqual(["tablet", "mobile"]);

    expect(groupBreakpoints([])).toEqual({ widthBased: [], custom: [] });
  });

  test("finds closest width breakpoint and falls back to base", () => {
    const existing = [
      breakpoint("base"),
      breakpoint("tablet", { minWidth: 768 }),
      breakpoint("desktop", { minWidth: 1280 }),
    ];

    expect(
      findClosestBreakpoint(breakpoint("incoming", { minWidth: 900 }), existing)
        ?.id
    ).toBe("tablet");
    expect(
      findClosestBreakpoint(
        breakpoint("custom", { condition: "(hover: hover)" }),
        existing
      )?.id
    ).toBe("base");
  });

  test("maps duplicate breakpoints and merges overflow into closest existing", () => {
    const onMerged = vi.fn();
    const existing: Breakpoints = new Map([
      ["base", breakpoint("base")],
      ["tablet", breakpoint("tablet", { minWidth: 768 })],
    ]);

    const merged = buildMergedBreakpointIds(
      [
        breakpoint("same-tablet", { minWidth: 768 }),
        breakpoint("desktop", { minWidth: 1280 }),
      ],
      existing,
      { maxBreakpointCount: 1, onBreakpointMergedDueToLimit: onMerged }
    );

    expect(merged.get("same-tablet")).toBe("tablet");
    expect(merged.get("desktop")).toBe("tablet");
    expect(onMerged).toHaveBeenCalledTimes(1);
  });

  test("merges matching media even when labels differ", () => {
    const existing: Breakpoints = new Map([
      ["tablet", breakpoint("tablet", { minWidth: 768, label: "Tablet" })],
    ]);

    const merged = buildMergedBreakpointIds(
      [breakpoint("ipad", { minWidth: 768, label: "iPad" })],
      existing
    );

    expect(merged.get("ipad")).toBe("tablet");
  });

  test("does not count the base breakpoint against the max breakpoint count", () => {
    const existing: Breakpoints = new Map([
      ["base", breakpoint("base")],
      ["0", breakpoint("0", { maxWidth: 320 })],
      ["1", breakpoint("1", { maxWidth: 480 })],
      ["2", breakpoint("2", { maxWidth: 768 })],
      ["3", breakpoint("3", { maxWidth: 1024 })],
      ["4", breakpoint("4", { minWidth: 1280 })],
      ["5", breakpoint("5", { minWidth: 1440 })],
      ["6", breakpoint("6", { minWidth: 1920 })],
    ]);

    const merged = buildMergedBreakpointIds(
      [breakpoint("incoming", { minWidth: 1500 })],
      existing,
      { maxBreakpointCount: maxBreakpoints }
    );

    expect(merged.has("incoming")).toBe(false);
  });

  test("normalizes single, parenthesized, and compound media conditions without mangling non-and queries", () => {
    expect(normalizeMediaCondition(undefined)).toBeUndefined();
    expect(normalizeMediaCondition("  prefers-reduced-motion : reduce  ")).toBe(
      "prefers-reduced-motion:reduce"
    );
    expect(normalizeMediaCondition("(prefers-reduced-motion: reduce)")).toBe(
      "prefers-reduced-motion:reduce"
    );
    expect(
      normalizeMediaCondition(
        "(min-width: 768px) and (prefers-color-scheme: dark)"
      )
    ).toBe("(min-width:768px) and (prefers-color-scheme:dark)");
    expect(
      normalizeMediaCondition(
        "(prefers-color-scheme: dark) and (min-width: 768px)"
      )
    ).toBe("(min-width:768px) and (prefers-color-scheme:dark)");
    expect(
      normalizeMediaCondition(
        "  min-width: 768px   and   prefers-color-scheme : dark  "
      )
    ).toBe("(min-width:768px) and (prefers-color-scheme:dark)");
    expect(
      normalizeMediaCondition("(prefers-color-scheme: dark) and (hover: hover)")
    ).toBe("(prefers-color-scheme:dark) and (hover:hover)");
    expect(
      normalizeMediaCondition("not (prefers-reduced-motion: reduce)")
    ).toBe("not (prefers-reduced-motion:reduce)");
    expect(
      normalizeMediaCondition(
        "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)"
      )
    ).toBe("(prefers-reduced-motion:reduce), (prefers-color-scheme:dark)");
    expect(
      normalizeMediaCondition(
        "(prefers-reduced-motion:reduce),(prefers-color-scheme:dark)"
      )
    ).toBe("(prefers-reduced-motion:reduce), (prefers-color-scheme:dark)");
    expect(
      normalizeMediaCondition(
        "(prefers-reduced-motion: reduce) or (prefers-color-scheme: dark)"
      )
    ).toBe("(prefers-reduced-motion:reduce) or (prefers-color-scheme:dark)");
    expect(normalizeMediaCondition("width >= 600px")).toBe("width>=600px");
    expect(normalizeMediaCondition("(width >= 600px)")).toBe("width>=600px");
    expect(
      normalizeMediaCondition(
        "(width >= 40em) and (prefers-reduced-motion: reduce)"
      )
    ).toBe("(width>=40em) and (prefers-reduced-motion:reduce)");
    expect(normalizeMediaCondition("screen and ((a: 1) or (b: 2))")).toBe(
      "screen and ((a:1) or (b:2))"
    );
    expect(normalizeMediaCondition("not screen and ((a: 1) or (b: 2))")).toBe(
      "not screen and ((a:1) or (b:2))"
    );
    expect(normalizeMediaCondition("screen and (not (a: 1))")).toBe(
      "screen and (not (a:1))"
    );

    expect(
      parseMediaQueryToBreakpointOptions(
        "(min-width: 768px) and (prefers-color-scheme: dark)"
      )
    ).toEqual({
      condition: "(min-width:768px) and (prefers-color-scheme:dark)",
    });
    expect(
      parseMediaQueryToBreakpointOptions("(prefers-reduced-motion: reduce)")
    ).toEqual({
      condition: "prefers-reduced-motion:reduce",
    });
    expect(parseMediaQueryToBreakpointOptions("(min-width: 768px)")).toEqual({
      minWidth: 768,
    });
  });

  test("merges equivalent custom-condition breakpoints regardless of outer parentheses or spacing", () => {
    const existing = new Map([
      ["base", { id: "base", label: "Base" }],
      [
        "rm",
        {
          id: "rm",
          label: "Reduced Motion",
          condition: "(prefers-reduced-motion: reduce)",
        },
      ],
    ]);
    const merged = buildMergedBreakpointIds(
      [
        {
          id: "incoming-rm",
          label: "prefers-reduced-motion:reduce",
          condition: "prefers-reduced-motion:reduce",
        },
      ],
      existing
    );
    expect(merged.get("incoming-rm")).toBe("rm");
  });

  test("canonicalizes non-pixel widths, ratio whitespace, casing, and redundant all qualifiers without dropping duplicate widths", () => {
    expect(normalizeMediaCondition("(MIN-WIDTH: 40EM)")).toBe("min-width:40em");
    expect(normalizeMediaCondition("  min-width : 40EM  ")).toBe(
      "min-width:40em"
    );
    expect(
      normalizeMediaCondition("(MIN-WIDTH: 40EM) and (ASPECT-RATIO: 16 / 9)")
    ).toBe("(min-width:40em) and (aspect-ratio:16/9)");
    expect(
      normalizeMediaCondition("NOT (PREFERS-REDUCED-MOTION: REDUCE)")
    ).toBe("not (prefers-reduced-motion:reduce)");
    expect(normalizeMediaCondition("(WIDTH >= 40EM)")).toBe("width>=40em");
    expect(
      normalizeMediaCondition("(MIN-WIDTH: 600PX), (ASPECT-RATIO: 16 / 9)")
    ).toBe("(min-width:600px), (aspect-ratio:16/9)");
    expect(
      normalizeMediaCondition(
        "all and (min-width: 600px) and (orientation: landscape)"
      )
    ).toBe("(min-width:600px) and (orientation:landscape)");
    expect(
      normalizeMediaCondition(
        "(min-width: 800px) and (min-width: 600px) and (aspect-ratio: 16 / 9)"
      )
    ).toBe("(min-width:800px) and (aspect-ratio:16/9)");
    expect(
      normalizeMediaCondition(
        "(max-width: 600px) and (max-width: 800px) and (aspect-ratio: 16 / 9)"
      )
    ).toBe("(max-width:600px) and (aspect-ratio:16/9)");

    expect(
      parseMediaQueryToBreakpointOptions(
        "(min-width: 800px) and (min-width: 600px)"
      )
    ).toEqual({ minWidth: 800 });
    expect(
      parseMediaQueryToBreakpointOptions(
        "(max-width: 600px) and (max-width: 800px)"
      )
    ).toEqual({ maxWidth: 600 });
    expect(
      parseMediaQueryToBreakpointOptions(
        "(min-width: 800px) and (min-width: 600px) and (hover: hover)"
      )
    ).toEqual({ condition: "(min-width:800px) and (hover:hover)" });
    expect(
      parseMediaQueryToBreakpointOptions(
        "(max-width: 600px) and (max-width: 800px) and (hover: hover)"
      )
    ).toEqual({ condition: "(max-width:600px) and (hover:hover)" });

    const existing = new Map([
      ["base", { id: "base", label: "Base" }],
      [
        "ratio",
        {
          id: "ratio",
          label: "Wide Ratio",
          condition: "(MIN-WIDTH: 40EM) and (ASPECT-RATIO: 16 / 9)",
        },
      ],
    ]);
    const merged = buildMergedBreakpointIds(
      [
        {
          id: "incoming-ratio",
          label: "(min-width:40em) and (aspect-ratio:16/9)",
          condition: "(min-width:40em) and (aspect-ratio:16/9)",
        },
      ],
      existing
    );
    expect(merged.get("incoming-ratio")).toBe("ratio");
  });
});
