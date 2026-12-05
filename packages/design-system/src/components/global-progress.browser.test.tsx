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
  new Promise((resolve) => setTimeout(resolve, 200));

const mountGlobalProgress = async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<GlobalProgress />);
  });
  const strip = container.querySelector<HTMLElement>("[data-global-progress]")!;
  const bar = container.querySelector<HTMLElement>(
    "[data-global-progress-bar]"
  )!;
  return { strip, bar };
};

describe("GlobalProgress", () => {
  beforeEach(() => {
    globalProgress.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalProgress.reset();
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";
  });

  test("is hidden at 0%, renders a 2px glowing gradient strip, and fills viewport width at 100%", async () => {
    const { strip, bar } = await mountGlobalProgress();

    expect(strip.dataset.state).toBe("hidden");
    expect(getComputedStyle(strip).visibility).toBe("hidden");
    expect(getComputedStyle(strip).opacity).toBe("0");
    expect(bar.getBoundingClientRect().width).toBe(0);

    await act(async () => {
      globalProgress.set(50);
    });
    expect(strip.dataset.state).toBe("active");
    expect(getComputedStyle(strip).visibility).toBe("visible");
    expect(getComputedStyle(strip).opacity).toBe("1");
    expect(getComputedStyle(strip).position).toBe("fixed");
    expect(getComputedStyle(strip).top).toBe("0px");
    expect(strip.getBoundingClientRect().height).toBe(2);
    expect(bar.style.width).toBe("50%");
    expect(getComputedStyle(bar).backgroundImage).toContain(
      "linear-gradient(90deg, rgb(74, 78, 250) 0%, rgb(189, 47, 219) 100%)"
    );
    expect(webstudioBrand.cascadeGradient).toBe(
      "linear-gradient(90deg, #4a4efa 0%, #bd2fdb 100%)"
    );
    expect(getComputedStyle(bar).boxShadow).not.toBe("none");

    await act(async () => {
      globalProgress.set(100);
    });
    await waitForTransition();
    expect(strip.dataset.state).toBe("active");
    expect(bar.style.width).toBe("100%");
    expect(bar.getBoundingClientRect().width).toBe(window.innerWidth);

    await act(async () => {
      globalProgress.set(0);
    });
    expect(strip.dataset.state).toBe("hidden");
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
    expect(strip.dataset.state).toBe("active");

    await act(async () => {
      first.set(80);
      first.complete();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 55, activeCount: 1 });
    expect(strip.dataset.state).toBe("active");

    await act(async () => {
      second.set(60);
      second.complete();
    });
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
    expect(strip.dataset.state).toBe("active");

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
    expect(strip.dataset.state).toBe("hidden");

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
    expect(strip.dataset.state).toBe("active");

    await act(async () => {
      remaining.fail();
    });
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
    expect(strip.dataset.state).toBe("hidden");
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
    expect(strip.dataset.state).toBe("active");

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
      expect(strip.dataset.state).toBe("active");

      await act(async () => {
        outer.fail();
      });
      expect(globalProgress.getSnapshot()).toEqual({
        value: 0,
        activeCount: 0,
      });
      expect(strip.dataset.state).toBe("hidden");
      expect(seenValues).not.toContain(100);
    } finally {
      unsubscribe();
    }
  });
});
