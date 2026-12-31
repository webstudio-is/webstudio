import { getShaderOptions, type parseShader } from "./shader-options";

type NumberProps = {
  min?: number;
  max?: number;
  step?: number;
  increment?: number;
  percent?: boolean;
};

// Paper 0.0.84 documents the uniform ranges in shaders/dist/shaders/*.d.ts.
// Recommendations affect sensitivity only. Do not quantize continuous inputs.
// These units describe strengths, proportions and relative distances, independent of hard limits.
const percent = { percent: true };
const unit = { ...percent, min: 0, max: 1 };
const signed = { ...percent, min: -1, max: 1 };
const amount = { ...percent, min: 0 };
const amounts = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, amount]));
const degrees = { increment: 1 };
const grain = { grainMixer: amount, grainOverlay: amount };
const margins = {
  marginLeft: unit,
  marginRight: unit,
  marginTop: unit,
  marginBottom: unit,
};
const integer = (min: number, max?: number) => ({ min, max, step: 1 });
const sizing: Record<string, NumberProps> = {
  scale: percent,
  offsetX: percent,
  offsetY: percent,
  originX: unit,
  originY: unit,
  rotation: degrees,
  worldWidth: { increment: 1 },
  worldHeight: { increment: 1 },
};
const presets: Record<string, Record<string, NumberProps>> = {
  "Color Panels": {
    density: { min: 0 },
    ...amounts("length", "blur", "fadeIn", "fadeOut"),
    gradient: unit,
  },
  Dithering: { pxSize: { increment: 0.1 } },
  "Dot Grid": {
    dotSize: { min: 0, increment: 0.1 },
    gapX: { min: 0, increment: 1 },
    gapY: { min: 0, increment: 1 },
    strokeWidth: { min: 0, increment: 0.1 },
    sizeRange: percent,
    opacityRange: amount,
  },
  "Dot Orbit": {
    stepsPerColor: integer(1, 4),
    size: unit,
    sizeRange: amount,
    spreading: { min: -2, max: 2 },
  },
  "Fluted Glass": {
    ...grain,
    ...margins,
    shadows: amount,
    highlights: unit,
    size: amount,
    angle: degrees,
    distortion: amount,
    shift: percent,
    stretch: percent,
    blur: unit,
    edges: amount,
  },
  "Gem Smoke": {
    ...amounts("outerGlow", "innerGlow"),
    innerDistortion: percent,
    outerDistortion: percent,
    offset: percent,
    size: percent,
    angle: degrees,
  },
  "God Rays": {
    bloom: percent,
    density: { min: 0 },
    ...amounts("intensity", "spotty", "midSize", "midIntensity"),
  },
  "Grain Gradient": { noise: unit, softness: percent, intensity: percent },
  "Halftone CMYK": {
    ...grain,
    size: amount,
    softness: unit,
    grainSize: amount,
    contrast: percent,
    floodC: percent,
    floodM: percent,
    floodY: percent,
    floodK: percent,
    gridNoise: unit,
    gainC: signed,
    gainM: signed,
    gainY: signed,
    gainK: signed,
  },
  "Halftone Dots": {
    ...grain,
    ...amounts("size", "radius", "contrast"),
    grainSize: amount,
  },
  Heatmap: {
    contour: percent,
    angle: degrees,
    ...amounts("noise", "innerGlow", "outerGlow"),
  },
  "Image Dithering": {
    pxSize: { min: 0, increment: 0.1 },
    colorSteps: integer(1, 7),
  },
  "Lens Distortion": {
    ...grain,
    angle: degrees,
    count: integer(2, 50),
    dispersion: amount,
    dispersionColor: unit,
    focusCenter: unit,
    focusEdges: unit,
    noise: amount,
    noiseFrequency: { min: 0 },
    perspective: percent,
    lensCircle: percent,
    bias: percent,
    spread: percent,
    imageX: percent,
    imageY: percent,
  },
  "Liquid Metal": {
    distortion: percent,
    softness: amount,
    contour: unit,
    angle: degrees,
  },
  "Mesh Gradient": { ...grain, distortion: percent, swirl: percent },
  // A fractional count shrinks the final ball.
  Metaballs: { count: { min: 1, max: 20, increment: 0.1 }, size: amount },
  "Neuro Noise": { brightness: amount, contrast: percent },
  "Paper Texture": {
    blending: amount,
    distortion: percent,
    angle: degrees,
    seed: { increment: 1 },
    ...amounts("roughness", "roughnessRows", "fiber"),
    folds: unit,
    foldOffsetX: percent,
    foldOffsetY: percent,
    ...amounts("wrinkles", "crumples"),
    crumpleCount: integer(2, 15),
    drops: amount,
  },
  "Perlin Noise": {
    proportion: unit,
    softness: amount,
    persistence: percent,
    octaveCount: integer(1, 8),
    lacunarity: { min: 1.5, max: 10 },
  },
  "Pulsing Border": {
    ...margins,
    roundness: unit,
    thickness: amount,
    softness: unit,
    intensity: amount,
    bloom: amount,
    spots: integer(1, 4),
    pulse: unit,
    smoke: amount,
    smokeSize: amount,
  },
  "Simplex Noise": { stepsPerColor: integer(1), softness: unit },
  "Smoke Ring": {
    ...amounts("thickness", "radius"),
    innerShape: { min: 0, max: 2 },
    noiseIterations: integer(1, 8),
    noiseScale: { min: 0 },
  },
  Spiral: {
    density: unit,
    distortion: percent,
    strokeWidth: unit,
    strokeTaper: signed,
    strokeCap: unit,
    noise: amount,
    noiseFrequency: { min: 0, max: 2 },
    softness: amount,
  },
  "Static Mesh Gradient": {
    ...grain,
    positions: { increment: 0.1 },
    waveX: percent,
    waveY: percent,
    mixing: unit,
  },
  "Static Radial Gradient": {
    ...grain,
    radius: amount,
    focalAngle: degrees,
    falloff: { ...percent, min: -1 },
    focalDistance: percent,
    ...amounts("mixing", "distortion"),
    distortionShift: signed,
    distortionFreq: { min: 0, increment: 0.1 },
  },
  Swirl: {
    bandCount: integer(0),
    ...amounts("twist", "center", "softness"),
    noise: unit,
    noiseFrequency: { min: 0 },
    proportion: percent,
  },
  Voronoi: {
    stepsPerColor: integer(1, 5),
    distortion: { ...percent, min: 0, max: 0.5 },
    gap: { ...amount, increment: 0.001 },
    glow: amount,
  },
  Warp: {
    proportion: percent,
    ...amounts("softness", "shapeScale", "distortion", "swirl"),
    swirlIterations: integer(1, 20),
  },
  Water: {
    caustic: percent,
    waves: percent,
    ...amounts("highlights", "layering"),
    edges: unit,
    size: amount,
  },
  Waves: {
    shape: { min: 0, max: 3 },
    frequency: { min: 0 },
    spacing: { min: 0 },
    proportion: unit,
    softness: amount,
  },
};

export const getShaderNumberProps = (shader: string, uniform: string) => {
  if (!Object.hasOwn(presets, shader) || !uniform.startsWith("u_")) {
    return;
  }
  const key = uniform.slice(2);
  const props = presets[shader][key] ?? sizing[key];
  return props?.step === 1 ? props : { increment: 0.01, ...props };
};

export const getShaderPresetOptions = async (
  name: string,
  shader: NonNullable<ReturnType<typeof parseShader>>
) => {
  const { paperDescriptions } =
    await import("./__generated__/paper-descriptions");
  const options = getShaderOptions(shader, undefined, paperDescriptions[name]);
  for (const [uniform, meta] of Object.entries(
    options.parameterOverrides.properties ?? {}
  )) {
    if (meta.control === "number") {
      Object.assign(meta, getShaderNumberProps(name, uniform));
    }
  }
  return options;
};
