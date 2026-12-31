/// <reference types="@vitest/browser/matchers" />

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import type {
  AnimationAction,
  AnimationKeyframe,
  GlobalKeyframesMap,
} from "@webstudio-is/sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  AnimateChildren,
  buildStylesBeforeAnimateCss,
} from "./animate-children";
import type { RuntimeBreakpoint } from "@webstudio-is/sdk/runtime";
import { StaggerAnimation } from "./stagger-animation";
import { smoothScrollAnimation } from "./shared/smooth-scroll-animation";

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

test("updates staggered children inside a fixed header as the page scrolls", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const originalScroll = window.scrollY;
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
              breakpoints: [],
              keyframes: {},
              onError: vi.fn(),
            },
          },
          createElement("div", { style: { height: "400vh" } }),
          createElement(
            "header",
            { style: { position: "fixed", top: 0, left: 0 } },
            createElement(
              AnimateChildren,
              {
                action: {
                  type: "scroll",
                  source: "root",
                  axis: "y",
                  animations: [
                    {
                      name: "Fade",
                      timing: {
                        fill: "both",
                        duration: { type: "unit", value: 2000, unit: "ms" },
                        rangeStart: [
                          "start",
                          { type: "unit", value: 1, unit: "%" },
                        ],
                      },
                      keyframes: [
                        {
                          offset: 0,
                          styles: {
                            opacity: { type: "unit", value: 0, unit: "number" },
                          },
                        },
                        {
                          offset: 1,
                          styles: {
                            opacity: { type: "unit", value: 1, unit: "number" },
                          },
                        },
                      ],
                    },
                  ],
                },
              },
              createElement(
                StaggerAnimation,
                null,
                ...[1, 2, 3].map((n) =>
                  createElement("button", { key: n }, String(n))
                )
              )
            )
          )
        )
      );
    });
    const buttons = container.querySelectorAll("button");
    window.scrollTo(0, 100);
    await vi.waitFor(
      () => {
        const values = Array.from(buttons, (button) =>
          Number(button.style.opacity)
        );
        expect(buttons[0].style.opacity).not.toBe("");
        expect(values[0]).toBeGreaterThan(values[2]);
      },
      { timeout: 5000 }
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.scrollTo(0, originalScroll);
  }
});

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
  afterHeight = 300,
  cssText,
}: {
  action: AnimationAction;
  afterHeight?: number;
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
      createElement("div", { key: "after", style: { height: afterHeight } }),
    ],
  });

test("smooths stagger progress during continuous scrolling without delaying a sibling entry", async () => {
  const { scroller, target, cleanup } = await renderAnimation({
    children: [
      createElement(
        "header",
        { key: "header", style: { position: "sticky", top: 0 } },
        createElement(
          AnimateChildren,
          {
            action: {
              type: "scroll",
              source: "closest",
              animations: [
                {
                  timing: {
                    fill: "both",
                    smoothing: { type: "unit", value: 500, unit: "ms" },
                  },
                  keyframes: opacityKeyframes,
                },
                {
                  timing: { fill: "both" },
                  keyframes: [
                    {
                      offset: 0,
                      styles: { translate: { type: "unparsed", value: "0px" } },
                    },
                    {
                      offset: 1,
                      styles: {
                        translate: { type: "unparsed", value: "100px" },
                      },
                    },
                  ],
                },
              ],
            },
          },
          createElement("div", {
            "data-testid": "target",
            style: { height: "10px" },
          }),
          createElement(
            StaggerAnimation,
            null,
            createElement("button", null, "A")
          )
        )
      ),
      createElement("div", { key: "spacer", style: { height: "500px" } }),
    ],
  });
  const button = scroller.querySelector("button")!;
  try {
    await waitForFrames(5);
    const max = scroller.scrollHeight - scroller.clientHeight;
    for (let i = 1; i <= 5; i++) {
      scroller.scrollTop = (max * i) / 5;
      await waitForFrames(1);
    }
    await waitForFrames(1);
    expect(getComputedStyle(target).translate).toBe("100px");
    const opacity = Number(getComputedStyle(target).opacity);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    expect(Number(button.style.opacity)).toBeGreaterThan(0);
    expect(Number(button.style.opacity)).toBeLessThan(1);
    await vi.waitFor(() => expect(button.style.opacity).toBe("1"));
  } finally {
    await cleanup();
  }
});

test("never schedules animation work if readiness resolves after cleanup", async () => {
  const element = document.createElement("div");
  const animation = element.animate([], { duration: 1000 });
  const tracker = element.animate([], { duration: 1000 });
  Object.defineProperty(tracker, "timeline", { value: { source: element } });
  const ready = Promise.resolve(tracker);
  Object.defineProperty(tracker, "ready", { value: ready });
  const request = vi.spyOn(window, "requestAnimationFrame");
  try {
    const cleanup = smoothScrollAnimation(animation, tracker, () => 300);
    cleanup();
    request.mockClear();
    await ready;
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
    animation.cancel();
  }
});

test("shares a frame across smoothed entries and stops scheduling on unmount", async () => {
  const { scroller, cleanup } = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      animations: [100, 200].map((value) => ({
        timing: {
          fill: "both",
          smoothing: { type: "unit", value, unit: "ms" },
        },
        keyframes: opacityKeyframes,
      })),
    },
  });
  await waitForFrames(5);
  const request = vi.spyOn(window, "requestAnimationFrame");
  try {
    scroller.dispatchEvent(new Event("scroll"));
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    await cleanup();
    request.mockClear();
    scroller.dispatchEvent(new Event("scroll"));
    const calls = request.mock.calls.length;
    request.mockRestore();
    expect(calls).toBe(0);
  }
});

test("resamples view progress after a subject or preceding sibling resizes", async () => {
  const { scroller, target, cleanup } = await renderViewAnimation({
    action: {
      type: "view",
      animations: [
        {
          timing: {
            fill: "both",
            smoothing: { type: "unit", value: 100, unit: "ms" },
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });
  try {
    await waitForFrames();
    scroller.scrollTop = 200;
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.5)
    );
    target.style.height = "300px";
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.25)
    );
    scroller.style.overflowAnchor = "none";
    (scroller.firstElementChild as HTMLElement).style.height = "250px";
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.125)
    );
  } finally {
    await cleanup();
  }
});

test.skipIf(typeof ViewTimeline === "undefined")(
  "keeps native scroll tracking without CSS numeric APIs",
  async () => {
    const percent = Object.getOwnPropertyDescriptor(CSS, "percent")!;
    const parse = Object.getOwnPropertyDescriptor(CSSNumericValue, "parse")!;
    try {
      Object.defineProperty(CSS, "percent", { value: undefined });
      Object.defineProperty(CSSNumericValue, "parse", { value: undefined });
      const { scroller, target, cleanup } = await renderScrollAnimation({
        targetStyle: { "--lag": "300ms" },
        action: {
          type: "scroll",
          source: "nearest",
          animations: [
            {
              timing: {
                fill: "both",
                smoothing: { type: "var", value: "lag" },
              },
              keyframes: opacityKeyframes,
            },
          ],
        },
      });
      try {
        await waitForFrames();
        scroller.scrollTop = 200;
        await waitForFrames();
        expect(Number(getComputedStyle(target).opacity)).toBe(0.5);
      } finally {
        await cleanup();
      }
    } finally {
      Object.defineProperty(CSS, "percent", percent);
      Object.defineProperty(CSSNumericValue, "parse", parse);
    }
  }
);

test("reads chained CSS time calculations and live smoothing changes on scroll", async () => {
  const { scroller, target, cleanup } = await renderScrollAnimation({
    targetStyle: { "--lag": "var(--time)", "--time": "0ms", "--base": "0.1s" },
    action: {
      type: "scroll",
      source: "nearest",
      animations: [
        {
          timing: { fill: "both", smoothing: { type: "var", value: "lag" } },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });
  try {
    await waitForFrames();
    target.style.setProperty("--time", "calc(var(--base) + 200ms)");
    scroller.scrollTop = 200;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBeLessThan(0.5);
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(target).opacity)).toBe(0.5)
    );
    target.style.setProperty("--time", "0ms");
    scroller.scrollTop = 300;
    await waitForFrames();
    expect(Number(getComputedStyle(target).opacity)).toBe(0.75);
  } finally {
    await cleanup();
  }
});

test.each(["500px", "500ms, 1s"])(
  "tracks directly with an invalid smoothing variable %s",
  async (time) => {
    const { scroller, target, cleanup } = await renderScrollAnimation({
      targetStyle: { "--lag": time },
      action: {
        type: "scroll",
        source: "nearest",
        animations: [
          {
            timing: { fill: "both", smoothing: { type: "var", value: "lag" } },
            keyframes: opacityKeyframes,
          },
        ],
      },
    });
    try {
      await waitForFrames();
      scroller.scrollTop = 200;
      await waitForFrames();
      expect(Number(getComputedStyle(target).opacity)).toBe(0.5);
    } finally {
      await cleanup();
    }
  }
);

test("smooths scroll animation time across repeats and reverses from the displayed frame", async () => {
  const { scroller, target, cleanup } = await renderScrollAnimation({
    targetStyle: { "--lag": "0.5s" },
    action: {
      type: "scroll",
      source: "nearest",
      animations: [
        {
          timing: {
            fill: "both",
            iterations: 2,
            direction: "alternate",
            smoothing: { type: "var", value: "lag" },
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });
  const opacity = () => Number(getComputedStyle(target).opacity);
  try {
    await waitForFrames();
    expect(opacity()).toBe(0);
    scroller.scrollTop = 400;
    await vi.waitFor(() => expect(opacity()).toBeGreaterThan(0.1));
    scroller.scrollTop = 0;
    await waitForFrames(1);
    expect(opacity()).toBeGreaterThan(0);
    await vi.waitFor(() => expect(opacity()).toBe(0));
    scroller.scrollTop = 300;
    await vi.waitFor(() => expect(opacity()).toBe(0.5));
    scroller.style.height = "200px";
    await vi.waitFor(() => expect(opacity()).toBe(0));
  } finally {
    await cleanup();
  }
});

test("smooths view progress within a named range and releases unfilled styles", async () => {
  const { scroller, target, cleanup } = await renderViewAnimation({
    cssText: '[data-testid="target"] { opacity: 0.375; }',
    action: {
      type: "view",
      animations: [
        {
          timing: {
            fill: "backwards",
            rangeEnd: ["entry", { type: "unit", value: 100, unit: "%" }],
            smoothing: { type: "unit", value: 400, unit: "ms" },
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });
  const opacity = () => Number(getComputedStyle(target).opacity);
  try {
    await waitForFrames();
    expect(opacity()).toBe(0);
    scroller.scrollTop = 180;
    await waitForFrames();
    expect(opacity()).toBeLessThan(0.8);
    await vi.waitFor(() => expect(opacity()).toBeCloseTo(0.8));
    scroller.scrollTop = 300;
    await vi.waitFor(() => expect(opacity()).toBe(0.375));
  } finally {
    await cleanup();
  }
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
    // Neither duration animation should have triggered yet (including under the polyfill at 10% rangeStart).
    expect(
      rendered.target
        .getAnimations()
        .find((item) => item.effect?.getTiming().duration === 400)
    ).toBeUndefined();
    expect(
      reversedDurationTarget
        .getAnimations()
        .find((item) => item.effect?.getTiming().duration === 300)
    ).toBeUndefined();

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

    // Scroll past rangeStart (10%) to trigger the duration animations
    rendered.scroller.scrollTop = 200;
    const [durationAnimation, reversedDurationAnimation] = await vi.waitFor(
      () => {
        const alternating = rendered.target
          .getAnimations()
          .find(
            (item) =>
              item.id.includes("-=#=-") &&
              item.effect?.getTiming().duration === 400
          );
        const reversed = reversedDurationTarget
          .getAnimations()
          .find(
            (item) =>
              item.id.includes("-=#=-") &&
              item.effect?.getTiming().duration === 300
          );
        expect(alternating).toBeDefined();
        expect(reversed).toBeDefined();
        return [alternating!, reversed!] as const;
      }
    );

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
    expect(reversedDurationAnimation.effect?.getTiming().direction).toBe(
      "reverse"
    );
  } finally {
    await rendered.cleanup();
  }
});

test("preserves finished state when round-tripping currentTime at an equal-range fractional-iteration endpoint", async () => {
  const { scroller, cleanup } = await renderScrollAnimation({
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          name: "Init timeline",
          timing: { fill: "both" },
          keyframes: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      ],
    },
  });

  let animation: Animation | undefined;
  try {
    const target = document.createElement("div");
    scroller.append(target);
    const ScrollTimelineCtor = (
      window as unknown as {
        ScrollTimeline: new (options: {
          source: Element;
          axis: string;
        }) => AnimationTimeline;
      }
    ).ScrollTimeline;
    const timeline = new ScrollTimelineCtor({ source: scroller, axis: "y" });
    animation = target.animate([{ opacity: 0 }, { opacity: 1 }], {
      timeline,
      rangeStart: "calc(0% + 10%)",
      rangeEnd: "calc(0% + 10%)",
      duration: 1,
      iterations: 0.0001,
      fill: "both",
    } as KeyframeAnimationOptions);

    // 25% of the 400px scroll range (past 10%), where 25 - (25 - 1e-4) rounds below 1e-4 without the fix
    scroller.scrollTop = 100;
    await vi.waitFor(() => {
      expect(animation!.playState).toBe("finished");
    });

    const startTimeBefore = String(animation.startTime);
    if ("__polyfill" in timeline) {
      expect(startTimeBefore).toBe("10%");
    }

    // Public WAAPI round-trip through toCssNumberish -> fromCssNumberish at rangeDuration === 0.0001
    animation.playbackRate = 1;
    expect(animation.playState).toBe("finished");
    expect(String(animation.startTime)).toBe(startTimeBefore);
  } finally {
    animation?.cancel();
    await cleanup();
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

test("suppresses unconfigured animations under prefers-reduced-motion: reduce while running explicit Global Root and reduce-only inline alternatives and reacting to live matchMedia changes", async () => {
  const originalMatchMedia = window.matchMedia.bind(window);
  let reducedMotion = true;
  const listenersByQuery = new Map<
    string,
    Set<(event: MediaQueryListEvent) => void>
  >();
  const evaluateQuery = (query: string): boolean => {
    const normalized = query.replace(/\s+/g, " ").trim();
    if (normalized === "(prefers-reduced-motion: no-preference)") {
      return !reducedMotion;
    }
    if (
      normalized === "(prefers-reduced-motion: reduce)" ||
      normalized === "all and (prefers-reduced-motion:reduce)" ||
      normalized === "(min-width: 1px) and (prefers-reduced-motion: reduce)"
    ) {
      return reducedMotion;
    }
    if (
      normalized === "(min-width: 99999px) and (prefers-reduced-motion: reduce)"
    ) {
      return false;
    }
    if (normalized === "(min-width: 1px)") {
      return true;
    }
    if (normalized === "(min-width: 99999px)") {
      return false;
    }
    return originalMatchMedia(query).matches;
  };
  const setReducedMotion = (next: boolean) => {
    reducedMotion = next;
    for (const [query, listeners] of listenersByQuery) {
      const matches = evaluateQuery(query);
      for (const listener of listeners) {
        listener({ media: query, matches } as MediaQueryListEvent);
      }
    }
  };

  window.matchMedia = ((query: string): MediaQueryList => {
    let listeners = listenersByQuery.get(query);
    if (listeners === undefined) {
      listeners = new Set();
      listenersByQuery.set(query, listeners);
    }
    return {
      get matches() {
        return evaluateQuery(query);
      },
      media: query,
      onchange: null,
      addEventListener: (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
      ) => {
        if (type !== "change" || typeof listener !== "function") {
          return;
        }
        const fn = listener as (event: MediaQueryListEvent) => void;
        listeners!.add(fn);
        if (typeof options === "object" && options?.signal) {
          options.signal.addEventListener("abort", () => {
            listeners!.delete(fn);
          });
        }
      },
      removeEventListener: (
        type: string,
        listener: EventListenerOrEventListenerObject
      ) => {
        if (type === "change" && typeof listener === "function") {
          listeners!.delete(listener as (event: MediaQueryListEvent) => void);
        }
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    } as MediaQueryList;
  }) as typeof window.matchMedia;

  const breakpoints: RuntimeBreakpoint[] = [
    { id: "base" },
    // Intentionally out of order to verify runtime ordering by reducedMotion classification
    {
      id: "wide-reduced",
      condition: "(min-width: 1px) and (prefers-reduced-motion: reduce)",
      reducedMotion: "conditional",
    },
    {
      id: "unmatched-reduced",
      condition: "(min-width: 99999px) and (prefers-reduced-motion: reduce)",
      reducedMotion: "conditional",
    },
    {
      id: "reduced",
      condition: "(prefers-reduced-motion: reduce)",
      reducedMotion: "unconditional",
    },
    { id: "wide", minWidth: 1 },
  ];
  const keyframes: GlobalKeyframesMap = {
    heroReveal: [
      [
        "base",
        [
          {
            offset: 0,
            styles: { translate: { type: "unparsed", value: "0 40px" } },
          },
          {
            offset: 1,
            styles: { translate: { type: "unparsed", value: "0 0" } },
          },
        ],
      ],
      [
        "wide",
        [
          {
            offset: 0,
            styles: { translate: { type: "unparsed", value: "0 80px" } },
          },
          {
            offset: 1,
            styles: { translate: { type: "unparsed", value: "0 0" } },
          },
        ],
      ],
      [
        "reduced",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0.2, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
    ],
    compoundMatched: [
      [
        "base",
        [
          {
            offset: 0,
            styles: { translate: { type: "unparsed", value: "0 50px" } },
          },
          {
            offset: 1,
            styles: { translate: { type: "unparsed", value: "0 0" } },
          },
        ],
      ],
      [
        "wide-reduced",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0.45, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
    ],
    compoundUnmatched: [
      [
        "base",
        [
          {
            offset: 0,
            styles: { translate: { type: "unparsed", value: "0 50px" } },
          },
          {
            offset: 1,
            styles: { translate: { type: "unparsed", value: "0 0" } },
          },
        ],
      ],
      [
        "unmatched-reduced",
        [
          {
            offset: 0,
            styles: { opacity: { type: "unit", value: 0.7, unit: "number" } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", value: 1, unit: "number" } },
          },
        ],
      ],
    ],
  };

  const onError = vi.fn();
  const rendered = await renderAnimation({
    breakpoints,
    keyframes,
    onError,
    children: [
      createElement(
        AnimateChildren,
        {
          key: "rm-test",
          action: {
            type: "scroll",
            source: "nearest",
            axis: "y",
            animations: [
              // 0: unconfigured inline scrubbed slide+fade -> OFF under reduce (no automatic opacity stripping)
              {
                name: "scrubbed-slide-fade",
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    styles: {
                      translate: { type: "unparsed", value: "0 60px" },
                      opacity: { type: "unit", value: 0, unit: "number" },
                    },
                  },
                  {
                    offset: 1,
                    styles: {
                      translate: { type: "unparsed", value: "0 0" },
                      opacity: { type: "unit", value: 1, unit: "number" },
                    },
                  },
                ],
              },
              // 1: unconfigured inline duration slide+fade -> OFF under reduce
              {
                name: "duration-slide-fade",
                timing: {
                  fill: "both",
                  duration: { type: "unit", value: 300, unit: "ms" },
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    styles: {
                      translate: { type: "unparsed", value: "0 60px" },
                      opacity: { type: "unit", value: 0, unit: "number" },
                    },
                  },
                  {
                    offset: 1,
                    styles: {
                      translate: { type: "unparsed", value: "0 0" },
                      opacity: { type: "unit", value: 1, unit: "number" },
                    },
                  },
                ],
              },
              // 2: Global Root keyframeName with reduce variant -> runs reduce variant under reduce (beats wide)
              {
                name: "global-hero",
                keyframeName: "heroReveal",
                timing: {
                  smoothing: { type: "unit", value: 500, unit: "ms" },
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
              // 3: Explicit enabled: false on reduce wins over Global Root reduce variant
              {
                name: "global-disabled-on-reduce",
                keyframeName: "heroReveal",
                enabled: [["reduced", false]],
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
              // 4: Reduce-only inline alternative runs ONLY under reduce
              {
                name: "reduce-only-fade",
                enabled: [
                  ["base", false],
                  ["reduced", true],
                ],
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [
                  {
                    offset: 0,
                    styles: {
                      opacity: { type: "unit", value: 0.35, unit: "number" },
                    },
                  },
                  {
                    offset: 1,
                    styles: {
                      opacity: { type: "unit", value: 1, unit: "number" },
                    },
                  },
                ],
              },
              // 5: Base-disabled Global Root entry stays OFF under reduce (not resurrected)
              {
                name: "global-base-disabled",
                keyframeName: "heroReveal",
                enabled: [["base", false]],
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
              // 6: Matched compound reduced-motion breakpoint runs compound variant
              {
                name: "compound-matched",
                keyframeName: "compoundMatched",
                timing: {
                  fill: "both",
                  rangeStart: ["start", { type: "unit", value: 0, unit: "%" }],
                  rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                },
                keyframes: [],
              },
              // 7: Unmatched compound reduced-motion breakpoint stays OFF under reduce
              {
                name: "compound-unmatched",
                keyframeName: "compoundUnmatched",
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
          style: { width: "100px", height: "400px" },
        })
      ),
    ],
  });

  try {
    await waitForFrames(4);
    expect(onError).not.toHaveBeenCalled();

    const reducedAnimations = rendered.target.getAnimations();
    expect(reducedAnimations.map((item) => item.id).sort()).toEqual([
      expect.stringContaining("compound-matched"),
      expect.stringContaining("global-hero"),
      expect.stringContaining("reduce-only-fade"),
    ]);

    const compoundMatched = reducedAnimations.find((item) =>
      item.id.includes("compound-matched")
    )!;
    expect(
      (compoundMatched.effect as KeyframeEffect).getKeyframes()[0].opacity
    ).toBe("0.45");

    const heroReduced = reducedAnimations.find((item) =>
      item.id.includes("global-hero")
    )!;
    const heroReducedFrames = (
      heroReduced.effect as KeyframeEffect
    ).getKeyframes();
    expect(heroReducedFrames[0].opacity).toBe("0.2");
    expect(heroReducedFrames[0].translate).toBeUndefined();
    expect(heroReduced.playState).not.toBe("paused");

    const reduceOnly = reducedAnimations.find((item) =>
      item.id.includes("reduce-only-fade")
    )!;
    expect(
      (reduceOnly.effect as KeyframeEffect).getKeyframes()[0].opacity
    ).toBe("0.35");

    // Live switch reduce -> no-preference: unconfigured + wide variants activate; reduce-only cancels
    await act(async () => setReducedMotion(false));
    await waitForFrames(4);

    const normalAnimations = rendered.target.getAnimations();
    const normalIds = normalAnimations.map((item) => item.id);
    expect(normalIds.some((item) => item.includes("scrubbed-slide-fade"))).toBe(
      true
    );
    expect(normalIds.some((item) => item.includes("duration-slide-fade"))).toBe(
      true
    );
    expect(normalIds.some((item) => item.includes("global-hero"))).toBe(true);
    expect(
      normalIds.some((item) => item.includes("global-disabled-on-reduce"))
    ).toBe(true);
    expect(normalIds.some((item) => item.includes("compound-matched"))).toBe(
      true
    );
    expect(normalIds.some((item) => item.includes("compound-unmatched"))).toBe(
      true
    );
    expect(normalIds.some((item) => item.includes("reduce-only-fade"))).toBe(
      false
    );
    expect(
      normalIds.some((item) => item.includes("global-base-disabled"))
    ).toBe(false);

    const heroNormal = normalAnimations.find((item) =>
      item.id.includes("global-hero")
    )!;
    await vi.waitFor(() => expect(heroNormal.playState).toBe("paused"), {
      timeout: 3000,
    });
    expect(
      (heroNormal.effect as KeyframeEffect).getKeyframes()[0].translate
    ).toBe("0px 80px");

    // Live switch no-preference -> reduce: running unconfigured animations cancel and reduce alternatives resume
    await act(async () => setReducedMotion(true));
    await waitForFrames(4);

    expect(
      rendered.target
        .getAnimations()
        .map((item) => item.id)
        .sort()
    ).toEqual([
      expect.stringContaining("compound-matched"),
      expect.stringContaining("global-hero"),
      expect.stringContaining("reduce-only-fade"),
    ]);
  } finally {
    await rendered.cleanup();
    window.matchMedia = originalMatchMedia;
  }
});

test("pre-hydration CSS in the real browser CSS engine respects disabled width/media cascades and re-enabled prior variants", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const styleEl = document.createElement("style");
  document.head.append(styleEl);

  try {
    const breakpoints: RuntimeBreakpoint[] = [
      { id: "base" },
      { id: "cond-match", condition: "(min-height: 1px)" },
      { id: "width-match", minWidth: 1 },
      { id: "width-match-2", minWidth: 2 },
    ];
    const stop = (opacity: number): AnimationKeyframe[] => [
      {
        offset: 0,
        styles: { opacity: { type: "unit", unit: "number", value: opacity } },
      },
      {
        offset: 1,
        styles: { opacity: { type: "unit", unit: "number", value: 1 } },
      },
    ];

    // Case 1: unrelated matching condition disables animation, later matching width defines a variant -> stays disabled (opacity 1)
    const disabledId = "browser-prehydration-disabled";
    const disabledHost = document.createElement("div");
    disabledHost.setAttribute("data-ws-animate-id", disabledId);
    const disabledChild = document.createElement("div");
    disabledHost.append(disabledChild);
    container.append(disabledHost);

    // Case 2: disabled at base, prior matching condition defines variant 0.35, later matching width re-enables without variant -> applies 0.35
    const reenabledId = "browser-prehydration-reenabled";
    const reenabledHost = document.createElement("div");
    reenabledHost.setAttribute("data-ws-animate-id", reenabledId);
    const reenabledChild = document.createElement("div");
    reenabledHost.append(reenabledChild);
    container.append(reenabledHost);

    styleEl.textContent = [
      buildStylesBeforeAnimateCss({
        id: disabledId,
        breakpoints,
        action: {
          type: "view",
          animations: [
            {
              keyframeName: "hero",
              enabled: [["cond-match", false]],
              timing: { fill: "backwards" },
              keyframes: [],
            },
          ],
        },
        globalKeyframes: {
          hero: [
            ["base", stop(0.1)],
            ["width-match", stop(0.4)],
          ],
        },
      }),
      buildStylesBeforeAnimateCss({
        id: reenabledId,
        breakpoints,
        action: {
          type: "view",
          animations: [
            {
              keyframeName: "hero",
              enabled: [
                ["base", false],
                ["width-match-2", true],
              ],
              timing: { fill: "backwards" },
              keyframes: [],
            },
          ],
        },
        globalKeyframes: {
          hero: [
            ["base", stop(0.1)],
            ["cond-match", stop(0.35)],
          ],
        },
      }),
    ].join("\n");

    await waitForFrames(2);
    expect(
      Number.parseFloat(getComputedStyle(disabledChild).opacity)
    ).toBeCloseTo(1, 2);
    expect(
      Number.parseFloat(getComputedStyle(reenabledChild).opacity)
    ).toBeCloseTo(0.35, 2);
  } finally {
    styleEl.remove();
    container.remove();
  }
});

test.each(["scroll", "view"] as const)(
  "repeats finite iterations across the %s range without a duration",
  async (type) => {
    const render =
      type === "view" ? renderViewAnimation : renderScrollAnimation;
    for (const iterations of [2.5, 0, "infinite", -1] as const) {
      const animation = {
        timing: { iterations, fill: "both" as const },
        keyframes: opacityKeyframes,
      };
      const rendered = await render({
        action:
          type === "view"
            ? { type, axis: "y", animations: [animation] }
            : { type, source: "nearest", axis: "y", animations: [animation] },
      });
      try {
        expect(rendered.onError).not.toHaveBeenCalled();
        expect(rendered.animation.effect?.getTiming().iterations).toBe(
          iterations === "infinite" || iterations === -1 ? 1 : iterations
        );
        if (iterations === 2.5) {
          // Halfway through either range is a quarter into the second iteration.
          rendered.scroller.scrollTop = 200;
          await waitForFrames();
          expect(Number(getComputedStyle(rendered.target).opacity)).toBeCloseTo(
            0.25,
            2
          );
        }
      } finally {
        await rendered.cleanup();
      }
    }
  }
);

test.each([
  ["steps(1, end)", 1, "both", undefined, 0],
  ["steps(1, end)", 1, "none", undefined, 0],
  ["steps(1, end)", 3, "none", undefined, 0],
  ["steps(1, end)", 1, "backwards", undefined, 0],
  ["steps(1, end)", 1, "forwards", undefined, 0],
  ["linear", 0.0001, "both", undefined, 0.00005],
  ["linear", 0.0001, "none", 0, 0.00005],
  ["linear", 0.0001, "none", 1, 0.375],
] as const)(
  "reaches the scroll endpoint with %s, %s iterations, %s fill and %s delay",
  async (easing, iterations, fill, delay, midpoint) => {
    const { scroller, target, animation, cleanup } =
      await renderScrollAnimation({
        targetStyle: { opacity: "0.375" },
        action: {
          type: "scroll",
          source: "nearest",
          axis: "y",
          animations: [
            {
              timing: {
                iterations,
                fill,
                easing,
                delay:
                  delay === undefined
                    ? undefined
                    : { type: "unit", value: delay, unit: "ms" },
                rangeStart: ["start", { type: "unit", value: 30, unit: "%" }],
              },
              keyframes: opacityKeyframes,
            },
          ],
        },
      });
    try {
      scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
      await waitForFrames();
      expect(animation.effect?.getComputedTiming().fill).toBe(fill);
      expect(animation.effect?.getComputedTiming().progress).toBeCloseTo(
        Math.min(iterations, 1),
        5
      );
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(
        Math.min(iterations, 1),
        5
      );
      scroller.scrollTop = 260;
      await waitForFrames();
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(midpoint, 5);
      scroller.scrollTop = 0;
      await waitForFrames();
      expect(Number(getComputedStyle(target).opacity)).toBe(
        fill === "none" || fill === "forwards" ? 0.375 : 0
      );
    } finally {
      await cleanup();
    }
  }
);

test("does not extend an unfilled shorter range to the scroll endpoint", async () => {
  const { scroller, target, animation, cleanup } = await renderScrollAnimation({
    targetStyle: { opacity: "0.375" },
    action: {
      type: "scroll",
      source: "nearest",
      axis: "y",
      animations: [
        {
          timing: {
            fill: "none",
            rangeEnd: ["end", { type: "unit", value: 25, unit: "%" }],
          },
          keyframes: opacityKeyframes,
        },
      ],
    },
  });
  try {
    scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
    await waitForFrames();
    expect(animation.effect?.getComputedTiming().progress).toBeNull();
    expect(Number(getComputedStyle(target).opacity)).toBe(0.375);
  } finally {
    await cleanup();
  }
});

test.each([
  [300, 100, null],
  [100, 100, 1],
  [0, 50, 1],
] as const)(
  "uses the scroller limit for the view scroll endpoint with a %spx spacer and %s%% range",
  async (after, rangeEnd, expected) => {
    const { scroller, target, animation, cleanup } = await renderViewAnimation({
      // Chromium can retain the original scroll limit if the spacer is
      // resized after ViewTimeline has sampled its first layout.
      afterHeight: after,
      cssText: '[data-testid="target"] { opacity: 0.375; }',
      action: {
        type: "view",
        axis: "y",
        animations: [
          {
            timing: {
              fill: "none",
              easing: "steps(1, end)",
              rangeEnd: ["cover", { type: "unit", value: rangeEnd, unit: "%" }],
            },
            keyframes: opacityKeyframes,
          },
        ],
      },
    });
    try {
      // A 100px subject at y=200 covers the scrollport over scrollTop 100–300.
      await waitForFrames();
      expect(scroller.scrollHeight - scroller.clientHeight).toBe(200 + after);
      const endpoint = 100 + 2 * rangeEnd;
      scroller.scrollTop = endpoint - 1;
      await waitForFrames();
      expect(animation.effect?.getComputedTiming().progress).toBe(0);
      expect(Number(getComputedStyle(target).opacity)).toBe(0);
      scroller.scrollTop = endpoint;
      await waitForFrames();
      expect(scroller.scrollTop).toBe(endpoint);
      expect(animation.effect?.getComputedTiming().progress).toBe(expected);
      expect(Number(getComputedStyle(target).opacity)).toBe(expected ?? 0.375);
    } finally {
      await cleanup();
    }
  }
);

test.each(["var(--index)", "sibling-index()"])(
  "timing-only rows preserve the styled %s range",
  async (index) => {
    const { scroller, target, onError, cleanup } = await renderScrollAnimation({
      action: {
        type: "scroll",
        source: "nearest",
        animations: [
          { timing: {}, keyframes: [] },
          {
            timing: {
              fill: "both",
              rangeStart: [
                "start",
                { type: "unparsed", value: `calc(${index} * 50%)` },
              ],
            },
            keyframes: opacityKeyframes,
          },
        ],
      },
    });
    try {
      scroller.scrollTop = 200;
      await waitForFrames();
      expect(onError).not.toHaveBeenCalled();
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.5, 2);
    } finally {
      await cleanup();
    }
  }
);

// The Firefox scroll-timeline polyfill cannot parse calc() in a view inset.
test.runIf(CSS.supports("animation-timeline: view()"))(
  "timing-only rows preserve the styled sibling-index() inset",
  async () => {
    const { scroller, target, onError, cleanup } = await renderViewAnimation({
      action: {
        type: "view",
        insetStart: { type: "unparsed", value: "calc(sibling-index() * 50px)" },
        animations: [
          { timing: {}, keyframes: [] },
          { timing: { fill: "both" }, keyframes: opacityKeyframes },
        ],
      },
    });
    try {
      scroller.scrollTop = 200;
      await waitForFrames();
      expect(onError).not.toHaveBeenCalled();
      expect(Number(getComputedStyle(target).opacity)).toBeCloseTo(0.5, 2);
    } finally {
      await cleanup();
    }
  }
);
