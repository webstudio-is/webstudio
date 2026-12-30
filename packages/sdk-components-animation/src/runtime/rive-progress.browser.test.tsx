import { AnimationBindings } from "@webstudio-is/sdk-components-react/player-progress";
import { Rive } from "@webstudio-is/sdk-components-react/components";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, test, vi } from "vitest";
import { AnimateChildren } from "./animate-children";

const source = new URL(
  "../../../sdk-components-react/src/fixtures/rive/data_binding_test_2.riv",
  import.meta.url
).href;

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// The fixture shows a light rectangle against a dark background.
const rectangleCenter = (canvas: HTMLCanvasElement) => {
  const { width, height } = canvas;
  const pixels = canvas
    .getContext("2d")!
    .getImageData(0, 0, width, height).data;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] > 70 && pixels[i + 3] === 255) {
      sum += (i / 4) % width;
      count++;
    }
  }
  return count ? sum / count : -1;
};

test("holds the drawn rectangle while paused and catches up on resume", async () => {
  const container = document.createElement("div");
  container.style.minHeight = "300vh";
  document.body.append(container);
  const root = createRoot(container);
  try {
    flushSync(() => {
      root.render(
        <AnimateChildren
          data-ws-id="group"
          action={{
            type: "scroll",
            source: "root",
            animations: [
              { name: "Rectangle", timing: { fill: "both" }, keyframes: [] },
            ],
          }}
        >
          <AnimationBindings target groups={["group"]}>
            {([group]) => (
              <Rive
                style={{
                  width: 350,
                  height: 350,
                  position: "fixed",
                  right: 12,
                  top: 12,
                }}
                src={source}
                artboard="artboard-1"
                modelProperties={{
                  num: 20 + 60 * (group?.Rectangle.progress ?? 0),
                }}
              />
            )}
          </AnimationBindings>
        </AnimateChildren>
      );
    });
    await vi.waitFor(
      () =>
        expect(container.querySelector("button")?.textContent).toBe("Pause"),
      { timeout: 5000 }
    );
    const canvas = container.querySelector("canvas")!;
    const button = container.querySelector("button")!;
    await vi.waitFor(() => expect(rectangleCenter(canvas)).toBeGreaterThan(0));
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("Play"));
    const paused = rectangleCenter(canvas);
    window.scrollTo(0, document.documentElement.scrollHeight);
    await vi.waitFor(() => expect(window.scrollY).toBeGreaterThan(0));
    await nextFrame();
    await nextFrame();
    expect(rectangleCenter(canvas)).toBe(paused);
    button.click();
    await vi.waitFor(() =>
      expect(rectangleCenter(canvas)).toBeGreaterThan(paused + 1)
    );
  } finally {
    root.unmount();
    container.remove();
    window.scrollTo(0, 0);
  }
});
