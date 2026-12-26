import type { ViewAnimation } from "@webstudio-is/sdk";
import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import {
  Slot,
  Fragment,
  Video,
} from "@webstudio-is/sdk-components-react/components";
import { VideoAnimation } from "./video-animation";
import { StaggerAnimation } from "./stagger-animation";
import { AnimateChildren } from "./animate-children";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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
    await act(async () => {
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
                  <Video
                    height={20}
                    width={30}
                    group="outer"
                    animation="two"
                    timeline
                  />
                  <Video
                    height={20}
                    width={30}
                    group="nearest"
                    animation="from-another-group"
                    timeline
                  />
                  <Video
                    height={20}
                    width={30}
                    group="nearest"
                    animation="two"
                    timeline
                  />
                  <Video height={20} width={30} />
                  <Video height={20} width={30} group="missing" timeline />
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
    await act(async () => root.unmount());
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
      await act(async () =>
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
      await act(async () => root.unmount());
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
    await act(async () =>
      root.render(
        <>
          <AnimateChildren
            action={{
              type: "scroll",
              source: "nearest",
              animations: [
                {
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
            <Video group="nearest" timeline height={80} />
          </AnimateChildren>
          <div style={{ height: 1000 }} />
        </>
      )
    );
    const video = scrollport.querySelector("video")!;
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
    await act(async () => root.unmount());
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
    return act(async () =>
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
            <Video
              group="explicit"
              autoPlay
              animation={chosen.name}
              timeline
              height={80}
            />
          </AnimateChildren>
          <div style={{ height: 720 }} />
        </ReactSdkContext.Provider>
      )
    );
  };
  try {
    await render(false, true);
    scrollport.scrollTop = 200;
    const seek = (value: number) =>
      vi.waitFor(() =>
        expect(scrollport.querySelector("video")!.currentTime).toBeCloseTo(
          value,
          1
        )
      );
    await seek(0.25);
    await render(true, true);
    await seek(0.25);
    await render(false, false);
    await seek(0);
    await render(false, true);
    await seek(0.25);
    await render(false, true, 1);
    await seek(0.75);
    await render(false, true, 0);
    expect(scrollport.querySelector("video")!.autoplay).toBe(true);
    await render(false, true, 1);
    expect(scrollport.querySelector("video")!.autoplay).toBe(false);
    await seek(0.75);
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      matchMedia(
        query === "(prefers-reduced-motion: no-preference)" ? "not all" : query
      )
    );
    await render(true, true);
    await seek(0);
  } finally {
    await act(async () => root.unmount());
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
      <Video group="nearest" timeline autoPlay height={20} />
      <Video group="outer" timeline autoPlay height={20} />
      <AnimateChildren
        data-ws-id="inner"
        action={{
          type: "scroll",
          source: "nearest",
          animations: [{ name: "Fade", timing, keyframes: [] }],
        }}
      >
        <div>
          <Video group="nearest" animation="Fade" timeline height={20} />
          <Video group="inner" animation="Fade" timeline height={20} />
        </div>
      </AnimateChildren>
    </Fragment>
  );
  try {
    await act(async () =>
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
        const [nearest, specific, local, explicit] =
          section.querySelectorAll("video");
        expect(nearest.autoplay).toBe(true);
        expect(specific.autoplay).toBe(true);
        expect(nearest.currentTime).toBe(0);
        expect(specific.currentTime).toBe(0);
        expect(local.currentTime).toBeCloseTo(0.25, 1);
        expect(explicit.currentTime).toBeCloseTo(0.25, 1);
      }
    });
  } finally {
    await act(async () => root.unmount());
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
    await act(async () =>
      root.render(
        <>
          <AnimateChildren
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
                <Video height={20} group="nearest" timeline animation="Intro" />
              </div>
              <div style={{ height: 100 }}>
                <Video height={20} group="nearest" timeline animation="Outro" />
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
    await act(async () => root.unmount());
    scrollport.remove();
    vi.restoreAllMocks();
  }
});
