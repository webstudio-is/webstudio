import { userEvent } from "@vitest/browser/context";
import { expect, test, vi } from "vitest";
import { numericScrubControl } from "./numeric-gesture-control";

const pointer = (node: Element, type: string) =>
  node.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: 80,
      clientY: 100,
      pressure: 0.5,
    })
  );

test("hover follows the same changing eligibility as pointerdown and preserves selection", () => {
  const field = document.createElement("div");
  const input = document.createElement("input");
  const suffix = document.createElement("button");
  field.append(input, suffix);
  document.body.append(field);
  input.value = "42";
  input.select();
  let variable = false;
  const start = vi.fn();
  const dispose = numericScrubControl(field, {
    shouldHandleEvent: (node) => !variable && node === input,
    getInitialValue: () => 42,
    onStart: start,
  });
  const original = getComputedStyle(input).cursor;
  try {
    pointer(input, "pointerover");
    expect(getComputedStyle(input).cursor).toContain("10 10, ew-resize");
    expect(input.selectionEnd).toBe(2);
    variable = true;
    pointer(input, "pointermove");
    expect(getComputedStyle(input).cursor).toBe(original);
    pointer(input, "pointerdown");
    variable = false;
    pointer(suffix, "pointerover");
    expect(getComputedStyle(suffix).cursor).not.toContain("ew-resize");
    pointer(suffix, "pointerdown");
    expect(start).not.toHaveBeenCalled();
    pointer(input, "pointerover");
    pointer(input, "pointerout");
    expect(getComputedStyle(input).cursor).toBe(original);
    pointer(input, "pointerover");
  } finally {
    dispose();
    field.remove();
  }
  expect(input.className).toBe("");
});

test("handles mounted during hover update immediately as direction changes", async () => {
  const field = document.createElement("div");
  const input = document.createElement("input");
  field.append(input);
  document.body.append(field);
  try {
    await userEvent.hover(input);
    for (const direction of ["horizontal", "vertical"] as const) {
      const dispose = numericScrubControl(field, {
        direction,
        shouldHandleEvent: (node) => node === input,
        getInitialValue: () => 1,
      });
      expect(getComputedStyle(input).cursor).toContain(
        direction === "horizontal" ? "ew-resize" : "ns-resize"
      );
      dispose();
      expect(getComputedStyle(input).cursor).toBe("text");
    }
  } finally {
    field.remove();
  }
});

test.each([
  ["horizontal", "ew-resize"],
  ["vertical", "ns-resize"],
] as const)(
  "uses the native %s resize cursor on hover when requested",
  (direction, expected) => {
    const button = document.createElement("button");
    document.body.append(button);
    vi.spyOn(button, "setPointerCapture").mockImplementation(() => {});
    const dispose = numericScrubControl(button, {
      direction,
      nativeHoverCursor: true,
      getInitialValue: () => 1,
    });
    try {
      pointer(button, "pointerover");
      expect(getComputedStyle(button).cursor).toBe(expected);
      pointer(button, "pointerdown");
      expect(getComputedStyle(button).cursor).toContain(`10 10, ${expected}`);
      pointer(button, "pointerup");
      expect(getComputedStyle(button).cursor).toBe(expected);
      pointer(button, "pointerout");
      expect(getComputedStyle(button).cursor).not.toBe(expected);
    } finally {
      dispose();
      button.remove();
      vi.restoreAllMocks();
    }
  }
);

test.each(["horizontal", "vertical"] as const)(
  "shares the %s hover cursor with the fallback and pointer lock overlay",
  async (direction) => {
    const field = document.createElement("div");
    document.body.append(field);
    vi.useFakeTimers();
    vi.spyOn(field, "setPointerCapture").mockImplementation(() => {});
    vi.spyOn(field, "requestPointerLock").mockImplementation(
      () => new Promise(() => {})
    );
    const lock = vi
      .spyOn(document, "pointerLockElement", "get")
      .mockReturnValue(null);
    const dispose = numericScrubControl(field, {
      direction,
      maxValue: 1,
      getInitialValue: () => 1,
    });
    const root = document.documentElement;
    const original = getComputedStyle(root).cursor;
    try {
      pointer(field, "pointerover");
      const cursor = getComputedStyle(field).cursor;
      expect(cursor).toContain(
        direction === "horizontal" ? "10 10, ew-resize" : "10 10, ns-resize"
      );
      pointer(field, "pointerdown");
      vi.advanceTimersByTime(200);
      expect(getComputedStyle(root).cursor).toBe(cursor);
      expect(getComputedStyle(document.body).cursor).toBe(cursor);
      lock.mockReturnValue(field);
      document.dispatchEvent(new Event("pointerlockchange"));
      expect(getComputedStyle(root).cursor).toBe(original);
      const image = root.querySelector<HTMLImageElement>(":scope > img")!;
      await image.decode();
      expect(cursor).toContain(image.src);
      expect(image.getBoundingClientRect()).toMatchObject({
        left: 70,
        top: 90,
        width: 20,
        height: 20,
      });
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(image, 0, 0, 32, 32);
      const red = (x: number, y: number) =>
        ctx.getImageData(x, y, 1, 1).data[0];
      expect(red(16, 16)).toBeGreaterThan(150);
      expect(
        direction === "horizontal" ? red(6, 16) : red(16, 5)
      ).toBeGreaterThan(200);
      expect(
        direction === "horizontal" ? red(8, 12) : red(13, 5)
      ).toBeGreaterThan(100);
      // Movement along the scrub axis is clamped, but both axes still move the cursor.
      field.dispatchEvent(
        new PointerEvent("pointermove", {
          movementX: 6,
          movementY: -4,
        })
      );
      expect(image.getBoundingClientRect()).toMatchObject({
        left: 76,
        top: 86,
      });
      lock.mockReturnValue(null);
      pointer(field, "pointercancel");
      expect(image.isConnected).toBe(false);
      expect(root.inert).toBe(false);
    } finally {
      dispose();
      field.remove();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  }
);
