import { AnimationGroupContext } from "./player-progress";
import { wsVideoLoader } from "@webstudio-is/image";
import {
  defaultReactSdkContext,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { cleanup, render } from "@testing-library/react";
import { atom } from "nanostores";
import { createRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Video } from "./video";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("connects playback and forwards the Video ref inside a shadow root", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const host = document.createElement("div");
  document.body.append(host);
  const mount = document.createElement("div");
  host.attachShadow({ mode: "open" }).append(mount);
  const ref = createRef<HTMLVideoElement>();
  const { unmount } = render(
    <Video ref={ref} $progress={atom(0.5)} $visible={atom(true)} />,
    { container: mount }
  );
  expect(ref.current).toBe(mount.querySelector("video"));
  expect(play).toHaveBeenCalled();
  unmount();
  host.remove();
});

test.each(["preview", undefined] as const)(
  "plays a standalone video from its direct URL (renderer %s)",
  async (renderer) => {
    const url = new URL(
      "../../../fixtures/webstudio-features/public/assets/webm-example_2r_6VmRBjhAy3ldaqz0gk.webm",
      import.meta.url
    );
    url.searchParams.set("quality", "hd");
    const context = renderer
      ? { ...defaultReactSdkContext, renderer, videoLoader: wsVideoLoader }
      : defaultReactSdkContext;
    const { container } = render(
      <ReactSdkContext.Provider value={context}>
        <Video src={url.href} controls playsInline muted preload="metadata" />
      </ReactSdkContext.Provider>
    );
    const video = container.querySelector("video")!;
    expect(video.src).toBe(url.href);
    expect(video.controls).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.paused).toBe(true);
    await video.play();
    await vi.waitFor(() => expect(video.currentTime).toBeGreaterThan(0));
    video.pause();
  }
);

test.each([undefined, 0, 1])(
  "preserves Video Animation startup at %s and resets only when hidden",
  (initial) => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});
    const $progress = atom<number | undefined>(initial);
    const $visible = atom(true);
    const { container, unmount } = render(
      <Video $progress={$progress} $visible={$visible} />
    );
    const video = container.querySelector("video")!;
    // iOS playback priming precedes the legacy wrapper's first play.
    expect(play).toHaveBeenCalledTimes(2);
    expect(pause).toHaveBeenCalledTimes(1);
    video.currentTime = 3;
    $progress.set(0.5);
    $progress.set(1);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(video.currentTime).toBe(3);
    $visible.set(false);
    expect(video.currentTime).toBe(0);
    unmount();
    expect($progress.lc).toBe(0);
    expect($visible.lc).toBe(0);
  }
);

test("Video Animation passes easing overshoot to native seeking", () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const $progress = atom<number | undefined>(0);
  const { container } = render(
    <Video $progress={$progress} $visible={atom(true)} $timeline />
  );
  const video = container.querySelector("video")!;
  Object.defineProperties(video, {
    readyState: { value: 1 },
    duration: { value: 10 },
  });
  $progress.set(1.2);
  expect(video.currentTime).toBe(12);
});

test("direct Timeline catches up after metadata loads and after a slow seek", () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const $progress = atom<number | undefined>(0.6);
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const { container, unmount } = render(
    <AnimationGroupContext.Provider value={group}>
      <Video group="nearest" timeline autoPlay />
    </AnimationGroupContext.Provider>
  );
  const video = container.querySelector("video")!;
  expect(video.autoplay).toBe(false);
  let seeking = false;
  Object.defineProperties(video, {
    readyState: { value: 1 },
    duration: { value: 10 },
    seeking: { get: () => seeking },
  });
  video.dispatchEvent(new Event("loadedmetadata"));
  expect(video.currentTime).toBe(6);
  seeking = true;
  $progress.set(0.75);
  $progress.set(0.9);
  seeking = false;
  video.dispatchEvent(new Event("seeked"));
  expect(video.currentTime).toBe(9);
  unmount();
  expect($progress.lc).toBe(0);
});

test("seeks a bound progress value after metadata loads and on later updates", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const { container, rerender } = render(<Video progress={0.25} autoPlay />);
  const video = container.querySelector("video")!;
  expect(video.autoplay).toBe(false);
  expect(video.hasAttribute("progress")).toBe(false);
  expect(play).toHaveBeenCalledTimes(1);
  let seeking = false;
  Object.defineProperties(video, {
    readyState: { value: 1 },
    duration: { value: 10 },
    seeking: { get: () => seeking },
  });
  video.dispatchEvent(new Event("loadedmetadata"));
  expect(video.currentTime).toBe(2.5);
  rerender(<Video progress={0.75} autoPlay />);
  expect(video.currentTime).toBe(7.5);
  expect(play).toHaveBeenCalledTimes(1);
  seeking = true;
  rerender(<Video progress={0.8} autoPlay />);
  rerender(<Video progress={0.9} autoPlay />);
  seeking = false;
  video.dispatchEvent(new Event("seeked"));
  expect(video.currentTime).toBe(9);
  seeking = true;
  rerender(<Video progress={0.4} autoPlay />);
  rerender(<Video progress={undefined} autoPlay />);
  seeking = false;
  video.dispatchEvent(new Event("seeked"));
  expect(video.autoplay).toBe(false);
  expect(video.currentTime).toBe(9);
});

test("plays and pauses at normal speed when play state changes", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => {});
  const { rerender } = render(<Video playState="paused" />);
  expect(pause).toHaveBeenCalled();
  expect(document.querySelector("video")?.hasAttribute("playstate")).toBe(
    false
  );
  rerender(<Video playState="running" />);
  expect(play).toHaveBeenCalled();
  rerender(<Video playState="paused" />);
  expect(pause).toHaveBeenCalledTimes(2);
  rerender(<Video playState={undefined} autoPlay />);
  expect(pause).toHaveBeenCalledTimes(3);
  expect(document.querySelector("video")?.autoplay).toBe(false);
  play.mockClear();
  rerender(<Video playState="running" progress={0.5} />);
  expect(play).toHaveBeenCalledTimes(1);
});

test("restarts active Group playback after replacing the source", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const $progress = atom<number | undefined>(0.5);
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const video = (src: string) => (
    <AnimationGroupContext.Provider value={group}>
      <Video group="nearest" src={src} />
    </AnimationGroupContext.Provider>
  );
  const { rerender, unmount } = render(video("data:video/mp4,one"));
  play.mockClear();
  rerender(video("data:video/mp4,two"));
  expect(play).toHaveBeenCalledTimes(2);
  expect($progress.lc).toBe(1);
  unmount();
  expect($progress.lc).toBe(0);
});
