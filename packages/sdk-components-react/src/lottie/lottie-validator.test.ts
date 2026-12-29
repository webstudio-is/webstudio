import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import supportsLightweight from "../__generated__/lottie-validator.js";
import { getLottieCompatibilityReason } from "./lottie-compatibility-reason";

test("the checked-in player compatibility profile is current", () => {
  execFileSync(process.execPath, [
    "scripts/generate-lottie-validator.mjs",
    "--check",
  ]);
});

const easing = { i: { x: 0.75, y: 0.75 }, o: { x: 0.25, y: 0.25 } };
const transform = {
  o: { a: 0, k: 100 },
  p: { s: true, x: { a: 0, k: 12 }, y: { a: 0, k: 18 } },
  a: { a: 0, k: [0, 0] },
  s: { a: 0, k: [100, 100] },
  r: {
    a: 1,
    k: [
      { t: 0, s: [0], ...easing },
      { t: 30, s: [90], h: 1 },
    ],
  },
};
const rectangle = {
  ty: "rc",
  s: { a: 0, k: [32, 32] },
  p: { a: 0, k: [16, 16] },
  r: { a: 0, k: 0 },
};
const fill = { ty: "fl", c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } };
const layer = {
  ty: 4,
  ip: 0,
  op: 30,
  ind: 1,
  st: 0,
  sr: 1,
  bm: 0,
  ddd: 0,
  ks: transform,
  shapes: [
    {
      ty: "gr",
      it: [rectangle, fill],
    },
  ],
};
const animation = {
  v: "5.7.4",
  meta: { g: "exporter" },
  fr: 30,
  ip: 0,
  op: 30,
  w: 32,
  h: 32,
  assets: [],
  layers: [layer],
};

test("accepts 2D layers, split positions, keyframes and nested shapes with exporter metadata", () => {
  expect(supportsLightweight(animation)).toBe(true);
});

const zeroTransform = { a: 0, k: 0 };
const { r: _, ...splitTransform } = transform;
const neutral3D = {
  ...splitTransform,
  rx: zeroTransform,
  ry: zeroTransform,
  rz: zeroTransform,
  or: { a: 0, k: [0, 0, 0] },
  sk: zeroTransform,
  sa: zeroTransform,
};

test("accepts neutral 3D metadata and longer keyframe sequences", () => {
  const p = {
    a: 1,
    k: [
      ...[0, 1, 2, 3, 4].map((t) => ({ t, s: [t, t], ...easing })),
      { t: 5, s: [5, 5] },
    ],
  };
  expect(
    supportsLightweight({
      ...animation,
      v: "5.7.0",
      layers: [
        { ...layer, ddd: 1, ks: neutral3D, shapes: [{ ...rectangle, p }] },
      ],
    })
  ).toBe(true);
});

test.each([
  ["nonzero rotation", { rx: { a: 0, k: 1 } }],
  ["animated rotation", { rx: transform.r }],
  ["a missing rotation", { rx: undefined }],
  ["an expression on a neutral value", { rx: { a: 0, k: 0, x: "value" } }],
  ["nonzero orientation", { or: { a: 0, k: [0, 0, 1] } }],
  ["nonzero skew", { sk: { a: 0, k: 1 } }],
  ["an unmatched skew", { sa: undefined }],
  ["a depth position", { p: { ...transform.p, z: zeroTransform } }],
  ["a depth anchor", { a: { a: 0, k: [0, 0, 1] } }],
  ["a depth scale", { s: { a: 0, k: [100, 100, 99] } }],
  ["a competing 2D rotation", { r: zeroTransform }],
] as const)("routes 3D layers with %s to Full", (_, overrides) => {
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, ddd: 1, ks: { ...neutral3D, ...overrides } }],
    })
  ).toBe(false);
});

test("routes 3D rotations without a matching 3D layer flag to Full", () => {
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, ddd: 0, ks: neutral3D }],
    })
  ).toBe(false);
});

test.each(["4.1.9", "5.7.4-beta", "6.0.0", undefined])(
  "routes an unverified exporter version %s to Full",
  (v) => {
    expect(supportsLightweight({ ...animation, v })).toBe(false);
  }
);

test("routes scalar keyframes with multiple values to Full", () => {
  const r = {
    a: 1,
    k: [
      { t: 0, s: [0, 1], ...easing },
      { t: 15, s: [90], h: 1 },
    ],
  };
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, ks: { ...transform, r } }],
    })
  ).toBe(false);
});

const arrayEasing = { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } };
const first = { t: 0, s: [0], ...arrayEasing };
const middle = { t: 15, s: [45], ...arrayEasing };
const last = { t: 30, s: [90] };
test.each([
  ["missing first timing", [{ t: 0, s: [0] }, middle, last]],
  ["missing middle timing", [first, { t: 15, s: [45] }, last]],
  ["a missing easing array", [{ ...first, i: { x: [1] } }, last]],
  ["an empty easing array", [{ ...first, i: { x: [], y: [1] } }, last]],
  ["nonuniform easing arrays", [{ ...first, o: { x: [0, 1], y: [0] } }, last]],
  ["an incomplete terminal value", [first, middle, { t: 30 }]],
  ["a terminal extension", [first, { ...last, futureFeature: true }]],
  [
    "missing timing in a longer sequence",
    [first, middle, { t: 20, s: [60] }, { ...last, t: 40 }],
  ],
  [
    "a missing value in a longer sequence",
    [first, middle, { ...middle, t: 20 }, { t: 30 }],
  ],
] as const)("routes keyframes with %s to Full", (_, k) => {
  const ks = { ...transform, r: { a: 1, k } };
  expect(
    supportsLightweight({ ...animation, layers: [{ ...layer, ks }] })
  ).toBe(false);
});

test("routes layers without a start time to Full", () => {
  const { st: _, ...untimed } = layer;
  expect(supportsLightweight({ ...animation, layers: [untimed] })).toBe(false);
});

test("routes precompositions to Full", () => {
  expect(
    supportsLightweight({
      ...animation,
      assets: [{ id: "pre", layers: [layer] }],
      layers: [{ ty: 0, refId: "pre", ip: 0, op: 30, st: 0, ks: transform }],
    })
  ).toBe(false);
});

test.each([
  ["3d", { ...layer, ddd: 1 }],
  ["mask", { ...layer, masksProperties: [{}] }],
  ["effect", { ...layer, ef: [{}] }],
  [
    "expression",
    { ...layer, ks: { ...transform, o: { a: 0, k: 100, x: "value" } } },
  ],
  ["unknown", { ...layer, futureFeature: true }],
] as const)("explains rejected %s settings", (reason, rejected) => {
  const data = { ...animation, layers: [rejected] };
  expect(supportsLightweight(data)).toBe(false);
  expect(getLottieCompatibilityReason(data, supportsLightweight.errors)).toBe(
    reason
  );
});

const stroke = {
  ty: "st",
  c: fill.c,
  o: fill.o,
  w: { a: 0, k: 2 },
  lc: 2,
  lj: 2,
  ml: 0,
};
test("accepts invisible strokes with other caps and joins", () => {
  expect(
    supportsLightweight({
      ...animation,
      layers: [
        {
          ...layer,
          shapes: [
            { ...stroke, lc: 3, lj: 1, w: zeroTransform, o: zeroTransform },
          ],
        },
      ],
    })
  ).toBe(true);
  expect(
    supportsLightweight({
      ...animation,
      layers: [
        { ...layer, shapes: [{ ...stroke, lc: 3, lj: 1, o: zeroTransform }] },
      ],
    })
  ).toBe(false);
});
test("accepts a round solid stroke and the exporter's root match name", () => {
  expect(
    supportsLightweight({
      ...animation,
      mn: "example",
      layers: [{ ...layer, shapes: [rectangle, stroke] }],
    })
  ).toBe(true);
});

const point = [0, 0];
const curve = {
  c: true,
  v: [
    [1, 1],
    [2, 2],
  ],
  i: [point, point],
  o: [point, point],
};
const path = (k: object) => ({ ty: "sh", ks: { a: 0, k } });
const gradient = {
  ty: "gf",
  o: fill.o,
  t: 1,
  s: { a: 0, k: [0, 0] },
  e: rectangle.p,
  g: { p: 2, k: { a: 0, k: [0, 1, 0, 0, 1, 0, 0, 1] } },
};
test.each([
  ["a group without contents", { ty: "gr" }],
  ["a group transform without opacity", { ty: "tr", p: rectangle.p }],
  ["a rectangle with an incomplete radius", { ...rectangle, r: { a: 0 } }],
  [
    "an ellipse with an empty size",
    { ty: "el", p: rectangle.p, s: { a: 0, k: [] } },
  ],
  ["an incomplete path", path({ ...curve, i: [], o: [] })],
  ["too few in tangents", path({ ...curve, i: [point] })],
  ["too many out tangents", path({ ...curve, o: [point, point, point] })],
  ["an incomplete coordinate", path({ ...curve, v: [[1], [2, 2]] })],
  [
    "an animated path",
    {
      ty: "sh",
      ks: {
        a: 1,
        k: [
          { t: 0, s: [curve], h: 1 },
          { t: 15, s: [curve], h: 1 },
        ],
      },
    },
  ],
  ["an empty animated fill", { ...fill, o: { a: 1, k: [] } }],
  [
    "a rectangle without a radius",
    { ty: "rc", s: rectangle.s, p: rectangle.p },
  ],
  ["a gradient", gradient],
  [
    "a gradient expression",
    { ...gradient, g: { p: 2, k: { ...gradient.g.k, x: "$bm_rt = value;" } } },
  ],
  [
    "a stroke without cap or join",
    { ty: "st", c: fill.c, o: fill.o, w: { a: 0, k: 2 } },
  ],
  ["a dashed stroke", { ...stroke, d: [{ n: "d", v: { a: 0, k: 5 } }] }],
  ["an unknown stroke setting", { ...stroke, futureFeature: true }],
  ["an unsupported line join", { ...stroke, lj: 1 }],
  ["an incomplete stroke width", { ...stroke, w: { a: 0 } }],
  [
    "a trim modifier",
    { ty: "tm", s: { a: 0, k: 0 }, e: { a: 0, k: 100 }, o: { a: 0, k: 0 } },
  ],
] as const)("routes %s inside a group to Full", (_, shape) => {
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, shapes: [{ ty: "gr", it: [shape] }] }],
    })
  ).toBe(false);
});

test.each([
  ["no easing", {}],
  ["mixed easing coordinates", { ...easing, o: { x: [0.25], y: 0.25 } }],
  ["mixed easing handles", { ...easing, i: { x: [0.75], y: [0.75] } }],
  ["no incoming easing", { o: easing.o }],
  ["no outgoing easing", { i: easing.i }],
  ["one spatial tangent", { ...easing, to: [1, 1] }],
  ["a spatial hold", { h: 1, to: [1, 1], ti: [-1, -1] }],
] as const)("routes a moving layer with %s to Full", (_, fields) => {
  const p = {
    a: 1,
    k: [
      { t: 0, s: [0, 0], ...fields },
      { t: 30, s: [32, 32], h: 1 },
    ],
  };
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, ks: { ...transform, p } }],
    })
  ).toBe(false);
});

test.each([
  ["unknown layer", { ty: 888 }],
  ["auto-orientation", { ao: 1 }],
  ["a parent dependency", { parent: 2 }],
  ...(["p", "s"] as const).flatMap(
    (name) =>
      [
        [
          `a short static ${name} vector`,
          { ks: { ...transform, [name]: { a: 0, k: [1] } } },
        ],
        [
          `a short animated ${name} vector`,
          {
            ks: {
              ...transform,
              [name]: {
                a: 1,
                k: [
                  { t: 0, s: [0, 0], h: 1 },
                  { t: 15, s: [1], h: 1 },
                ],
              },
            },
          },
        ],
      ] as const
  ),
  [
    "unknown shape",
    { shapes: [{ ty: "gr", it: [{ ...rectangle, ty: "new" }] }] },
  ],
  ["unknown extension", { futureFeature: true }],
  [
    "expression",
    { ks: { ...transform, o: { a: 0, k: 100, x: "$bm_rt = 50;" } } },
  ],
  ["skew", { ks: { ...transform, sk: { a: 0, k: 12 } } }],
  ["3D transform", { ddd: 1 }],
  [
    "mask",
    {
      masksProperties: [
        {
          mode: "a",
          o: { a: 0, k: 50 },
          pt: { a: 0, k: { i: [], o: [], v: [] } },
        },
      ],
    },
  ],
  ["effect", { ef: [{ ty: 29 }] }],
  ["matte", { tt: 1 }],
  ["blend mode", { bm: 1 }],
] as const)("routes a layer containing %s to Full", (_, properties) => {
  expect(
    supportsLightweight({
      ...animation,
      layers: [{ ...layer, ...properties }],
    })
  ).toBe(false);
});
