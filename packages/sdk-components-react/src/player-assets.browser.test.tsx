import { cleanup, render, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { Lottie } from "./lottie/lottie";
import { Rive } from "./rive/rive";

test.each([
  ["Lottie", Lottie, "lottie/ellipse.json"],
  ["Rive", Rive, "rive/multiple_state_machines.riv"],
] as const)(
  "%s loads relative assets on a page opened with Basic Auth",
  async (_, Player, file) => {
    const page = new URL("/src/fixtures/", location.href);
    page.username = "test";
    page.password = "test";
    const base = document.createElement("base");
    base.href = page.href;
    document.head.prepend(base);
    try {
      const view = render(
        <Player src={file} style={{ width: 100, height: 100 }} />
      );
      await waitFor(
        () => {
          const canvas = view.container.querySelector("canvas");
          expect(canvas).toBeTruthy();
          const context = canvas!.getContext("2d")!;
          const pixels = context.getImageData(
            0,
            0,
            canvas!.width,
            canvas!.height
          );
          expect(pixels.data.some((channel) => channel > 0)).toBe(true);
        },
        { timeout: 5000 }
      );
    } finally {
      base.remove();
      cleanup();
    }
  }
);
