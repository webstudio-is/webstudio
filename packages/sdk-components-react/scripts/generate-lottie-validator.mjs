import { readFile, writeFile } from "node:fs/promises";
import { Ajv2020 } from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { transform } from "esbuild";

// Spec 1.0 accepts extension types by design. Limit the Lightweight path to
// known 2D content and inert exporter metadata. An unrecognized feature
// selects Full, it does not make the animation invalid.
const specs = new URL(
  ".",
  import.meta.resolve("@lottie-animation-community/lottie-specs")
);
const schema = JSON.parse(
  await readFile(new URL("data/lottie.schema.json", specs), "utf8")
);
const { composition, helpers, layers, properties, shapes, values } =
  schema.$defs;
const close = (node, fields = {}) => {
  node.unevaluatedProperties = false;
  node.properties = { ...node.properties, ...fields };
};
const zero = { const: 0 };
const integer = { type: "integer" };
const number = { type: "number" };
const text = { type: "string" };
const metadata = {
  nm: text,
  mn: text,
  ix: integer,
  cl: text,
  ln: text,
  hd: { type: "boolean" },
};

// lottie-web converts colors and paths based on the exporter version.
// Only select Lightweight for versions verified with both renderers.
composition.animation.required = ["v"];
close(composition.animation, {
  v: { enum: ["5.5.2", "5.5.7", "5.7.0", "5.7.1", "5.7.4"] },
  mn: text,
  meta: { type: "object" },
  ddd: zero,
});
// Replace the original unions so Ajv can omit the unreachable asset,
// slot and mask validators from the browser bundle.
const emptyList = { type: "array", maxItems: 0 };
Object.assign(composition.animation.allOf[1].properties, {
  slots: false,
  assets: emptyList,
});
layers["visual-layer"].allOf[1].properties.masksProperties = emptyList;
helpers["slottable-object"].properties.sid = false;
// lottie_light_canvas subtracts st for visibility, reads radius and traverses
// group contents directly, even though these fields are optional in the spec.
layers.layer.allOf[1].required.push("st");
shapes.rectangle.allOf[1].required.push("r");
shapes.group.allOf[1].required.push("it");
shapes.transform.required = ["o"];
const fixed = (value) => ({
  type: "object",
  additionalProperties: false,
  required: ["a", "k"],
  properties: {
    a: zero,
    k: Array.isArray(value)
      ? {
          type: "array",
          minItems: value.length,
          maxItems: value.length,
          prefixItems: value.map((item) => ({ const: item })),
        }
      : { const: value },
    ix: integer,
    l: integer,
  },
});
schema.$defs.fixedZero = fixed(0);
const fixedZero = { $ref: "#/$defs/fixedZero" };
helpers.transform.allOf[0].properties.sk = fixedZero;
helpers.transform.allOf[0].properties.sa = fixedZero;
helpers.transform.allOf[0].dependentRequired = { sk: ["sa"], sa: ["sk"] };

const restrict = (category, union, accepted, fields) => {
  const definitions = schema.$defs[category];
  definitions[union].oneOf = accepted.map((name) => {
    close(definitions[name], fields);
    return {
      $ref: `#/$defs/${category}/${name}`,
    };
  });
};
restrict("layers", "all-layers", ["solid-layer", "shape-layer"], {
  ...metadata,
  ddd: { enum: [0, 1] },
  bm: zero,
  ao: zero,
  parent: false,
  st: number,
  sr: { const: 1 },
  tt: false,
  tp: false,
  hasMask: { const: false },
});
restrict(
  "shapes",
  "all-graphic-elements",
  ["ellipse", "fill", "group", "path", "rectangle", "stroke", "transform"],
  { ...metadata, bm: zero, cix: integer }
);

// The verified stroke profile uses round caps and joins, without dashes.
shapes.stroke.required = ["lc", "lj"];
Object.assign(shapes.stroke.properties, {
  d: false,
  ml2: false,
});
shapes.stroke.allOf.push({
  anyOf: [
    { properties: { lc: { const: 2 }, lj: { const: 2 } } },
    { required: ["w", "o"], properties: { w: fixedZero, o: fixedZero } },
  ],
});

// Close composed schemas at the point of use, after allOf has contributed
// its properties. Split positions legitimately have x and y, expressions do not.
const layerTransform = layers["visual-layer"].allOf[1].properties.ks;
close(layerTransform, {
  rx: fixedZero,
  ry: fixedZero,
  rz: fixedZero,
  or: fixed([0, 0, 0]),
});
layers["visual-layer"].allOf.push({
  if: { required: ["ddd"], properties: { ddd: { const: 1 } } },
  then: {
    properties: {
      ks: {
        required: ["rx", "ry", "rz", "or", "a", "s", "p"],
        properties: {
          r: false,
          p: {
            required: ["s", "x", "y"],
            properties: { s: { const: true }, z: false },
          },
          a: {
            properties: {
              a: zero,
              k: { minItems: 2, maxItems: 3, prefixItems: [{}, {}, zero] },
            },
          },
          s: {
            if: { properties: { a: zero } },
            then: {
              properties: {
                k: {
                  minItems: 2,
                  maxItems: 3,
                  prefixItems: [{}, {}, { const: 100 }],
                },
              },
            },
            else: {
              properties: {
                k: {
                  items: { properties: { s: { minItems: 2, maxItems: 2 } } },
                },
              },
            },
          },
        },
      },
    },
  },
  else: {
    properties: {
      ks: { properties: { rx: false, ry: false, rz: false, or: false } },
    },
  },
});
close(values.bezier);
values.vector.minItems = 1;

// Lightweight indexes a 2D tangent pair for every vertex. Restrict paths
// to the static variant because topology can change between keyframes.
properties["bezier-property"].oneOf[1] = false;
const vertices = { $data: "1/v/length" };
for (const key of ["i", "o", "v"]) {
  const points = values.bezier.properties[key];
  points.items.minItems = 2;
  if (key === "v") {
    points.minItems = 1;
  } else {
    points.minItems = points.maxItems = vertices;
  }
}

// Lightweight reads the easing handles as either four numbers or four arrays.
// Single-item arrays give all dimensions the same easing curve.
schema.$defs.timed = {
  anyOf: [
    { required: ["h"], properties: { h: { const: 1 }, i: false, o: false } },
    ...["number", "array"].map((type) => {
      const coordinate = { type, maxItems: 1 };
      const handle = { properties: { x: coordinate, y: coordinate } };
      return { required: ["i", "o"], properties: { i: handle, o: handle } };
    }),
  ],
};
const timed = { $ref: "#/$defs/timed" };
const terminal = { properties: { h: false, i: false, o: false } };
// A final keyframe needs no outgoing timing. Recognize it only in short
// sequences, with the original items schema still checking every value.
schema.$defs.keyframeTiming = {
  minItems: 2,
  anyOf: [
    { items: timed },
    ...[2, 3, 4, 5, 6].map((length) => ({
      prefixItems: [...Array(length - 1).fill(timed), terminal],
      items: false,
    })),
  ],
};
for (const name of ["scalar", "vector", "color", "position"]) {
  const property = properties[name + "-property"];
  property.required = ["a", "k"];
  const [fixed, animated] = property.oneOf;
  animated.properties.k.$ref = "#/$defs/keyframeTiming";
  if (name === "scalar") {
    animated.properties.k.items.properties = { s: { maxItems: 1 } };
  } else if (name === "vector" || name === "position") {
    fixed.properties.k.minItems = 2;
    animated.properties.k.items.properties = { s: { minItems: 2 } };
  }
}
// Closing the shared vector keyframe also excludes spatial tangents from
// position keyframes. Lightweight follows a separate interpolation path for them.
for (const [name, node] of Object.entries(properties)) {
  if (name !== "base-keyframe") {
    close(node, { ix: integer, l: integer });
  }
}
properties["position-property"].properties.s = { const: false };

const ajv = new Ajv2020({
  $data: true,
  strict: false,
  ownProperties: true,
  validateFormats: false,
  inlineRefs: false,
  messages: false,
  code: { source: true, esm: true, optimize: 2 },
});
const code = standalone(ajv, ajv.compile(schema));
const license = await readFile(new URL("../COPYING", specs), "utf8");
const { code: output } = await transform(code, {
  format: "esm",
  minify: true,
  banner: `// Generated by scripts/generate-lottie-validator.mjs.\n/*! ${license.trim()} */`,
});
const directory = new URL("../src/__generated__/", import.meta.url);
for (const [name, content] of [
  ["lottie-validator.js", output],
  [
    "lottie-validator.d.ts",
    `// Generated by scripts/generate-lottie-validator.mjs.
declare const supportsLightweight: {
  (data: unknown): boolean;
  errors:
    | {
        instancePath: string;
        keyword: string;
        params: Record<string, unknown>;
      }[]
    | null;
};
export default supportsLightweight;
`,
  ],
]) {
  const file = new URL(name, directory);
  if (process.argv.includes("--check")) {
    if ((await readFile(file, "utf8")) !== content) {
      throw new Error(`${name} is stale. Run pnpm generate:lottie.`);
    }
  } else {
    await writeFile(file, content);
  }
}
