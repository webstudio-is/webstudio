import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import {
  defaultReactSdkContext,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import {
  HtmlEmbed,
  Lottie,
  Video,
} from "@webstudio-is/sdk-components-react/components";
import { AnimateChildren } from "./animate-children";
import { StaggerAnimation } from "./stagger-animation";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const createScrollport = () => {
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
  return {
    scrollport,
    root,
    dispose: async () => {
      await act(async () => root.unmount());
      scrollport.remove();
    },
  };
};

test("animation events bubble with group and animation names, target, progress, and a current-state request", async () => {
  const { scrollport, root, dispose } = createScrollport();
  type Detail = {
    group?: string;
    groupElement: Element;
    animation?: string;
    progress?: number;
    active: boolean;
  };
  const events: Array<{ target: EventTarget | null; detail: Detail }> = [];
  const onAnimation = (event: Event) => {
    events.push({
      target: event.target,
      detail: (event as CustomEvent<Detail>).detail,
    });
  };
  document.addEventListener("ws:animation", onAnimation);
  try {
    await act(async () => {
      root.render(
        <>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-id="hero-id"
            data-ws-label="Hero"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
                {
                  name: "Reverse",
                  timing: { fill: "both", direction: "reverse" },
                  keyframes: [],
                },
              ],
            }}
          >
            <section data-test="subject" style={{ height: 200 }} />
            <div data-test="contents" style={{ display: "contents" }}>
              <span>Custom HTML animation</span>
            </div>
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    const subject = scrollport.querySelector('[data-test="subject"]')!;
    const contents = scrollport.querySelector('[data-test="contents"]')!;
    const group = scrollport.querySelector('[data-ws-id="hero-id"]');
    scrollport.scrollTop = 300;
    await vi.waitFor(() => {
      const current = events.filter(({ detail }) => detail.group === "Hero");
      expect(
        current.some(
          ({ target, detail }) =>
            target === subject &&
            detail.groupElement === group &&
            detail.animation === "Reveal" &&
            detail.progress !== undefined &&
            Math.abs(detail.progress - 0.375) < 0.03
        )
      ).toBe(true);
      expect(
        current.some(
          ({ target, detail }) =>
            target === subject &&
            detail.animation === "Reverse" &&
            detail.progress !== undefined &&
            Math.abs(detail.progress - 0.625) < 0.03
        )
      ).toBe(true);
      expect(
        current.some(
          ({ target, detail }) =>
            target === contents &&
            detail.animation === "Reveal" &&
            detail.progress !== undefined &&
            Math.abs(detail.progress - 0.375) < 0.03
        )
      ).toBe(true);
    });
    events.length = 0;
    document.dispatchEvent(new Event("ws:animation:request"));
    expect(
      events.some(
        ({ target, detail }) =>
          target === subject &&
          detail.animation === "Reveal" &&
          detail.progress !== undefined &&
          Math.abs(detail.progress - 0.375) < 0.03
      )
    ).toBe(true);
    events.length = 0;
    document.dispatchEvent(new Event("ws:animation:request"));
    expect(events.some(({ target }) => target === subject)).toBe(true);
    events.length = 0;
    await act(async () => root.render(<div />));
    expect(
      events.some(
        ({ target, detail }) =>
          target === subject &&
          detail.animation === "Reveal" &&
          detail.progress === undefined &&
          detail.active === false
      )
    ).toBe(true);
    events.length = 0;
    document.dispatchEvent(new Event("ws:animation:request"));
    expect(events).toHaveLength(0);
  } finally {
    document.removeEventListener("ws:animation", onAnimation);
    await dispose();
  }
});

test("an HTML Embed script controls its content with the bubbling timeline event", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const cleanup = window as Window & {
    animationEventsTestCleanup?: () => void;
  };
  try {
    await act(async () => {
      root.render(
        <>
          <style>{".animation-events-test-embed { display: contents; }"}</style>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-id="hero-id"
            data-ws-label="Hero"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <HtmlEmbed
              className="animation-events-test-embed"
              code={`<div data-custom-animation>Custom animation</div>
                <script>
                  (() => {
                    const update = (event) => {
                      const { group, animation, progress } = event.detail;
                      if (group !== "Hero" || animation !== "Reveal") return;
                      const target = event.target.querySelector("[data-custom-animation]");
                      if (target) target.style.opacity = String(progress ?? 0);
                    };
                    document.addEventListener("ws:animation", update);
                    window.animationEventsTestCleanup = () => document.removeEventListener("ws:animation", update);
                    document.dispatchEvent(new Event("ws:animation:request"));
                  })();
                </script>`}
            />
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    scrollport.scrollTop = 300;
    await vi.waitFor(() => {
      const target = scrollport.querySelector<HTMLElement>(
        "[data-custom-animation]"
      );
      expect(target).not.toBeNull();
      expect(Number(target?.style.opacity)).toBeCloseTo(
        300 / (scrollport.scrollHeight - scrollport.clientHeight),
        2
      );
    });
  } finally {
    cleanup.animationEventsTestCleanup?.();
    delete cleanup.animationEventsTestCleanup;
    await dispose();
  }
});

test("nested groups with the same name identify their own events", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const groups = new Set<Element>();
  const onAnimation = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        group?: string;
        animation?: string;
        groupElement: Element;
      }>
    ).detail;
    if (detail.group === "Hero" && detail.animation === "Reveal") {
      groups.add(detail.groupElement);
    }
  };
  document.addEventListener("ws:animation", onAnimation);
  const action = {
    type: "scroll" as const,
    source: "nearest" as const,
    animations: [
      { name: "Reveal", timing: { fill: "both" as const }, keyframes: [] },
    ],
  };
  try {
    await act(async () => {
      root.render(
        <>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-id="outer"
            data-ws-label="Hero"
            action={action}
          >
            <AnimateChildren
              data-ws-id="inner"
              data-ws-label="Hero"
              action={action}
            >
              <div style={{ height: 200 }} />
            </AnimateChildren>
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    await vi.waitFor(() => {
      expect(
        groups.has(scrollport.querySelector('[data-ws-id="outer"]')!)
      ).toBe(true);
      expect(
        groups.has(scrollport.querySelector('[data-ws-id="inner"]')!)
      ).toBe(true);
    });
  } finally {
    document.removeEventListener("ws:animation", onAnimation);
    await dispose();
  }
});

test("Stagger emits events only for the visible animation target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const targets: EventTarget[] = [];
  const onAnimation = (event: Event) => {
    if (event.target) {
      targets.push(event.target);
    }
  };
  document.addEventListener("ws:animation", onAnimation);
  try {
    await act(async () => {
      root.render(
        <>
          <AnimateChildren
            data-ws-label="Hero"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Reveal",
                  timing: { fill: "both" },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        opacity: { type: "unit", unit: "number", value: 0 },
                      },
                    },
                    {
                      offset: 1,
                      styles: {
                        opacity: { type: "unit", unit: "number", value: 1 },
                      },
                    },
                  ],
                },
                { name: "Timing", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <StaggerAnimation>
              <div style={{ height: 100 }}>First</div>
              <div style={{ height: 100 }}>Second</div>
            </StaggerAnimation>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      );
    });
    await vi.waitFor(() => {
      targets.length = 0;
      document.dispatchEvent(new Event("ws:animation:request"));
      expect(targets).toEqual([
        scrollport.querySelector("[data-ws-subject-for]"),
        scrollport.querySelector("[data-ws-subject-for]"),
      ]);
    });
  } finally {
    document.removeEventListener("ws:animation", onAnimation);
    await dispose();
  }
});

test("disabled animations report their state without continuously observing the target", async () => {
  const observe = vi.spyOn(IntersectionObserver.prototype, "observe");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const events: Array<{ progress?: number; active: boolean }> = [];
  const onAnimation = (event: Event) => {
    events.push(
      (event as CustomEvent<{ progress?: number; active: boolean }>).detail
    );
  };
  document.addEventListener("ws:animation", onAnimation);
  try {
    await act(async () => {
      root.render(
        <ReactSdkContext.Provider
          value={{ ...defaultReactSdkContext, breakpoints: [{ id: "base" }] }}
        >
          <AnimateChildren
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Hidden",
                  enabled: [["base", false]],
                  timing: { fill: "both" },
                  keyframes: [],
                },
              ],
            }}
          >
            <section>Disabled</section>
          </AnimateChildren>
        </ReactSdkContext.Provider>
      );
    });
    const target = container.querySelector("section")!;
    events.length = 0;
    document.dispatchEvent(new Event("ws:animation:request"));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ progress: undefined, active: false });
    expect(observe.mock.calls.some(([element]) => element === target)).toBe(
      false
    );
  } finally {
    document.removeEventListener("ws:animation", onAnimation);
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  }
});

test("multiple players share one target progress read per frame", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const getTiming = KeyframeEffect.prototype.getComputedTiming;
  const reads = new Map<number, number>();
  vi.spyOn(KeyframeEffect.prototype, "getComputedTiming").mockImplementation(
    function (this: KeyframeEffect) {
      const frame = document.timeline.currentTime;
      if (typeof frame === "number") {
        reads.set(frame, (reads.get(frame) ?? 0) + 1);
      }
      return getTiming.call(this);
    }
  );
  const { root, dispose } = createScrollport();
  try {
    await act(async () => {
      root.render(
        <>
          <AnimateChildren
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <section style={{ height: 100 }}>
              <Video group="nearest" timeline />
              <Video group="nearest" timeline />
            </section>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    reads.clear();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reads.size).toBeGreaterThan(1);
    expect([...reads.values()].every((count) => count === 1)).toBe(true);
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("an offscreen player does not start until it approaches the viewport", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const { scrollport, root, dispose } = createScrollport();
  try {
    await act(async () => {
      root.render(
        <AnimateChildren
          action={{
            type: "scroll",
            source: "nearest",
            animations: [
              { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
            ],
          }}
        >
          <section style={{ height: 3000 }}>
            <Video group="nearest" style={{ marginTop: 2500 }} />
          </section>
        </AnimateChildren>
      );
    });
    const section = scrollport.querySelector("section")!;
    const errors: ErrorEvent[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event);
      event.preventDefault();
    };
    window.addEventListener("error", onError);
    section.dispatchEvent(new Event("ws:animation", { bubbles: true }));
    section.dispatchEvent(new CustomEvent("ws:animation", { bubbles: true }));
    window.removeEventListener("error", onError);
    expect(errors).toHaveLength(0);
    section.addEventListener("ws:animation", (event) => {
      event.stopPropagation();
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    play.mockClear();
    scrollport.scrollTop = 300;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(play).not.toHaveBeenCalled();
    scrollport.scrollTop = 2200;
    await vi.waitFor(() => expect(play).toHaveBeenCalled());
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("a playing video pauses offscreen and resumes when it returns", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => {});
  const { scrollport, root, dispose } = createScrollport();
  try {
    await act(async () => {
      root.render(
        <AnimateChildren
          action={{
            type: "scroll",
            source: "nearest",
            animations: [
              { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
            ],
          }}
        >
          <section style={{ height: 3000 }}>
            <Video group="nearest" style={{ marginTop: 300 }} />
          </section>
        </AnimateChildren>
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    play.mockClear();
    pause.mockClear();
    scrollport.scrollTop = 200;
    await vi.waitFor(() => expect(play).toHaveBeenCalled());
    pause.mockClear();
    scrollport.scrollTop = 1400;
    await vi.waitFor(() => expect(pause).toHaveBeenCalled());
    play.mockClear();
    scrollport.scrollTop = 200;
    await vi.waitFor(() => expect(play).toHaveBeenCalled());
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("a video added offscreen waits until it approaches the viewport", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const { scrollport, root, dispose } = createScrollport();
  const action = {
    type: "scroll" as const,
    source: "nearest" as const,
    animations: [
      { name: "Reveal", timing: { fill: "both" as const }, keyframes: [] },
    ],
  };
  const render = (show: boolean) => (
    <AnimateChildren action={action}>
      <section style={{ height: 3000 }}>
        {show && <Video group="nearest" style={{ marginTop: 2500 }} />}
      </section>
    </AnimateChildren>
  );
  try {
    await act(async () => root.render(render(false)));
    scrollport.scrollTop = 1000;
    await new Promise((resolve) => setTimeout(resolve, 150));
    await act(async () => root.render(render(true)));
    await new Promise((resolve) => setTimeout(resolve, 150));
    // Video primes playback once for Safari, then immediately pauses.
    expect(play).toHaveBeenCalledTimes(1);
    play.mockClear();
    scrollport.scrollTop = 2200;
    await vi.waitFor(() => expect(play).toHaveBeenCalled());
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("a fixed player follows its group while the animated container is offscreen", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(1);
  const { scrollport, root, dispose } = createScrollport();
  try {
    await act(async () => {
      root.render(
        <>
          <div style={{ height: 2000 }} />
          <AnimateChildren
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <section style={{ height: 200 }}>
              <Video
                group="nearest"
                animation="Reveal"
                timeline
                style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  width: 40,
                  height: 40,
                }}
              />
            </section>
          </AnimateChildren>
          <div style={{ height: 2000 }} />
        </>
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    scrollport.scrollTop = 300;
    await vi.waitFor(() => {
      expect(scrollport.querySelector("video")!.currentTime).toBeCloseTo(
        300 / (scrollport.scrollHeight - scrollport.clientHeight),
        2
      );
    });
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("Lottie scrubs using the same events available to custom scripts", async () => {
  const layer = (color: string, start: number, end: number) => ({
    ty: 1,
    ind: start + 1,
    sw: 32,
    sh: 32,
    sc: color,
    ip: start,
    op: end,
    st: 0,
    ks: {
      o: { k: 100 },
      r: { k: 0 },
      p: { k: [0, 0] },
      a: { k: [0, 0] },
      s: { k: [100, 100] },
    },
  });
  const source = URL.createObjectURL(
    new Blob([
      JSON.stringify({
        v: "5.7.4",
        fr: 30,
        ip: 0,
        op: 30,
        w: 32,
        h: 32,
        assets: [],
        layers: [layer("#ff0000", 0, 15), layer("#0000ff", 15, 30)],
      }),
    ])
  );
  const { scrollport, root, dispose } = createScrollport();
  let progress: number | undefined;
  const onAnimation = (event: Event) => {
    const detail = (
      event as CustomEvent<{ animation?: string; progress?: number }>
    ).detail;
    if (detail.animation === "Reveal") {
      progress = detail.progress;
    }
  };
  document.addEventListener("ws:animation", onAnimation);
  const pixel = () => {
    const canvas = scrollport.querySelector("canvas");
    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      return [];
    }
    return Array.from(
      canvas
        .getContext("2d")!
        .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
    );
  };
  try {
    await act(async () => {
      root.render(
        <>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-label="Hero"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <section style={{ height: 200 }}>
              <Lottie
                src={source}
                group="nearest"
                animation="Reveal"
                timeline
                style={{ width: 32, height: 32 }}
              />
            </section>
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    await act(async () => {
      await vi.waitFor(() => expect(pixel()).toEqual([255, 0, 0, 255]));
    });
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      expect(progress).toBeCloseTo(0.25, 2);
      expect(pixel()).toEqual([255, 0, 0, 255]);
    });
    scrollport.scrollTop = 600;
    await vi.waitFor(() => {
      expect(progress).toBeCloseTo(0.75, 2);
      expect(pixel()).toEqual([0, 0, 255, 255]);
    });
  } finally {
    document.removeEventListener("ws:animation", onAnimation);
    await dispose();
    URL.revokeObjectURL(source);
  }
});
