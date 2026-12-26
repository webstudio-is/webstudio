import { describe, expect, test, vi } from "vitest";
import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";
import {
  breakpointLimitWarning,
  breakpointPasteLimitWarning,
  buildMergedBreakpointIds,
  doesBreakpointApplyTo,
  findClosestBreakpoint,
  getApplicableBreakpointIds,
  groupBreakpoints,
  hasReachedBreakpointLimit,
  isBaseBreakpoint,
  isBaseWidthBreakpoint,
  maxBreakpoints,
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

  test("merges equivalent custom-condition breakpoints regardless of outer parentheses, spacing, casing, or ratio whitespace", () => {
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
          id: "incoming-rm",
          label: "prefers-reduced-motion:reduce",
          condition: "prefers-reduced-motion:reduce",
        },
        {
          id: "incoming-ratio",
          label: "(min-width:40em) and (aspect-ratio:16/9)",
          condition: "(min-width:40em) and (aspect-ratio:16/9)",
        },
      ],
      existing
    );
    expect(merged.get("incoming-rm")).toBe("rm");
    expect(merged.get("incoming-ratio")).toBe("ratio");
  });

  test("doesBreakpointApplyTo inherits unconditional reduced-motion breakpoints into compound reduced-motion breakpoints without leaking into non-reduced or sibling compound breakpoints", () => {
    const breakpoints: Breakpoints = new Map([
      ["base", breakpoint("base")],
      ["mobile", breakpoint("mobile", { maxWidth: 767 })],
      [
        "dark",
        breakpoint("dark", { condition: "(prefers-color-scheme: dark)" }),
      ],
      [
        "reduced",
        breakpoint("reduced", { condition: "prefers-reduced-motion:reduce" }),
      ],
      [
        "reduced-bool",
        breakpoint("reduced-bool", { condition: "(prefers-reduced-motion)" }),
      ],
      [
        "reduced-neg",
        breakpoint("reduced-neg", {
          condition: "not (prefers-reduced-motion: no-preference)",
        }),
      ],
      [
        "mobile-reduced",
        breakpoint("mobile-reduced", {
          condition: "(max-width: 767px) and (prefers-reduced-motion: reduce)",
        }),
      ],
      [
        "desktop-reduced",
        breakpoint("desktop-reduced", {
          condition: "(min-width: 1280px) and (prefers-reduced-motion: reduce)",
        }),
      ],
    ]);

    // Pure unconditional reduced-motion applies to compound reduced-motion breakpoints
    expect(
      doesBreakpointApplyTo("reduced", "mobile-reduced", breakpoints)
    ).toBe(true);
    expect(
      doesBreakpointApplyTo("reduced-bool", "mobile-reduced", breakpoints)
    ).toBe(true);
    expect(
      doesBreakpointApplyTo("reduced-neg", "desktop-reduced", breakpoints)
    ).toBe(true);
    // Does not leak into width or unrelated condition breakpoints
    expect(doesBreakpointApplyTo("reduced", "mobile", breakpoints)).toBe(false);
    expect(doesBreakpointApplyTo("reduced", "dark", breakpoints)).toBe(false);
    // Sibling compound reduced-motion breakpoints do not apply to each other
    expect(
      doesBreakpointApplyTo("mobile-reduced", "desktop-reduced", breakpoints)
    ).toBe(false);
    expect(
      doesBreakpointApplyTo("desktop-reduced", "reduced", breakpoints)
    ).toBe(false);

    expect(getApplicableBreakpointIds(breakpoints, "mobile-reduced")).toEqual([
      "base",
      "reduced-bool",
      "reduced-neg",
      "reduced",
      "mobile-reduced",
    ]);
    expect(getApplicableBreakpointIds(breakpoints, "mobile")).toEqual([
      "base",
      "mobile",
    ]);
    expect(getApplicableBreakpointIds(breakpoints, "missing")).toEqual([]);
  });
});

test("groups a bounded range only once", () => {
  const range = breakpoint("range", { minWidth: 768, maxWidth: 991 });
  expect(groupBreakpoints([range]).widthBased).toEqual([range]);
});

test("includes broader widths in the range cascade regardless of insertion order", () => {
  const values = [
    breakpoint("base"),
    breakpoint("range", { minWidth: 400, maxWidth: 900 }),
    breakpoint("phone", { maxWidth: 767 }),
    breakpoint("wide", { minWidth: 300 }),
  ];
  for (const order of [values, [...values].reverse()]) {
    expect(
      getApplicableBreakpointIds(
        new Map(order.map((item) => [item.id, item])),
        "range"
      )
    ).toEqual(["base", "wide", "range"]);
  }
});
