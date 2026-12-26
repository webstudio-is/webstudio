import { AnimationGroupContext } from "./player-progress";
import { cleanup, render } from "@testing-library/react";
import { atom } from "nanostores";
import { afterEach, expect, test, vi } from "vitest";
import { Video } from "./video";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
