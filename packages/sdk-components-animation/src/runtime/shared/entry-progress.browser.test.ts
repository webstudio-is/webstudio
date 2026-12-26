/// <reference types="@vitest/browser/matchers" />

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { atom } from "nanostores";
import { expect, test, vi } from "vitest";
import { easeInCubic, easeOutCubic } from "./easings";
import { TextAnimationProgress } from "./text-animation-progress";
import { StaggerAnimationProgress } from "./stagger-animation-progress";
import { sampleAnimation, type Progress } from "./proxy-helpers";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test.each([
  ["text", "easeInCubic", easeInCubic],
  ["text", "easeOutCubic", easeOutCubic],
  ["stagger", "easeInCubic", easeInCubic],
  ["stagger", "easeOutCubic", easeOutCubic],
] as const)(
  "%s targets use %s on entry and exit",
  async (kind, easing, ease) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const $progress = atom([0]);
    const props = {
      $progress,
      slidingWindow: 2,
      easing,
      getStylesAt: ([value]: Progress) => ({ opacity: String(value ?? 0) }),
    };
    const element =
      kind === "text"
        ? createElement(TextAnimationProgress, {
            ...props,
            splitBy: "",
            children: "AB",
          })
        : createElement(StaggerAnimationProgress, {
            ...props,
            children: [
              createElement("div", { key: "a" }, "A"),
              createElement("div", { key: "b" }, "B"),
            ],
          });

    try {
      await act(async () => {
        root.render(element);
      });
      const targets = container.querySelectorAll<HTMLElement>(
        kind === "text"
          ? "[data-ws-text-animate]"
          : "[data-ws-staggering-animation-id] > div"
      );
      expect(targets).toHaveLength(2);
      for (const globalProgress of [0.25, 0.15, 0.25]) {
        await act(async () => {
          $progress.set([globalProgress]);
        });
        expect(Number(targets[0].style.opacity)).toBeCloseTo(
          ease((globalProgress * 3) / 2)
        );
      }

      await act(async () => {
        $progress.set([0.6]);
      });
      expect(Number(targets[0].style.opacity)).toBeCloseTo(ease(0.9));
      expect(Number(targets[1].style.opacity)).toBeCloseTo(ease(0.4));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  }
);

test("samples multiword CSS properties and preserves custom property case", () => {
  const sample = document.createElement("div");
  document.body.append(sample);
  const animation = sample.animate(
    [
      { marginLeft: "0px", "--customSize": "2px" },
      { marginLeft: "20px", "--customSize": "2px" },
    ],
    { duration: 1000, fill: "both" }
  );
  animation.pause();
  try {
    expect(sampleAnimation([0.5], sample, new Map(), 3)).toMatchObject({
      "margin-left": "10px",
      "--customSize": "2px",
    });
  } finally {
    animation.cancel();
    sample.remove();
  }
});

test("samples prefixed and reserved CSS names without confusing offset metadata", () => {
  const sample = document.createElement("div");
  document.body.append(sample);
  const animation = sample.animate([{ opacity: 1 }], {
    duration: 1000,
    fill: "both",
  });
  animation.pause();
  // Browsers expose different sets of prefixed keys.
  const frames = vi
    .spyOn(animation.effect as KeyframeEffect, "getKeyframes")
    .mockReturnValue([
      {
        offset: 0,
        computedOffset: 0,
        easing: "linear",
        composite: "auto",
        webkitTextStrokeColor: "red",
        MozTransition: "none",
        "-webkit-text-fill-color": "red",
        cssOffset: "none",
        cssFloat: "left",
      },
    ]);
  try {
    expect(
      Object.keys(sampleAnimation([0], sample, new Map(), 3)).sort()
    ).toEqual([
      "-moz-transition",
      "-webkit-text-fill-color",
      "-webkit-text-stroke-color",
      "float",
      "offset",
    ]);
  } finally {
    frames.mockRestore();
    animation.cancel();
    sample.remove();
  }
});

test("stagger restores only properties it animated as effects end", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const $progress = atom<Progress>([0]);
  try {
    await act(async () => {
      root.render(
        createElement(StaggerAnimationProgress, {
          $progress,
          slidingWindow: 1,
          easing: "linear",
          getStylesAt: ([progress]): Record<string, string> =>
            progress === 0
              ? { opacity: "0", "margin-left": "10px" }
              : { opacity: "0.5" },
          children: createElement("div", {
            style: { color: "red", opacity: 0.8 },
            "data-testid": "child",
          }),
        })
      );
    });
    const child = container.querySelector<HTMLElement>(
      '[data-testid="child"]'
    )!;
    expect.soft(child.style.color).toBe("red");
    expect(child.style.marginLeft).toBe("10px");
    child.style.color = "blue";
    $progress.set([0.5]);
    expect.soft(child.style.color).toBe("blue");
    expect(child.style.marginLeft).toBe("");
    expect(child.style.opacity).toBe("0.5");
    $progress.set([]);
    expect.soft(child.style.color).toBe("blue");
    expect(child.style.opacity).toBe("0.8");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test.each(["text", "stagger"] as const)(
  "%s observes its own targets and unsubscribes on unmount",
  async (kind) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const $progress = atom<Progress>([0]);
    const onRender = vi.fn();
    const render = (opacity: string) => {
      const props = {
        $progress,
        slidingWindow: 1,
        easing: "linear" as const,
        getStylesAt: () => ({ opacity }),
        onRender,
        children: createElement("div", null, "A"),
      };
      root.render(
        kind === "text"
          ? createElement(TextAnimationProgress, { ...props, splitBy: "" })
          : createElement(StaggerAnimationProgress, props)
      );
    };
    try {
      await act(async () => render("0.3"));
      const selector =
        kind === "text"
          ? "[data-ws-text-animate]"
          : "[data-ws-staggering-animation-id] > div";
      const first = container.querySelector<HTMLElement>(selector)!;
      expect(first.style.opacity).toBe("0.3");
      await act(async () => render("0.7"));
      $progress.set([0.5]);
      expect(first.style.opacity).toBe("0.7");
      // Rebuild text spans on subtree changes, but only direct children for stagger.
      await act(async () => {
        first.append("B");
      });
      expect(first.isConnected).toBe(kind === "stagger");
      if (kind === "stagger") {
        await act(async () => {
          first.parentElement!.append(document.createElement("div"));
        });
        expect(first.isConnected).toBe(false);
      }
      expect(
        container.querySelector<HTMLElement>(selector)?.style.opacity
      ).toBe("0.7");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
    onRender.mockClear();
    $progress.set([1]);
    expect(onRender).not.toHaveBeenCalled();
  }
);
