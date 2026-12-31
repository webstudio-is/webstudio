import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { forwardRef } from "react";
import { VideoAnimation } from "./video-animation";
import {
  AnimationBindings,
  type PlayerProgressProps,
} from "@webstudio-is/sdk-components-react/player-progress";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, test, vi } from "vitest";
import { Lottie, Video } from "@webstudio-is/sdk-components-react/components";
import { AnimateChildren } from "./animate-children";

const createScrollport = () => {
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
  return {
    scrollport,
    root,
    dispose: () => {
      root.unmount();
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
    flushSync(() => {
      root.render(
        <>
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <AnimationBindings target groups={[]}>
              {() => (
                <section style={{ height: 100 }}>
                  <AnimationBindings groups={["group"]}>
                    {([group]) => <Video progress={group?.Reveal.progress} />}
                  </AnimationBindings>
                  <AnimationBindings groups={["group"]}>
                    {([group]) => <Video progress={group?.Reveal.progress} />}
                  </AnimationBindings>
                </section>
              )}
            </AnimationBindings>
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
    dispose();
    vi.restoreAllMocks();
  }
});

test.each(["normal", "reverse", "fractional"] as const)(
  "an offscreen %s player waits for visibility before starting",
  async (mode) => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { scrollport, root, dispose } = createScrollport();
    try {
      flushSync(() => {
        root.render(
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Reveal",
                  timing: {
                    fill: "both",
                    direction: mode === "reverse" ? "reverse" : "normal",
                    iterationStart: mode === "fractional" ? 0.1 : 0,
                  },
                  keyframes: [],
                },
              ],
            }}
          >
            <section style={{ height: 3000 }}>
              <AnimationBindings groups={["group"]}>
                {([group]) => (
                  <Video
                    paused={group?.Reveal.currentIteration == null}
                    style={{ marginTop: 2500 }}
                  />
                )}
              </AnimationBindings>
            </section>
          </AnimateChildren>
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(play).not.toHaveBeenCalled();
      scrollport.scrollTop = 300;
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(play).not.toHaveBeenCalled();
      scrollport.scrollTop = 2200;
      await vi.waitFor(() => expect(play).toHaveBeenCalled());
    } finally {
      dispose();
      vi.restoreAllMocks();
    }
  }
);

test.each(["disabled", "reduced motion"])(
  "a %s reverse animation does not start playback",
  async (mode) => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { root, dispose } = createScrollport();
    if (mode === "reduced motion") {
      const match = window.matchMedia.bind(window);
      vi.spyOn(window, "matchMedia").mockImplementation((query) =>
        match(
          query === "(prefers-reduced-motion: no-preference)"
            ? "not all"
            : query
        )
      );
    }
    try {
      flushSync(() =>
        root.render(
          <ReactSdkContext.Provider
            value={{ ...defaultReactSdkContext, breakpoints: [{ id: "base" }] }}
          >
            <AnimateChildren
              data-ws-id="group"
              action={{
                type: "scroll",
                source: "nearest",
                animations: [
                  {
                    name: "Reveal",
                    enabled: [["base", mode !== "disabled"]],
                    timing: { fill: "both", direction: "reverse" },
                    keyframes: [],
                  },
                ],
              }}
            >
              <AnimationBindings target groups={["group"]}>
                {([group]) => (
                  <Video paused={group?.Reveal.currentIteration == null} />
                )}
              </AnimationBindings>
            </AnimateChildren>
            <div style={{ height: 800 }} />
          </ReactSdkContext.Provider>
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect(play).not.toHaveBeenCalled();
    } finally {
      dispose();
      vi.restoreAllMocks();
    }
  }
);

test.each([
  { direction: "normal", initial: 0 },
  { direction: "reverse", initial: 1 },
] as const)(
  "$direction binding progress uses its default until timing is available and when offscreen",
  async ({ direction, initial }) => {
    const { scrollport, root, dispose } = createScrollport();
    const values = vi.fn();
    try {
      flushSync(() => {
        root.render(
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Reveal",
                  timing: { fill: "both", direction },
                  keyframes: [],
                },
              ],
            }}
          >
            <section style={{ height: 3000 }}>
              <AnimationBindings groups={["group"]}>
                {([group]) => {
                  values(group?.Reveal);
                  return <div style={{ marginTop: 300, height: 20 }} />;
                }}
              </AnimationBindings>
            </section>
          </AnimateChildren>
        );
      });
      expect(values.mock.calls[0][0]?.progress).toBe(initial);
      scrollport.scrollTop = 200;
      await vi.waitFor(() => {
        const progress = values.mock.lastCall?.[0]?.progress;
        expect(typeof progress).toBe("number");
        expect(Math.abs(progress - initial)).toBeGreaterThan(0.001);
      });
      scrollport.scrollTop = 1400;
      await vi.waitFor(() => {
        expect(values.mock.lastCall?.[0]?.progress).toBe(initial);
        expect(values.mock.lastCall?.[0]?.currentIteration).toBeUndefined();
      });
    } finally {
      dispose();
    }
  }
);

test("uses default progress outside a no-fill range while the target remains visible", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const values = vi.fn();
  try {
    flushSync(() => {
      root.render(
        <AnimateChildren
          data-ws-id="group"
          action={{
            type: "scroll",
            source: "nearest",
            animations: [
              {
                name: "Reveal",
                timing: {
                  fill: "none",
                  rangeStart: ["start", { type: "unit", value: 20, unit: "%" }],
                  rangeEnd: ["start", { type: "unit", value: 80, unit: "%" }],
                },
                keyframes: [],
              },
            ],
          }}
        >
          <section style={{ height: 3000 }}>
            <AnimationBindings groups={["group"]}>
              {([group]) => {
                values(group?.Reveal);
                return (
                  <div style={{ position: "sticky", top: 0, height: 20 }} />
                );
              }}
            </AnimationBindings>
          </section>
        </AnimateChildren>
      );
    });
    const effect = () =>
      scrollport.querySelector("section")?.getAnimations()[0];
    await vi.waitFor(() => {
      expect(effect()).toBeDefined();
      expect(values.mock.lastCall?.[0]?.progress).toBe(0);
      expect(values.mock.lastCall?.[0]?.currentIteration).toBeUndefined();
      expect(values.mock.lastCall?.[0]?.playState).toBe(effect()?.playState);
    });
    const animation = effect();
    scrollport.scrollTop = 1400;
    await vi.waitFor(() => {
      expect(values.mock.lastCall?.[0]?.progress).toBeGreaterThan(0);
      expect(values.mock.lastCall?.[0]?.currentIteration).toBe(0);
    });
    scrollport.scrollTop = 2700;
    await vi.waitFor(() => {
      expect(values.mock.lastCall?.[0]?.progress).toBe(0);
      expect(values.mock.lastCall?.[0]?.currentIteration).toBeUndefined();
      expect(values.mock.lastCall?.[0]?.playState).toBe(animation?.playState);
    });
  } finally {
    dispose();
  }
});

test("updates defaults when a binding has no rendered target", () => {
  const { root, dispose } = createScrollport();
  const values = vi.fn();
  const render = (direction: "normal" | "reverse") =>
    flushSync(() =>
      root.render(
        <AnimateChildren
          data-ws-id="group"
          action={{
            type: "scroll",
            animations: [
              { name: "Reveal", timing: { direction }, keyframes: [] },
            ],
          }}
        >
          <AnimationBindings target groups={["group"]}>
            {([group]) => {
              values(group?.Reveal.progress);
              return null;
            }}
          </AnimationBindings>
        </AnimateChildren>
      )
    );
  try {
    render("normal");
    expect(values).toHaveBeenLastCalledWith(0);
    render("reverse");
    expect(values).toHaveBeenLastCalledWith(1);
  } finally {
    dispose();
  }
});

test("a playing video pauses offscreen and resumes when it returns", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => {});
  const { scrollport, root, dispose } = createScrollport();
  try {
    flushSync(() => {
      root.render(
        <AnimateChildren
          data-ws-id="group"
          action={{
            type: "scroll",
            source: "nearest",
            animations: [
              {
                name: "Reveal",
                timing: {
                  fill: "none",
                  rangeStart: ["start", { type: "unit", value: 5, unit: "%" }],
                },
                keyframes: [],
              },
            ],
          }}
        >
          <section style={{ height: 3000 }}>
            <AnimationBindings groups={["group"]}>
              {([group]) => (
                <Video
                  paused={group?.Reveal.currentIteration == null}
                  style={{ marginTop: 300 }}
                />
              )}
            </AnimationBindings>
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
    dispose();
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
    <AnimateChildren data-ws-id="group" action={action}>
      <section style={{ height: 3000 }}>
        {show && (
          <AnimationBindings groups={["group"]}>
            {([group]) => (
              <Video
                paused={group?.Reveal.currentIteration == null}
                style={{ marginTop: 2500 }}
              />
            )}
          </AnimationBindings>
        )}
      </section>
    </AnimateChildren>
  );
  try {
    flushSync(() => root.render(render(false)));
    scrollport.scrollTop = 1000;
    await new Promise((resolve) => setTimeout(resolve, 150));
    flushSync(() => root.render(render(true)));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(play).not.toHaveBeenCalled();
    play.mockClear();
    scrollport.scrollTop = 2200;
    await vi.waitFor(() => expect(play).toHaveBeenCalled());
  } finally {
    dispose();
    vi.restoreAllMocks();
  }
});

test("a fixed player follows its group while the animated container is offscreen", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(1);
  const { scrollport, root, dispose } = createScrollport();
  try {
    flushSync(() => {
      root.render(
        <>
          <div style={{ height: 2000 }} />
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <section style={{ height: 200 }}>
              <AnimationBindings groups={["group"]}>
                {([group]) => (
                  <Video
                    progress={group?.Reveal.progress}
                    style={{
                      position: "fixed",
                      top: 0,
                      left: 0,
                      width: 40,
                      height: 40,
                    }}
                  />
                )}
              </AnimationBindings>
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
    dispose();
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
    flushSync(() => {
      root.render(
        <>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Reveal", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <section style={{ height: 200 }}>
              <AnimationBindings groups={["group"]}>
                {([group]) => (
                  <Lottie
                    src={source}
                    progress={group?.Reveal.progress}
                    style={{ width: 32, height: 32 }}
                  />
                )}
              </AnimationBindings>
            </section>
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    await vi.waitFor(() => expect(pixel()).toEqual([255, 0, 0, 255]));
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
    dispose();
    URL.revokeObjectURL(source);
  }
});

test("named bindings read the browser effect on the containing target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  let sample: object | undefined;
  const read = () => scrollport.querySelector("section")?.getAnimations()[0];
  try {
    flushSync(() =>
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
    dispose();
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
    flushSync(() => root.render(<Page active />));
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      const values = Array.from(scrollport.querySelectorAll("output"), (node) =>
        Number(node.textContent)
      );
      expect(values[0]).toBeCloseTo(0.25);
      expect(values[1]).toBeCloseTo(0.75);
    });
    expect(pageRender).toHaveBeenCalledTimes(1);
    flushSync(() => root.render(<Page active={false} />));
    await new Promise((resolve) => setTimeout(resolve, 150));
    timing.mockClear();
    scrollport.scrollTop = 500;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(timing).not.toHaveBeenCalled();
  } finally {
    dispose();
    vi.restoreAllMocks();
  }
});

test("a stopped canvas uses the authored phase until browser timing is available", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const values = vi.fn();
  const render = (canvas: boolean) =>
    flushSync(() =>
      root.render(
        <ReactSdkContext.Provider
          value={
            canvas
              ? { ...defaultReactSdkContext, renderer: "canvas" }
              : defaultReactSdkContext
          }
        >
          <style data-webstudio="user-styles" />
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "Fade",
                  timing: {
                    fill: "both",
                    direction: "alternate",
                    iterationStart: 1.25,
                  },
                  keyframes: [],
                },
              ],
            }}
          >
            <AnimationBindings target groups={["group"]}>
              {([group]) => {
                values(group?.Fade);
                return <section style={{ height: 200 }} />;
              }}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </ReactSdkContext.Provider>
      )
    );
  try {
    render(true);
    expect(values.mock.calls[0][0]).toEqual({
      progress: 0.75,
      currentIteration: 1,
      playState: "idle",
      overallProgress: undefined,
    });
    render(false);
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      const effect = scrollport.querySelector("section")!.getAnimations()[0];
      expect(values.mock.lastCall?.[0].progress).toBeCloseTo(0.5);
      expect(values.mock.lastCall?.[0].playState).toBe(effect.playState);
    });
  } finally {
    dispose();
  }
});

test("nested Show keeps the same child until progress falls below the threshold", async () => {
  const { scrollport, root, dispose } = createScrollport();
  try {
    flushSync(() =>
      root.render(
        <>
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Fade", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <AnimationBindings target groups={[]}>
              {() => (
                <section style={{ height: 200 }}>
                  <AnimationBindings conditional groups={["group"]}>
                    {([group]) =>
                      (group?.Fade.progress ?? 0) > 0.5 ? (
                        <output>Shown</output>
                      ) : null
                    }
                  </AnimationBindings>
                </section>
              )}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      )
    );
    expect(scrollport.querySelector("output")).toBeNull();
    scrollport.scrollTop = 500;
    const child = await vi.waitFor(() => {
      const output = scrollport.querySelector("output");
      expect(output).not.toBeNull();
      return output;
    });
    for (let frame = 0; frame < 5; frame++) {
      await new Promise(requestAnimationFrame);
      expect(scrollport.querySelector("output")).toBe(child);
    }
    scrollport.scrollTop = 100;
    await vi.waitFor(() =>
      expect(scrollport.querySelector("output")).toBeNull()
    );
  } finally {
    dispose();
  }
});

test("a direct Show binding does not remount its own hidden target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const visibility: boolean[] = [];
  try {
    flushSync(() =>
      root.render(
        <>
          <AnimateChildren
            data-ws-id="group"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                { name: "Fade", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <AnimationBindings target conditional groups={["group"]}>
              {([group]) => {
                const visible = (group?.Fade.progress ?? 0) < 0.5;
                visibility.push(visible);
                return visible ? (
                  <section
                    style={{ position: "sticky", top: 0, height: 200 }}
                  />
                ) : null;
              }}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 2800 }} />
        </>
      )
    );
    await vi.waitFor(() =>
      expect(scrollport.querySelector("section")).not.toBeNull()
    );
    visibility.length = 0;
    scrollport.scrollTop = 1800;
    await vi.waitFor(() => expect(visibility).toContain(false));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const hiddenAt = visibility.indexOf(false);
    expect(visibility.slice(hiddenAt)).not.toContain(true);
    expect(scrollport.querySelector("section")).toBeNull();
  } finally {
    dispose();
  }
});

test("Show uses default progress when it hides the direct target", async () => {
  const { scrollport, root, dispose } = createScrollport();
  const values = vi.fn();
  const action = {
    type: "scroll",
    source: "nearest",
    animations: [{ name: "Fade", timing: { fill: "both" }, keyframes: [] }],
  } satisfies React.ComponentProps<typeof AnimateChildren>["action"];
  const render = (force: boolean) =>
    flushSync(() =>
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
    render(true);
    await vi.waitFor(() => expect(values).toHaveBeenLastCalledWith(0));
    render(false);
    await vi.waitFor(() => expect(values).toHaveBeenLastCalledWith(0));
    values.mockClear();
    scrollport.scrollTop = 500;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(scrollport.querySelector("section")).toBeNull();
    expect(values.mock.calls.every(([progress]) => progress === 0)).toBe(true);
  } finally {
    dispose();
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
    flushSync(() =>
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
    dispose();
  }
});
