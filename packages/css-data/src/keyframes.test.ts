import { describe, expect, test } from "vitest";
import {
  collectAnimationNamesInStyleValue,
  renameAnimationNamesInCssText,
  renameAnimationNamesInStyleValue,
  splitAnimationStyleValueLayers,
} from "./keyframes";

describe("animation keyframes helpers", () => {
  test("renames animation-name values while keeping keywords, vars, external names, and row labels intact", () => {
    const renameMap = new Map([
      ["fadeIn", "fadeIn-2"],
      ["slideUp", "slideUp-2"],
    ]);

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        { type: "unparsed", value: "fadeIn", label: "Hero entrance" },
        new Map()
      )
    ).toEqual({ type: "unparsed", value: "fadeIn", label: "Hero entrance" });

    expect(
      renameAnimationNamesInStyleValue(
        "animationName",
        { type: "unparsed", value: "fadeIn", label: "Hero entrance" },
        renameMap
      )
    ).toEqual({
      type: "unparsed",
      value: "fadeIn-2",
      label: "Hero entrance",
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
        { type: "var", value: "my-anim", label: "Var anim" },
        renameMap
      )
    ).toEqual({ type: "var", value: "my-anim", label: "Var anim" });

    expect(
      renameAnimationNamesInStyleValue(
        "animation-name",
        {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn", label: "First row" },
            { type: "unparsed", value: "externalAnim", label: "External" },
          ],
        },
        renameMap
      )
    ).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "fadeIn-2", label: "First row" },
        { type: "unparsed", value: "externalAnim", label: "External" },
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
      renameAnimationNamesInCssText("animation", "inherit", renameMap)
    ).toBe("inherit");
  });

  test("collects referenced animation names and splits comma-separated animation longhands", () => {
    expect(
      Array.from(
        collectAnimationNamesInStyleValue("animation-name", {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn", label: "Intro" },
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
      { type: "unparsed", value: "linear(0 0%,1 100%)" },
      { type: "keyword", value: "ease-out" },
    ]);

    expect(
      splitAnimationStyleValueLayers("animation-name", {
        type: "unparsed",
        value: "fadeIn",
        label: "Single label",
      })
    ).toEqual([{ type: "unparsed", value: "fadeIn", label: "Single label" }]);
  });
});
