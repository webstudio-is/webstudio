import { paperEffects } from "./__generated__/paper-effects";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import type { PropMeta } from "@webstudio-is/sdk";
import { extend } from "colord";
import namesPlugin from "colord/plugins/names";
import { parsePlayerColor } from "./player-range";

const isUniformName = (name: string) =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
  !(name in Object.prototype) &&
  !["u_time", "u_resolution", "u_pixelRatio"].includes(name);

export type ShaderParameters = Record<
  string,
  boolean | number | number[] | number[][] | string
>;

export const shaderColor = (value: unknown) => {
  if (typeof value !== "string") {
    return;
  }
  extend([namesPlugin]);
  const parsed = parsePlayerColor(value);
  return parsed && [parsed.r / 255, parsed.g / 255, parsed.b / 255, parsed.a];
};

export const textureUrl = (value: unknown) => {
  if (typeof value !== "string") {
    return;
  }
  if (value.startsWith("//")) {
    try {
      return new URL(value, globalThis.location?.href ?? "https://localhost/")
        .href;
    } catch {
      return;
    }
  }
  if (value === "" || value.startsWith("/")) {
    return value;
  }
  try {
    if (["https:", "http:"].includes(new URL(value).protocol)) {
      return value;
    }
  } catch {
    return;
  }
};

const isUniformArray = (value: unknown): value is number[] | number[][] => {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }
  const first = value[0];
  if (Array.isArray(first)) {
    return (
      [2, 3, 4, 9, 16].includes(first.length) &&
      value.every(
        (row) =>
          Array.isArray(row) &&
          row.length === first.length &&
          row.every(Number.isFinite)
      )
    );
  }
  return (
    [2, 3, 4, 9, 16].includes(value.length) && value.every(Number.isFinite)
  );
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Saved sources are strings. A binding can also supply a JSON object directly.
export const parseShaderParameters = (source: unknown) => {
  try {
    const data =
      typeof source === "string" ? JSON.parse(source || "{}") : source;
    if (isObject(data)) {
      return data;
    }
  } catch {
    return;
  }
};

const sizingDefaults = {
  fit: "contain",
  scale: 1,
  rotation: 0,
  offsetX: 0,
  offsetY: 0,
  originX: 0.5,
  originY: 0.5,
  worldWidth: 0,
  worldHeight: 0,
};
const fit = { none: 0, contain: 1, cover: 2 };
const derivedInputs = new Set(["u_colorsCount", "u_isImage"]);

// Accept serialized ShaderMount props as data. Never evaluate pasted JSX or
// forward arbitrary properties from a project to the DOM or Paper.
export const parseShader = ({
  builtIn = false,
  maxColorCount = 0,
  code = "",
  parameters = "{}",
  parameterOverrides,
  timelineParameter,
}: {
  builtIn?: boolean;
  maxColorCount?: number;
  code?: string;
  parameters?: string | Record<string, unknown>;
  parameterOverrides?: Record<string, unknown>;
  timelineParameter?: string;
}) => {
  try {
    const mount: unknown = code.trimStart().startsWith("{")
      ? JSON.parse(code)
      : { fragmentShader: code };
    const inputs = parseShaderParameters(parameters);
    if (
      !isObject(mount) ||
      typeof mount.fragmentShader !== "string" ||
      !inputs ||
      (mount.uniforms !== undefined && !isObject(mount.uniforms))
    ) {
      return;
    }
    const sizing: Record<string, unknown> = {};
    if (mount.sizing !== undefined) {
      if (!isObject(mount.sizing)) {
        return;
      }
      for (const [name, value] of Object.entries({
        ...sizingDefaults,
        ...mount.sizing,
      })) {
        if (
          !Object.hasOwn(sizingDefaults, name) ||
          (name === "fit"
            ? typeof value !== "string" || !Object.hasOwn(fit, value)
            : !Number.isFinite(value))
        ) {
          return;
        }
        sizing["u_" + name] = value;
      }
    }
    const values: ShaderParameters = {};
    let paletteSize: number | undefined;
    const choices = new Map<
      string,
      { options: string[]; defaultValue: string }
    >();
    for (const [name, value] of Object.entries({
      ...sizing,
      ...mount.uniforms,
      ...inputs,
    })) {
      if (!isUniformName(name)) {
        return;
      }
      const override = parameterOverrides?.[name];
      if (
        Array.isArray(value) &&
        value.length &&
        value.every((color) => shaderColor(color))
      ) {
        let colors = value;
        if (
          builtIn &&
          name === "u_colors" &&
          Array.isArray(override) &&
          override.length &&
          override.length <= maxColorCount &&
          override.every(shaderColor)
        ) {
          colors = override;
        }
        if (name === "u_colors" && mount.uniforms !== undefined) {
          paletteSize = colors.length;
        }
        // Indexed WebGL locations let each stop use the regular color editor
        // and its own animation subscription.
        colors.forEach((color, index) => {
          values[`${name}[${index}]`] = color;
        });
        continue;
      }
      if (isObject(value) || (name === "u_fit" && typeof value === "string")) {
        const { options, value: selected } = isObject(value)
          ? value
          : { options: fit, value };
        if (
          !isObject(options) ||
          !Object.values(options).every(Number.isFinite) ||
          typeof selected !== "string" ||
          !Object.hasOwn(options, selected)
        ) {
          return;
        }
        choices.set(name, {
          options: Object.keys(options),
          defaultValue: selected,
        });
        const key =
          typeof override === "string" && Object.hasOwn(options, override)
            ? override
            : selected;
        values[name] = options[key] as number;
        continue;
      }
      if (
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value)) ||
        isUniformArray(value) ||
        (typeof value === "string" && shaderColor(value))
      ) {
        values[name] = value;
        continue;
      }
      const url = textureUrl(value);
      if (url === undefined) {
        return;
      }
      values[name] = textureUrl(override) ?? url;
    }
    const derived = builtIn ? derivedInputs : undefined;
    if (paletteSize && (builtIn || values.u_colorsCount === undefined)) {
      values.u_colorsCount = paletteSize;
    }
    if (
      timelineParameter !== undefined &&
      timelineParameter !== "u_time" &&
      !derived?.has(timelineParameter)
    ) {
      if (
        !isUniformName(timelineParameter) ||
        choices.has(timelineParameter) ||
        (timelineParameter in values &&
          typeof values[timelineParameter] !== "number")
      ) {
        return;
      }
      values[timelineParameter] = 0;
    }
    const { imageMask } = mount;
    if (imageMask !== undefined) {
      if (
        (imageMask !== "heatmap" &&
          imageMask !== "gemSmoke" &&
          imageMask !== "liquidMetal") ||
        textureUrl(values.u_image) === undefined
      ) {
        return;
      }
    }
    if (
      imageMask === "gemSmoke" ||
      imageMask === "liquidMetal" ||
      (builtIn && "u_isImage" in values)
    ) {
      values.u_isImage = Boolean(values.u_image);
    }
    const {
      mipmaps = imageMask ? ["u_image"] : [],
      speed,
      frame,
      minPixelRatio,
      maxPixelCount,
    } = mount;
    if (
      !Array.isArray(mipmaps) ||
      !mipmaps.every(
        (name): name is string =>
          typeof name === "string" && textureUrl(values[name]) !== undefined
      )
    ) {
      return;
    }
    return {
      derived,
      code: mount.fragmentShader,
      values,
      choices,
      imageMask,
      noiseTexture:
        mount.noiseTexture === true && !("u_noiseTexture" in values),
      mipmaps,
      timelineParameter,
      speed:
        typeof speed === "number" && Number.isFinite(speed) ? speed : undefined,
      frame:
        typeof frame === "number" && Number.isFinite(frame) ? frame : undefined,
      minPixelRatio:
        typeof minPixelRatio === "number" ? minPixelRatio : undefined,
      maxPixelCount:
        typeof maxPixelCount === "number" ? maxPixelCount : undefined,
    } as const;
  } catch {
    return;
  }
};

// The linked program excludes unused declarations and resolves macros. Vectors
// and arrays have no reliable color or other UI semantics without explicit JSON.
export const getLinkedInputs = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext("webgl2");
  const program = gl?.getParameter(gl.CURRENT_PROGRAM);
  const inputs: ShaderParameters = {};
  if (!gl || !program) {
    return inputs;
  }
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index);
    if (!info || !isUniformName(info.name) || info.size !== 1) {
      continue;
    }
    const { name, type } = info;
    // Paper supplies these in its vertex shader, even for an unrelated fragment.
    if (
      name === "u_imageAspectRatio" ||
      (name.startsWith("u_") && Object.hasOwn(sizingDefaults, name.slice(2)))
    ) {
      continue;
    }
    const location = gl.getUniformLocation(program, name);
    if (!location) {
      continue;
    }
    if (type === gl.SAMPLER_2D) {
      inputs[name] = "";
    }
    if (type === gl.FLOAT || type === gl.BOOL) {
      inputs[name] = gl.getUniform(program, location);
    }
  }
  return inputs;
};

export const getShaderOptions = (
  {
    derived,
    values,
    choices,
    timelineParameter,
  }: NonNullable<ReturnType<typeof parseShader>>,
  linked?: ShaderParameters
): PropOptions => {
  const properties: Record<string, PropMeta> = {};
  for (const [name, value] of Object.entries(
    linked ? { ...linked, ...values } : values
  )) {
    if (
      name === timelineParameter ||
      Array.isArray(value) ||
      derived?.has(name)
    ) {
      continue;
    }
    const choice = choices.get(name);
    properties[name] = choice
      ? { type: "string", control: "select", ...choice, required: false }
      : typeof value === "string" && shaderColor(value)
        ? { type: "string", control: "color", required: false }
        : typeof value === "string"
          ? {
              type: "string",
              control: "file",
              accept: "image/*",
              required: false,
            }
          : typeof value === "boolean"
            ? { type: "boolean", control: "boolean", required: false }
            : { type: "number", control: "number", required: false };
    properties[name].defaultValue ??= value;
  }
  const result: PropOptions = {
    parameterOverrides: { options: [], properties },
  };
  if (linked) {
    result.parameters = {
      options: Object.keys(linked).filter((name) => !(name in values)),
    };
  }
  return result;
};

// Projects saved before the Inline rename still use Custom.
export const normalizeShaderName = (name: string) =>
  name === "Custom" ? "Inline" : name;

export const getShaderEffect = (name: unknown) => {
  if (typeof name === "string" && Object.hasOwn(paperEffects, name)) {
    return paperEffects[name as keyof typeof paperEffects];
  }
};
