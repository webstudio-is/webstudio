import type { ControlProps } from "../shared";

type NumberProps = NonNullable<ControlProps<"number">["numberProps"]>;

// Paper 0.0.84 documents the uniform ranges in shaders/dist/shaders/*.d.ts.
// Recommendations affect sensitivity only. Do not quantize continuous inputs.
const unit = { min: 0, max: 1 };
const signed = { min: -1, max: 1 };
const nonnegative = { min: 0 };
const fromZero = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, nonnegative]));
const degrees = { increment: 1 };
const grain = { grainMixer: nonnegative, grainOverlay: nonnegative };
const margins = {
  marginLeft: unit,
  marginRight: unit,
  marginTop: unit,
  marginBottom: unit,
};
const integer = (min: number, max?: number) => ({ min, max, step: 1 });
const sizing: Record<string, NumberProps> = {
  originX: unit,
  originY: unit,
  rotation: degrees,
  worldWidth: { increment: 1 },
  worldHeight: { increment: 1 },
};
const presets: Record<string, Record<string, NumberProps>> = {
  "Color Panels": {
    ...fromZero("density", "length", "blur", "fadeIn", "fadeOut"),
    gradient: unit,
  },
  Dithering: { pxSize: { increment: 0.1 } },
  "Dot Grid": {
    dotSize: { min: 0, increment: 0.1 },
    gapX: { min: 0, increment: 1 },
    gapY: { min: 0, increment: 1 },
    strokeWidth: { min: 0, increment: 0.1 },
    opacityRange: nonnegative,
  },
  "Dot Orbit": {
    stepsPerColor: integer(1, 4),
    size: unit,
    sizeRange: nonnegative,
    spreading: { min: -2, max: 2 },
  },
  "Fluted Glass": {
    ...grain,
    ...margins,
    shadows: nonnegative,
    highlights: unit,
    size: nonnegative,
    angle: degrees,
    distortion: nonnegative,
    blur: unit,
    edges: nonnegative,
  },
  "Gem Smoke": {
    ...fromZero("outerGlow", "innerGlow"),
    angle: degrees,
  },
  "God Rays": {
    ...fromZero("intensity", "density", "spotty", "midSize", "midIntensity"),
  },
  "Grain Gradient": { noise: unit },
  "Halftone CMYK": {
    ...grain,
    size: nonnegative,
    softness: unit,
    grainSize: nonnegative,
    gridNoise: unit,
    gainC: signed,
    gainM: signed,
    gainY: signed,
    gainK: signed,
  },
  "Halftone Dots": {
    ...grain,
    ...fromZero("size", "radius", "contrast", "grainSize"),
  },
  Heatmap: {
    angle: degrees,
    ...fromZero("noise", "innerGlow", "outerGlow"),
  },
  "Image Dithering": {
    pxSize: { min: 0, increment: 0.1 },
    colorSteps: integer(1, 7),
  },
  "Lens Distortion": {
    ...grain,
    angle: degrees,
    count: integer(2, 50),
    dispersion: nonnegative,
    dispersionColor: unit,
    focusCenter: unit,
    focusEdges: unit,
    ...fromZero("noise", "noiseFrequency"),
  },
  "Liquid Metal": { softness: nonnegative, contour: unit, angle: degrees },
  "Mesh Gradient": grain,
  // A fractional count shrinks the final ball.
  Metaballs: { count: { min: 1, max: 20, increment: 0.1 }, size: nonnegative },
  "Neuro Noise": { brightness: nonnegative },
  "Paper Texture": {
    blending: nonnegative,
    angle: degrees,
    seed: { increment: 1 },
    ...fromZero("roughness", "roughnessRows", "fiber"),
    folds: unit,
    ...fromZero("wrinkles", "crumples"),
    crumpleCount: integer(2, 15),
    drops: nonnegative,
  },
  "Perlin Noise": {
    proportion: unit,
    softness: nonnegative,
    octaveCount: integer(1, 8),
    lacunarity: { min: 1.5, max: 10 },
  },
  "Pulsing Border": {
    ...margins,
    roundness: unit,
    thickness: nonnegative,
    softness: unit,
    intensity: nonnegative,
    bloom: nonnegative,
    spots: integer(1, 4),
    pulse: unit,
    smoke: nonnegative,
    smokeSize: nonnegative,
  },
  "Simplex Noise": { stepsPerColor: integer(1), softness: unit },
  "Smoke Ring": {
    ...fromZero("thickness", "radius"),
    innerShape: { min: 0, max: 2 },
    noiseIterations: integer(1, 8),
    noiseScale: nonnegative,
  },
  Spiral: {
    density: unit,
    strokeWidth: unit,
    strokeTaper: signed,
    strokeCap: unit,
    noise: nonnegative,
    noiseFrequency: { min: 0, max: 2 },
    softness: nonnegative,
  },
  "Static Mesh Gradient": {
    ...grain,
    positions: { increment: 0.1 },
    mixing: unit,
  },
  "Static Radial Gradient": {
    ...grain,
    radius: nonnegative,
    focalAngle: degrees,
    falloff: { min: -1 },
    ...fromZero("mixing", "distortion"),
    distortionShift: signed,
    distortionFreq: { min: 0, increment: 0.1 },
  },
  Swirl: {
    bandCount: integer(0),
    ...fromZero("twist", "center", "softness"),
    noise: unit,
    noiseFrequency: nonnegative,
  },
  Voronoi: {
    stepsPerColor: integer(1, 5),
    distortion: { min: 0, max: 0.5 },
    gap: { min: 0, increment: 0.001 },
    glow: nonnegative,
  },
  Warp: {
    ...fromZero("softness", "shapeScale", "distortion", "swirl"),
    swirlIterations: integer(1, 20),
  },
  Water: {
    ...fromZero("highlights", "layering"),
    edges: unit,
    size: nonnegative,
  },
  Waves: {
    shape: { min: 0, max: 3 },
    ...fromZero("frequency", "spacing"),
    proportion: unit,
    softness: nonnegative,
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
