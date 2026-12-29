import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Shader } from "./shader";
import { meta } from "./shader.ws";
import { getShaderOptions, parseShader } from "./shader-options";
import { paperEffects } from "./__generated__/paper-effects";

const parseUniforms = (uniforms: string) => parseShader({ uniforms })?.values;

test("reads a bound JSON object like a saved uniform string", () => {
  const uniforms = { amount: 0.4, offset: [1, 2] };
  expect(parseShader({ uniforms })?.values).toEqual(
    parseUniforms(JSON.stringify(uniforms))
  );
});

test("provides help for each Shader setting, including conditional and optional controls", () => {
  const props = meta.props!;
  for (const name of [
    ...meta.initialProps!,
    "minPixelRatio",
    "maxPixelCount",
  ]) {
    expect(props[name].description?.trim(), name).toBeTruthy();
  }
  expect(props.shader.description).toContain(".frag");
});

test("server output keeps the styled fallback and omits the shader source", () => {
  expect(
    renderToStaticMarkup(
      <Shader
        id="hero"
        shader="File"
        src="/assets/water.frag"
        $webstudio$canvasOnly$assetId="asset"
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

test("built-in shaders expose editable inputs and keep their rendering defaults", async () => {
  expect(Object.keys(paperEffects)).toHaveLength(30);
  for (const [name, effect] of Object.entries(paperEffects)) {
    const { code } = await effect.load();
    const parsed = parseShader({
      code,
      builtIn: true,
      uniformOverrides: { u_image: "/image.png" },
    });
    expect(parsed, name).toBeDefined();
    if (!parsed) {
      continue;
    }
    expect(parsed.speed, name).toBe(effect.speed);
    const properties = getShaderOptions(parsed).uniformOverrides?.properties;
    expect(properties?.u_fit, name).toMatchObject({ control: "select" });
    expect(properties?.u_colorsCount, name).toBeUndefined();
    expect(properties?.u_isImage, name).toBeUndefined();
    if ("u_image" in parsed.values) {
      expect(properties?.u_image, name).toMatchObject({ control: "file" });
      expect(parsed.values.u_image).toBe("/image.png");
    }
    if ("u_isImage" in parsed.values) {
      expect(parsed.values.u_isImage).toBe(true);
    }
    if (["Dithering", "Image Dithering", "Dot Grid"].includes(name)) {
      expect(
        properties?.[name === "Dot Grid" ? "u_dotSize" : "u_pxSize"]
      ).toMatchObject({ control: "number" });
      expect(properties?.u_size).toBeUndefined();
    }
    if (["Gem Smoke", "Heatmap", "Liquid Metal"].includes(name)) {
      expect(parsed.imageMask).toBeDefined();
      expect(parsed.mipmaps).toEqual(["u_image"]);
    }
    if (["Paper Texture", "Warp"].includes(name)) {
      expect(parsed.noiseTexture).toBe(true);
    }
  }
});
