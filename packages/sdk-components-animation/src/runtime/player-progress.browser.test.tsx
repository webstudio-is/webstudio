import { AnimationBindings } from "@webstudio-is/sdk-components-react/player-progress";
import type { ViewAnimation } from "@webstudio-is/sdk";
import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, test, vi } from "vitest";
import {
  Slot,
  Fragment,
  Video,
} from "@webstudio-is/sdk-components-react/components";
import { VideoAnimation } from "./video-animation";
import { StaggerAnimation } from "./stagger-animation";
import { AnimateChildren } from "./animate-children";

const mockVideo = () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(1);
};

test("a player inside a Section follows the selected Group's timing without CSS styles", async () => {
  mockVideo();
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative; height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
  try {
    flushSync(() => {
      root.render(
        <>
          <div style={{ height: 400 }} />
          <AnimateChildren
            data-ws-id="outer"
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
                  name: "one",
                  timing: { fill: "both", direction: "reverse" },
                  keyframes: [],
                },
                {
                  name: "two",
                  timing: { fill: "both" },
                  keyframes: [],
                },
              ],
            }}
          >
            <section style={{ height: 200 }}>
              <AnimateChildren
                data-ws-id="inner"
                action={{
                  type: "view",
                  animations: [
                    {
                      name: "one",
                      timing: { fill: "both", direction: "reverse" },
                      keyframes: [],
                    },
                    { name: "two", timing: { fill: "both" }, keyframes: [] },
                  ],
                }}
              >
                <div style={{ height: 200 }}>
                  <AnimationBindings groups={["outer"]}>
                    {([outer]) => (
                      <Video
                        height={20}
                        width={30}
                        progress={outer?.two.progress}
                      />
                    )}
                  </AnimationBindings>
                  <AnimationBindings groups={["inner"]}>
                    {([inner]) => (
                      <Video
                        height={20}
                        width={30}
                        progress={inner?.one.progress}
                      />
                    )}
                  </AnimationBindings>
                  <AnimationBindings groups={["inner"]}>
                    {([inner]) => (
                      <Video
                        height={20}
                        width={30}
                        progress={inner?.two.progress}
                      />
                    )}
                  </AnimationBindings>
                  <Video height={20} width={30} />
                  <AnimationBindings groups={["missing"]}>
                    {([missing]) => (
                      <Video
                        height={20}
                        width={30}
                        progress={missing?.two.progress}
                      />
                    )}
                  </AnimationBindings>
                </div>
              </AnimateChildren>
            </section>
          </AnimateChildren>
          <div style={{ height: 400 }} />
        </>
      );
    });
    const [outer, inner, matched, standalone, missing] =
      scrollport.querySelectorAll("video");
    scrollport.scrollTop = 300;
    await vi.waitFor(() => {
      expect(outer.currentTime).toBeCloseTo(0.375, 2);
      expect(inner.currentTime).toBeCloseTo(0.75, 2);
      expect(matched.currentTime).toBeCloseTo(0.25, 2);
    });
    scrollport.scrollTop = 450;
    await vi.waitFor(() => {
      expect(outer.currentTime).toBeCloseTo(0.5625, 2);
      expect(inner.currentTime).toBeCloseTo(0.375, 2);
      expect(matched.currentTime).toBeCloseTo(0.625, 2);
    });
    expect(standalone.currentTime).toBe(0);
    expect(missing.currentTime).toBe(0);
  } finally {
    vi.restoreAllMocks();
    root.unmount();
    scrollport.remove();
  }
});

const timingOnly: ViewAnimation = { name: "Video", timing: {}, keyframes: [] };
const reversed: ViewAnimation = {
  name: "Reverse",
  timing: { direction: "reverse", fill: "both" },
  keyframes: [],
};

test.each([
  {
    mode: "without style keyframes",
    animations: [timingOnly],
    first: 0.25,
    next: 0.75,
  },
  {
    mode: "with mixed entries",
    animations: [
      timingOnly,
      {
        ...reversed,
        keyframes: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
        ],
      },
    ],
    first: 0.75,
    next: 0.25,
  },
  {
    mode: "with two timing-only entries",
    animations: [
      {
        ...timingOnly,
        timing: { rangeEnd: ["cover", { type: "unit", value: 50, unit: "%" }] },
      },
      reversed,
    ],
    first: 0.5,
    // Once the first entry leaves its range it must not switch to the next one.
    next: 0,
  },
] satisfies {
  mode: string;
  animations: ViewAnimation[];
  first: number;
  next: number;
}[])(
  "legacy Video Animation follows a view timeline $mode",
  async ({ animations, first, next }) => {
    mockVideo();
    const scrollport = document.createElement("div");
    scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
    document.body.append(scrollport);
    const root = createRoot(scrollport);
    try {
      flushSync(() =>
        root.render(
          <>
            <div style={{ height: 400 }} />
            <AnimateChildren
              action={{
                type: "view",
                animations,
              }}
            >
              <VideoAnimation timeline>
                <Video height={200} style={{ display: "block" }} />
              </VideoAnimation>
            </AnimateChildren>
            <div style={{ height: 400 }} />
          </>
        )
      );
      const video = scrollport.querySelector("video")!;
      scrollport.scrollTop = 300;
      await vi.waitFor(() => expect(video.currentTime).toBeCloseTo(first, 2));
      scrollport.scrollTop = 500;
      await vi.waitFor(() => expect(video.currentTime).toBeCloseTo(next, 2));
    } finally {
      root.unmount();
      scrollport.remove();
      vi.restoreAllMocks();
    }
  }
);

test("duration playback follows the running effect after the scroll trigger", async () => {
  mockVideo();
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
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
                {
                  name: "Run",
                  timing: {
                    fill: "both",
                    duration: { type: "unit", value: 400, unit: "ms" },
                    rangeStart: [
                      "start",
                      { type: "unit", value: 2, unit: "%" },
                    ],
                  },
                  keyframes: [],
                },
              ],
            }}
          >
            <AnimationBindings target groups={["group"]}>
              {([group]) => (
                <Video
                  progress={group?.Run.progress}
                  data-phase={group?.Run.playState}
                  height={80}
                />
              )}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 1000 }} />
        </>
      )
    );
    const video = scrollport.querySelector("video")!;
    await vi.waitFor(() =>
      expect(video.getAnimations().some(({ id }) => id.startsWith("Run"))).toBe(
        true
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(video.dataset.phase).toBe("idle");
    scrollport.scrollTop = 80;
    await vi.waitFor(
      () => {
        expect(video.currentTime).toBeGreaterThan(0.15);
        expect(video.currentTime).toBeLessThan(0.95);
      },
      { timeout: 2500 }
    );
    await vi.waitFor(() => expect(video.currentTime).toBeCloseTo(1));
  } finally {
    root.unmount();
    scrollport.remove();
    vi.restoreAllMocks();
  }
});

test("keeps a selected entry through renaming, sorting and breakpoint disabling", async () => {
  mockVideo();
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
  const matchMedia = window.matchMedia.bind(window);
  const render = (reordered: boolean, enabled: boolean, count = 2) => {
    const chosen = {
      name: reordered ? "Renamed" : "Selected",
      enabled: [["base", enabled] as [string, boolean]],
      timing: { fill: "both" as const },
      keyframes: [],
    };
    const other = {
      name: "Other",
      timing: { fill: "both" as const, direction: "reverse" as const },
      keyframes: [],
    };
    return flushSync(() =>
      root.render(
        <ReactSdkContext.Provider
          value={{ ...defaultReactSdkContext, breakpoints: [{ id: "base" }] }}
        >
          <div style={{ height: 200 }} />
          <AnimateChildren
            data-ws-id="explicit"
            key={String(
              !!window.matchMedia("(prefers-reduced-motion: no-preference)")
                .matches
            )}
            action={{
              type: "scroll",
              source: "nearest",
              animations: (reordered ? [chosen, other] : [other, chosen]).slice(
                0,
                count
              ),
            }}
          >
            <AnimationBindings target groups={["explicit"]}>
              {([group]) => (
                <Video
                  autoPlay
                  progress={group?.[chosen.name]?.progress ?? 0}
                  height={80}
                />
              )}
            </AnimationBindings>
          </AnimateChildren>
          <div style={{ height: 720 }} />
        </ReactSdkContext.Provider>
      )
    );
  };
  try {
    render(false, true);
    scrollport.scrollTop = 200;
    const seek = (value: number) =>
      vi.waitFor(() =>
        expect(scrollport.querySelector("video")!.currentTime).toBeCloseTo(
          value,
          1
        )
      );
    await seek(0.25);
    render(true, true);
    await seek(0.25);
    render(false, false);
    await seek(0);
    render(false, true);
    await seek(0.25);
    render(false, true, 1);
    await seek(0);
    render(false, true, 0);
    await seek(0);
    render(false, true);
    await seek(0.25);
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      matchMedia(
        query === "(prefers-reduced-motion: no-preference)" ? "not all" : query
      )
    );
    render(true, true);
    await seek(0);
  } finally {
    root.unmount();
    scrollport.remove();
    vi.restoreAllMocks();
  }
});

test("a shared Slot isolates both players from outer timing and preserves local groups", async () => {
  mockVideo();
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
  const timing = { fill: "both" as const };
  const shared = (
    <Fragment>
      <AnimationBindings groups={["outer"]}>
        {([outer]) => <Video progress={outer?.Fade.progress} height={20} />}
      </AnimationBindings>
      <AnimateChildren
        data-ws-id="inner"
        action={{
          type: "scroll",
          source: "nearest",
          animations: [{ name: "Fade", timing, keyframes: [] }],
        }}
      >
        <div>
          <AnimationBindings groups={["inner"]}>
            {([inner]) => <Video progress={inner?.Fade.progress} height={20} />}
          </AnimationBindings>
        </div>
      </AnimateChildren>
    </Fragment>
  );
  try {
    flushSync(() =>
      root.render(
        <>
          {["outer", "other"].map((id) => (
            <AnimateChildren
              key={id}
              data-ws-id={id}
              action={{
                type: "scroll",
                source: "nearest",
                animations: [
                  {
                    name: "Fade",
                    timing,
                    keyframes: [
                      {
                        offset: 0,
                        styles: {
                          opacity: { type: "unit", value: 0, unit: "number" },
                        },
                      },
                      {
                        offset: 1,
                        styles: {
                          opacity: { type: "unit", value: 1, unit: "number" },
                        },
                      },
                    ],
                  },
                ],
              }}
            >
              <section style={{ height: 200 }}>
                <Slot>{shared}</Slot>
              </section>
            </AnimateChildren>
          ))}
          <div style={{ height: 600 }} />
        </>
      )
    );
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      const sections = scrollport.querySelectorAll("section");
      expect(sections).toHaveLength(2);
      for (const section of sections) {
        expect(Number(getComputedStyle(section).opacity)).toBeCloseTo(0.25, 1);
        const [outside, local] = section.querySelectorAll("video");
        expect(outside.currentTime).toBe(0);
        expect(local.currentTime).toBeCloseTo(0.25, 1);
      }
    });
  } finally {
    root.unmount();
    scrollport.remove();
    vi.restoreAllMocks();
  }
});

test("a player under Stagger follows its named Group entry even without style keyframes", async () => {
  mockVideo();
  const scrollport = document.createElement("div");
  scrollport.style.cssText = "position:relative;height:200px;overflow:auto";
  document.body.append(scrollport);
  const root = createRoot(scrollport);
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
                {
                  name: "Intro",
                  timing: { fill: "both", direction: "reverse" },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        opacity: { unit: "number", type: "unit", value: 0 },
                      },
                    },
                    {
                      offset: 1,
                      styles: {
                        opacity: { unit: "number", type: "unit", value: 1 },
                      },
                    },
                  ],
                },
                { name: "Outro", timing: { fill: "both" }, keyframes: [] },
              ],
            }}
          >
            <StaggerAnimation>
              <div style={{ height: 100 }}>
                <AnimationBindings groups={["group"]}>
                  {([group]) => (
                    <Video height={20} progress={group?.Intro.progress} />
                  )}
                </AnimationBindings>
              </div>
              <div style={{ height: 100 }}>
                <AnimationBindings groups={["group"]}>
                  {([group]) => (
                    <Video height={20} progress={group?.Outro.progress} />
                  )}
                </AnimationBindings>
              </div>
            </StaggerAnimation>
          </AnimateChildren>
          <div style={{ height: 800 }} />
        </>
      )
    );
    scrollport.scrollTop = 200;
    await vi.waitFor(() => {
      const [first, second] = scrollport.querySelectorAll("video");
      expect(first.currentTime).toBeCloseTo(0.75, 1);
      expect(second.currentTime).toBeCloseTo(0.25, 1);
    });
  } finally {
    root.unmount();
    scrollport.remove();
    vi.restoreAllMocks();
  }
});
