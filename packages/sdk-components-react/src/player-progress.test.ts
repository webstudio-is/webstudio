import { atom } from "nanostores";
import { expect, test } from "vitest";
import {
  subscribeToPlayback,
  subscribeToTimeline,
  takePlayerProperties,
} from "./player-progress";

test("samples late progress, reverses and cleans up the timeline", () => {
  const $progress = atom<number | undefined>(0.5);
  const values: number[] = [];
  const stop = subscribeToTimeline({
    $progress,
    update: (value) => values.push(value),
    start: 20,
    end: 80,
  });
  $progress.set(2);
  $progress.set(0.25);
  $progress.set(undefined);
  stop?.();
  $progress.set(1);
  expect(values).toEqual([50, 80, 35, 20]);
});

test("playback without a reset callback leaves visibility unobserved", () => {
  const $progress = atom<number | undefined>();
  const $visible = atom(true);
  const events: string[] = [];
  const stop = subscribeToPlayback({
    $progress,
    $visible,
    play: () => events.push("play"),
    pause: () => events.push("pause"),
  });
  expect($visible.lc).toBe(0);
  $progress.set(0.3);
  $progress.set(1);
  stop();
  expect(events).toEqual(["play", "pause"]);
  expect($progress.lc).toBe(0);
});

test("flat property rows accept one key and preserve undeclared fields", () => {
  const props = {
    "slots-a-path": ["a/b"],
    "slots-a-start": 0,
    "slots-a-value": 3,
    "slots-b-path": ["a", "b"],
    "slots-b-group": "nearest",
    "data-x-group": "unrelated",
  };
  expect(takePlayerProperties(props, "slots")).toEqual([
    { name: "a/b", start: 0 },
    { name: undefined, group: "nearest" },
  ]);
  expect(props).toEqual({ "slots-a-value": 3, "data-x-group": "unrelated" });
});
