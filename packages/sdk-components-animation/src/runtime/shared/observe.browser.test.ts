import { expect, test, vi } from "vitest";
import { observe } from "./observe";

test("observes a target inside a fixed element and stops after cleanup", async () => {
  const fixed = document.createElement("div");
  fixed.style.cssText =
    "position: fixed; top: 0; left: 0; width: 100px; height: 100px";
  const target = document.createElement("div");
  target.style.cssText = "width: 20px; height: 20px";
  fixed.append(target);
  document.body.append(fixed);
  const onVisibility = vi.fn();
  const cleanup = observe(onVisibility, target, "0px");
  try {
    await vi.waitFor(() => expect(onVisibility).toHaveBeenLastCalledWith(true));
    fixed.style.top = "-200px";
    await vi.waitFor(() =>
      expect(onVisibility).toHaveBeenLastCalledWith(false)
    );
    cleanup();
    onVisibility.mockClear();
    fixed.style.top = "0px";
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(onVisibility).not.toHaveBeenCalled();
  } finally {
    cleanup();
    fixed.remove();
  }
});

test("observes nested scrolling inside a fixed element", async () => {
  const fixed = document.createElement("div");
  fixed.style.cssText =
    "position: fixed; top: 0; left: 0; width: 100px; height: 100px";
  const scroller = document.createElement("div");
  scroller.style.cssText = "overflow: auto; height: 50px";
  const spacer = document.createElement("div");
  spacer.style.height = "100px";
  const target = document.createElement("div");
  target.style.cssText = "width: 20px; height: 20px";
  scroller.append(spacer, target);
  fixed.append(scroller);
  document.body.append(fixed);
  const onVisibility = vi.fn();
  const cleanup = observe(onVisibility, target, "0px");
  try {
    await vi.waitFor(() =>
      expect(onVisibility).toHaveBeenLastCalledWith(false)
    );
    scroller.scrollTop = 100;
    await vi.waitFor(() => expect(onVisibility).toHaveBeenLastCalledWith(true));
    fixed.style.top = "-200px";
    await vi.waitFor(() =>
      expect(onVisibility).toHaveBeenLastCalledWith(false)
    );
  } finally {
    cleanup();
    fixed.remove();
  }
});
