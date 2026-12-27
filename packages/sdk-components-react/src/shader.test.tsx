import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Shader, __testing__ } from "./shader";
import { atom } from "nanostores";

const { parseUniforms, connectShader } = __testing__;

test("server output keeps the styled fallback and omits the shader source", () => {
  expect(
    renderToStaticMarkup(
      <Shader
        id="hero"
        code="private source"
        uniforms='{"amount":3}'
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
    image: "https://example.org/a.png",
  };
  expect(parseUniforms(JSON.stringify(values))).toEqual(values);
  for (const source of [
    "{",
    "null",
    "[]",
    '{"a":[0]}',
    '{"x":{}}',
    '{"u_time":2}',
    '{"bad name":1}',
    '{"constructor":0}',
    '{"image":"invalid"}',
  ]) {
    expect(parseUniforms(source)).toBeUndefined();
  }
});

test("samples late progress, reverses and cleans up the timeline", () => {
  const $progress = atom<number | undefined>(0.5);
  const values: number[] = [];
  const stop = connectShader({
    $progress,
    setUniforms: ({ amount }) => values.push(amount),
    uniform: "amount",
    startValue: 20,
    endValue: 80,
  });
  $progress.set(2);
  $progress.set(0.25);
  $progress.set(undefined);
  stop();
  $progress.set(1);
  expect(values).toEqual([50, 80, 35, 20]);
});
