import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { generateWebstudioComponent } from "@webstudio-is/react-sdk";
import { createScope } from "@webstudio-is/sdk";
import {
  createTemplateComponentFixture,
  expression,
  renderData,
  Variable,
} from "@webstudio-is/template";
import { Shader } from "./shader";
import { meta } from "./shader.ws";
import { getShaderOptions, parseShader } from "./shader-options";
import { paperEffects } from "./__generated__/paper-effects";
import { paperDescriptions } from "./__generated__/paper-descriptions";

const parseParameters = (parameters: string) =>
  parseShader({ parameters })?.values;

test("publishes bound Shader parameters as JSON and fragment code as text", () => {
  const TemplateShader = createTemplateComponentFixture("Shader");
  const parameters = new Variable("inputs", { amount: 0.4 });
  const code = new Variable("fragment", "shader");
  const generated = generateWebstudioComponent({
    classesMap: new Map(),
    scope: createScope(),
    name: "Page",
    rootInstanceId: "shader",
    parameters: [],
    metas: new Map([["Shader", meta]]),
    ...renderData(
      <TemplateShader
        ws:id="shader"
        parameters={expression`${parameters}`}
        code={expression`${code}`}
      />
    ),
  });
  expect(generated).toContain("parameters={inputs}");
  expect(generated).toContain("String(fragment)");
});

test("reads a bound JSON object like a saved parameter string", () => {
  const parameters = { amount: 0.4, offset: [1, 2] };
  expect(parseShader({ parameters })?.values).toEqual(
    parseParameters(JSON.stringify(parameters))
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
        parameters='{"amount":3}'
        parameterOverrides={{ amount: 9 }}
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
  expect(parseParameters(JSON.stringify(values))).toEqual(values);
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
    expect(parseParameters(source)).toBeUndefined();
  }
});

test("accepts Paper-style CSS colors and palettes", () => {
  expect(
    parseParameters('{"color":"#ff0000","palette":["#ff0000","#00ff00"]}')
  ).toEqual({
    color: "#ff0000",
    "palette[0]": "#ff0000",
    "palette[1]": "#00ff00",
  });
  expect(parseParameters('{"color":"red"}')).toEqual({ color: "red" });
  expect(parseParameters('{"image":""}')).toEqual({ image: "" });
  expect(
    parseParameters('{"palette":["#ff0000","bad-color"]}')
  ).toBeUndefined();
});

test("uses Paper sizing defaults and keeps explicit parameters ahead of imported settings", () => {
  const code = JSON.stringify({
    fragmentShader: "source",
    sizing: { fit: "cover", rotation: 30, offsetX: 0.3 },
    uniforms: { u_colors: ["red", "green"] },
  });
  expect(
    parseShader({ code, parameters: '{"u_rotation":10}' })?.values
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

test("a preset palette override sets its stop count without changing the preset", async () => {
  const { code } = await paperEffects.Swirl.load();
  const parsed = parseShader({
    code,
    builtIn: true,
    maxColorCount: paperEffects.Swirl.maxColorCount,
    parameterOverrides: { u_colors: ["red", "blue"] },
  });
  expect(parsed?.values.u_colorsCount).toBe(2);
  expect(parsed?.values["u_colors[1]"]).toBe("blue");
  expect(parsed?.values["u_colors[2]"]).toBeUndefined();
  expect(parseShader({ code, builtIn: true })?.values.u_colorsCount).toBe(3);
});

test("provides preset parameter descriptions without affecting external shaders", async () => {
  const { code } = await paperEffects["Gem Smoke"].load();
  const shader = parseShader({ code, builtIn: true })!;
  const descriptions = paperDescriptions["Gem Smoke"];
  const preset = getShaderOptions(shader, undefined, descriptions);
  expect(preset.parameterOverrides.properties?.u_innerGlow.description).toBe(
    descriptions.u_innerGlow
  );
  expect(
    preset.parameterOverrides.properties?.["u_colors[0]"].description
  ).toBe(descriptions.u_colors);
  const external = getShaderOptions(shader);
  expect(
    external.parameterOverrides.properties?.u_innerGlow.description
  ).toBeUndefined();
});

test("built-in shaders expose editable inputs and keep their rendering defaults", async () => {
  expect(Object.keys(paperEffects)).toHaveLength(30);
  for (const [name, effect] of Object.entries(paperEffects)) {
    const { code } = await effect.load();
    const parsed = parseShader({
      code,
      builtIn: true,
      parameterOverrides: { u_image: "/image.png" },
    });
    expect(parsed, name).toBeDefined();
    if (!parsed) {
      continue;
    }
    expect(parsed.speed, name).toBe(effect.speed);
    const properties = getShaderOptions(parsed).parameterOverrides?.properties;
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
