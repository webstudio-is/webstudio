import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import rive from "@rive-app/canvas";
import { expect, test } from "vitest";
import { takePlayerProperties } from "../player-progress";
import {
  getHostedAssetUrl,
  getRiveOptions,
  readRiveFile,
} from "./rive-options";

test("finds typed properties in nested view models", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("../fixtures/rive/library_view_model_test.riv", import.meta.url)
  );
  const { source, file } = await readRiveFile(
    rive.RiveFile,
    Uint8Array.from(bytes).buffer
  );
  try {
    const options = getRiveOptions(file, "host_artboard");
    expect(options.modelProperties.properties).toMatchObject({
      vm2inhost: {
        control: "object",
        properties: {
          vm1invm2: {
            control: "object",
            properties: {
              size: { type: "number", control: "number" },
              color: { control: "color" },
              place: { control: "select", options: ["italy", "uk", "usa"] },
            },
          },
        },
      },
    });
    expect(options.number.options).toEqual(["vm2inhost/vm1invm2/size"]);
    expect(options.riveString.options).toEqual([
      "vm2inhost/vm1invm2/eventstring",
    ]);
    expect(options.riveEnum.options).toEqual(["vm2inhost/vm1invm2/place"]);
    expect(options["riveEnum:vm2inhost/vm1invm2/place"].options).toEqual([
      "italy",
      "uk",
      "usa",
    ]);
    expect(options.riveColor.options).toEqual(["vm2inhost/vm1invm2/color"]);
  } finally {
    source.cleanup();
  }
});

test("inspects files with hosted assets without downloading them", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("../fixtures/rive/hosted_font_file.riv", import.meta.url)
  );
  const { source, file } = await readRiveFile(
    rive.RiveFile,
    Uint8Array.from(bytes).buffer
  );
  try {
    expect(file.artboardCount()).toBeGreaterThan(0);
  } finally {
    source.cleanup();
  }
  const referenced = await readFile(
    new URL("../fixtures/rive/out_of_band.riv", import.meta.url)
  );
  await expect(
    readRiveFile(rive.RiveFile, Uint8Array.from(referenced).buffer)
  ).rejects.toThrow();
});

test("allows only Rive's asset endpoints", () => {
  for (const host of ["public.rive.app", "public.uat.rive.app"]) {
    const base = `https://${host}/cdn/uuid`;
    expect(getHostedAssetUrl(base, "a/b")).toBe(base + "/a%2Fb");
    expect(getHostedAssetUrl(base, "")).toBeUndefined();
  }
  expect(
    getHostedAssetUrl("https://example.com/cdn/uuid", "asset")
  ).toBeUndefined();
  expect(
    getHostedAssetUrl("https://public.rive.app/other", "asset")
  ).toBeUndefined();
});

test("claims only supported fields in the Rive namespace", () => {
  const props = {
    "modelProperties-a-b-group": "nearest",
    "modelProperties-a-b-value": false,
    "modelProperties-a-other": "unknown",
    "rive-a-b-group": "legacy",
    "other-a-group": "unrelated",
  };
  expect(
    takePlayerProperties(props, "modelProperties", { includeValue: true })
  ).toEqual([{ group: "nearest", value: false }]);
  expect(props).toEqual({
    "modelProperties-a-other": "unknown",
    "rive-a-b-group": "legacy",
    "other-a-group": "unrelated",
  });
});

test("discovers legacy inputs on the selected state machine without changing model options", async () => {
  const wasm = await readFile(
    createRequire(import.meta.url).resolve("@rive-app/canvas/rive.wasm")
  );
  rive.RuntimeLoader.setWasmBinary(Uint8Array.from(wasm).buffer);
  rive.RuntimeLoader.setWasmFallbackUrl(null);
  const bytes = await readFile(
    new URL("../fixtures/rive/runtime_nested_inputs.riv", import.meta.url)
  );
  const { source, file } = await readRiveFile(
    rive.RiveFile,
    Uint8Array.from(bytes).buffer
  );
  const runtime = await rive.RuntimeLoader.awaitInstance();
  try {
    const inputs = { StateMachineInstance: runtime.StateMachineInstance };
    const options = getRiveOptions(file, "CircleOuter", inputs);
    const playback = getRiveOptions(file, "CircleOuter", {
      ...inputs,
      includeEditorOptions: false,
    });
    expect(playback.stateMachine).toEqual(options.stateMachine);
    expect(playback.stateMachineInputs).toBeUndefined();
    expect(playback.modelProperties).toBeUndefined();
    expect(options.stateMachineInputs.properties).toEqual({
      CircleOuterNumber: { type: "number", control: "number", required: false },
      CircleOuterTrigger: {
        type: "boolean",
        control: "boolean",
        required: false,
      },
      CircleOuterState: {
        type: "boolean",
        control: "boolean",
        required: false,
      },
    });
    expect(options.stateMachineTrigger.options).toEqual(["CircleOuterTrigger"]);
    expect(options.modelProperties.properties).toEqual({});
    expect(
      getRiveOptions(file, "CircleOuter", {
        ...inputs,
        stateMachine: "missing",
      }).stateMachineInputs.properties
    ).toEqual({});
    expect(
      getRiveOptions(file, "CircleOuter", inputs).stateMachineInputs
    ).toEqual(options.stateMachineInputs);
  } finally {
    source.cleanup();
  }
});
