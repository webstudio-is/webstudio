/// <reference types="@vitest/browser/matchers" />

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import type { AnimationAction, GlobalKeyframesMap } from "@webstudio-is/sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  AnimateChildren,
  buildStylesBeforeAnimateCss,
} from "./animate-children";
import type { RuntimeBreakpoint } from "./shared/breakpoints";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const waitForAnimation = async (
  target: HTMLElement,
  timeoutMs = 3000
): Promise<Animation> => {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const animation = target
      .getAnimations()
      .find((anim) => anim.id.includes("-=#=-"));
    if (animation !== undefined) {
      return animation;
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  throw new Error("Timed out waiting for WAAPI animation on target element");
};

const waitForFrames = async (count = 3) => {
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
};

const renderAnimation = async ({
  scrollerStyle,
  cssText,
  breakpoints = [],
  keyframes = {},
  onError = vi.fn(),
  children,
}: {
  scrollerStyle?: Record<string, string>;
  cssText?: string;
  breakpoints?: RuntimeBreakpoint[];
  keyframes?: GlobalKeyframesMap;
  onError?: (error: unknown) => void;
  children: ReturnType<typeof createElement>[];
}) => {
  const container = document.createElement("div");
  document.body.append(container);
  let styleElement: HTMLStyleElement | undefined;
  if (cssText !== undefined) {
    styleElement = document.createElement("style");
    styleElement.textContent = cssText;
    document.head.append(styleElement);
  }
  const root = createRoot(container);
  const cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
    styleElement?.remove();
  };

  try {
    await act(async () => {
      root.render(
        createElement(
          ReactSdkContext.Provider,
          {
            value: {
              imageLoader: ({ src }) => src,
              assetBaseUrl: "/",
              resources: {},
              breakpoints,
              keyframes,
              onError,
            },
          },
          createElement(
            "div",
            {
              "data-testid": "scroller",
              style: {
                height: "100px",
                overflowY: "scroll",
                position: "relative",
                ...scrollerStyle,
              },
            },
            ...children
          )
        )
      );
    });

    const scroller = container.querySelector<HTMLElement>(
      '[data-testid="scroller"]'
    )!;
    const target = container.querySelector<HTMLElement>(
      '[data-testid="target"]'
    )!;
    const animation = await waitForAnimation(target);

    return {
      scroller,
      target,
      animation,
      onError,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

const renderScrollAnimation = ({
  action,
  scrollerStyle,
  targetStyle,
  cssText,
  onError,
}: {
  action: AnimationAction;
  scrollerStyle?: Record<string, string>;
  targetStyle?: Record<string, string> | null;
  cssText?: string;
  onError?: (error: unknown) => void;
}) =>
  renderAnimation({
    scrollerStyle,
    cssText,
    onError,
    children: [
      createElement(
        "div",
        { key: "content", style: { height: "500px" } },
        createElement(
          AnimateChildren,
          { action },
          createElement("div", {
            "data-testid": "target",
            ...(targetStyle === null
              ? {}
              : {
                  style: {
                    height: "50px",
                    ...targetStyle,
                  },
                }),
          })
        )
      ),
    ],
  });

test("applies per-keyframe easing only to its outgoing segment", async () => {
  const { scroller, target, animation, cleanup } = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Segment ease",
          timing: {
            easing: "linear",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "steps(1, end)",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.5,
              styles: { opacity: { type: "unit", value: 0.5, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(effect.getTiming().easing).toBe("linear");
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      "steps(1)",
      "linear",
      "linear",
    ]);

    // 25% scroll falls inside [0, 0.5] -> stop 0's steps(1, end) holds opacity at 0
    scroller.scrollTop = 100;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0, 2);

    // 75% scroll falls inside [0.5, 1] -> stop 1 omitted easing defaults to linear (0.75)
    scroller.scrollTop = 300;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.75, 2);
  } finally {
    await cleanup();
  }
});

test("omitting per-keyframe easing preserves linear segment defaults", async () => {
  const { scroller, target, animation, cleanup } = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Default linear segments",
          timing: {
            easing: "linear",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.5,
              styles: { opacity: { type: "unit", value: 0.5, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(effect.getTiming().easing).toBe("linear");
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      "linear",
      "linear",
      "linear",
    ]);

    scroller.scrollTop = 100;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.25, 2);

    scroller.scrollTop = 300;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.75, 2);
  } finally {
    await cleanup();
  }
});

test("resolves direct, inherited, chained, cyclic, and fallback CSS variable easings without mutating target style", async () => {
  const onError = vi.fn();
  const { target, animation, cleanup } = await renderScrollAnimation({
    onError,
    cssText: '[data-testid="target"] { --direct-ease: ease-in; }',
    scrollerStyle: {
      "--ancestor-ease": "ease-out",
      "--chain-a": "var(--chain-b)",
      "--chain-b": "cubic-bezier(0.2, 0.8, 0.2, 1)",
      "--cycle-a": "var(--cycle-b)",
      "--cycle-b": "var(--cycle-a)",
    },
    targetStyle: null,
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "CSS variable easings",
          timing: {
            easing: "var(--ancestor-ease)",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "var(--direct-ease)",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.15,
              easing: "var(--chain-a)",
              styles: {
                opacity: { type: "unit", value: 0.15, unit: "number" },
              },
            },
            {
              offset: 0.3,
              easing: "var(--unset-outer, VAR(--unset-inner, ease-in-out))",
              styles: { opacity: { type: "unit", value: 0.3, unit: "number" } },
            },
            {
              offset: 0.5,
              easing: "var(--cycle-a, ease-in)",
              styles: { opacity: { type: "unit", value: 0.5, unit: "number" } },
            },
            {
              offset: 0.7,
              easing: "var(--unset-no-fallback)",
              styles: { opacity: { type: "unit", value: 0.7, unit: "number" } },
            },
            {
              offset: 0.85,
              easing: "linear(0, var(--unset-stop, 0.5), 1)",
              styles: {
                opacity: { type: "unit", value: 0.85, unit: "number" },
              },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(target.getAttribute("style")).toBeNull();
    expect(effect.getTiming().easing).toBe("ease-out");
    const easings = effect.getKeyframes().map((frame) => frame.easing);
    expect(easings.slice(0, 5)).toEqual([
      "ease-in",
      "cubic-bezier(0.2, 0.8, 0.2, 1)",
      "ease-in-out",
      "ease-in",
      "linear",
    ]);
    expect(easings[5]).toMatch(/^linear\(0[^,]*,\s*0\.5[^,]*,\s*1[^)]*\)$/);
    expect(easings[6]).toBe("linear");
  } finally {
    await cleanup();
  }
});

test("falls back safely to linear on invalid, comma-list, CSS-wide keyword, unclosed var(), and !important easings", async () => {
  const onError = vi.fn();
  const { animation, cleanup } = await renderScrollAnimation({
    onError,
    targetStyle: {
      "--list-ease": "ease-in, ease-out",
      "--valid-ease": "ease-in",
    },
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Invalid easing fallbacks",
          timing: {
            easing: "var(--list-ease)",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "not-a-valid-easing",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.15,
              easing: "var(--unset-list, ease-in, ease-out)",
              styles: {
                opacity: { type: "unit", value: 0.15, unit: "number" },
              },
            },
            {
              offset: 0.3,
              easing: "unset",
              styles: { opacity: { type: "unit", value: 0.3, unit: "number" } },
            },
            {
              offset: 0.5,
              easing: "var(--unset-wide, inherit)",
              styles: { opacity: { type: "unit", value: 0.5, unit: "number" } },
            },
            {
              offset: 0.7,
              easing: "ease-in !important",
              styles: { opacity: { type: "unit", value: 0.7, unit: "number" } },
            },
            {
              offset: 0.85,
              easing: "var(--valid-ease",
              styles: {
                opacity: { type: "unit", value: 0.85, unit: "number" },
              },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(effect.getTiming().easing).toBe("linear");
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      "linear",
      "linear",
      "linear",
      "linear",
      "linear",
      "linear",
      "linear",
    ]);
  } finally {
    await cleanup();
  }
});

test("preserves per-keyframe easing on duration-triggered animations", async () => {
  const onError = vi.fn();
  const { scroller, target, cleanup } = await renderScrollAnimation({
    onError,
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Duration with keyframe easing",
          timing: {
            duration: { type: "unit", value: 500, unit: "ms" },
            easing: "ease-out",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "ease-in",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.5,
              easing: "steps(2, end)",
              styles: { opacity: { type: "unit", value: 0.5, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    // Scroll past rangeStart (10% of 400px = 40px) to trigger the duration animation
    scroller.scrollTop = 100;
    const durationAnimation = await vi.waitFor(() => {
      const found = target
        .getAnimations()
        .find(
          (anim) =>
            anim.id.includes("-=#=-") &&
            anim.effect?.getTiming().duration === 500
        );
      expect(found).toBeDefined();
      return found!;
    });

    const effect = durationAnimation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(effect.getTiming().easing).toBe("ease-out");
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      "ease-in",
      "steps(2)",
      "linear",
    ]);
  } finally {
    await cleanup();
  }
});

test("distinguishes set-but-empty CSS custom properties from unset and initial variables when computedStyleMap is supported", async () => {
  const onError = vi.fn();
  const { target, animation, cleanup } = await renderScrollAnimation({
    onError,
    cssText:
      '[data-testid="scroller"] { --empty-ease: ; --reset-ease: initial; }',
    targetStyle: null,
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Empty custom property vs unset",
          timing: {
            easing: "var(--empty-ease, ease-out)",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "var(--empty-ease, ease-in)",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 0.3,
              easing: "var(--reset-ease, ease-in)",
              styles: { opacity: { type: "unit", value: 0.3, unit: "number" } },
            },
            {
              offset: 0.6,
              easing: "var(--unset-ease, ease-in)",
              styles: { opacity: { type: "unit", value: 0.6, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(target.getAttribute("style")).toBeNull();
    const hasComputedStyleMap = typeof target.computedStyleMap === "function";
    // When CSS Typed OM is available (Chromium/Safari), --empty-ease is distinguished
    // from unset/initial without mutating inline styles, so var(--empty-ease, ...)
    // resolves to invalid empty easing -> linear. Without computedStyleMap (Firefox),
    // getPropertyValue returns "" for both set-but-empty and guaranteed-invalid/unset.
    expect(effect.getTiming().easing).toBe(
      hasComputedStyleMap ? "linear" : "ease-out"
    );
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      hasComputedStyleMap ? "linear" : "ease-in",
      "ease-in",
      "ease-in",
      "linear",
    ]);
  } finally {
    await cleanup();
  }
});

const opacityKeyframes: AnimationAction["animations"][number]["keyframes"] = [
  {
    offset: 0,
    styles: { opacity: { type: "unit", value: 0, unit: "number" } },
  },
  {
    offset: 1,
    styles: { opacity: { type: "unit", value: 1, unit: "number" } },
  },
];

const renderViewAnimation = ({
  action,
  cssText,
}: {
  action: AnimationAction;
  cssText?: string;
}) =>
  renderAnimation({
    cssText,
    children: [
      createElement("div", { key: "before", style: { height: "200px" } }),
      createElement(
        AnimateChildren,
        { key: "animate", action },
        createElement("div", {
          "data-testid": "target",
          style: { height: "100px" },
        })
      ),
      createElement("div", { key: "after", style: { height: "300px" } }),
    ],
  });

test("falls back to named range defaults on unresolved or malformed range vars instead of passing unresolved var() through CSS.supports", async () => {
  // Unresolved vars without fallbacks must fall back to "0%" / "100%" (0..400px),
  // not emit CSS-valid var(--error-not-found...) sentinels
  const scrollResult = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Range var fallbacks",
          timing: {
            easing: "linear",
            fill: "both",
            rangeStart: ["start", { type: "var", value: "unset-start" }],
            rangeEnd: ["end", { type: "var", value: "unset-end" }],
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    expect(scrollResult.onError).not.toHaveBeenCalled();

    // Midpoint of full [0px, 400px] range is 200px -> 0.5
    scrollResult.scroller.scrollTop = 200;
    await waitForFrames();
    expect(Number(getComputedStyle(scrollResult.target).opacity)).toBeCloseTo(
      0.5,
      2
    );
  } finally {
    await scrollResult.cleanup();
  }

  // Malformed (unclosed / invalid-name) var() on named view ranges falls back to the range name ("cover")
  const malformedView = await renderViewAnimation({
    cssText: '[data-testid="scroller"] { --defined-range: 50%; }',
    action: {
      type: "view",
      axis: "y",
      animations: [
        {
          name: "Malformed view range",
          timing: {
            easing: "linear",
            fill: "both",
            rangeStart: [
              "cover",
              { type: "unparsed", value: "var(--defined-range" },
            ],
            rangeEnd: [
              "cover",
              { type: "unparsed", value: "var(--bad!name, 50%)" },
            ],
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    expect(malformedView.onError).not.toHaveBeenCalled();
    // Cover range [100, 300] -> midpoint 200 -> 0.5
    malformedView.scroller.scrollTop = 200;
    await waitForFrames();
    expect(Number(getComputedStyle(malformedView.target).opacity)).toBeCloseTo(
      0.5,
      2
    );
  } finally {
    await malformedView.cleanup();
  }
});

test("distinguishes set-but-empty from unset vars in scroll range when computedStyleMap is supported", async () => {
  const { scroller, target, onError, cleanup } = await renderScrollAnimation({
    cssText: '[data-testid="scroller"] { --empty-range: ; }',
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Empty var in range",
          timing: {
            easing: "linear",
            fill: "both",
            rangeStart: [
              "start",
              { type: "unparsed", value: "var(--empty-range, 50%)" },
            ],
            // Unset var uses fallback 25% -> end 300px on 400px scroll range
            rangeEnd: [
              "end",
              { type: "unparsed", value: "var(--unset-range, 25%)" },
            ],
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    expect(onError).not.toHaveBeenCalled();
    const hasComputedStyleMap = typeof target.computedStyleMap === "function";

    // With computedStyleMap (Chromium): --empty-range is set-but-empty -> invalid range -> 0%,
    // while rangeEnd uses fallback 25% (300px), so scrollTop 150 -> 0.5.
    // Without computedStyleMap (Firefox): rangeStart uses fallback 50% (200px),
    // so scrollTop 150 -> 0 and scrollTop 250 -> 0.5.
    scroller.scrollTop = 150;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(
      hasComputedStyleMap ? 0.5 : 0,
      2
    );

    if (!hasComputedStyleMap) {
      scroller.scrollTop = 250;
      await waitForFrames();
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.5, 2);
    }
  } finally {
    await cleanup();
  }
});

test("resolves direct type:var view insets, fallbacks, set-but-empty vars, and whitespace view-timeline-inset safely", async () => {
  // 1) Direct type: "var" insetStart + unset-var fallback insetEnd
  const varInset = await renderViewAnimation({
    cssText: '[data-testid="scroller"] { --start-inset: 50px; }',
    action: {
      type: "view",
      axis: "y",
      insetStart: { type: "var", value: "start-inset" },
      insetEnd: {
        type: "unparsed",
        value: "var(--unset-end-inset, 50px)",
      },
      animations: [
        {
          name: "View var inset",
          timing: { easing: "linear", fill: "both" },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    expect(varInset.onError).not.toHaveBeenCalled();
    // With inset 50px 50px on a 100px target at y=200 inside a 100px scrollport:
    // cover range is scrollTop [150, 250], so 150 -> 0 and 250 -> 1.
    varInset.scroller.scrollTop = 150;
    await waitForFrames();
    expect(Number(getComputedStyle(varInset.target).opacity)).toBeCloseTo(0, 2);

    varInset.scroller.scrollTop = 250;
    await waitForFrames();
    expect(Number(getComputedStyle(varInset.target).opacity)).toBeCloseTo(1, 2);
  } finally {
    await varInset.cleanup();
  }

  // 2) Unresolved var inset and set-but-empty inset fall back safely without throwing
  const emptyAndUnresolvedInset = await renderViewAnimation({
    cssText: '[data-testid="scroller"] { --empty-inset: ; }',
    action: {
      type: "view",
      axis: "y",
      insetStart: { type: "unparsed", value: "var(--empty-inset, 50px)" },
      insetEnd: { type: "var", value: "unset-end-inset" },
      animations: [
        {
          name: "View empty and unresolved inset",
          timing: { easing: "linear", fill: "both" },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    expect(emptyAndUnresolvedInset.onError).not.toHaveBeenCalled();
    const hasComputedStyleMap =
      typeof emptyAndUnresolvedInset.target.computedStyleMap === "function";
    // With computedStyleMap (Chromium): insetStart falls back to 0% and insetEnd falls back to 0% ->
    // cover range [100, 300], scrollTop 250 -> 0.75.
    // Without computedStyleMap (Firefox): insetStart uses fallback 50px and insetEnd falls back to 0% ->
    // cover range [100, 250], scrollTop 250 -> 1.
    emptyAndUnresolvedInset.scroller.scrollTop = 250;
    await waitForFrames();
    expect(
      Number(getComputedStyle(emptyAndUnresolvedInset.target).opacity)
    ).toBeCloseTo(hasComputedStyleMap ? 0.75 : 1, 2);
  } finally {
    await emptyAndUnresolvedInset.cleanup();
  }

  // 3) Whitespace-only computed view-timeline-inset falls back safely to auto
  const originalGetPropertyValue =
    CSSStyleDeclaration.prototype.getPropertyValue;
  const getPropertyValueSpy = vi
    .spyOn(CSSStyleDeclaration.prototype, "getPropertyValue")
    .mockImplementation(function (this: CSSStyleDeclaration, prop: string) {
      if (prop === "view-timeline-inset" || prop === "--view-timeline-inset") {
        return "   ";
      }
      return originalGetPropertyValue.call(this, prop);
    });

  let whitespaceInset;
  try {
    whitespaceInset = await renderViewAnimation({
      action: {
        type: "view",
        axis: "y",
        animations: [
          {
            name: "View whitespace inset",
            timing: { easing: "linear", fill: "both" },
            keyframes: opacityKeyframes,
          },
        ],
      },
    });
  } finally {
    getPropertyValueSpy.mockRestore();
  }

  try {
    expect(whitespaceInset.onError).not.toHaveBeenCalled();
    // Default auto inset -> cover range [100, 300], midpoint 200 -> 0.5
    whitespaceInset.scroller.scrollTop = 200;
    await waitForFrames();
    expect(
      Number(getComputedStyle(whitespaceInset.target).opacity)
    ).toBeCloseTo(0.5, 2);
  } finally {
    await whitespaceInset.cleanup();
  }
});

test("converts duration and delay CSS variable strings with surrounding whitespace correctly", async () => {
  const { scroller, target, onError, cleanup } = await renderScrollAnimation({
    cssText:
      '[data-testid="scroller"] { --index: ease-in; --total: 1.5s ; --delay-ms: 250ms ; }',
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Whitespace duration and delay",
          timing: {
            // --index must resolve from CSS custom properties (not sibling index 0)
            easing: "var(--index)",
            // --total has surrounding whitespace and must convert to 1500ms (not 1.5ms)
            duration: { type: "var", value: "total" },
            // --delay-ms has surrounding whitespace and must convert to 250ms
            delay: { type: "var", value: "delay-ms" },
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });

  try {
    scroller.scrollTop = 100;
    const durationAnimation = await vi.waitFor(() => {
      const found = target
        .getAnimations()
        .find(
          (anim) =>
            anim.id.includes("-=#=-") &&
            anim.effect?.getTiming().duration === 1500
        );
      expect(found).toBeDefined();
      return found!;
    });

    const timing = durationAnimation.effect!.getTiming();
    expect(onError).not.toHaveBeenCalled();
    expect(timing.easing).toBe("ease-in");
    expect(timing.duration).toBe(1500);
    expect(timing.delay).toBe(250);
  } finally {
    await cleanup();
  }
});

test("falls back safely without throwing when easing contains sibling-index() or sibling-count()", async () => {
  const { animation, onError, cleanup } = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Sibling function in easing",
          timing: {
            easing: "steps(sibling-index(), end)",
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              easing: "steps(sibling-count(), end)",
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(effect.getTiming().easing).toBe("linear");
    expect(effect.getKeyframes().map((frame) => frame.easing)).toEqual([
      "linear",
      "linear",
    ]);
  } finally {
    await cleanup();
  }
});

test("resolves Global Root keyframeName across matching media-condition and width breakpoints and skips unmatched breakpoints", async () => {
  const onError = vi.fn();
  const breakpoints: RuntimeBreakpoint[] = [
    { id: "base" },
    { id: "cond-match", condition: "(min-width: 1px)" },
    { id: "width-match", minWidth: 1 },
    { id: "width-unmatched", minWidth: 99999 },
  ];
  const keyframes: GlobalKeyframesMap = {
    fadeCascade: [
      [
        "base",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
      [
        "cond-match",
        [
          {
            offset: 0,
            easing: "ease-in",
            styles: {
              opacity: { type: "unit", value: 0.25, unit: "number" },
            },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
      [
        "width-match",
        [
          {
            offset: 0,
            easing: "ease-out",
            styles: {
              transform: { type: "unparsed", value: "translateY(40px)" },
            },
          },
          {
            offset: 1,
            styles: {
              transform: { type: "unparsed", value: "translateY(0px)" },
            },
          },
        ],
      ],
      [
        "width-unmatched",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0.9, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
    ],
    unmatchedOnly: [
      [
        "width-unmatched",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
    ],
  };

  const rendered = await renderAnimation({
    breakpoints,
    keyframes,
    onError,
    children: [
      createElement(
        AnimateChildren,
        {
          key: "matched",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              {
                name: "Cascade",
                keyframeName: "fadeCascade",
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
            ],
          },
        },
        createElement("div", {
          "data-testid": "target",
          style: { height: "50px" },
        })
      ),
      createElement(
        AnimateChildren,
        {
          key: "unmatched",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              {
                name: "Unmatched",
                keyframeName: "unmatchedOnly",
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
            ],
          },
        },
        createElement("div", {
          "data-testid": "unmatched-target",
          style: { height: "50px" },
        })
      ),
      createElement("div", { key: "spacer", style: { height: "1000px" } }),
    ],
  });

  try {
    const unmatchedTarget = rendered.scroller.querySelector(
      '[data-testid="unmatched-target"]'
    ) as HTMLElement;

    await waitForFrames();
    const effect = rendered.animation.effect as KeyframeEffect;
    const frames = effect.getKeyframes();

    // Last matching breakpoint ("width-match") replaces base/cond-match wholesale
    expect(onError).not.toHaveBeenCalled();
    expect(frames[0]?.easing).toBe("ease-out");
    expect(frames[0]?.transform).toBe("translateY(40px)");
    expect(frames[0]?.opacity).toBeUndefined();

    // Unmatched breakpoint produces no WAAPI animation
    expect(
      unmatchedTarget
        .getAnimations()
        .filter((item) => item.id.includes("-=#=-"))
    ).toHaveLength(0);
  } finally {
    await rendered.cleanup();
  }
});

test("applies WAAPI direction, endDelay (with CSS var), iterationStart, and timing/keyframe composite across duration and scroll modes", async () => {
  const onError = vi.fn();
  const rendered = await renderAnimation({
    cssText:
      '[data-testid="scroller"] { --end-delay: 200ms; } [data-testid="composed-target"] { transform: translateX(100px); }',
    onError,
    children: [
      createElement(
        AnimateChildren,
        {
          key: "duration-opts",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              {
                name: "Alternating loop",
                timing: {
                  fill: "both",
                  duration: { type: "unit", value: 400, unit: "ms" },
                  endDelay: { type: "var", value: "end-delay" },
                  direction: "alternate-reverse",
                  iterations: 2,
                  iterationStart: 0.5,
                  composite: "add",
                  rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    composite: "replace",
                    styles: {
                      opacity: { type: "unit", value: 0, unit: "number" },
                    },
                  },
                  {
                    offset: 1,
                    composite: "accumulate",
                    styles: {
                      opacity: { type: "unit", value: 0.8, unit: "number" },
                    },
                  },
                ],
              },
            ],
          },
        },
        createElement("div", {
          "data-testid": "target",
          style: { height: "50px", opacity: "0.2" },
        })
      ),
      createElement(
        AnimateChildren,
        {
          key: "duration-reverse",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              {
                name: "Reversed duration",
                timing: {
                  fill: "both",
                  duration: { type: "unit", value: 300, unit: "ms" },
                  direction: "reverse",
                  rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    styles: {
                      opacity: { type: "unit", value: 0.1, unit: "number" },
                    },
                  },
                  {
                    offset: 1,
                    styles: {
                      opacity: { type: "unit", value: 0.8, unit: "number" },
                    },
                  },
                ],
              },
            ],
          },
        },
        createElement("div", {
          "data-testid": "reversed-duration-target",
          style: { height: "50px" },
        })
      ),
      createElement(
        AnimateChildren,
        {
          key: "scroll-composed",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              {
                name: "Reversed additive scroll",
                timing: {
                  fill: "both",
                  direction: "reverse",
                  iterationStart: 0.25,
                  // Ignored on progress-based scroll timelines
                  endDelay: { type: "unit", value: 300, unit: "ms" },
                  composite: "add",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    styles: {
                      transform: { type: "unparsed", value: "translateX(0px)" },
                    },
                  },
                  {
                    offset: 1,
                    styles: {
                      transform: {
                        type: "unparsed",
                        value: "translateX(40px)",
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
        createElement("div", {
          "data-testid": "composed-target",
          style: { height: "50px" },
        })
      ),
      createElement("div", { key: "spacer", style: { height: "1000px" } }),
    ],
  });

  try {
    const composedTarget = rendered.scroller.querySelector(
      '[data-testid="composed-target"]'
    ) as HTMLElement;
    const reversedDurationTarget = rendered.scroller.querySelector(
      '[data-testid="reversed-duration-target"]'
    ) as HTMLElement;

    await waitForFrames();

    // Before scroll reaches rangeStart (10%):
    // 1) alternate-reverse + iterationStart 0.5 between 0 (replace) and 0.2+0.8=1.0 (accumulate) => ~0.5
    const preTriggerOpacity = Number.parseFloat(
      getComputedStyle(rendered.target).opacity
    );
    expect(preTriggerOpacity).toBeGreaterThan(0.35);
    expect(preTriggerOpacity).toBeLessThan(0.65);

    // 2) reverse duration animation holds 100% stop (0.8), not 0% stop (0.1)
    expect(
      Number.parseFloat(getComputedStyle(reversedDurationTarget).opacity)
    ).toBeCloseTo(0.8, 1);

    // Scroll animation: reverse + iterationStart 0.25 => progress 0.75 => +30px added to base 100px = 130px
    const scrollAnim = composedTarget
      .getAnimations()
      .find((item) => item.id.includes("-=#=-"));
    expect(scrollAnim).toBeDefined();
    const scrollEffect = scrollAnim!.effect as KeyframeEffect;
    expect(scrollEffect.getTiming().direction).toBe("reverse");
    expect(scrollEffect.getTiming().iterationStart).toBe(0.25);
    expect(scrollEffect.composite).toBe("add");
    expect(getComputedStyle(composedTarget).transform).toBe(
      "matrix(1, 0, 0, 1, 130, 0)"
    );

    // Scroll past rangeStart (10%) to trigger the duration animation
    rendered.scroller.scrollTop = 200;
    const durationAnimation = await vi.waitFor(() => {
      const found = rendered.target
        .getAnimations()
        .find(
          (item) =>
            item.id.includes("-=#=-") &&
            item.effect?.getTiming().duration === 400
        );
      expect(found).toBeDefined();
      return found!;
    });

    const durationEffect = durationAnimation.effect as KeyframeEffect;
    const timing = durationEffect.getTiming();
    expect(onError).not.toHaveBeenCalled();
    expect(timing.direction).toBe("alternate-reverse");
    expect(timing.endDelay).toBe(200);
    expect(timing.iterationStart).toBe(0.5);
    expect(timing.iterations).toBe(2);
    expect(durationEffect.composite).toBe("add");
    expect(
      durationEffect.getKeyframes().map((frame) => frame.composite)
    ).toEqual(["replace", "accumulate"]);
  } finally {
    await rendered.cleanup();
  }
});

test("maps CSS offset property to WAAPI cssOffset without overwriting keyframe stop offset", async () => {
  const onError = vi.fn();
  const { animation, cleanup } = await renderScrollAnimation({
    onError,
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Motion path",
          timing: {
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
            rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
          },
          keyframes: [
            {
              offset: 0,
              styles: {
                offset: { type: "unparsed", value: 'path("M 0 0 L 100 0") 0%' },
              },
            },
            {
              offset: 1,
              styles: {
                offset: {
                  type: "unparsed",
                  value: 'path("M 0 0 L 100 0") 100%',
                },
              },
            },
          ],
        },
      ],
    },
  });

  try {
    const effect = animation.effect as KeyframeEffect;
    expect(onError).not.toHaveBeenCalled();
    expect(effect.getKeyframes().map((frame) => frame.offset)).toEqual([0, 1]);
  } finally {
    await cleanup();
  }
});

test("buildStylesBeforeAnimateCss renders exact reversed and fractional phase-offset starting opacity in the browser", async () => {
  const container = document.createElement("div");
  const reverseStyle = document.createElement("style");
  reverseStyle.textContent = buildStylesBeforeAnimateCss({
    id: "pre-rev",
    breakpoints: [{ id: "base" }],
    action: {
      type: "view",
      animations: [
        {
          timing: { fill: "both", direction: "reverse" },
          keyframes: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", value: 0.1, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 0.8, unit: "number" } },
            },
          ],
        },
      ],
    },
  });
  const phaseStyle = document.createElement("style");
  phaseStyle.textContent = buildStylesBeforeAnimateCss({
    id: "pre-phase",
    breakpoints: [{ id: "base" }],
    action: {
      type: "view",
      animations: [
        {
          timing: {
            fill: "both",
            direction: "reverse",
            iterationStart: 0.25,
          },
          keyframes: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", value: 0, unit: "number" } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", value: 1, unit: "number" } },
            },
          ],
        },
      ],
    },
  });
  container.innerHTML = `
    <div data-ws-animate-id="pre-rev" style="display:contents">
      <div data-testid="pre-rev-target"></div>
    </div>
    <div data-ws-animate-id="pre-phase" style="display:contents">
      <div data-testid="pre-phase-target"></div>
    </div>
  `;
  container.append(reverseStyle, phaseStyle);
  document.body.append(container);

  try {
    await waitForFrames();
    const revTarget = container.querySelector(
      '[data-testid="pre-rev-target"]'
    ) as HTMLElement;
    const phaseTarget = container.querySelector(
      '[data-testid="pre-phase-target"]'
    ) as HTMLElement;
    expect(Number.parseFloat(getComputedStyle(revTarget).opacity)).toBeCloseTo(
      0.8,
      2
    );
    expect(
      Number.parseFloat(getComputedStyle(phaseTarget).opacity)
    ).toBeCloseTo(0.75, 2);
  } finally {
    container.remove();
  }
});
