import { describe, expect, test } from "vitest";
import {
  rewriteAnimationCssText,
  rewriteAnimationStyleValue,
} from "./keyframes";

describe("rewriteAnimationStyleValue", () => {
  test("rewrites animation-name values while keeping keywords, vars, and external names intact", () => {
    const inScope = new Set(["fadeIn", "slideUp", "é"]);

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        { type: "unparsed", value: "fadeIn" },
        new Set()
      )
    ).toEqual({ type: "unparsed", value: "fadeIn" });

    expect(
      rewriteAnimationStyleValue(
        "animationName",
        { type: "unparsed", value: "fadeIn" },
        inScope
      )
    ).toEqual({
      type: "unparsed",
      value: "var(--ws-kf-fadeIn, fadeIn)",
    });

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        {
          type: "unparsed",
          value: 'fadeIn, externalAnim, "slideUp", var(--my-anim), none',
        },
        inScope
      )
    ).toEqual({
      type: "unparsed",
      value:
        'var(--ws-kf-fadeIn, fadeIn), externalAnim, var(--ws-kf-slideUp, "slideUp"), var(--my-anim), none',
    });

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        { type: "keyword", value: "none" },
        inScope
      )
    ).toEqual({ type: "keyword", value: "none" });

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        { type: "var", value: "my-anim" },
        inScope
      )
    ).toEqual({ type: "var", value: "my-anim" });

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        { type: "unparsed", value: "é" },
        inScope
      )
    ).toEqual({
      type: "unparsed",
      value: "var(--ws-kf-_e9_, é)",
    });

    expect(
      rewriteAnimationStyleValue(
        "animation-name",
        {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn" },
            { type: "unparsed", value: "externalAnim" },
          ],
        },
        inScope
      )
    ).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "var(--ws-kf-fadeIn, fadeIn)" },
        { type: "unparsed", value: "externalAnim" },
      ],
    });
  });

  test("rewrites animation shorthand including comma-separated lists while preserving full syntax", () => {
    const inScope = new Set([
      "fadeIn",
      "slideUp",
      "reverse",
      "ease",
      "--scroll-tl",
    ]);

    expect(
      rewriteAnimationStyleValue(
        "animation",
        { type: "unparsed", value: "fadeIn 1s" },
        inScope
      )
    ).toEqual({
      type: "unparsed",
      value: "var(--ws-kf-fadeIn, fadeIn) 1s",
    });

    expect(
      rewriteAnimationCssText(
        "animation",
        "fadeIn 1s ease-in 200ms infinite alternate forwards running, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1), 300ms steps(4, end) 50ms 2 alternate-reverse backwards paused slideUp",
        inScope
      )
    ).toBe(
      "var(--ws-kf-fadeIn, fadeIn) 1s ease-in 200ms infinite alternate forwards running, externalSpin 2s cubic-bezier(0.1, 0.2, 0.3, 1), 300ms steps(4, end) 50ms 2 alternate-reverse backwards paused var(--ws-kf-slideUp, slideUp)"
    );

    // Preserves animation-timeline functions, auto, and dashed-ident timelines
    expect(
      rewriteAnimationCssText(
        "animation",
        "fadeIn 1s linear(0, 0.5 50%, 1) scroll(root block), slideUp 500ms view(block 10% 20%), fadeIn 1s auto, fadeIn 1s --scroll-tl",
        inScope
      )
    ).toBe(
      "var(--ws-kf-fadeIn, fadeIn) 1s linear(0, 0.5 50%, 1) scroll(root block), var(--ws-kf-slideUp, slideUp) 500ms view(block 10% 20%), var(--ws-kf-fadeIn, fadeIn) 1s auto, var(--ws-kf-fadeIn, fadeIn) 1s --scroll-tl"
    );

    // Preserves var() references in animation shorthand
    expect(
      rewriteAnimationCssText(
        "animation",
        "fadeIn var(--dur, 1s) ease-in, var(--my-anim) 1s ease-out",
        inScope
      )
    ).toBe(
      "var(--ws-kf-fadeIn, fadeIn) var(--dur, 1s) ease-in, var(--my-anim) 1s ease-out"
    );

    // Disambiguates CSS keywords vs keyframe names per spec
    expect(
      rewriteAnimationCssText("animation", "1s ease reverse", inScope)
    ).toBe("1s ease reverse");
    expect(
      rewriteAnimationCssText("animation", "1s ease reverse reverse", inScope)
    ).toBe("1s ease reverse var(--ws-kf-reverse, reverse)");
    expect(
      rewriteAnimationCssText(
        "animation",
        "1s ease cubic-bezier(0.1, 0.2, 0.3, 1)",
        inScope
      )
    ).toBe("1s var(--ws-kf-ease, ease) cubic-bezier(0.1, 0.2, 0.3, 1)");
    expect(rewriteAnimationCssText("animation", '1s "reverse"', inScope)).toBe(
      '1s var(--ws-kf-reverse, "reverse")'
    );
    expect(
      rewriteAnimationCssText("animation", "1s none fadeIn", inScope)
    ).toBe("1s none var(--ws-kf-fadeIn, fadeIn)");
    expect(
      rewriteAnimationCssText("animation", "1s forwards auto none", inScope)
    ).toBe("1s forwards auto none");

    // Leaves CSS-wide keywords and unrelated properties untouched
    expect(rewriteAnimationCssText("animation", "inherit", inScope)).toBe(
      "inherit"
    );
    expect(
      rewriteAnimationStyleValue(
        "transition",
        { type: "unparsed", value: "fadeIn 1s" },
        inScope
      )
    ).toEqual({ type: "unparsed", value: "fadeIn 1s" });
  });
});
