import { describe, test, expect } from "vitest";
import { compareMedia } from "./compare-media";
import { simulateMediaFeatureCondition } from "./reduced-motion";

describe("Compare media", () => {
  test("min-width", () => {
    const initial = [
      {},
      { minWidth: 1280 },
      { minWidth: 0 },
      { minWidth: 1024 },
      { minWidth: 768 },
    ];
    const expected = [
      {},
      { minWidth: 0 },
      { minWidth: 768 },
      { minWidth: 1024 },
      { minWidth: 1280 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("max-width", () => {
    const initial = [
      {},
      { maxWidth: 1280 },
      { maxWidth: 0 },
      { maxWidth: 1024 },
      { maxWidth: 768 },
    ];
    const expected = [
      {},
      { maxWidth: 1280 },
      { maxWidth: 1024 },
      { maxWidth: 768 },
      { maxWidth: 0 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("sorts bounded ranges consistently with max-only and min-only rules", () => {
    const expected = [
      {},
      { minWidth: undefined, maxWidth: 767 },
      { minWidth: 300 },
      { minWidth: 400 },
      { minWidth: 400, maxWidth: 900 },
      { minWidth: 400, maxWidth: 720 },
    ];
    for (let index = 0; index < expected.length; index++) {
      const rotated = [...expected.slice(index), ...expected.slice(0, index)];
      expect.soft(rotated.sort(compareMedia)).toStrictEqual(expected);
      expect.soft(compareMedia(expected[index], expected[index])).toBe(0);
    }
  });

  test("mixed max and min", () => {
    const initial = [
      {},
      { maxWidth: 991 },
      { maxWidth: 479 },
      { maxWidth: 767 },
      { minWidth: 1440 },
      { minWidth: 1280 },
      { minWidth: 1920 },
    ];
    const expected = [
      {},
      { maxWidth: 991 },
      { maxWidth: 767 },
      { maxWidth: 479 },
      { minWidth: 1280 },
      { minWidth: 1440 },
      { minWidth: 1920 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("custom conditions sorted alphabetically after base", () => {
    const initial = [
      {},
      { condition: "orientation:portrait" },
      { condition: "hover:hover" },
      { condition: "prefers-color-scheme:dark" },
    ];
    const expected = [
      {},
      { condition: "hover:hover" },
      { condition: "orientation:portrait" },
      { condition: "prefers-color-scheme:dark" },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("custom conditions before width-based", () => {
    const initial = [
      {},
      { minWidth: 1024 },
      { condition: "orientation:portrait" },
      { maxWidth: 768 },
    ];
    const expected = [
      {},
      { condition: "orientation:portrait" },
      { maxWidth: 768 },
      { minWidth: 1024 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("mixed custom conditions and width-based", () => {
    const initial = [
      {},
      { maxWidth: 991 },
      { condition: "hover:hover" },
      { minWidth: 1280 },
      { condition: "orientation:landscape" },
      { maxWidth: 767 },
      { condition: "prefers-color-scheme:dark" },
    ];
    const expected = [
      {},
      { condition: "hover:hover" },
      { condition: "orientation:landscape" },
      { condition: "prefers-color-scheme:dark" },
      { maxWidth: 991 },
      { maxWidth: 767 },
      { minWidth: 1280 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("simulated conditions (mediaType only) sorted after base", () => {
    const initial = [
      {},
      { mediaType: "all" as const },
      { mediaType: "not all" as const },
    ];
    const expected = [
      {},
      { mediaType: "all" as const },
      { mediaType: "not all" as const },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("simulated conditions sorted before width-based", () => {
    const initial = [
      {},
      { minWidth: 1024 },
      { mediaType: "all" as const },
      { maxWidth: 768 },
    ];
    const expected = [
      {},
      { mediaType: "all" as const },
      { maxWidth: 768 },
      { minWidth: 1024 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("simulated conditions mixed with real conditions", () => {
    const initial = [
      {},
      { condition: "prefers-color-scheme:dark" },
      { mediaType: "all" as const },
      { mediaType: "not all" as const },
      { condition: "hover:hover" },
    ];
    // Both real conditions and simulated conditions sort together
    // Real conditions have their condition string, simulated have ""
    const expected = [
      {},
      { mediaType: "all" as const },
      { mediaType: "not all" as const },
      { condition: "hover:hover" },
      { condition: "prefers-color-scheme:dark" },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("full simulation scenario: base, simulated dark, hidden light, width", () => {
    const initial = [
      {},
      { maxWidth: 991 },
      { mediaType: "all" as const }, // simulated dark (always applies)
      { mediaType: "not all" as const }, // simulated light (hidden)
      { minWidth: 1280 },
    ];
    const expected = [
      {},
      { mediaType: "all" as const },
      { mediaType: "not all" as const },
      { maxWidth: 991 },
      { minWidth: 1280 },
    ];
    const sorted = initial.sort(compareMedia);
    expect(sorted).toStrictEqual(expected);
  });

  test("orders unconditional reduced-motion before conditional compound reduced-motion", () => {
    const initial = [
      { condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)" },
      { condition: "(prefers-reduced-motion: reduce)" },
    ];
    const expected = [
      { condition: "(prefers-reduced-motion: reduce)" },
      { condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)" },
    ];
    expect(initial.sort(compareMedia)).toStrictEqual(expected);
  });

  test("is transitive and permutation-invariant across normal, mixed, and reduced-motion condition classes", () => {
    const dark = { condition: "(prefers-color-scheme: dark)" };
    const noPref = { condition: "(prefers-reduced-motion: no-preference)" };
    const mixed = {
      condition: "(prefers-reduced-motion: reduce), (min-width: 768px)",
    };
    const reducePlain = { condition: "(prefers-reduced-motion: reduce)" };
    const reduceBool = { condition: "(prefers-reduced-motion)" };
    const reduceWidth = {
      condition: "(min-width: 768px) and (prefers-reduced-motion: reduce)",
    };
    const reduceScreen = {
      condition: "screen and (prefers-reduced-motion: reduce)",
    };

    // Previously cyclic triple: dark, reducePlain, reduceWidth
    const triple = [dark, reducePlain, reduceWidth];
    const expectedTriple = [dark, reducePlain, reduceWidth];
    const permutations = [
      [triple[0], triple[1], triple[2]],
      [triple[0], triple[2], triple[1]],
      [triple[1], triple[0], triple[2]],
      [triple[1], triple[2], triple[0]],
      [triple[2], triple[0], triple[1]],
      [triple[2], triple[1], triple[0]],
    ];
    for (const perm of permutations) {
      expect([...perm].sort(compareMedia)).toStrictEqual(expectedTriple);
    }

    // Full set across all condition classes + base + simulated + width-based
    const allConditions = [
      { mediaType: "all" as const },
      dark,
      noPref,
      mixed,
      reduceBool,
      reducePlain,
      reduceWidth,
      reduceScreen,
    ];
    // Verify antisymmetry and transitivity across every triple of conditions
    for (const a of allConditions) {
      expect(compareMedia(a, a)).toBe(0);
      for (const b of allConditions) {
        expect(
          Math.sign(compareMedia(a, b)) + Math.sign(compareMedia(b, a))
        ).toBe(0);
        for (const c of allConditions) {
          if (compareMedia(a, b) <= 0 && compareMedia(b, c) <= 0) {
            expect(compareMedia(a, c)).toBeLessThanOrEqual(0);
          }
        }
      }
    }

    const expectedFull = [
      {},
      { mediaType: "all" as const },
      dark,
      noPref,
      mixed,
      reducePlain,
      reduceBool,
      reduceWidth,
      reduceScreen,
      { maxWidth: 991 },
      { minWidth: 1280 },
    ];
    expect([...expectedFull].reverse().sort(compareMedia)).toStrictEqual(
      expectedFull
    );
    expect(
      [
        { minWidth: 1280 },
        reduceWidth,
        dark,
        reducePlain,
        {},
        mixed,
        { maxWidth: 991 },
        reduceScreen,
        noPref,
        { mediaType: "all" as const },
        reduceBool,
      ].sort(compareMedia)
    ).toStrictEqual(expectedFull);
  });

  test("preserves original cascade rank and order via sortCondition when simulating normal conditions", () => {
    const entries = [
      { id: "portrait", condition: "orientation:portrait" },
      { id: "dark", condition: "prefers-color-scheme:dark" },
      { id: "contrast", condition: "prefers-contrast:more" },
      {
        id: "not-reduce",
        condition: "not (prefers-reduced-motion: reduce)",
      },
      {
        id: "dark-and-not-reduce",
        condition:
          "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: reduce))",
      },
      {
        id: "reduce-or-light",
        condition:
          "(prefers-reduced-motion: reduce), (prefers-color-scheme: light)",
      },
      {
        id: "bool-reduce-or-light",
        condition: "(prefers-reduced-motion), (prefers-color-scheme: light)",
      },
      {
        id: "not-no-pref-or-light",
        condition:
          "not (prefers-reduced-motion: no-preference), (prefers-color-scheme: light)",
      },
      {
        id: "reduce-or-dark",
        condition:
          "(prefers-reduced-motion: reduce), (prefers-color-scheme: dark)",
      },
      {
        id: "compound-comma-list",
        condition:
          "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark), (min-width: 768px) and (prefers-color-scheme: light)",
      },
      { id: "plain-reduce", condition: "prefers-reduced-motion:reduce" },
      { id: "bool-reduce", condition: "(prefers-reduced-motion)" },
      {
        id: "not-no-pref",
        condition: "not (prefers-reduced-motion: no-preference)",
      },
      {
        id: "dark-and-reduce",
        condition:
          "(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)",
      },
      {
        id: "reduce-and-dark",
        condition:
          "(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)",
      },
      {
        id: "dark-and-bool-reduce",
        condition: "(prefers-color-scheme: dark) and (prefers-reduced-motion)",
      },
      {
        id: "dark-and-not-no-pref",
        condition:
          "(prefers-color-scheme: dark) and (not (prefers-reduced-motion: no-preference))",
      },
    ];

    const publishedOrder = [...entries]
      .sort((a, b) => compareMedia(a, b))
      .map((entry) => entry.id);

    const simulatedEntries = entries.map((entry) => ({
      id: entry.id,
      options: simulateMediaFeatureCondition(
        entry.condition,
        "prefers-color-scheme",
        "dark"
      ) ?? { condition: entry.condition },
    }));

    const simulatedOrder = [...simulatedEntries]
      .reverse()
      .sort((a, b) => compareMedia(a.options, b.options))
      .map((entry) => entry.id);

    expect(simulatedOrder).toEqual(publishedOrder);

    // Every dark + reduce compound (including boolean and negated forms) must
    // follow every plain unconditional reduce condition.
    for (const plainId of ["plain-reduce", "bool-reduce", "not-no-pref"]) {
      for (const compoundId of [
        "dark-and-reduce",
        "reduce-and-dark",
        "dark-and-bool-reduce",
        "dark-and-not-no-pref",
      ]) {
        expect(simulatedOrder.indexOf(compoundId)).toBeGreaterThan(
          simulatedOrder.indexOf(plainId)
        );
      }
    }

    // Mixed comma lists remain rank 0 (before portrait/dark/contrast/plain-reduce)
    for (const mixedId of [
      "reduce-or-light",
      "bool-reduce-or-light",
      "not-no-pref-or-light",
      "reduce-or-dark",
      "compound-comma-list",
    ]) {
      expect(simulatedOrder.indexOf(mixedId)).toBeLessThan(
        simulatedOrder.indexOf("portrait")
      );
      expect(simulatedOrder.indexOf(mixedId)).toBeLessThan(
        simulatedOrder.indexOf("plain-reduce")
      );
    }
  });
});
