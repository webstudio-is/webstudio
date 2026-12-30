import { forwardRef } from "react";
import { VideoAnimation } from "./video-animation";
import {
  AnimationBindings,
  type PlayerProgressProps,
} from "@webstudio-is/sdk-components-react/player-progress";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { Lottie, Video } from "@webstudio-is/sdk-components-react/components";
import { AnimateChildren } from "./animate-children";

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

test("Lottie scrubs without dispatching animation DOM events", async () => {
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
  const animationEvents = vi.fn();
  document.addEventListener("ws:animation", animationEvents);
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
      expect(pixel()).toEqual([255, 0, 0, 255]);
    });
    scrollport.scrollTop = 600;
    await vi.waitFor(() => {
      expect(pixel()).toEqual([0, 0, 255, 255]);
    });
    expect(animationEvents).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("ws:animation", animationEvents);
    await dispose();
    URL.revokeObjectURL(source);
  }
});

test("named bindings read the browser effect on the containing target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  let sample: object | undefined;
  const read = () => scrollport.querySelector("section")?.getAnimations()[0];
  try {
    await act(async () =>
      root.render(
        <>
          <AnimateChildren
            data-ws-id="outer"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "toString",
                  timing: {
                    fill: "both",
                    iterations: 2,
                    easing: "cubic-bezier(0, 2, 1, 2)",
                  },
                  keyframes: [],
                },
              ],
            }}
          >
            <AnimationBindings target groups={[]}>
              {() => (
                <section style={{ display: "contents" }}>
                  <AnimationBindings groups={["outer"]}>
                    {([outer]) => {
                      sample = outer;
                      return (
                        <output
                          data-group={outer && outer + ""}
                          style={{ display: "block", height: 200 }}
                        >
                          {JSON.stringify(outer?.toString)}
                        </output>
                      );
                    }}
                  </AnimationBindings>
                </section>
              )}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      )
    );
    await vi.waitFor(() => expect(read()).toBeDefined());
    scrollport.scrollTop = 600;
    await vi.waitFor(() => {
      const animation = read() as Animation & { overallProgress?: number };
      const timing = animation.effect!.getComputedTiming();
      const output = scrollport.querySelector("output")!;
      expect(JSON.parse(output.dataset.group!).toString).toEqual(
        JSON.parse(output.textContent!)
      );
      expect(timing.currentIteration).toBe(1);
      expect(timing.progress).toBeGreaterThan(1);
      expect(
        JSON.parse(scrollport.querySelector("output")!.textContent!)
      ).toEqual({
        progress: timing.progress,
        currentIteration: timing.currentIteration,
        overallProgress: animation.overallProgress ?? undefined,
        playState: animation.playState,
      });
    });
    const before = JSON.stringify(sample);
    Reflect.deleteProperty(Reflect.get(sample!, "toString"), "progress");
    Reflect.set(sample!, "toString", 0);
    expect(JSON.stringify(sample)).toBe(before);
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("repeated targets sample independently and stop after the last binding leaves", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const timing = vi.spyOn(KeyframeEffect.prototype, "getComputedTiming");
  const pageRender = vi.fn();
  const Page = ({ active }: { active: boolean }) => {
    pageRender();
    return (
      <>
        {[0, 1].map((index) => (
          <AnimateChildren
            key={index}
            data-ws-id="same"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Fade",
                  timing: {
                    fill: "both",
                    direction: index ? "reverse" : "normal",
                  },
                  keyframes: [],
                },
              ],
            }}
          >
            <AnimationBindings target groups={[]}>
              {() => (
                <section style={{ height: 100 }}>
                  {active && (
                    <AnimationBindings groups={["same"]}>
                      {([same]) => <output>{same?.Fade.progress}</output>}
                    </AnimationBindings>
                  )}
                </section>
              )}
            </AnimationBindings>
          </AnimateChildren>
        ))}
        <div style={{ height: 800 }} />
      </>
    );
  };
  try {
    await act(async () => root.render(<Page active />));
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      const values = Array.from(scrollport.querySelectorAll("output"), (node) =>
        Number(node.textContent)
      );
      expect(values[0]).toBeCloseTo(0.25);
      expect(values[1]).toBeCloseTo(0.75);
    });
    expect(pageRender).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<Page active={false} />));
    await new Promise((resolve) => setTimeout(resolve, 150));
    timing.mockClear();
    scrollport.scrollTop = 500;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(timing).not.toHaveBeenCalled();
  } finally {
    await dispose();
    vi.restoreAllMocks();
  }
});

test("Show clears the direct target's value when it hides the target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const values = vi.fn();
  const action = {
    type: "scroll",
    source: "nearest",
    animations: [{ name: "Fade", timing: { fill: "both" }, keyframes: [] }],
  } satisfies React.ComponentProps<typeof AnimateChildren>["action"];
  const render = (force: boolean) =>
    act(async () =>
      root.render(
        <>
          <AnimateChildren data-ws-id="group" action={action}>
            <AnimationBindings target groups={["group"]}>
              {([group]) => {
                const progress = group?.Fade.progress;
                values(progress);
                return force || (progress ?? 0) > 0.5 ? (
                  <section style={{ height: 200 }} />
                ) : null;
              }}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      )
    );
  try {
    await render(true);
    await vi.waitFor(() => expect(values).toHaveBeenLastCalledWith(0));
    await render(false);
    await vi.waitFor(() => expect(values).toHaveBeenLastCalledWith(undefined));
    values.mockClear();
    scrollport.scrollTop = 500;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(scrollport.querySelector("section")).toBeNull();
    expect(values).not.toHaveBeenCalled();
  } finally {
    await dispose();
  }
});

test("VideoAnimation injects playback stores through a bound child", async () => {
  const { root, dispose, scrollport } = createScrollport();
  const Player = forwardRef<HTMLDivElement, PlayerProgressProps>(
    ({ $progress, $visible, $timeline }, ref) => (
      <div
        ref={ref}
        data-player={String(Boolean($progress && $visible && $timeline))}
      />
    )
  );
  try {
    await act(async () =>
      root.render(
        <VideoAnimation timeline>
          <AnimationBindings groups={["group"]}>
            {() => (
              <>
                <Player />
              </>
            )}
          </AnimationBindings>
        </VideoAnimation>
      )
    );
    expect(
      scrollport.querySelector("[data-player]")?.getAttribute("data-player")
    ).toBe("true");
  } finally {
    await dispose();
  }
});
