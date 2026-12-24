/// <reference types="@vitest/browser/matchers" />

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { atom } from "nanostores";
import { expect, test } from "vitest";
import { easeInCubic, easeOutCubic } from "./easings";
import { TextAnimationProgress } from "./text-animation-progress";
import { StaggerAnimationProgress } from "./stagger-animation-progress";
import type { Progress } from "./proxy-helpers";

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
