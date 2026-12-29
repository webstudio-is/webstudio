import { expect, test } from "vitest";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  getShaderEffect,
  getShaderOptions,
  parseShader,
} from "@webstudio-is/sdk-components-react/shader-options";
import { getShaderNumberProps } from "./shader-number-props";

test("every Paper preset accepts its own numeric defaults", async () => {
  const selector = componentMetas.get("Shader")!.props!.shader;
  if (selector.control !== "select") {
    throw new Error("Missing Shader selector");
  }
  for (const name of selector.options) {
    const effect = getShaderEffect(name);
    if (!effect) {
      expect(getShaderNumberProps(name, "u_noise")).toBeUndefined();
      continue;
    }
    const shader = parseShader({
      code: (await effect.load()).code,
      builtIn: true,
      maxColorCount: effect.maxColorCount,
    });
    const options = getShaderOptions(shader!).parameterOverrides.properties!;
    for (const [uniform, meta] of Object.entries(options)) {
      if (meta.control !== "number") {
        continue;
      }
      const props = getShaderNumberProps(name, uniform)!;
      const label = name + " " + uniform;
      expect(props, label).toBeDefined();
      expect(meta.defaultValue, label).toBeGreaterThanOrEqual(
        props.min ?? -Infinity
      );
      expect(meta.defaultValue, label).toBeLessThanOrEqual(
        props.max ?? Infinity
      );
      if (props.step === 1) {
        expect(Number.isInteger(meta.defaultValue), label).toBe(true);
      }
    }
  }
});

test("Paper ranges apply per effect and leave recommended ranges open", () => {
  expect(getShaderNumberProps("Metaballs", "u_count")).toEqual({
    min: 1,
    max: 20,
    increment: 0.1,
  });
  expect(getShaderNumberProps("Lens Distortion", "u_count")).toMatchObject({
    min: 2,
    max: 50,
    step: 1,
  });
  expect(getShaderNumberProps("Grain Gradient", "u_softness")).toEqual({
    increment: 0.01,
  });
  expect(getShaderNumberProps("Grain Gradient", "u_noise")).toMatchObject({
    min: 0,
    max: 1,
  });
  expect(getShaderNumberProps("Perlin Noise", "u_lacunarity")).toMatchObject({
    min: 1.5,
    max: 10,
  });
  expect(getShaderNumberProps("Swirl", "u_bandCount")).toMatchObject({
    min: 0,
    max: undefined,
    step: 1,
  });
  expect(getShaderNumberProps("Swirl", "u_originX")).toMatchObject({
    min: 0,
    max: 1,
  });
  expect(getShaderNumberProps("Swirl", "u_offsetX")).toEqual({
    increment: 0.01,
  });
  expect(getShaderNumberProps("File", "u_noise")).toBeUndefined();
});
