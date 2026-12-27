import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import rive from "@rive-app/canvas";
import { atom } from "nanostores";
import { expect, test } from "vitest";
import { connectRivePlayback, subscribeRiveTimeline } from "./rive-progress";

test("maps late and backward progress to a real Rive shape and releases its subscription", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("./fixtures/rive/data_binding_test_2.riv", import.meta.url)
  );
  const file = new rive.RiveFile({
    buffer: Uint8Array.from(bytes).buffer,
    enableRiveAssetCDN: false,
  });
  await file.init();
  const native = file.getInstance();
  const artboard = native.artboardByName("artboard-1");
  const model = native.defaultArtboardViewModel(artboard).defaultInstance();
  const runtime = await rive.RuntimeLoader.awaitInstance();
  const machine = new runtime.StateMachineInstance(
    artboard.stateMachineByIndex(0),
    artboard
  );
  machine.bindViewModelInstance(model);
  const progress = atom<number | undefined>(0.5);
  const disconnect = subscribeRiveTimeline({
    progress,
    number: model.number("num"),
    playback: () => {},
    start: 20,
    end: 80,
  });
  const position = () => {
    // Let this fixture's authored interpolation settle after a number change.
    for (let frame = 0; frame < 180; frame++) {
      machine.advanceAndApply(1 / 60);
    }
    return artboard.node("rect").x;
  };
  try {
    expect(position()).toBe(50);
    progress.set(1.2);
    expect(position()).toBe(80);
    progress.set(0.25);
    expect(position()).toBe(35);
    disconnect();
    progress.set(0);
    expect(position()).toBe(35);
  } finally {
    disconnect();
    machine.delete();
    model.unref();
    artboard.delete();
    file.cleanup();
  }
});

test("supports descending ranges and leaves an inactive timeline at the authored value", () => {
  const progress = atom<number | undefined>(undefined);
  const number = { value: 17 };
  let playing = true;
  const disconnect = subscribeRiveTimeline({
    progress,
    number,
    playback: (active) => {
      playing = active;
    },
    start: 6,
    end: -2,
  });
  expect(number.value).toBe(17);
  expect(playing).toBe(false);
  progress.set(0.75);
  expect(number.value).toBe(0);
  expect(playing).toBe(true);
  progress.set(undefined);
  expect(playing).toBe(false);
  disconnect();
});

test("pauses standalone autoplay and resumes a connected player at current progress", () => {
  const player = {
    isPlaying: true,
    play() {
      this.isPlaying = true;
    },
    pause() {
      this.isPlaying = false;
    },
  };
  connectRivePlayback({ player, autoplay: true, manualPlay: false });
  expect(player.isPlaying).toBe(false);
  connectRivePlayback({ player, autoplay: false, manualPlay: true });
  expect(player.isPlaying).toBe(true);
  const progress = atom<number | undefined>(0.5);
  const source = { $progress: progress, $visible: atom(true) };
  const number = { value: 17 };
  const input = {
    player,
    source,
    timeline: true,
    autoplay: true,
    number,
    start: 20,
    end: 80,
  };
  connectRivePlayback({ ...input, manualPlay: false });
  progress.set(0.75);
  expect([player.isPlaying, number.value]).toEqual([false, 17]);
  const unsubscribe = connectRivePlayback({ ...input, manualPlay: true });
  expect([player.isPlaying, number.value]).toEqual([true, 65]);
  progress.set(undefined);
  expect(player.isPlaying).toBe(false);
  unsubscribe?.();
});
