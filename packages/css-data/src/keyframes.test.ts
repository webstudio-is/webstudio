import { describe, expect, test } from "vitest";
import {
  collectAnimationNamesInCssStylesheet,
  collectAnimationNamesInCssText,
  collectAnimationNamesInStyleValue,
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
});
