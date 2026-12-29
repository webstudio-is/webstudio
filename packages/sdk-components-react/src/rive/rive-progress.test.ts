import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import rive from "@rive-app/canvas";
import { atom } from "nanostores";
import { expect, test } from "vitest";
import {
  type PropertyState,
  applyRiveProperty,
  connectRivePlayback,
  subscribeRiveTimeline,
} from "./rive-progress";

test("maps late and backward progress to a real Rive shape and releases its subscription", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("../fixtures/rive/data_binding_test_2.riv", import.meta.url)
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

test("fires only on forward crossings and switches discrete properties at the selected point", () => {
  let fired = 0;
  let allocated = 0;
  const boolean = { value: false };
  const text = { value: "before" };
  const choice = { value: "uk", values: ["uk", "usa"] };
  const artboard = { value: undefined as unknown };
  const original = { name: "initial" };
  const replacement = { name: "other" };
  const player = {
    viewModelInstance: {
      trigger: () => ({
        trigger: () => {
          fired++;
        },
      }),
      boolean: () => boolean,
      string: () => text,
      enum: () => choice,
      artboard: () => artboard,
    },
    getBindableArtboard: (name: string) => {
      allocated++;
      return name === "other" ? replacement : original;
    },
  } as unknown as rive.Rive;
  const entries = [
    { type: "boolean", value: true },
    { type: "trigger", value: undefined },
    { type: "string", value: "after" },
    { type: "enumType", value: "usa" },
    { type: "artboard", value: "initial" },
  ].map(({ type, value }) => ({
    player,
    name: type,
    type,
    property: { value, start: 0.5, end: "other" },
    state: {} as PropertyState,
    animated: true,
  }));
  const updates = () => entries.map((entry) => applyRiveProperty(entry));
  let subscriptions = updates();
  expect(artboard.value).toBe(original);
  const advance = (progress: number) =>
    subscriptions.forEach((update) => update?.(progress));
  advance(0.25);
  expect([
    boolean.value,
    text.value,
    choice.value,
    artboard.value,
    fired,
  ]).toEqual([false, "before", "uk", original, 0]);
  advance(0.5);
  advance(0.75);
  subscriptions = updates();
  advance(1);
  expect([
    boolean.value,
    text.value,
    choice.value,
    artboard.value,
    fired,
  ]).toEqual([true, "after", "usa", replacement, 1]);
  advance(0);
  expect(artboard.value).toBe(original);
  expect([boolean.value, text.value, choice.value]).toEqual([
    false,
    "before",
    "uk",
  ]);
  advance(1);
  expect(fired).toBe(2);
  expect(allocated).toBe(2);
  entries.at(-1)?.state.reset?.();
  expect(artboard.value).toBe(original);
  expect(boolean.value).toBe(true);
});

test("returning to view above the trigger point does not count as another crossing", () => {
  let fired = 0;
  const player = {
    viewModelInstance: {
      trigger: () => ({
        trigger: () => {
          fired++;
        },
      }),
    },
  } as unknown as rive.Rive;
  const progress = atom<number | undefined>(0.6);
  const disconnect = subscribeRiveTimeline({
    progress,
    playback: () => {},
    update: applyRiveProperty({
      player,
      name: "open",
      type: "trigger",
      property: { start: 0.5 },
      state: {},
      animated: true,
    }),
  });
  expect(fired).toBe(1);
  // Animation Group suspends sampling outside viewport proximity.
  progress.set(undefined);
  progress.set(0.75);
  expect(fired).toBe(1);
  progress.set(undefined);
  progress.set(0.25);
  progress.set(0.5);
  expect(fired).toBe(2);
  disconnect();
});

test("clearing a number range restores the file value", () => {
  const number = { value: 17 };
  const entry = {
    player: {
      viewModelInstance: { number: () => number },
    } as unknown as rive.Rive,
    type: "number",
    name: "amount",
    animated: true,
    state: {},
  };
  applyRiveProperty({ ...entry, property: { start: 20, end: 80 } })?.(0.5);
  expect(number.value).toBe(50);
  applyRiveProperty({ ...entry, property: { start: 20 } });
  expect(number.value).toBe(17);
});

test("reconnecting an inactive entry before an active one keeps the player running", () => {
  let pauses = 0;
  const player = {
    isPlaying: true,
    play() {
      this.isPlaying = true;
    },
    pause() {
      pauses++;
      this.isPlaying = false;
    },
  };
  const active = atom<number | undefined>(0.5);
  const disconnect = connectRivePlayback({
    player,
    autoplay: false,
    timelines: [
      { progress: atom<number | undefined>(undefined) },
      { progress: active },
    ],
  });
  expect(pauses).toBe(0);
  active.set(undefined);
  expect(pauses).toBe(1);
  disconnect?.();
});

test("updates legacy inputs independently from identically named model properties and resets them", () => {
  const modelNumber = { value: 7 };
  const modelBoolean = { value: false };
  let modelFired = 0;
  let inputFired = 0;
  const player = {
    viewModelInstance: {
      number: () => modelNumber,
      boolean: () => modelBoolean,
      trigger: () => ({ trigger: () => modelFired++ }),
    },
  } as unknown as rive.Rive;
  const number = { value: 12 } as rive.StateMachineInput;
  const boolean = { value: false } as rive.StateMachineInput;
  const trigger = {
    fire: () => inputFired++,
  } as unknown as rive.StateMachineInput;
  const numberState: PropertyState = {};
  const booleanState: PropertyState = {};
  applyRiveProperty({
    player,
    name: "same",
    type: "number",
    input: number,
    property: { value: 40 },
    state: numberState,
    animated: false,
  });
  applyRiveProperty({
    player,
    name: "same",
    type: "boolean",
    input: boolean,
    property: { value: true },
    state: booleanState,
    animated: false,
  });
  const triggerState: PropertyState = {};
  const update = () =>
    applyRiveProperty({
      player,
      name: "same",
      type: "trigger",
      input: trigger,
      property: { start: 0.5 },
      state: triggerState,
      animated: true,
    });
  let advance = update();
  advance?.(0.5);
  advance = update();
  advance?.(1);
  expect([modelNumber.value, modelBoolean.value, modelFired]).toEqual([
    7,
    false,
    0,
  ]);
  expect([number.value, boolean.value, inputFired]).toEqual([40, true, 1]);
  advance?.(0);
  advance?.(1);
  expect(inputFired).toBe(2);
  numberState.reset?.();
  booleanState.reset?.();
  expect([number.value, boolean.value]).toEqual([12, false]);
  const withoutModel = {} as rive.Rive;
  applyRiveProperty({
    player: withoutModel,
    name: "same",
    type: "number",
    input: number,
    property: { start: 10, end: 30 },
    state: {},
    animated: true,
  })?.(0.25);
  expect(number.value).toBe(15);
});

test("restores a boolean input when its binding becomes empty", () => {
  const input = { value: false } as rive.StateMachineInput;
  const entry = {
    player: {} as rive.Rive,
    name: "enabled",
    type: "boolean",
    input,
    state: {} as PropertyState,
    animated: false,
  };
  applyRiveProperty({ ...entry, property: { value: true } });
  expect(input.value).toBe(true);
  applyRiveProperty({ ...entry, property: { value: null } });
  expect(input.value).toBe(false);
});
