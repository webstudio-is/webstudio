import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Shader } from "./shader";
import { parseShader } from "./shader-options";
import { subscribeToPlayback, subscribeToTimeline } from "./player-progress";
import { atom } from "nanostores";

const parseUniforms = (uniforms: string) => parseShader({ uniforms })?.values;

test("server output keeps the styled fallback and omits the shader source", () => {
  expect(
    renderToStaticMarkup(
      <Shader
        id="hero"
        code="private source"
        uniforms='{"amount":3}'
        uniformOverrides={{ amount: 9 }}
        uniformOverrides-a-path={["amount"]}
        uniformOverrides-a-group="nearest"
        group="nearest"
        timeline
        speed={2}
      />
    )
  ).toBe('<div id="hero"></div>');
});

test("accepts supported shader values and rejects invalid or reserved inputs", () => {
  const values = {
    amount: 2,
    enabled: true,
    color: [1, 0, 1],
    colors: [
      [1, 0, 0, 1],
      [0, 1, 0, 1],
    ],
    image: "https://example.org/a.png",
  };
  expect(parseUniforms(JSON.stringify(values))).toEqual(values);
  for (const source of [
    "{",
    "null",
    "[]",
    '{"a":[0]}',
    '{"colors":[[1,0,0,1],[0,1,0]]}',
    '{"colors":[[1,0,0,1],[0,1,"0",1]]}',
    '{"colors":[]}',
    '{"x":{}}',
    '{"u_time":2}',
    '{"bad name":1}',
    '{"constructor":0}',
    '{"image":"invalid"}',
  ]) {
    expect(parseUniforms(source)).toBeUndefined();
  }
});

test("accepts Paper-style CSS colors and palettes", () => {
  expect(
    parseUniforms('{"color":"#ff0000","palette":["#ff0000","#00ff00"]}')
  ).toEqual({
    color: "#ff0000",
    "palette[0]": "#ff0000",
    "palette[1]": "#00ff00",
  });
  expect(parseUniforms('{"color":"red"}')).toEqual({ color: "red" });
  expect(parseUniforms('{"image":""}')).toEqual({ image: "" });
  expect(parseUniforms('{"palette":["#ff0000","bad-color"]}')).toBeUndefined();
});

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

test("uses Paper sizing defaults and keeps explicit uniforms ahead of imported settings", () => {
  const code = JSON.stringify({
    fragmentShader: "source",
    sizing: { fit: "cover", rotation: 30, offsetX: 0.3 },
    uniforms: { u_colors: ["red", "green"] },
  });
  expect(
    parseShader({ code, uniforms: '{"u_rotation":10}' })?.values
  ).toMatchObject({
    u_fit: 2,
    u_rotation: 10,
    u_offsetX: 0.3,
    u_originY: 0.5,
    u_scale: 1,
    u_colorsCount: 2,
  });
  for (const data of [
    { imageMask: "invalid" },
    { mipmaps: ["missing"] },
    { sizing: { fit: "wrong" } },
    { sizing: { bad: 3 } },
  ]) {
    expect(
      parseShader({
        code: JSON.stringify({ fragmentShader: "shader", ...data }),
      })
    ).toBeUndefined();
  }
});
