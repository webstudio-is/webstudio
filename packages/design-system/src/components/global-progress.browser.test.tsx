import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { webstudioBrand } from "../brand";
import { GlobalProgress, globalProgress } from "./global-progress";

let root: Root | undefined;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const waitForTransition = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 200)));

const mountGlobalProgress = async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<GlobalProgress />);
  });
  const strip = container.querySelector<HTMLElement>("[data-global-progress]")!;
  const bar = strip.firstElementChild as HTMLElement;
  return { strip, bar };
};

describe("GlobalProgress", () => {
  beforeEach(() => {
    act(() => globalProgress.reset());
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => globalProgress.reset());
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";
  });

  test("is hidden at 0%, renders a 2px glowing gradient strip, and fills viewport width at 100%", async () => {
    const { strip, bar } = await mountGlobalProgress();
    let task!: ReturnType<typeof globalProgress.start>;

    expect(strip.dataset.visibility).toBe("hidden");
    expect(getComputedStyle(strip).visibility).toBe("hidden");
    expect(getComputedStyle(strip).opacity).toBe("0");
    expect(bar.getBoundingClientRect().left).toBe(0);
    expect(bar.getBoundingClientRect().width).toBe(0);

    await act(async () => {
      task = globalProgress.start(50);
    });
    await waitForTransition();
    expect(strip.dataset.visibility).toBe("visible");
    expect(getComputedStyle(strip).visibility).toBe("visible");
    expect(getComputedStyle(strip).opacity).toBe("1");
    expect(getComputedStyle(strip).position).toBe("fixed");
    expect(getComputedStyle(strip).top).toBe("0px");
    expect(getComputedStyle(strip).overflowX).toBe("clip");
    expect(getComputedStyle(strip).overflowY).toBe("visible");
    expect(getComputedStyle(strip).borderRadius).toBe("0px");
    expect(strip.getBoundingClientRect().height).toBe(2);
    expect(strip.getAttribute("aria-valuenow")).toBe("50");
    const halfwayRect = bar.getBoundingClientRect();
    expect(halfwayRect.left).toBe(0);
    expect(halfwayRect.width).toBeCloseTo(window.innerWidth * 0.5, 1);
    expect(halfwayRect.right).toBeCloseTo(window.innerWidth * 0.5, 1);
    expect(getComputedStyle(bar).backgroundImage).toContain(
      "linear-gradient(90deg, rgb(74, 78, 250) 0%, rgb(189, 47, 219) 100%)"
    );
    expect(getComputedStyle(bar).backgroundSize).toBe(
      `${window.innerWidth}px 100%`
    );
    expect(webstudioBrand.cascadeGradient).toBe(
      "linear-gradient(90deg, #4a4efa 0%, #bd2fdb 100%)"
    );
    expect(getComputedStyle(bar).boxShadow).not.toBe("none");

    await act(async () => {
      task.set(100);
    });
    await waitForTransition();
    expect(strip.dataset.visibility).toBe("visible");
    expect(strip.getAttribute("aria-valuenow")).toBe("100");
    const fullRect = bar.getBoundingClientRect();
    expect(fullRect.left).toBe(0);
    expect(fullRect.width).toBe(window.innerWidth);
    expect(fullRect.right).toBe(window.innerWidth);
    expect(strip.getBoundingClientRect().width).toBe(window.innerWidth);

    await act(async () => {
      task.fail();
    });
    expect(strip.dataset.visibility).toBe("hidden");
    expect(getComputedStyle(strip).visibility).toBe("hidden");
  });

  test("stays visible across overlapping tasks without moving backwards and cleans up on completion or failure", async () => {
    vi.useFakeTimers();
    const { strip } = await mountGlobalProgress();

    let first!: ReturnType<typeof globalProgress.start>;
    let second!: ReturnType<typeof globalProgress.start>;
    await act(async () => {
      first = globalProgress.start(20);
      second = globalProgress.start(10);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 20, activeCount: 2 });
    expect(strip.dataset.visibility).toBe("visible");

    await act(async () => {
      first.set(80);
      first.complete();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 55, activeCount: 1 });
    expect(strip.dataset.visibility).toBe("visible");

    await act(async () => {
      second.set(60);
      second.complete();
    });
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
    expect(strip.dataset.visibility).toBe("visible");

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
    expect(strip.dataset.visibility).toBe("hidden");

    // Failing the sole active task hides immediately; failing one of two keeps the other active.
    let failing!: ReturnType<typeof globalProgress.start>;
    let remaining!: ReturnType<typeof globalProgress.start>;
    await act(async () => {
      failing = globalProgress.start(30);
      remaining = globalProgress.start(50);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 40, activeCount: 2 });

    await act(async () => {
      failing.fail();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 50, activeCount: 1 });
    expect(strip.dataset.visibility).toBe("visible");

    await act(async () => {
      remaining.fail();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
    expect(strip.dataset.visibility).toBe("hidden");
  });

  test("cancels completion hide timer if a new operation starts during settle", async () => {
    vi.useFakeTimers();
    const { strip } = await mountGlobalProgress();

    let first!: ReturnType<typeof globalProgress.start>;
    await act(async () => {
      first = globalProgress.start(25);
      first.complete();
    });
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });

    let next!: ReturnType<typeof globalProgress.start>;
    await act(async () => {
      vi.advanceTimersByTime(100);
      next = globalProgress.start(15);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 15, activeCount: 1 });

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 15, activeCount: 1 });
    expect(strip.dataset.visibility).toBe("visible");

    await act(async () => {
      next.fail();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
  });

  test("does not report 100% when a child upload completes before the outer operation fails", async () => {
    const { strip } = await mountGlobalProgress();
    const seenValues: number[] = [];
    const unsubscribe = globalProgress.subscribe(() => {
      seenValues.push(globalProgress.getSnapshot().value);
    });

    try {
      let outer!: ReturnType<typeof globalProgress.start>;
      let child!: ReturnType<typeof globalProgress.start>;
      await act(async () => {
        outer = globalProgress.start(10);
        child = globalProgress.start(20);
        child.set(90);
        child.complete();
      });
      expect(globalProgress.getSnapshot().activeCount).toBe(1);
      expect(strip.dataset.visibility).toBe("visible");

      await act(async () => {
        outer.fail();
      });
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
      expect(strip.dataset.visibility).toBe("hidden");
      expect(seenValues).not.toContain(100);
    } finally {
      unsubscribe();
    }
  });
});
