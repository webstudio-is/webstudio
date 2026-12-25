import { describe, expect, test } from "vitest";
import { isLayerValueItem, type StyleValue } from "@webstudio-is/css-engine";
import {
  collectAnimationNamesInCssStylesheet,
  collectAnimationNamesInCssText,
  collectAnimationNamesInStyleValue,
  getAnimationLayerKeyframeName,
  getAnimationRewritableProperty,
  parseAnimationNameValue,
  renameAnimationNamesInCssStylesheet,
  renameAnimationNamesInCssText,
  renameAnimationNamesInStyleValue,
  splitAnimationStyleValueLayers,
} from "./keyframes";

describe("animation keyframes helpers", () => {
  test("renames animation-name values while keeping keywords, vars, and external names intact", () => {
    const renameMap = new Map([
      ["fadeIn", "fadeIn-2"],
      ["slideUp", "slideUp-2"],
    ]);

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        { type: "unparsed", value: "fadeIn" },
        new Map()
      )
    ).toEqual({ type: "unparsed", value: "fadeIn" });

    expect(
      renameAnimationNamesInStyleValue(
        "animationName",
        { type: "unparsed", value: "fadeIn" },
        renameMap
      )
    ).toEqual({
      type: "unparsed",
      value: "fadeIn-2",
    });

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        {
          type: "unparsed",
          value: 'fadeIn, externalAnim, "slideUp", var(--my-anim), none',
        },
        renameMap
      )
    ).toEqual({
      type: "unparsed",
      value: 'fadeIn-2, externalAnim, "slideUp-2", var(--my-anim), none',
    });

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        { type: "keyword", value: "none" },
        renameMap
      )
    ).toEqual({ type: "keyword", value: "none" });

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        { type: "var", value: "my-anim" },
        renameMap
      )
    ).toEqual({ type: "var", value: "my-anim" });

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn" },
            { type: "unparsed", value: "externalAnim" },
          ],
        },
        renameMap
      )
    ).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "fadeIn-2" },
        { type: "unparsed", value: "externalAnim" },
      ],
    });
  });

  test("renames animation shorthand including comma-separated lists while preserving full syntax", () => {
    const renameMap = new Map([
      ["fadeIn", "fadeIn-2"],
      ["slideUp", "slideUp-2"],
      ["reverse", "reverse-2"],
      ["ease", "ease-2"],
      ["--scroll-tl", "--scroll-tl-2"],
    ]);

    expect(
      renameAnimationNamesInCssText(
        "animation",
        "fadeIn 1s ease-in 200ms infinite alternate forwards running, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1), 300ms steps(4, end) 50ms 2 alternate-reverse backwards paused slideUp",
        renameMap
      )
    ).toBe(
      "fadeIn-2 1s ease-in 200ms infinite alternate forwards running, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1), 300ms steps(4, end) 50ms 2 alternate-reverse backwards paused slideUp-2"
    );

    expect(
      renameAnimationNamesInCssText(
        "animation",
        "fadeIn 1s linear(0, 0.5 50%, 1) scroll(root block), slideUp 500ms view(block 10% 20%), fadeIn 1s auto, fadeIn 1s --scroll-tl",
        renameMap
      )
    ).toBe(
      "fadeIn-2 1s linear(0, 0.5 50%, 1) scroll(root block), slideUp-2 500ms view(block 10% 20%), fadeIn-2 1s auto, fadeIn-2 1s --scroll-tl"
    );

    expect(
      renameAnimationNamesInCssText(
        "animation",
        "fadeIn var(--dur, 1s) ease-in, var(--my-anim) 1s ease-out",
        renameMap
      )
    ).toBe("fadeIn-2 var(--dur, 1s) ease-in, var(--my-anim) 1s ease-out");

    // Disambiguates CSS keywords vs keyframe names per spec
    expect(
      renameAnimationNamesInCssText("animation", "1s ease reverse", renameMap)
    ).toBe("1s ease reverse");
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s ease reverse reverse",
        renameMap
      )
    ).toBe("1s ease reverse reverse-2");
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s ease cubic-bezier(0.1, 0.2, 0.3, 1)",
        renameMap
      )
    ).toBe("1s ease-2 cubic-bezier(0.1, 0.2, 0.3, 1)");
    expect(
      renameAnimationNamesInCssText("animation", '1s "reverse"', renameMap)
    ).toBe('1s "reverse-2"');
    expect(
      renameAnimationNamesInCssText("animation", "1s none fadeIn", renameMap)
    ).toBe("1s none fadeIn-2");
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s fadeIn",
        new Map([["fadeIn", "reverse"]])
      )
    ).toBe('1s "reverse"');
    expect(
      renameAnimationNamesInCssText("animation", "1s default", renameMap)
    ).toBe("1s default");
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "auto fadeIn scroll(), fadeIn auto linear view(), auto fadeIn --scroll-tl, auto scroll(), auto 200ms fadeIn scroll(), auto 200ms scroll()",
        renameMap
      )
    ).toBe(
      "auto fadeIn-2 scroll(), fadeIn-2 auto linear view(), auto fadeIn-2 --scroll-tl, auto scroll(), auto 200ms fadeIn-2 scroll(), auto 200ms scroll()"
    );
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "auto scroll(), auto 200ms scroll()"
        )
      )
    ).toEqual([]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s fadeIn, 1s fadeIn --scroll-tl",
        new Map([["fadeIn", "--custom"]])
      )
    ).toBe('1s "--custom", 1s "--custom" --scroll-tl');
    expect(
      renameAnimationNamesInCssText("animation", "inherit", renameMap)
    ).toBe("inherit");
  });

  test("collects referenced animation names and splits comma-separated animation longhands", () => {
    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation-name", {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn" },
            { type: "keyword", value: "none" },
            { type: "unparsed", value: "slideUp" },
          ],
        })
      )
    ).toEqual(["fadeIn", "slideUp"]);

    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation", {
          type: "unparsed",
          value: "fadeIn 1s ease-in, 500ms linear slideUp, 1s ease none",
        })
      )
    ).toEqual(["fadeIn", "slideUp"]);

    expect(
      splitAnimationStyleValueLayers("animation-timing-function", {
        type: "unparsed",
        value: "cubic-bezier(0.1, 0.2, 0.3, 1), linear(0 0%, 1 100%), ease-out",
      })
    ).toEqual([
      {
        type: "function",
        name: "cubic-bezier",
        args: {
          type: "layers",
          value: [
            { type: "unit", unit: "number", value: 0.1 },
            { type: "unit", unit: "number", value: 0.2 },
            { type: "unit", unit: "number", value: 0.3 },
            { type: "unit", unit: "number", value: 1 },
          ],
        },
      },
      { type: "unparsed", value: "linear(0 0%, 1 100%)" },
      { type: "keyword", value: "ease-out" },
    ]);

    expect(
      splitAnimationStyleValueLayers("animation-range-start", {
        type: "unparsed",
        value: "entry 0%, cover 10%",
      })
    ).toEqual([
      {
        type: "tuple",
        value: [
          { type: "keyword", value: "entry" },
          { type: "unit", unit: "%", value: 0 },
        ],
      },
      {
        type: "tuple",
        value: [
          { type: "keyword", value: "cover" },
          { type: "unit", unit: "%", value: 10 },
        ],
      },
    ]);

    expect(
      splitAnimationStyleValueLayers("animation-range-start", {
        type: "tuple",
        value: [
          { type: "keyword", value: "entry" },
          { type: "unit", value: 20, unit: "%" },
        ],
      })
    ).toEqual([
      {
        type: "tuple",
        value: [
          { type: "keyword", value: "entry" },
          { type: "unit", value: 20, unit: "%" },
        ],
      },
    ]);

    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation", {
          type: "tuple",
          hidden: true,
          value: [
            { type: "unit", value: 1, unit: "s" },
            { type: "unparsed", value: "fadeIn" },
          ],
        })
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInStyleValue(
        "animation",
        {
          type: "tuple",
          hidden: true,
          value: [
            { type: "unit", value: 1, unit: "s" },
            { type: "unparsed", value: "fadeIn" },
          ],
        },
        new Map([["fadeIn", "fadeIn-2"]])
      )
    ).toEqual({
      type: "unparsed",
      value: "1s fadeIn-2",
      hidden: true,
    });
  });

  test("does not misclassify auto as duration after a <time> token in animation shorthand", () => {
    expect(
      Array.from(
        collectAnimationNamesInCssText("animation", "1s auto scroll()")
      )
    ).toEqual(["auto"]);
    expect(
      Array.from(collectAnimationNamesInCssText("animation", "1s auto auto"))
    ).toEqual(["auto"]);
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "auto 200ms fadeIn scroll()"
        )
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s auto scroll()",
        new Map([["auto", "auto-2"]])
      )
    ).toBe("1s auto-2 scroll()");
  });

  test("collects and renames animation names across @supports, @layer, and range @media in CSS stylesheets without touching @keyframes bodies", () => {
    const css = `
      @keyframes heroReveal { from { opacity: 0; } to { opacity: 1; } }
      @supports (animation-timeline: scroll()) {
        .hero { animation: heroReveal 1s ease !important; }
      }
      @layer motion {
        @media (width > 600px) {
          .card { ANIMATION-NAME: heroReveal, slideIn; }
        }
      }
    `;
    expect(
      Array.from(collectAnimationNamesInCssStylesheet(css)).sort()
    ).toEqual(["heroReveal", "slideIn"]);

    const renamed = renameAnimationNamesInCssStylesheet(
      css,
      new Map([["heroReveal", "heroReveal-1"]])
    );
    expect(renamed).toContain("@keyframes heroReveal {");
    expect(renamed).toContain("animation: heroReveal-1 1s ease !important;");
    expect(renamed).toContain("ANIMATION-NAME: heroReveal-1, slideIn;");
  });

  test("collects and renames keyframe names inside var() fallbacks", () => {
    const varWithFallback = {
      type: "var" as const,
      value: "my-anim",
      fallback: { type: "unparsed" as const, value: "fadeIn" },
    };
    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation-name", varWithFallback)
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        varWithFallback,
        new Map([["fadeIn", "heroFadeIn"]])
      )
    ).toEqual({
      type: "var",
      value: "my-anim",
      fallback: { type: "unparsed", value: "heroFadeIn" },
    });

    const varShorthandFallback = {
      type: "var" as const,
      value: "my-shorthand",
      fallback: { type: "unparsed" as const, value: "1s ease fadeIn" },
    };
    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation", varShorthandFallback)
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInStyleValue(
        "animation",
        varShorthandFallback,
        new Map([["fadeIn", "heroFadeIn"]])
      )
    ).toEqual({
      type: "var",
      value: "my-shorthand",
      fallback: { type: "unparsed", value: "1s ease heroFadeIn" },
    });
  });

  test("collects and renames keyframe names inside raw CSS var() fallbacks", () => {
    const renameMap = new Map([
      ["fadeIn", "fadeIn-2"],
      ["slideUp", "slideUp-2"],
      ["--scroll-tl", "--scroll-tl-2"],
    ]);

    expect(
      Array.from(
        collectAnimationNamesInCssText("animation-name", "var(--anim, fadeIn)")
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        "var(--anim, fadeIn)",
        renameMap
      )
    ).toBe("var(--anim, fadeIn-2)");

    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation-name",
          "var(--a, var(--b, fadeIn)), slideUp"
        )
      )
    ).toEqual(["fadeIn", "slideUp"]);
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        "var(--a, var(--b, fadeIn)), slideUp",
        renameMap
      )
    ).toBe("var(--a, var(--b, fadeIn-2)), slideUp-2");

    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation-name",
          'var(--anim, fadeIn, "slideUp")'
        )
      )
    ).toEqual(["fadeIn", "slideUp"]);
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        'var(--anim, fadeIn, "slideUp")',
        renameMap
      )
    ).toBe('var(--anim, fadeIn-2, "slideUp-2")');

    // Malformed custom property names in var() are ignored
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation-name",
          "var(not-a-var, fadeIn), var(--, slideUp)"
        )
      )
    ).toEqual([]);
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        "var(not-a-var, fadeIn), var(--, slideUp)",
        renameMap
      )
    ).toBe("var(not-a-var, fadeIn), var(--, slideUp)");

    // Shorthand raw CSS var() fallbacks (name-only, full shorthand, nested, multi-item)
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "var(--dur, 1s) var(--ease, ease-in) var(--anim, fadeIn)"
        )
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "var(--dur, 1s) var(--ease, ease-in) var(--anim, fadeIn)",
        renameMap
      )
    ).toBe("var(--dur, 1s) var(--ease, ease-in) var(--anim, fadeIn-2)");

    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "var(--anim, 1s ease fadeIn, 2s linear slideUp)"
        )
      )
    ).toEqual(["fadeIn", "slideUp"]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "var(--anim, 1s ease fadeIn, 2s linear slideUp)",
        renameMap
      )
    ).toBe("var(--anim, 1s ease fadeIn-2, 2s linear slideUp-2)");

    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s ease var(--anim, fadeIn)",
        new Map([["fadeIn", "reverse"]])
      )
    ).toBe('1s ease var(--anim, "reverse")');

    // When an explicit keyframe name is already present outside var(), do not touch other var() fallbacks
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "var(--tl, --scroll-tl) 1s fadeIn"
        )
      )
    ).toEqual(["fadeIn"]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "var(--tl, --scroll-tl) 1s fadeIn",
        renameMap
      )
    ).toBe("var(--tl, --scroll-tl) 1s fadeIn-2");

    // Unparsed StyleValue and CSS stylesheets delegate to raw CSS AST traversal
    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        { type: "unparsed", value: "var(--anim, fadeIn)" },
        renameMap
      )
    ).toEqual({
      type: "unparsed",
      value: "var(--anim, fadeIn-2)",
    });

    const css = `
      .card { animation-name: var(--anim, fadeIn); }
      .hero { animation: 1s ease var(--hero-anim, var(--fallback, slideUp)); }
    `;
    expect(
      Array.from(collectAnimationNamesInCssStylesheet(css)).sort()
    ).toEqual(["fadeIn", "slideUp"]);
    const renamedCss = renameAnimationNamesInCssStylesheet(css, renameMap);
    expect(renamedCss).toContain("animation-name: var(--anim, fadeIn-2);");
    expect(renamedCss).toContain(
      "animation: 1s ease var(--hero-anim, var(--fallback, slideUp-2));"
    );
  });

  test("quotes reserved keywords when renaming animation names directly", () => {
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        "fadeIn",
        new Map([["fadeIn", "none"]])
      )
    ).toBe('"none"');
    expect(
      renameAnimationNamesInCssText(
        "animation-name",
        "fadeIn",
        new Map([["fadeIn", "default"]])
      )
    ).toBe('"default"');
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s fadeIn",
        new Map([["fadeIn", "inherit"]])
      )
    ).toBe('1s "inherit"');
  });

  test("parses quoted and escaped animation-name values by CSS semantics", () => {
    expect(parseAnimationNameValue('"fadeIn"')).toBe("fadeIn");
    expect(parseAnimationNameValue("'fadeIn'")).toBe("fadeIn");
    expect(parseAnimationNameValue("\\66 adeIn")).toBe("fadeIn");
    expect(parseAnimationNameValue('"none"')).toBe("none");
    expect(parseAnimationNameValue("none")).toBeUndefined();
    expect(parseAnimationNameValue("initial")).toBeUndefined();
    expect(
      getAnimationLayerKeyframeName({ type: "unparsed", value: '"fadeIn"' })
    ).toBe("fadeIn");
    expect(
      getAnimationLayerKeyframeName({ type: "keyword", value: "none" })
    ).toBeUndefined();
  });

  test("preserves outer shorthand slots when resolving var() fallbacks", () => {
    expect(
      Array.from(
        collectAnimationNamesInCssText(
          "animation",
          "1s alternate var(--a, reverse)"
        )
      )
    ).toEqual(["reverse"]);
    expect(
      Array.from(
        collectAnimationNamesInCssText("animation", "1s ease var(--a, ease-in)")
      )
    ).toEqual(["ease-in"]);
    expect(
      renameAnimationNamesInCssText(
        "animation",
        "1s alternate var(--a, reverse)",
        new Map([["reverse", "reverse-2"]])
      )
    ).toBe("1s alternate var(--a, reverse-2)");
  });

  test("preserves hidden layers and fallback slots across collection and rename", () => {
    const layers: StyleValue = {
      type: "layers",
      hidden: true,
      value: [
        {
          type: "tuple",
          hidden: true,
          value: [
            { type: "unit", value: 1, unit: "s" },
            { type: "keyword", value: "fade" },
          ],
        },
        {
          type: "var",
          value: "motion",
          fallback: {
            type: "unparsed",
            hidden: true,
            value: "1s ease var(--a, var(--b, ease-in)), 2s fade",
          },
        },
        {
          type: "var",
          value: "other",
          fallback: { type: "unit", value: 1, unit: "s" },
        },
      ],
    };
    expect([...collectAnimationNamesInStyleValue("animation", layers)]).toEqual(
      ["fade", "ease-in"]
    );
    expect(
      renameAnimationNamesInStyleValue(
        "animation",
        layers,
        new Map([["absent", "unused"]])
      )
    ).toBe(layers);
    expect(
      renameAnimationNamesInStyleValue(
        "animation",
        layers,
        new Map([
          ["fade", "rise"],
          ["ease-in", "pop"],
        ])
      )
    ).toEqual({
      ...layers,
      value: [
        { type: "unparsed", hidden: true, value: "1s rise" },
        {
          type: "var",
          value: "motion",
          fallback: {
            type: "unparsed",
            hidden: true,
            value: "1s ease var(--a, var(--b, pop)), 2s rise",
          },
        },
        layers.value[2],
      ],
    });
    // A longhand needs one token, even when one token is a fallback.
    expect([
      ...collectAnimationNamesInCssText(
        "animation-name",
        "fade var(--a, pop), var(--b, rise)"
      ),
    ]).toEqual(["rise"]);
  });

  test("skips @keyframes definitions in animation property rewrites", () => {
    const keyframesValue = {
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 0,
            },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: {
              type: "unit" as const,
              unit: "number" as const,
              value: 1,
            },
          },
        },
      ],
    };
    expect(getAnimationRewritableProperty("@keyframes fadeIn")).toBeUndefined();
    expect(getAnimationRewritableProperty("--animation-name")).toBeUndefined();
    expect(
      Array.from(
        collectAnimationNamesInStyleValue("@keyframes fadeIn", keyframesValue)
      )
    ).toEqual([]);
    expect(
      renameAnimationNamesInStyleValue(
        "@keyframes fadeIn",
        keyframesValue,
        new Map([["fadeIn", "fadeIn-2"]])
      )
    ).toBe(keyframesValue);
  });

  test("isLayerValueItem distinguishes valid layer items from non-layer StyleValue variants", () => {
    const validItems: StyleValue[] = [
      { type: "keyword", value: "none" },
      { type: "unit", value: 1, unit: "s" },
      { type: "unparsed", value: "fadeIn" },
      { type: "var", value: "anim" },
      { type: "invalid", value: "bad" },
    ];
    for (const item of validItems) {
      expect(isLayerValueItem(item)).toBe(true);
    }

    const nonLayerItems: StyleValue[] = [
      { type: "layers", value: [] },
      { type: "fontFamily", value: ["Inter"] },
      { type: "guaranteedInvalid" },
      { type: "unset", value: "" },
      { type: "keyframes", value: [] },
    ];
    for (const item of nonLayerItems) {
      expect(isLayerValueItem(item)).toBe(false);
    }
  });
});
