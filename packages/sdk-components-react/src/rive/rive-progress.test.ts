import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import rive from "@rive-app/canvas";
import { expect, test } from "vitest";
import { applyRiveProperty, type PropertyState } from "./rive-progress";

test("applies and resets bound values on a real Rive shape", async () => {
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
  const state: PropertyState = {};
  const player = { viewModelInstance: model } as unknown as rive.Rive;
  const position = () => {
    for (let frame = 0; frame < 180; frame++) {
      machine.advanceAndApply(1 / 60);
    }
    return artboard.node("rect").x;
  };
  try {
    const original = position();
    for (const value of [50, 80, 35]) {
      applyRiveProperty({ player, name: "num", type: "number", value, state });
      expect(position()).toBe(value);
    }
    state.reset?.();
    expect(position()).toBe(original);
  } finally {
    machine.delete();
    model.unref();
    artboard.delete();
    file.cleanup();
  }
});

test("updates inputs independently of identically named model properties", () => {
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
  const triggerState: PropertyState = {};
  applyRiveProperty({
    player,
    name: "same",
    type: "number",
    input: number,
    value: 40,
    state: numberState,
  });
  applyRiveProperty({
    player,
    name: "same",
    type: "boolean",
    input: boolean,
    value: true,
    state: booleanState,
  });
  const setTrigger = (value: boolean) =>
    applyRiveProperty({
      player,
      name: "same",
      type: "trigger",
      input: trigger,
      value,
      state: triggerState,
    });
  setTrigger(true);
  setTrigger(true);
  expect([modelNumber.value, modelBoolean.value, modelFired]).toEqual([
    7,
    false,
    0,
  ]);
  expect([number.value, boolean.value, inputFired]).toEqual([40, true, 1]);
  setTrigger(false);
  setTrigger(true);
  expect(inputFired).toBe(2);
  numberState.reset?.();
  booleanState.reset?.();
  expect([number.value, boolean.value]).toEqual([12, false]);
  applyRiveProperty({
    player: {} as rive.Rive,
    name: "same",
    type: "number",
    input: number,
    value: 15,
    state: {},
  });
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
  };
  applyRiveProperty({ ...entry, value: true });
  expect(input.value).toBe(true);
  applyRiveProperty({ ...entry, value: null });
  expect(input.value).toBe(false);
});
