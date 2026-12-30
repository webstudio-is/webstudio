import { describe, expect, test } from "vitest";
import { applyBuilderNamespacePatches } from "../state/patch";
import { getContentModeCapabilities } from "./content-mode-capabilities";
import { applyContentModeTransaction } from "./content-mode-permissions";
import {
  blockComponent,
  contentBlockSourceProp,
  encodeDataSourceVariable,
  type Asset,
  type Instance,
  type Prop,
} from "@webstudio-is/sdk";
import {
  bindProps,
  clonePropForInstance,
  createPropDeletePayload,
  createPropBindingFromInput,
  createStartingPropValueFromMeta,
  createPropRenamePayload,
  createPropUpsertPayload,
  createValidatedPropBindingFromInput,
  createValidatedPropValueFromInput,
  createPropValue,
  deleteProps,
  getDefaultPropMetaForType,
  getPropDeletePlan,
  getPropIdsToDelete,
  getPropValueErrors,
  isPrimitiveValue,
  propBindingInput,
  propUpdatesInput,
  propValueInput,
  replacePropText,
  showAttributeMeta,
  updateProps,
  validatePrimitiveValue,
} from "./props";
import { evaluateExpressionSync, findAvailableVariables } from "./data";
import { findProp } from "./prop-utils";
import { executeBuilderRuntimeOperation } from "./registry";
import type { BuilderRuntimeMutation } from "./mutation";

const image: Instance = {
  type: "instance",
  id: "image-id",
  component: "Image",
  children: [],
};

const prop = (name: string, overrides: Partial<Prop> = {}): Prop =>
  ({
    id: `${name}-id`,
    instanceId: image.id,
    name,
    type: "string",
    value: "",
    ...overrides,
  }) as Prop;

test("validates only prop replacements selected by the limit", () => {
  const jsonLd: Instance = {
    type: "instance",
    id: "json-ld",
    component: "JsonLd",
    children: [],
  };
  const result = replacePropText(
    {
      instances: new Map([
        [image.id, image],
        [jsonLd.id, jsonLd],
      ]),
      props: new Map([
        ["first", prop("title", { id: "first", value: "old" })],
        [
          "second",
          {
            id: "second",
            instanceId: jsonLd.id,
            name: "code",
            type: "string",
            value: '{"name":"old"}',
          } satisfies Prop,
        ],
      ]),
    },
    {
      find: "old",
      replace: '"',
      match: "substring",
      limit: 1,
    },
    { createId: () => "unused" }
  );

  expect(result).toMatchObject({
    result: {
      changedCount: 1,
      matchingPropCount: 2,
      truncated: true,
      matches: [{ propId: "first", before: "old", after: '"' }],
    },
  });
});

test("does not invalidate props when text replacement finds no matches", () => {
  const result = replacePropText(
    {
      instances: new Map([[image.id, image]]),
      props: new Map([
        ["title", prop("title", { id: "title", value: "Existing" })],
      ]),
    },
    {
      find: "Not present",
      replace: "Replacement",
      match: "substring",
      limit: 100,
    },
    { createId: () => "unused" }
  );

  expect(result.payload).toEqual([]);
  expect(result.invalidatesNamespaces).toEqual([]);
  expect(result.result).toMatchObject({
    changedCount: 0,
    matchingPropCount: 0,
  });
});

test.each(["Image", "Lottie", "Rive"])(
  "keeps %s Alt when replacing an older shadowed source",
  (component) => {
    const instance = { ...image, component };
    const props = new Map<string, Prop>([
      ["old", prop("src", { id: "old", value: "old" })],
      ["current", prop("src", { id: "current", value: "current" })],
      ["alt", prop("alt", { id: "alt", value: "Current description" })],
    ]);
    const mutation = replacePropText(
      { instances: new Map([[instance.id, instance]]), props },
      { find: "old", replace: "new", match: "exact", names: ["src"], limit: 1 },
      { createId: () => "unused" }
    );
    const updated = applyBuilderNamespacePatches(
      props,
      mutation.payload[0].patches
    );
    expect(updated.get("alt")?.value).toBe("Current description");
  }
);

test.each(["Image", "Lottie", "Rive"])(
  "clears %s Alt when a source and only a shadowed Alt match",
  (component) => {
    const instance = { ...image, component };
    const props = new Map<string, Prop>([
      ["src", prop("src", { id: "src", value: "old" })],
      ["old-alt", prop("alt", { id: "old-alt", value: "old" })],
      [
        "current-alt",
        prop("alt", { id: "current-alt", value: "Current description" }),
      ],
    ]);
    const mutation = replacePropText(
      { instances: new Map([[instance.id, instance]]), props },
      {
        find: "old",
        replace: "new",
        match: "exact",
        names: ["src", "alt"],
        limit: 2,
      },
      { createId: () => "unused" }
    );
    const updated = applyBuilderNamespacePatches(
      props,
      mutation.payload[0].patches
    );
    expect(updated.get("src")?.value).toBe("new");
    expect(updated.get("current-alt")).toBeUndefined();
  }
);

test("rejects client-supplied prop ids on prop upsert inputs", () => {
  expect(
    propValueInput.safeParse({
      propId: "client-prop-id",
      instanceId: "instance-id",
      name: "title",
      type: "string",
      value: "Title",
    }).success
  ).toBe(false);
  expect(
    propBindingInput.safeParse({
      propId: "client-prop-id",
      instanceId: "instance-id",
      name: "title",
      binding: { type: "expression", value: "title" },
    }).success
  ).toBe(false);
});

describe("findProp", () => {
  test("finds a prop by instance id and name", () => {
    expect(findProp([prop("src")], image.id, "src")?.id).toBe("src-id");
    expect(findProp([prop("src")], "other-id", "src")).toBeUndefined();
  });
});

test("defines show attribute metadata in runtime", () => {
  expect(showAttributeMeta).toMatchObject({
    label: "Show",
    required: false,
    control: "boolean",
    type: "boolean",
    defaultValue: true,
  });
});

describe("createPropValue", () => {
  test("creates props through the sdk schema", () => {
    expect(
      createPropValue({
        id: "prop-id",
        instanceId: "instance-id",
        name: "label",
        type: "string",
        value: "Label",
      })
    ).toEqual({
      id: "prop-id",
      instanceId: "instance-id",
      name: "label",
      type: "string",
      value: "Label",
    });
  });

  test("rejects invalid prop values", () => {
    expect(() =>
      createPropValue({
        id: "prop-id",
        instanceId: "instance-id",
        name: "visible",
        type: "boolean",
        value: "not boolean",
      })
    ).toThrow();
  });
});

describe("primitive expression results", () => {
  test("accepts values that can be saved into primitive controls", () => {
    expect(isPrimitiveValue("text")).toBe(true);
    expect(isPrimitiveValue(1)).toBe(true);
    expect(isPrimitiveValue(false)).toBe(true);
    expect(isPrimitiveValue(null)).toBe(true);
    expect(isPrimitiveValue(undefined)).toBe(true);
  });

  test("rejects values that cannot be saved into primitive controls", () => {
    expect(isPrimitiveValue({})).toBe(false);
    expect(isPrimitiveValue([])).toBe(false);
    expect(isPrimitiveValue(() => undefined)).toBe(false);
    expect(isPrimitiveValue(Symbol("value"))).toBe(false);
  });

  test("formats a field-specific validation message", () => {
    expect(validatePrimitiveValue({}, "Title")).toBe(
      "Title expects a primitive value (string, number, boolean, null, or undefined), not an object, array, or function"
    );
    expect(validatePrimitiveValue("ok", "Title")).toBeUndefined();
  });
});

describe("prop input creators", () => {
  test("parse prop value and binding inputs used by the API", () => {
    expect(
      propValueInput.parse({
        instanceId: "instance-id",
        name: "label",
        type: "string",
        value: "Label",
      })
    ).toEqual({
      instanceId: "instance-id",
      name: "label",
      type: "string",
      value: "Label",
    });

    expect(
      propBindingInput.parse({
        instanceId: "instance-id",
        name: "value",
        binding: { type: "expression", value: "system.search.value" },
      })
    ).toEqual({
      instanceId: "instance-id",
      name: "value",
      binding: { type: "expression", value: "system.search.value" },
    });
  });

  test("reject invalid prop input types", () => {
    expect(() =>
      propValueInput.parse({
        instanceId: "instance-id",
        name: "label",
        type: "invalid",
        value: "Label",
      })
    ).toThrow();

    expect(() =>
      propBindingInput.parse({
        instanceId: "instance-id",
        name: "value",
        binding: { type: "string", value: "Label" },
      })
    ).toThrow();

    expect(() =>
      propValueInput.parse({
        instanceId: "instance-id",
        name: "label",
        type: "expression",
        value: "invalid {",
      })
    ).toThrow();

    expect(() =>
      propBindingInput.parse({
        instanceId: "instance-id",
        name: "value",
        binding: { type: "expression", value: "invalid {" },
      })
    ).toThrow();
  });

  test("rejects definitely non-object expressions bound to the style prop", () => {
    for (const value of [
      '"color: " + themeColor',
      "42",
      "true",
      "null",
      "[]",
    ]) {
      expect(() =>
        propBindingInput.parse({
          instanceId: "instance-id",
          name: "style",
          binding: { type: "expression", value },
        })
      ).toThrow("must evaluate to an object");
    }
    expect(() =>
      propBindingInput.parse({
        instanceId: "instance-id",
        name: "style",
        binding: {
          type: "expression",
          value: "{ color: themeColor }",
        },
      })
    ).not.toThrow();
  });

  test("reports malformed prop update batch items by index", () => {
    const result = propUpdatesInput.safeParse({
      updates: [
        {
          instanceId: "textarea-1",
          name: "placeholder",
          type: "string",
          value: "Describe your project",
        },
        {
          instanceId: "textarea-2",
          name: "placeholder",
          type: "string",
          value: { text: "Describe your project" },
        },
        {
          instanceId: "textarea-3",
          name: "placeholder",
          type: "boolean",
          value: "Describe your project",
        },
      ],
    });

    expect(result.success).toBe(false);
    if (result.success === false) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["updates", 1, "value"],
            message: expect.stringContaining("expected string"),
          }),
          expect.objectContaining({
            path: ["updates", 2, "value"],
            message: expect.stringContaining("expected boolean"),
          }),
        ])
      );
    }
  });

  test("creates prop values and bindings from input", () => {
    expect(
      createPropBindingFromInput({
        id: "prop-id",
        instanceId: "instance-id",
        name: "value",
        binding: { type: "expression", value: "value" },
      })
    ).toEqual({
      id: "prop-id",
      instanceId: "instance-id",
      name: "value",
      type: "expression",
      value: "value",
      mode: "read",
    });
  });
});

describe("validated prop input creators", () => {
  test("create valid prop values and bindings", () => {
    expect(
      createValidatedPropValueFromInput(
        {
          instanceId: "instance-id",
          name: "label",
          type: "string",
          value: "Label",
        },
        () => "prop-id"
      )
    ).toEqual({
      success: true,
      prop: {
        id: "prop-id",
        instanceId: "instance-id",
        name: "label",
        type: "string",
        value: "Label",
      },
    });

    expect(
      createValidatedPropBindingFromInput(
        {
          instanceId: "instance-id",
          name: "value",
          binding: { type: "parameter", value: "param" },
        },
        () => "prop-id"
      )
    ).toEqual({
      success: true,
      prop: {
        id: "prop-id",
        instanceId: "instance-id",
        name: "value",
        type: "parameter",
        value: "param",
      },
    });
  });

  test("return expression errors without creating props", () => {
    expect(
      createValidatedPropValueFromInput({
        instanceId: "instance-id",
        name: "value",
        type: "expression",
        value: "invalid {",
      })
    ).toEqual({
      success: false,
      errors: expect.arrayContaining([expect.any(String)]),
    });

    expect(
      createValidatedPropBindingFromInput({
        instanceId: "instance-id",
        name: "value",
        binding: { type: "expression", value: "invalid {" },
      })
    ).toEqual({
      success: false,
      errors: expect.arrayContaining([expect.any(String)]),
    });
  });
});

describe("clonePropForInstance", () => {
  test("clones prop with new prop and instance ids", () => {
    expect(
      clonePropForInstance({
        prop: prop("title", { value: "Title" }),
        propId: "new-prop",
        instanceId: "new-instance",
      })
    ).toEqual({
      id: "new-prop",
      instanceId: "new-instance",
      name: "title",
      type: "string",
      value: "Title",
    });
  });
});

describe("createPropUpsertPayload", () => {
  test("creates add and replace patches", () => {
    const nextExisting = prop("src", { id: "incoming-src-id", value: "next" });
    const nextNew = prop("alt", { id: "alt-id", value: "Alt" });

    expect(
      createPropUpsertPayload({
        instances: new Map([[image.id, image]]),
        props: [prop("src", { value: "prev" })],
        nextProps: [nextExisting, nextNew],
      })
    ).toEqual({
      propIds: ["src-id", "alt-id"],
      payload: [
        {
          namespace: "props",
          patches: [
            {
              op: "replace",
              path: ["src-id"],
              value: { ...nextExisting, id: "src-id" },
            },
            { op: "add", path: ["alt-id"], value: nextNew },
          ],
        },
      ],
    });
  });

  test("removes duplicate props with the same instance and name", () => {
    const nextProp = prop("src", { id: "src-id", value: "next" });

    expect(
      createPropUpsertPayload({
        instances: new Map([[image.id, image]]),
        props: [
          prop("src", { id: "src-id", value: "prev" }),
          prop("src", { id: "duplicate-src-id", value: "duplicate" }),
        ],
        nextProps: [nextProp],
      })
    ).toEqual({
      propIds: ["src-id"],
      payload: [
        {
          namespace: "props",
          patches: [
            { op: "remove", path: ["duplicate-src-id"] },
            { op: "replace", path: ["src-id"], value: nextProp },
          ],
        },
      ],
    });
  });
});

describe("updateProps", () => {
  test("requires object paths and markers to be literal values", () => {
    const rive = { ...image, component: "Rive" };
    const state = {
      instances: new Map([[rive.id, rive]]),
      props: new Map<string, Prop>(),
    };
    const context = { createId: () => crypto.randomUUID() };
    for (const name of ["modelProperties-a-path", "modelProperties-a-object"]) {
      expect(() =>
        bindProps(
          state,
          {
            bindings: [
              {
                instanceId: rive.id,
                name,
                binding: { type: "expression", value: '["price"]' },
              },
            ],
          },
          context
        )
      ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    }
    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: rive.id,
              name: "modelProperties-a-path",
              type: "string",
              value: "price",
            },
          ],
        },
        context
      )
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: rive.id,
              name: "modelProperties-a-path",
              type: "string[]",
              value: ["price"],
            },
          ],
        },
        context
      )
    ).not.toThrow();
  });
  test("rejects object values that overlap configured nested properties", () => {
    const rive = { ...image, component: "Rive" };
    const state = {
      instances: new Map([[rive.id, rive]]),
      props: new Map<string, Prop>([
        [
          "child-path",
          prop("modelProperties-child-path", {
            id: "child-path",
            type: "string[]",
            value: ["apple", "price"],
          }),
        ],
        [
          "child-value",
          prop("modelProperties-child-value", {
            id: "child-value",
            type: "number",
            value: 10,
          }),
        ],
      ]),
    };
    const update = (updates: Parameters<typeof updateProps>[1]["updates"]) =>
      updateProps(state, { updates }, { createId: () => crypto.randomUUID() });
    expect(() =>
      update([
        {
          instanceId: rive.id,
          name: "modelProperties",
          type: "json",
          value: {},
        },
      ])
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      bindProps(
        state,
        {
          bindings: [
            {
              instanceId: rive.id,
              name: "modelProperties",
              binding: { type: "expression", value: "prices.apple" },
            },
          ],
        },
        { createId: () => crypto.randomUUID() }
      )
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      update([
        {
          instanceId: rive.id,
          name: "modelProperties-parent-path",
          type: "string[]",
          value: ["apple"],
        },
        {
          instanceId: rive.id,
          name: "modelProperties-parent-value",
          type: "json",
          value: {},
        },
      ])
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      update([
        {
          instanceId: rive.id,
          name: "modelProperties-other-path",
          type: "string[]",
          value: ["apple", "price"],
        },
      ])
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      update([
        {
          instanceId: rive.id,
          name: "modelProperties-parent-path",
          type: "string[]",
          value: ["apple"],
        },
        {
          instanceId: rive.id,
          name: "modelProperties-parent-object",
          type: "boolean",
          value: true,
        },
      ])
    ).not.toThrow();
    state.props.set(
      "parent",
      prop("modelProperties", {
        id: "parent",
        type: "expression",
        value: "prices",
      })
    );
    expect(() =>
      update([
        {
          instanceId: rive.id,
          name: "modelProperties-child-value",
          type: "number",
          value: 20,
        },
      ])
    ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(() =>
      update([
        { instanceId: rive.id, name: "title", type: "string", value: "ok" },
      ])
    ).not.toThrow();
  });

  test("does not mistake hyphenated row IDs for another conflicting row", () => {
    const rive = { ...image, component: "Rive" };
    const state = {
      instances: new Map([[rive.id, rive]]),
      props: new Map<string, Prop>([
        [
          "a",
          prop("modelProperties-a-path", {
            id: "a",
            type: "string[]",
            value: ["price"],
          }),
        ],
        [
          "b",
          prop("modelProperties-b-path", {
            id: "b",
            type: "string[]",
            value: ["price"],
          }),
        ],
        [
          "a-b",
          prop("modelProperties-a-b-path", {
            id: "a-b",
            type: "string[]",
            value: ["color"],
          }),
        ],
      ]),
    };
    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: rive.id,
              name: "modelProperties-a-b-value",
              type: "string",
              value: "red",
            },
          ],
        },
        { createId: () => crypto.randomUUID() }
      )
    ).not.toThrow();
  });
  test.each([
    ["Image", "src", "image", "png", true, true],
    ["Image", "src", "video", "mp4", false, false],
    ["Image", "src", "file", "txt", false, false],
    ["Image", "src", "file", "png", true, false],
    ["Image", "width", "file", "txt", false, false],
    ["Image", "height", "video", "mp4", false, false],
    ["Image", "alt", "file", "png", false, false],
    ["Image", "width", "image", "png", true, false],
    ["Lottie", "src", "file", "json", true, true],
    ["Lottie", "src", "file", "lottie", true, true],
    ["Lottie", "src", "file", "txt", false, false],
    ["Video", "src", "video", "mp4", true, false],
    // Video's current accept list contains unsupported extensions and the
    // shared picker matcher falls back to allowing all assets.
    ["Video", "src", "image", "png", true, false],
    ["Image", "data-download", "file", "txt", true, false],
  ] as const)(
    "%s %s enforces picker constraints for %s/%s",
    (component, name, type, format, allowed, linksMetadata) => {
      const asset: Asset = {
        id: "asset",
        projectId: "project",
        name: `asset.${format}`,
        format,
        size: 100,
        createdAt: "",
        description: "Description",
        ...(type === "file"
          ? { type, meta: {} }
          : { type, meta: { width: 120, height: 80 } }),
      };
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map<string, Prop>(),
        assets: new Map([[asset.id, asset]]),
      };
      const before = structuredClone(state);
      let id = 0;
      const run = () =>
        updateProps(
          state,
          {
            updates: [
              {
                instanceId: image.id,
                name: "title",
                type: "string",
                value: "New title",
              },
              { instanceId: image.id, name, type: "asset", value: asset.id },
            ],
          },
          { createId: () => `new-${id++}` }
        );
      if (allowed) {
        const result = run();
        const next = applyBuilderNamespacePatches(
          state.props,
          result.payload[0].patches
        );
        expect([...next.values()].map(({ name }) => name)).toEqual(
          linksMetadata
            ? component === "Image"
              ? ["title", name, "width", "height", "alt"]
              : ["title", name, "alt"]
            : ["title", name]
        );
        expect(findProp(next.values(), image.id, name)).toMatchObject({
          type: "asset",
          value: asset.id,
        });
      } else {
        expect(run).toThrow(expect.objectContaining({ code: "BAD_REQUEST" }));
      }
      expect(state).toEqual(before);
    }
  );

  test("does not apply asset-picker constraints to manually entered URLs", () => {
    const state = {
      instances: new Map([[image.id, image]]),
      props: new Map<string, Prop>(),
    };
    const result = updateProps(
      state,
      {
        updates: [
          {
            instanceId: image.id,
            name: "src",
            type: "string",
            value: "https://example.com/dynamic-image",
          },
        ],
      },
      { createId: () => "src" }
    );
    expect([
      ...applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      ).values(),
    ]).toEqual([
      {
        id: "src",
        instanceId: image.id,
        name: "src",
        type: "string",
        value: "https://example.com/dynamic-image",
      },
    ]);
  });

  test("coalescing reads a large rejected batch only linearly", () => {
    let reads = 0;
    const updates = Array.from({ length: 200 }, (_, index) => ({
      get instanceId() {
        reads += 1;
        return "missing";
      },
      name: `prop-${index}`,
      type: "string" as const,
      value: "value",
    }));
    expect(() =>
      updateProps(
        { instances: new Map([[image.id, image]]), props: new Map() },
        { updates },
        { createId: () => "unused" }
      )
    ).toThrow();
    expect(reads).toBeLessThanOrEqual(updates.length * 3);
  });

  test("coalesces by instance and property without merging unrelated updates", () => {
    const other = { ...image, id: "other", component: "Link" };
    const existing = prop("title", { value: "Original" });
    const state = {
      instances: new Map([
        [image.id, image],
        [other.id, other],
      ]),
      props: new Map([[existing.id, existing]]),
    };
    const updates = [
      {
        instanceId: image.id,
        name: "title",
        type: "string" as const,
        value: "Discarded",
      },
      {
        instanceId: other.id,
        name: "title",
        type: "string" as const,
        value: "Other",
      },
      {
        instanceId: image.id,
        name: "alt",
        type: "string" as const,
        value: "Discarded alt",
      },
      {
        instanceId: image.id,
        name: "title",
        type: "string" as const,
        value: "Final",
      },
      {
        instanceId: image.id,
        name: "alt",
        type: "string" as const,
        value: "Final alt",
      },
    ];
    const original = structuredClone({ state, updates });
    let id = 0;
    const result = updateProps(
      state,
      { updates },
      { createId: () => `new-${id++}` }
    );
    const next = applyBuilderNamespacePatches(
      state.props,
      result.payload[0].patches
    );
    expect([...next.values()]).toEqual([
      { ...existing, value: "Final" },
      {
        id: "new-0",
        instanceId: other.id,
        name: "title",
        type: "string",
        value: "Other",
      },
      {
        id: "new-1",
        instanceId: image.id,
        name: "alt",
        type: "string",
        value: "Final alt",
      },
    ]);
    expect(result.result.propIds).toEqual(["new-0", existing.id, "new-1"]);
    expect(id).toBe(2);
    expect({ state, updates }).toEqual(original);
  });

  test.each(["Image", "Video", "Lottie"])(
    "coalesces new %s sources before assigning IDs",
    (component) => {
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map<string, Prop>(),
      };
      let id = 0;
      const result = updateProps(
        state,
        {
          updates: ["first", "last"].map((value) => ({
            instanceId: image.id,
            name: "src",
            type: "asset" as const,
            value,
          })),
        },
        { createId: () => `new-${id++}` }
      );
      const next = applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      );
      expect(
        [...next.values()].map(({ name, value }) => ({ name, value }))
      ).toEqual(
        (component === "Image"
          ? ["src", "width", "height", "alt"]
          : component === "Lottie"
            ? ["src", "alt"]
            : ["src"]
        ).map((name) => ({ name, value: "last" }))
      );
      expect(id).toBe(next.size);
      expect(
        applyContentModeTransaction({
          capabilities: getContentModeCapabilities({
            ...state,
            contentRootIds: new Set([image.id]),
            styleSources: new Map(),
            metas: new Map([
              [
                component,
                {
                  props: {
                    src: {
                      type: "string",
                      control: "file",
                      required: false,
                      contentMode: true,
                    },
                  },
                },
              ],
            ]),
          }),
          transaction: result,
          scope: "text-and-props",
        }).success
      ).toBe(true);
    }
  );

  test.each(["Image", "Video"])(
    "links %s metadata to the last source in a batch",
    (component) => {
      const existing = [
        prop("src"),
        prop("width"),
        prop("height"),
        prop("alt"),
      ];
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map(existing.map((prop) => [prop.id, prop])),
      };
      for (const type of ["asset", "string"] as const) {
        const result = updateProps(
          state,
          {
            updates: [
              {
                instanceId: image.id,
                name: "src",
                type: "asset",
                value: "first",
              },
              { instanceId: image.id, name: "src", type, value: "last" },
            ],
          },
          { createId: () => "unused" }
        );
        const next = applyBuilderNamespacePatches(
          state.props,
          result.payload[0].patches
        );
        expect([...next.values()]).toEqual(
          existing
            .filter(
              (prop) =>
                !(
                  component === "Image" &&
                  type === "string" &&
                  prop.name === "alt"
                )
            )
            .map((prop) =>
              prop.name === "src" || (component === "Image" && type === "asset")
                ? { ...prop, type, value: "last" }
                : prop
            )
        );
      }
    }
  );

  test.each(
    ["Image", "Video", "Lottie"].flatMap((component) =>
      ([undefined, "expression", "resource", "parameter"] as const).map(
        (bound) => ({ component, bound })
      )
    )
  )(
    "updates $component Alt and preserves dimension bindings: $bound",
    ({ component, bound }) => {
      const existing = [
        prop("src"),
        prop(
          "width",
          bound
            ? { type: bound, value: "post.width", required: true }
            : { type: "number", value: 100, required: true }
        ),
        prop("height", { type: "number", value: 200 }),
        prop("alt", bound ? { type: bound, value: "post.alt" } : {}),
      ];
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map(existing.map((prop) => [prop.id, prop])),
      };
      const result = updateProps(
        state,
        {
          updates: [
            {
              instanceId: image.id,
              name: "src",
              type: "asset",
              value: "new-asset",
            },
          ],
        },
        { createId: () => "unused" }
      );
      const next = applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      );
      const linked =
        component === "Image"
          ? ["width", "height", "alt"]
          : component === "Lottie"
            ? ["alt"]
            : [];
      expect([...next.values()]).toEqual(
        existing.map((prop) =>
          prop.name === "src" ||
          (linked.includes(prop.name) &&
            !(bound !== undefined && prop.name === "width"))
            ? { ...prop, type: "asset", value: "new-asset" }
            : prop
        )
      );
      expect([...state.props.values()]).toEqual(existing);
      for (const payload of [
        result.payload.map((change) => ({
          ...change,
          patches: [...change.patches].reverse(),
        })),
        result.payload.flatMap((change) =>
          [...change.patches]
            .reverse()
            .map((patch) => ({ namespace: change.namespace, patches: [patch] }))
        ),
      ]) {
        const authorized = applyContentModeTransaction({
          capabilities: getContentModeCapabilities({
            ...state,
            contentRootIds: new Set([image.id]),
            styleSources: new Map(),
            metas: new Map([
              [
                component,
                {
                  props: {
                    src: {
                      type: "string",
                      control: "file",
                      required: false,
                      contentMode: true,
                    },
                    alt: {
                      type: "string",
                      control: "text",
                      required: false,
                      contentMode: true,
                    },
                  },
                },
              ],
            ]),
          }),
          transaction: {
            payload,
          },
          scope: "text-and-props",
        });
        // Content editors cannot replace a design-only Alt binding.
        expect(authorized.success).toBe(
          bound === undefined || component === "Video"
        );
        if (authorized.success) {
          expect(authorized.capabilities.props).toEqual(next);
        }
      }
    }
  );

  test.each(["Image", "Lottie", "Rive"])(
    "only resets %s Alt when the final source changes and no Alt is supplied",
    (component) => {
      const source = prop("src", { type: "asset", value: "old" });
      const alt = prop("alt", { value: "Existing override" });
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map([
          [source.id, source],
          [alt.id, alt],
        ]),
      };
      const target = { instanceId: image.id, name: "src" };
      const url = {
        ...target,
        type: "string" as const,
        value: "https://example.com/new",
      };
      const run = (updates: Parameters<typeof updateProps>[1]["updates"]) => {
        let id = 0;
        const result = updateProps(
          state,
          { updates },
          { createId: () => `new-${id++}` }
        );
        return applyBuilderNamespacePatches(
          state.props,
          result.payload[0].patches
        ).get(alt.id);
      };
      expect
        .soft(run([url, { ...target, type: "asset", value: "old" }]))
        .toEqual(alt);
      expect(run([{ ...url, name: "alt", value: "" }, url])).toEqual({
        ...alt,
        value: "",
      });
      expect(run([url])).toBeUndefined();
      const current = prop("src", {
        type: "asset",
        value: "latest",
        id: "latest",
      });
      state.props.set(current.id, current);
      expect
        .soft(run([{ ...target, type: "asset", value: "latest" }]))
        .toEqual(alt);
      expect(run([{ ...target, type: "asset", value: "old" }])).toMatchObject({
        type: "asset",
        value: "old",
      });
    }
  );

  test.each(["Image", "Lottie"])(
    "clears duplicate %s sources and Alt values on reset without affecting other instances",
    (component) => {
      const old = [
        prop("src", { type: "asset", value: "old" }),
        prop("alt", { type: "asset", value: "old" }),
        prop("src", { id: "latest-src", value: "https://example.com/latest" }),
        prop("alt", {
          id: "latest-alt",
          type: "resource",
          value: "shared",
        }),
      ];
      const other = prop("alt", {
        id: "other",
        instanceId: "other",
        type: "resource",
        value: "shared",
      });
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map([...old, other].map((item) => [item.id, item])),
      };
      const result = deleteProps(state, {
        deletions: [{ instanceId: image.id, name: "src" }],
      });
      const next = applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      );
      expect([...next.values()]).toEqual([other]);
      expect(result.payload).toHaveLength(1);
    }
  );

  test.each(["Image", "Lottie"])(
    "keeps explicit %s overrides and creates missing asset props",
    (component) => {
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map<string, Prop>(),
      };
      let id = 0;
      const result = updateProps(
        state,
        {
          updates: [
            {
              instanceId: image.id,
              name: "src",
              type: "asset",
              value: "asset",
            },
            { instanceId: image.id, name: "width", type: "number", value: 300 },
            ...(component === "Lottie"
              ? [
                  {
                    instanceId: image.id,
                    name: "alt",
                    type: "string" as const,
                    value: "Custom description",
                  },
                ]
              : []),
          ],
        },
        { createId: () => `new-${id++}` }
      );
      const next = applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      );
      expect(
        [...next.values()].map(({ name, type, value }) => ({
          name,
          type,
          value,
        }))
      ).toEqual(
        component === "Image"
          ? [
              { name: "src", type: "asset", value: "asset" },
              { name: "width", type: "number", value: 300 },
              { name: "height", type: "asset", value: "asset" },
              { name: "alt", type: "asset", value: "asset" },
            ]
          : [
              { name: "src", type: "asset", value: "asset" },
              { name: "width", type: "number", value: 300 },
              { name: "alt", type: "string", value: "Custom description" },
            ]
      );
      expect(next.size).toBe(component === "Image" ? 4 : 3);
      expect(state.props.size).toBe(0);
    }
  );

  test.each([
    {
      component: "Image",
      name: "alt",
      type: "asset" as const,
      source: prop("src"),
    },
    {
      component: "Image",
      name: "src",
      type: "string" as const,
      source: prop("src"),
    },
    {
      component: "Link",
      name: "src",
      type: "asset" as const,
      source: prop("src"),
    },
    ...(["expression", "resource", "parameter"] as const).map((type) => ({
      component: "Image",
      name: "src",
      type: "asset" as const,
      source: prop("src", { type, value: "post.image" }),
    })),
  ])(
    "only refreshes Alt on a bound source change: $component $name $type $source.type",
    ({ component, name, type, source }) => {
      const state = {
        instances: new Map([[image.id, { ...image, component }]]),
        props: new Map([[source.id, source]]),
      };
      const result = updateProps(
        state,
        { updates: [{ instanceId: image.id, name, type, value: "value" }] },
        { createId: () => "new-id" }
      );
      const next = applyBuilderNamespacePatches(
        state.props,
        result.payload[0].patches
      );
      expect(findProp(next.values(), image.id, "width")).toBeUndefined();
      expect(findProp(next.values(), image.id, "height")).toBeUndefined();
      expect(findProp(next.values(), image.id, "alt")?.value).toBe(
        name === "alt" || source.type !== "string" ? "value" : undefined
      );
    }
  );

  test("requires Content Block source lifecycle operations", () => {
    const contentBlock: Instance = {
      type: "instance",
      id: "content-block-id",
      component: blockComponent,
      children: [],
    };
    const source: Prop = {
      id: "source-id",
      instanceId: contentBlock.id,
      name: contentBlockSourceProp,
      type: "asset",
      value: "asset-id",
    };
    const state = {
      instances: new Map([[contentBlock.id, contentBlock]]),
      props: new Map([[source.id, source]]),
    };

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: contentBlock.id,
              name: contentBlockSourceProp,
              type: "asset",
              value: "next-asset-id",
            },
          ],
        },
        { createId: () => "next-source-id" }
      )
    ).toThrow("Content Block source operations");

    expect(() =>
      bindProps(
        state,
        {
          bindings: [
            {
              instanceId: contentBlock.id,
              name: contentBlockSourceProp,
              binding: { type: "expression", value: "selectedAssetId" },
            },
          ],
        },
        { createId: () => "next-source-id" }
      )
    ).toThrow("Content Block source operations");

    expect(() =>
      deleteProps(state, {
        deletions: [
          {
            instanceId: contentBlock.id,
            name: contentBlockSourceProp,
          },
        ],
      })
    ).toThrow("Content Block source operations");
  });

  test("parses CSS strings in animation action keyframes", () => {
    const input = propUpdatesInput.parse({
      updates: [
        {
          instanceId: "animation-id",
          name: "action",
          type: "animationAction",
          value: {
            type: "scroll",
            axis: "y",
            source: "closest",
            animations: [
              {
                keyframes: [
                  { offset: 0, styles: { transform: "translateX(0%)" } },
                  { offset: 1, styles: { transform: "translateX(-75%)" } },
                ],
              },
            ],
          },
        },
      ],
    });

    expect(input.updates[0].value).toEqual({
      type: "scroll",
      axis: "y",
      source: "closest",
      animations: [
        {
          timing: {},
          keyframes: [
            {
              offset: 0,
              styles: {
                transform: {
                  type: "tuple",
                  value: [
                    {
                      type: "function",
                      name: "translateX",
                      args: {
                        type: "layers",
                        value: [{ type: "unit", unit: "%", value: 0 }],
                      },
                    },
                  ],
                },
              },
            },
            {
              offset: 1,
              styles: {
                transform: {
                  type: "tuple",
                  value: [
                    {
                      type: "function",
                      name: "translateX",
                      args: {
                        type: "layers",
                        value: [{ type: "unit", unit: "%", value: -75 }],
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    });
  });

  test("allows unrelated updates on legacy invalid easing, strips final-stop easing, and rejects newly changed invalid easing", () => {
    const animInstance: Instance = {
      type: "instance",
      id: "anim-id",
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
      children: [],
    };
    const legacyProp: Prop = {
      id: "action-prop-id",
      instanceId: animInstance.id,
      name: "action",
      type: "animationAction",
      value: {
        type: "view",
        isPinned: false,
        animations: [
          {
            name: "Legacy",
            timing: { easing: "legacy-invalid-timing" },
            keyframes: [
              { offset: 0, easing: "legacy-invalid-stop", styles: {} },
              { offset: 0.5, styles: {} },
              { offset: 1, easing: "legacy-invalid-final", styles: {} },
            ],
          },
        ],
      },
    };
    const state = {
      instances: new Map([[animInstance.id, animInstance]]),
      props: new Map([[legacyProp.id, legacyProp]]),
    };

    // Unrelated edit succeeds when legacy invalid timing and stop easings are unchanged,
    // and invalid/empty final-stop easing is stripped cleanly before validation.
    const unrelatedUpdate = updateProps(
      state,
      propUpdatesInput.parse({
        updates: [
          {
            instanceId: animInstance.id,
            name: "action",
            type: "animationAction",
            value: {
              ...legacyProp.value,
              isPinned: true,
              animations: [
                {
                  ...legacyProp.value.animations[0],
                  keyframes: [
                    { offset: 0, easing: "legacy-invalid-stop", styles: {} },
                    { offset: 0.5, styles: {} },
                    { offset: 1, easing: "", styles: {} },
                  ],
                },
              ],
            },
          },
        ],
      }),
      { createId: () => "unused" }
    );
    const updatedValue = (
      unrelatedUpdate.payload[0]?.patches[0] as {
        value?: Extract<Prop, { type: "animationAction" }>;
      }
    )?.value?.value;
    expect(updatedValue?.isPinned).toBe(true);
    expect(updatedValue?.animations[0]?.timing.easing).toBe(
      "legacy-invalid-timing"
    );
    expect(updatedValue?.animations[0]?.keyframes[0]?.easing).toBe(
      "legacy-invalid-stop"
    );
    expect(updatedValue?.animations[0]?.keyframes[2]).not.toHaveProperty(
      "easing"
    );

    // Changing a stop easing to a different invalid value is rejected.
    expect(() =>
      updateProps(
        state,
        propUpdatesInput.parse({
          updates: [
            {
              instanceId: animInstance.id,
              name: "action",
              type: "animationAction",
              value: {
                ...legacyProp.value,
                animations: [
                  {
                    ...legacyProp.value.animations[0],
                    keyframes: [
                      { offset: 0, easing: "new-invalid-stop", styles: {} },
                      { offset: 0.5, styles: {} },
                      { offset: 1, styles: {} },
                    ],
                  },
                ],
              },
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(/Invalid CSS easing value "new-invalid-stop"/);

    // Duplicating a legacy invalid easing onto an additional stop is also rejected.
    expect(() =>
      updateProps(
        state,
        propUpdatesInput.parse({
          updates: [
            {
              instanceId: animInstance.id,
              name: "action",
              type: "animationAction",
              value: {
                ...legacyProp.value,
                animations: [
                  {
                    ...legacyProp.value.animations[0],
                    keyframes: [
                      { offset: 0, easing: "legacy-invalid-stop", styles: {} },
                      {
                        offset: 0.5,
                        easing: "legacy-invalid-stop",
                        styles: {},
                      },
                      { offset: 1, styles: {} },
                    ],
                  },
                ],
              },
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(/Invalid CSS easing value "legacy-invalid-stop"/);

    // Changing timing easing to a different invalid value is rejected.
    expect(() =>
      updateProps(
        state,
        propUpdatesInput.parse({
          updates: [
            {
              instanceId: animInstance.id,
              name: "action",
              type: "animationAction",
              value: {
                ...legacyProp.value,
                animations: [
                  {
                    ...legacyProp.value.animations[0],
                    timing: { easing: "steps(1, jump-none)" },
                  },
                ],
              },
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(/Invalid CSS easing value "steps\(1, jump-none\)"/);

    // Updating easing to a valid CSS easing succeeds and trims whitespace.
    const validUpdate = updateProps(
      state,
      propUpdatesInput.parse({
        updates: [
          {
            instanceId: animInstance.id,
            name: "action",
            type: "animationAction",
            value: {
              ...legacyProp.value,
              animations: [
                {
                  ...legacyProp.value.animations[0],
                  timing: { easing: " ease-out " },
                  keyframes: [
                    {
                      offset: 0,
                      easing: " cubic-bezier(0.2, 0, 0.8, 1) ",
                      styles: {},
                    },
                    { offset: 0.5, styles: {} },
                    { offset: 1, easing: "ignored-final", styles: {} },
                  ],
                },
              ],
            },
          },
        ],
      }),
      { createId: () => "unused" }
    );
    const validValue = (
      validUpdate.payload[0]?.patches[0] as {
        value?: Extract<Prop, { type: "animationAction" }>;
      }
    )?.value?.value;
    expect(validValue?.animations[0]?.timing.easing).toBe("ease-out");
    expect(validValue?.animations[0]?.keyframes[0]?.easing).toBe(
      "cubic-bezier(0.2, 0, 0.8, 1)"
    );
    expect(validValue?.animations[0]?.keyframes[2]).not.toHaveProperty(
      "easing"
    );

    // Newly authored prop with invalid final-stop easing succeeds (final-stop stripped),
    // while invalid non-final easing is rejected.
    const emptyState = {
      instances: new Map([[animInstance.id, animInstance]]),
      props: new Map<string, Prop>(),
    };
    const newWithFinalOnly = updateProps(
      emptyState,
      propUpdatesInput.parse({
        updates: [
          {
            instanceId: animInstance.id,
            name: "action",
            type: "animationAction",
            value: {
              type: "view",
              animations: [
                {
                  keyframes: [
                    { offset: 0, easing: "ease-in", styles: {} },
                    { offset: 1, easing: "not-valid-final", styles: {} },
                  ],
                },
              ],
            },
          },
        ],
      }),
      { createId: () => "new-action-id" }
    );
    const newValue = (
      newWithFinalOnly.payload[0]?.patches[0] as {
        value?: Extract<Prop, { type: "animationAction" }>;
      }
    )?.value?.value;
    expect(newValue?.animations[0]?.keyframes[1]).not.toHaveProperty("easing");

    expect(() =>
      updateProps(
        emptyState,
        propUpdatesInput.parse({
          updates: [
            {
              instanceId: animInstance.id,
              name: "action",
              type: "animationAction",
              value: {
                type: "view",
                animations: [
                  {
                    keyframes: [
                      { offset: 0, easing: "legacy-invalid-stop", styles: {} },
                      { offset: 1, styles: {} },
                    ],
                  },
                ],
              },
            },
          ],
        }),
        { createId: () => "new-action-id" }
      )
    ).toThrow(/Invalid CSS easing value "legacy-invalid-stop"/);
  });

  test("enforces animation easing transfer priority, pool isolation, former-final rules, and diagnostic ordering", () => {
    const animInstance: Instance = {
      type: "instance",
      id: "anim-edge-id",
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
      children: [],
    };
    type AnimationList = Extract<
      Extract<Prop, { type: "animationAction" }>["value"],
      { type: "view" }
    >["animations"];
    const createActionState = (id: string, animations?: AnimationList) => ({
      instances: new Map([[animInstance.id, animInstance]]),
      props: new Map<string, Prop>(
        animations === undefined
          ? []
          : [
              [
                id,
                {
                  id,
                  instanceId: animInstance.id,
                  name: "action",
                  type: "animationAction",
                  value: { type: "view", animations },
                },
              ],
            ]
      ),
    });
    const applyActionUpdate = (
      state: ReturnType<typeof createActionState>,
      animations: AnimationList
    ) =>
      updateProps(
        state,
        propUpdatesInput.parse({
          updates: [
            {
              instanceId: animInstance.id,
              name: "action",
              type: "animationAction",
              value: { type: "view", animations },
            },
          ],
        }),
        { createId: () => "unused" }
      );
    const captureError = (fn: () => unknown) => {
      try {
        fn();
      } catch (error) {
        return error;
      }
      throw new Error("Expected updateProps to throw");
    };
    const easingIssue = (path: string[], value: string, updateIndex = "0") => ({
      code: "INVALID_EASING",
      path: ["updates", updateIndex, "value", "animations", ...path],
      message: `Invalid CSS easing value "${value}"`,
      constraint: "valid_css_easing",
    });
    const stop = (offset: number, easing?: string) => ({
      offset,
      ...(easing === undefined ? {} : { easing }),
      styles: {},
    });

    // 1. Moved duplicate where a later unchanged slot retains priority (both timing and stops),
    //    whereas actually displacing the later slot transfers its single legacy occurrence.
    const duplicateState = createActionState("dup-action-id", [
      {
        timing: { easing: "ease-in" },
        keyframes: [
          stop(0, "ease-in"),
          stop(0.5, "  legacy-stop-bad  "),
          stop(1),
        ],
      },
      {
        timing: { easing: "  legacy-timing-bad  " },
        keyframes: [stop(0), stop(1)],
      },
    ]);

    expect(
      captureError(() =>
        applyActionUpdate(duplicateState, [
          {
            timing: { easing: "legacy-timing-bad" },
            keyframes: [
              stop(0, "legacy-stop-bad"),
              stop(0.5, "legacy-stop-bad"),
              stop(1),
            ],
          },
          {
            timing: { easing: "legacy-timing-bad" },
            keyframes: [stop(0), stop(1)],
          },
        ])
      )
    ).toMatchObject({
      code: "INVALID_INPUT",
      issues: [
        easingIssue(["0", "timing", "easing"], "legacy-timing-bad"),
        easingIssue(["0", "keyframes", "0", "easing"], "legacy-stop-bad"),
      ],
    });

    // Moving the legacy timing and stop easings (displacing their old slots via deletion/replacement) succeeds.
    expect(() =>
      applyActionUpdate(duplicateState, [
        {
          timing: { easing: "legacy-timing-bad" },
          keyframes: [stop(0, "legacy-stop-bad"), stop(1)],
        },
      ])
    ).not.toThrow();

    // 2. Timing-to-stop and stop-to-timing transfers are rejected (separate pools).
    const poolState = createActionState("pool-action-id", [
      {
        timing: { easing: "legacy-timing-only" },
        keyframes: [stop(0, "legacy-stop-only"), stop(1)],
      },
    ]);

    expect(
      captureError(() =>
        applyActionUpdate(poolState, [
          {
            timing: { easing: "ease-out" },
            keyframes: [stop(0, "legacy-timing-only"), stop(1)],
          },
        ])
      )
    ).toMatchObject({
      code: "INVALID_INPUT",
      issues: [
        easingIssue(["0", "keyframes", "0", "easing"], "legacy-timing-only"),
      ],
    });

    expect(
      captureError(() =>
        applyActionUpdate(poolState, [
          {
            timing: { easing: "legacy-stop-only" },
            keyframes: [stop(0, "ease-out"), stop(1)],
          },
        ])
      )
    ).toMatchObject({
      code: "INVALID_INPUT",
      issues: [easingIssue(["0", "timing", "easing"], "legacy-stop-only")],
    });

    // 3. Former-final stop becoming non-final is allowed at the same index,
    //    but never counts as transferable to a different index.
    const formerFinalState = createActionState("former-final-id", [
      {
        timing: {},
        keyframes: [stop(0), stop(1, "  legacy-former-final  ")],
      },
    ]);

    expect(() =>
      applyActionUpdate(formerFinalState, [
        {
          timing: {},
          keyframes: [stop(0), stop(0.5, "legacy-former-final"), stop(1)],
        },
      ])
    ).not.toThrow();

    expect(
      captureError(() =>
        applyActionUpdate(formerFinalState, [
          {
            timing: {},
            keyframes: [
              stop(0, "legacy-former-final"),
              stop(0.5, "ease-out"),
              stop(1),
            ],
          },
        ])
      )
    ).toMatchObject({
      code: "INVALID_INPUT",
      issues: [
        easingIssue(["0", "keyframes", "0", "easing"], "legacy-former-final"),
      ],
    });

    // 4. Exact mixed diagnostic order: all timing issues across animations first,
    //    then keyframe stop issues in (animationIndex, keyframeIndex) order,
    //    ignoring new final stops even when updateProps is called directly.
    const emptyState = createActionState("unused");
    expect(
      captureError(() =>
        updateProps(
          emptyState,
          {
            updates: [
              {
                instanceId: animInstance.id,
                name: "title",
                type: "string",
                value: "ok",
              },
              {
                instanceId: animInstance.id,
                name: "action",
                type: "animationAction",
                value: {
                  type: "view",
                  animations: [
                    {
                      timing: { easing: "bad-timing-0" },
                      keyframes: [
                        stop(0, "bad-stop-0-0"),
                        stop(0.3, "ease-out"),
                        stop(0.6, "bad-stop-0-2"),
                        stop(1, "ignored-final-0"),
                      ],
                    },
                    {
                      timing: { easing: "bad-timing-1" },
                      keyframes: [
                        stop(0, "bad-stop-1-0"),
                        stop(1, "ignored-final-1"),
                      ],
                    },
                  ],
                },
              },
            ],
          },
          { createId: () => "new-id" }
        )
      )
    ).toMatchObject({
      code: "INVALID_INPUT",
      message: 'Invalid CSS easing value "bad-timing-0"',
      issues: [
        easingIssue(["0", "timing", "easing"], "bad-timing-0", "1"),
        easingIssue(["1", "timing", "easing"], "bad-timing-1", "1"),
        easingIssue(["0", "keyframes", "0", "easing"], "bad-stop-0-0", "1"),
        easingIssue(["0", "keyframes", "2", "easing"], "bad-stop-0-2", "1"),
        easingIssue(["1", "keyframes", "0", "easing"], "bad-stop-1-0", "1"),
      ],
    });
  });

  test("persists and validates WAAPI direction, endDelay, iterationStart, and timing/keyframe composite via propUpdatesInput", () => {
    const animInstance: Instance = {
      type: "instance",
      id: "anim-waapi-id",
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
      children: [],
    };
    const state = {
      instances: new Map([[animInstance.id, animInstance]]),
      props: new Map(),
    };

    const parsedInput = propUpdatesInput.parse({
      updates: [
        {
          instanceId: animInstance.id,
          name: "action",
          type: "animationAction",
          value: {
            type: "view",
            animations: [
              {
                timing: {
                  duration: { type: "unit", value: 600, unit: "ms" },
                  endDelay: { type: "unit", value: 150, unit: "ms" },
                  direction: "alternate",
                  iterationStart: 1.5,
                  iterations: 2,
                  composite: "add",
                },
                keyframes: [
                  {
                    offset: 0,
                    easing: "ease-in",
                    composite: "replace",
                    styles: { opacity: "0" },
                  },
                  {
                    offset: 1,
                    composite: "accumulate",
                    styles: { opacity: "1" },
                  },
                ],
              },
            ],
          },
        },
      ],
    });

    const mutation = updateProps(state, parsedInput, {
      createId: () => "prop-waapi-1",
    });
    const saved = (
      mutation.payload[0]?.patches[0] as {
        value?: Extract<Prop, { type: "animationAction" }>;
      }
    )?.value?.value;
    expect(saved?.animations[0]?.timing).toEqual({
      duration: { type: "unit", value: 600, unit: "ms" },
      endDelay: { type: "unit", value: 150, unit: "ms" },
      direction: "alternate",
      iterationStart: 1.5,
      iterations: 2,
      composite: "add",
    });
    expect(saved?.animations[0]?.keyframes[0]?.composite).toBe("replace");
    expect(saved?.animations[0]?.keyframes[1]?.composite).toBe("accumulate");

    expect(
      propUpdatesInput.safeParse({
        updates: [
          {
            instanceId: animInstance.id,
            name: "action",
            type: "animationAction",
            value: {
              type: "view",
              animations: [
                {
                  timing: { iterationStart: -1 },
                  keyframes: [],
                },
              ],
            },
          },
        ],
      }).success
    ).toBe(false);

    expect(
      propUpdatesInput.safeParse({
        updates: [
          {
            instanceId: animInstance.id,
            name: "action",
            type: "animationAction",
            value: {
              type: "view",
              animations: [
                {
                  timing: { composite: "auto" },
                  keyframes: [],
                },
              ],
            },
          },
        ],
      }).success
    ).toBe(false);
  });

  test("rejects invalid HtmlEmbed code updates", () => {
    const htmlEmbed: Instance = {
      type: "instance",
      id: "embed-id",
      component: "HtmlEmbed",
      children: [],
    };

    expect(() =>
      updateProps(
        {
          instances: new Map([[htmlEmbed.id, htmlEmbed]]),
          props: new Map(),
        },
        {
          updates: [
            {
              instanceId: htmlEmbed.id,
              name: "code",
              type: "string",
              value: "<div><span></div>",
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).toThrow("Entered HTML has a validation error.");
  });

  test("validates JsonLd code updates", () => {
    const jsonLd: Instance = {
      type: "instance",
      id: "json-ld-id",
      component: "JsonLd",
      children: [],
    };
    const state = {
      instances: new Map([[jsonLd.id, jsonLd]]),
      props: new Map(),
    };

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: jsonLd.id,
              name: "code",
              type: "string",
              value: "not json",
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).toThrow("JSON-LD $: JSON-LD must be a valid JSON object or array.");

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: jsonLd.id,
              name: "code",
              type: "string",
              value: '{"@context":"https://schema.org","@type":1}',
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).toThrow('JSON-LD $["@type"]: @type must be a non-empty string');

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: jsonLd.id,
              name: "code",
              type: "json",
              value: { "@context": "https://schema.org" },
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).toThrow('JSON-LD code must use prop type "string".');

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: jsonLd.id,
              name: "code",
              type: "expression",
              value: "jsonLdData",
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).not.toThrow();

    expect(() =>
      updateProps(
        state,
        {
          updates: [
            {
              instanceId: jsonLd.id,
              name: "code",
              type: "string",
              value: '{"@context":"https://schema.org"}',
            },
          ],
        },
        { createId: () => "code-prop-id" }
      )
    ).not.toThrow();
  });

  test("allows non-html code props to use plain strings", () => {
    const codeText: Instance = {
      type: "instance",
      id: "code-text-id",
      component: "CodeText",
      children: [],
    };

    expect(
      updateProps(
        {
          instances: new Map([[codeText.id, codeText]]),
          props: new Map(),
        },
        {
          updates: [
            {
              instanceId: codeText.id,
              name: "code",
              type: "string",
              value: '<section></section attribute="value">',
            },
          ],
        },
        { createId: () => "code-prop-id" }
      ).payload
    ).toEqual([
      {
        namespace: "props",
        patches: [
          {
            op: "add",
            path: ["code-prop-id"],
            value: {
              id: "code-prop-id",
              instanceId: codeText.id,
              name: "code",
              type: "string",
              value: '<section></section attribute="value">',
            },
          },
        ],
      },
    ]);
  });
});

describe("createPropRenamePayload", () => {
  test("creates remove and add patches for renamed props", () => {
    const classNameProp = prop("className", {
      id: "box:className",
      instanceId: "box",
    });

    expect(
      createPropRenamePayload({
        props: [classNameProp],
        renames: [
          {
            propId: "box:className",
            name: "class",
            propIdPrefix: "box",
          },
        ],
      })
    ).toEqual({
      propIds: ["box:class"],
      payload: [
        {
          namespace: "props",
          patches: [
            { op: "remove", path: ["box:className"] },
            {
              op: "add",
              path: ["box:class"],
              value: {
                ...classNameProp,
                id: "box:class",
                name: "class",
              },
            },
          ],
        },
      ],
    });
  });
});

describe("createStartingPropValueFromMeta", () => {
  test("returns defaults for primitive editable prop metas", () => {
    expect(
      createStartingPropValueFromMeta(
        {
          type: "string",
          control: "text",
          required: false,
          defaultValue: "Text",
        },
        false
      )
    ).toEqual({ type: "string", value: "Text" });
    expect(
      createStartingPropValueFromMeta(
        {
          type: "number",
          control: "number",
          required: false,
          defaultValue: 12,
        },
        false
      )
    ).toEqual({ type: "number", value: 12 });
    expect(
      createStartingPropValueFromMeta(
        {
          type: "boolean",
          control: "boolean",
          required: false,
        },
        true
      )
    ).toEqual({ type: "boolean", value: true });
  });

  test("returns defaults for list and action metas", () => {
    expect(
      createStartingPropValueFromMeta(
        {
          type: "string[]",
          control: "multi-select",
          required: false,
          options: ["a", "b"],
        },
        false
      )
    ).toEqual({ type: "string[]", value: [] });
    expect(
      createStartingPropValueFromMeta(
        {
          type: "action",
          control: "action",
          required: false,
        },
        false
      )
    ).toEqual({ type: "action", value: [] });
  });

  test("does not create a starting value for file controls", () => {
    expect(
      createStartingPropValueFromMeta(
        {
          type: "string",
          control: "file",
          required: false,
        },
        false
      )
    ).toBeUndefined();
  });
});

describe("getDefaultPropMetaForType", () => {
  test("returns fallback meta for primitive prop types", () => {
    expect(getDefaultPropMetaForType("string")).toEqual({
      type: "string",
      control: "text",
      required: false,
    });
    expect(getDefaultPropMetaForType("number")).toEqual({
      type: "number",
      control: "number",
      required: false,
    });
    expect(getDefaultPropMetaForType("boolean")).toEqual({
      type: "boolean",
      control: "boolean",
      required: false,
    });
  });

  test("returns fallback meta for known special prop types", () => {
    expect(getDefaultPropMetaForType("asset")).toEqual({
      type: "string",
      control: "file",
      required: false,
    });
    expect(getDefaultPropMetaForType("page")).toEqual({
      type: "string",
      control: "url",
      required: false,
    });
    expect(getDefaultPropMetaForType("action")).toEqual({
      type: "action",
      control: "action",
      required: false,
    });
  });

  test("throws for prop types that require explicit metadata", () => {
    expect(() => getDefaultPropMetaForType("string[]")).toThrow(
      "must have a meta"
    );
    expect(() => getDefaultPropMetaForType("json")).toThrow("must have a meta");
    expect(() => getDefaultPropMetaForType("expression")).toThrow(
      "must have a meta"
    );
    expect(() => getDefaultPropMetaForType("parameter")).toThrow(
      "must have a meta"
    );
    expect(() => getDefaultPropMetaForType("resource")).toThrow(
      "must have a meta"
    );
  });
});

describe("getPropValueErrors", () => {
  test("skips non-expression props", () => {
    expect(
      getPropValueErrors({ type: "string", value: "invalid expression {" })
    ).toEqual([]);
  });

  test("validates expression props", () => {
    expect(getPropValueErrors({ type: "expression", value: "value" })).toEqual(
      []
    );
    expect(
      getPropValueErrors({ type: "expression", value: "invalid {" })
    ).not.toEqual([]);
    expect(
      getPropValueErrors({
        type: "expression",
        value: 'document.frontmatter.title + "!"',
        mode: "readwrite",
      })
    ).toContain("Read-write expressions must be a direct static path");
  });
});

test("rejects readwrite prop bindings outside a connected Content Block document", () => {
  expect(() =>
    bindProps(
      {
        instances: new Map([[image.id, image]]),
        props: new Map(),
      },
      {
        bindings: [
          {
            instanceId: image.id,
            name: "alt",
            binding: {
              type: "expression",
              value: "document.frontmatter.alt",
              mode: "readwrite",
            },
          },
        ],
      },
      { createId: () => "alt-id" }
    )
  ).toThrow(
    "Read-write expressions require a connected Content Block document frontmatter path"
  );
});

test("accepts readwrite prop bindings into connected Content Block frontmatter", () => {
  const block: Instance = {
    type: "instance",
    id: "block",
    component: blockComponent,
    children: [{ type: "id", value: image.id }],
  };
  const result = bindProps(
    {
      instances: new Map([
        [block.id, block],
        [image.id, image],
      ]),
      props: new Map<string, Prop>([
        [
          "source",
          {
            id: "source",
            instanceId: block.id,
            name: "src",
            type: "asset",
            value: "article",
          },
        ],
        [
          "document",
          {
            id: "document",
            instanceId: block.id,
            name: "document",
            type: "parameter",
            value: "document",
          },
        ],
      ]),
    },
    {
      bindings: [
        {
          instanceId: image.id,
          name: "alt",
          binding: {
            type: "expression",
            value: `${encodeDataSourceVariable("document")}.frontmatter.alt`,
            mode: "readwrite",
          },
        },
      ],
    },
    { createId: () => "alt-id" }
  );

  expect(result.payload).toEqual([
    {
      namespace: "props",
      patches: [
        {
          op: "add",
          path: ["alt-id"],
          value: expect.objectContaining({ mode: "readwrite" }),
        },
      ],
    },
  ]);
});

describe("getPropIdsToDelete", () => {
  const imageProps = new Map<Prop["name"], Prop>([
    ["src", prop("src")],
    ["width", prop("width")],
    ["height", prop("height")],
  ]);

  test("deletes related image dimensions with src", () => {
    expect(
      getPropIdsToDelete({
        instanceComponent: "Image",
        instanceProps: imageProps,
        propName: "src",
      })
    ).toEqual(new Set(["src-id", "width-id", "height-id"]));
  });

  test("deletes only the requested prop for non-image components", () => {
    expect(
      getPropIdsToDelete({
        instanceComponent: "Box",
        instanceProps: imageProps,
        propName: "src",
      })
    ).toEqual(new Set(["src-id"]));
  });
});

describe("getPropDeletePlan", () => {
  test("includes resource ids owned by deleted props", () => {
    expect(
      getPropDeletePlan({
        instance: image,
        props: [
          prop("src", {
            type: "resource",
            value: "resource-id",
          }),
          prop("width"),
          prop("height"),
        ],
        propName: "src",
      })
    ).toEqual({
      propIds: new Set(["src-id", "width-id", "height-id"]),
      resourceIds: new Set(["resource-id"]),
    });
  });
});

describe("createPropDeletePayload", () => {
  test("creates prop and resource removal payload", () => {
    expect(
      createPropDeletePayload({
        deletions: [{ instanceId: image.id, name: "src" }],
        instances: new Map([[image.id, image]]),
        props: [
          prop("src", {
            type: "resource",
            value: "resource-id",
          }),
          prop("width"),
          prop("height"),
        ],
      })
    ).toEqual({
      propIds: ["src-id", "width-id", "height-id"],
      resourceIds: ["resource-id"],
      payload: [
        {
          namespace: "props",
          patches: [
            { op: "remove", path: ["src-id"] },
            { op: "remove", path: ["width-id"] },
            { op: "remove", path: ["height-id"] },
          ],
        },
        {
          namespace: "resources",
          patches: [{ op: "remove", path: ["resource-id"] }],
        },
      ],
    });
  });

  test("reports the first missing instance", () => {
    expect(
      createPropDeletePayload({
        deletions: [{ instanceId: "missing", name: "src" }],
        instances: new Map([[image.id, image]]),
        props: [],
      })
    ).toEqual({
      missingInstanceId: "missing",
      propIds: [],
      resourceIds: [],
      payload: [],
    });
  });
});

const animationPlayers = () => {
  const instance = (
    id: string,
    component: string,
    ...children: string[]
  ): Instance => ({
    id,
    type: "instance",
    component,
    children: children.map((value) => ({ type: "id", value })),
  });
  const group = "@webstudio-is/sdk-components-animation:AnimateChildren";
  const instances = new Map(
    [
      instance("left", group, "section"),
      instance("section", "Box", "player", "inner"),
      instance("inner", group, "video"),
      instance("video", "Video"),
      instance("player", "Lottie"),
    ].map((item) => [item.id, item])
  );
  const action = (names: string[]) => ({
    type: "view" as const,
    animations: names.map((name) => ({ name, timing: {}, keyframes: [] })),
  });
  const props = new Map<string, Prop>();
  for (const id of ["left", "inner"]) {
    props.set(id, {
      type: "animationAction",
      id,
      instanceId: id,
      name: "action",
      value: action(["Intro", "Outro", "Hold"]),
    });
  }
  for (const instanceId of ["player", "video"]) {
    for (const [name, value] of [
      ["group", "nearest"],
      ["animation", "Outro"],
    ]) {
      const id = instanceId + name;
      props.set(id, { id, instanceId, name, value, type: "string" });
    }
  }
  const state = { instances, props };
  const save = (
    names: string[],
    rename?: { oldName: string; newName: string }
  ) => {
    const mutation = updateProps(
      state,
      {
        updates: [
          {
            instanceId: "left",
            type: "animationAction",
            name: "action",
            value: action(names),
            rename,
          },
        ],
      },
      { createId: () => "unused" }
    );
    state.props = applyBuilderNamespacePatches(
      state.props,
      mutation.payload[0].patches
    );
    return state.props.get("playeranimation")?.value;
  };
  return { state, save };
};

test("text replacement validates group connections and resets their animation", () => {
  const { state } = animationPlayers();
  const replace = (value: string) =>
    executeBuilderRuntimeOperation({
      id: "instances.replacePropText",
      state,
      input: {
        find: "nearest",
        replace: value,
        match: "exact",
        instanceIds: ["player"],
        names: ["group"],
        limit: 1,
      },
      context: { createId: () => "new-animation" },
    });
  expect(() => replace("missing")).toThrow();
  const mutation = replace("left") as BuilderRuntimeMutation;
  const updated = applyBuilderNamespacePatches(
    state.props,
    mutation.payload[0].patches
  );
  expect(updated.get("playergroup")?.value).toBe("left");
  expect(updated.get("playeranimation")?.value).toBe("Intro");
});

test("text replacement creates a default animation for a group connection", () => {
  const { state } = animationPlayers();
  state.props.delete("playeranimation");
  const mutation = executeBuilderRuntimeOperation({
    id: "instances.replacePropText",
    state,
    input: {
      find: "nearest",
      replace: "left",
      match: "exact",
      instanceIds: ["player"],
      names: ["group"],
      limit: 1,
    },
    context: { createId: () => "new-animation" },
  }) as BuilderRuntimeMutation;
  const updated = applyBuilderNamespacePatches(
    state.props,
    mutation.payload[0].patches
  );
  expect(updated.get("new-animation")?.value).toBe("Intro");
});

test("renames a selected animation on reorder without affecting a nested Group", () => {
  const { state, save } = animationPlayers();
  expect(
    save(["Hold", "Intro", "Finish"], { oldName: "Outro", newName: "Finish" })
  ).toBe("Finish");
  expect(state.props.get("videoanimation")?.value).toBe("Outro");
  expect(save(["Intro", "Finish", "Hold"])).toBe("Finish");
});

test("renames references targeting a specific outer Group through a nested Group", () => {
  const { state, save } = animationPlayers();
  state.props.set("videogroup", {
    type: "string",
    id: "videogroup",
    name: "group",
    instanceId: "video",
    value: "left",
  });
  expect(
    save(["Intro", "End", "Hold"], { oldName: "Outro", newName: "End" })
  ).toBe("End");
  expect(state.props.get("videoanimation")?.value).toBe("End");
});

test("replacing an entry is a deletion, and the first remaining selection persists", () => {
  const { save } = animationPlayers();
  expect(save(["Intro", "Replacement", "Hold"])).toBe("Intro");
  expect(save(["Hold", "Intro", "Replacement"])).toBe("Intro");
  expect(save([])).toBe("");
  expect(save(["New", "Intro"])).toBe("New");
  expect(save(["Intro", "New"])).toBe("New");
});

test("rejects stale rename metadata before updating consumers", () => {
  const { save, state } = animationPlayers();
  for (const [oldName, newName] of [
    ["Missing", "New"],
    ["Outro", "Missing"],
    ["Outro", "Intro"],
  ]) {
    expect(() => save(["Intro", "New"], { oldName, newName })).toThrow(
      "Rename one existing animation to a new name in this group."
    );
    expect(state.props.get("playeranimation")?.value).toBe("Outro");
  }
});

test("allows editing and reducing older duplicate animation names, but never adding another", () => {
  const value = (names: string[]) => ({
    type: "view" as const,
    animations: names.map((name) => ({ name, keyframes: [], timing: {} })),
  });
  const action = {
    type: "animationAction" as const,
    id: "action",
    instanceId: image.id,
    name: "action",
    value: value(["Fade", "Fade", "Other"]),
  };
  const state = {
    instances: new Map([[image.id, image]]),
    props: new Map([[action.id, action]]),
  };
  const update = (names: string[]) =>
    updateProps(
      state,
      { updates: [{ ...action, value: value(names) }] },
      { createId: () => "unused" }
    );
  expect(() => update(["Other", "Fade", "Fade"])).not.toThrow();
  expect(() => update(["Other", "Fade"])).not.toThrow();
  expect(() => update(["Fade", "Fade", "Fade"])).toThrow(
    "An animation with this name already exists in this group."
  );
});

test("a repeated group in a batch still propagates the rename unless the player changes selection", () => {
  const { state } = animationPlayers();
  const rename = (override: boolean) => {
    const mutation = updateProps(
      state,
      {
        updates: [
          {
            instanceId: "left",
            type: "animationAction",
            name: "action",
            value: {
              type: "view",
              animations: ["Intro", "End", "Hold"].map((name) => ({
                name,
                timing: {},
                keyframes: [],
              })),
            },
            rename: { oldName: "Outro", newName: "End" },
          },
          {
            instanceId: "player",
            type: "string",
            name: "group",
            value: "nearest",
          },
          ...(override
            ? [
                {
                  instanceId: "player",
                  type: "string" as const,
                  name: "animation",
                  value: "Hold",
                },
              ]
            : []),
        ],
      },
      { createId: () => "unused" }
    );
    return applyBuilderNamespacePatches(
      state.props,
      mutation.payload[0].patches
    ).get("playeranimation")?.value;
  };
  expect(rename(false)).toBe("End");
  expect(rename(true)).toBe("Hold");
});

test("connecting by group alone stores the first name and gives unnamed entries stable names", () => {
  const { state } = animationPlayers();
  state.props.delete("playergroup");
  state.props.delete("playeranimation");
  const action = state.props.get("left");
  if (action?.type !== "animationAction") {
    throw new Error();
  }
  action.value.animations[0].name = undefined;
  const update = (value: string) => {
    let i = 0;
    const mutation = updateProps(
      state,
      {
        updates: [
          { instanceId: "player", type: "string", name: "group", value },
        ],
      },
      { createId: () => "new-" + i++ }
    );
    state.props = applyBuilderNamespacePatches(
      state.props,
      mutation.payload[0].patches
    );
    return [...state.props.values()].find(
      (p) => p.instanceId === "player" && p.name === "animation"
    )?.value;
  };
  expect(update("nearest")).toBe("1");
  const named = state.props.get("left");
  expect(
    named?.type === "animationAction" && named.value.animations[0].name
  ).toBe("1");
  expect(action.value.animations[0].name).toBeUndefined();
  expect(update("none")).toBe("");
  expect(update("left")).toBe("1");
});

test("renaming a group entry updates only its Rive property, including through a nested group", () => {
  const { state, save } = animationPlayers();
  state.instances.get("video")!.component = "Rive";
  for (const [name, value] of [
    ["modelProperties-a-group", "left"],
    ["modelProperties-b-group", "nearest"],
    ["modelProperties-a-animation", "Outro"],
    ["modelProperties-b-animation", "Outro"],
    ["modelProperties-c-group", "left"],
    ["modelProperties-c-animation", "Outro"],
  ]) {
    state.props.set(name, {
      id: name,
      instanceId: "video",
      name,
      type: "string",
      value,
    });
  }
  save(["Intro", "Finish", "Hold"], { oldName: "Outro", newName: "Finish" });
  expect(state.props.get("modelProperties-a-animation")?.value).toBe("Finish");
  expect(state.props.get("modelProperties-b-animation")?.value).toBe("Outro");
  expect(state.props.get("modelProperties-c-animation")?.value).toBe("Finish");
  expect(state.props.get("videoanimation")?.value).toBe("Outro");
});

test("binds by group label and keeps prop and text paths through renames", () => {
  const { state } = animationPlayers();
  state.instances.get("left")!.label = "Animation Group Outer";
  const run = (updates: Parameters<typeof updateProps>[1]["updates"]) => {
    const mutation = executeBuilderRuntimeOperation({
      id: "instances.updateProps",
      state: { ...state, dataSources: new Map() },
      input: { updates },
      context: { createId: () => "binding" },
    }) as BuilderRuntimeMutation;
    for (const { namespace, patches } of mutation.payload) {
      if (namespace === "props") {
        state.props = applyBuilderNamespacePatches(state.props, patches);
      }
      if (namespace === "instances") {
        state.instances = applyBuilderNamespacePatches(
          state.instances,
          patches
        );
      }
    }
  };
  run([
    {
      instanceId: "video",
      name: "title",
      type: "expression",
      mode: "read",
      value: "animationGroupOuter.Outro.progress * 100",
    },
  ]);
  const identifier = encodeDataSourceVariable("$animation$left");
  expect(state.props.get("binding")?.value).toBe(
    identifier + ".Outro.progress * 100"
  );
  state.instances.get("left")!.label = "Hero";
  state.props = new Map(state.props).set("readAnimation", {
    id: "readAnimation",
    type: "action",
    name: "onClick",
    instanceId: "video",
    value: [
      {
        type: "execute",
        args: ["event"],
        code: "event.value = " + identifier + ".Outro.progress",
      },
    ],
  });
  state.instances.get("video")!.children = [
    { type: "expression", value: identifier + '["Outro"].playState' },
  ];
  run([
    {
      instanceId: "left",
      name: "action",
      type: "animationAction",
      value: {
        type: "view",
        animations: [{ name: "Fade out", keyframes: [], timing: {} }],
      },
      rename: { oldName: "Outro", newName: "Fade out" },
    },
  ]);
  expect(state.props.get("binding")?.value).toBe(
    identifier + '["Fade out"].progress * 100'
  );
  expect(state.props.get("readAnimation")?.value).toEqual([
    {
      type: "execute",
      args: ["event"],
      code: "event.value = " + identifier + '["Fade out"].progress',
    },
  ]);
  expect(state.instances.get("video")!.children[0].value).toBe(
    identifier + '["Fade out"].playState'
  );
  run([
    {
      instanceId: "video",
      name: "title",
      type: "expression",
      mode: "read",
      value: 'hero["Fade out"].progress',
    },
  ]);
  expect(state.props.get("binding")?.value).toBe(
    identifier + '["Fade out"].progress'
  );
});

test.each([
  ["System", "system_1", "system_2"],
  ["Default", "default_", "default__1"],
  ["Return", "return_", "return__1"],
  ["Hero", "hero_1", "hero_2"],
])(
  "resolves nested %s labels without shadowing existing names",
  (label, outer, inner) => {
    const { state } = animationPlayers();
    state.instances.get("left")!.label = label;
    state.instances.get("inner")!.label = label;
    const dataSources = new Map([
      [
        "existing",
        {
          id: "existing",
          type: "parameter" as const,
          scopeInstanceId: "section",
          name: "hero",
        },
      ],
    ]);
    const available = findAvailableVariables({
      ...state,
      dataSources,
      startingInstanceId: "video",
    });
    expect(available.map(({ name }) => name)).toEqual([
      "system",
      "hero",
      outer,
      inner,
    ]);
    const mutation = executeBuilderRuntimeOperation({
      id: "instances.updateProps",
      state: { ...state, dataSources },
      input: {
        updates: [
          {
            instanceId: "video",
            name: "title",
            type: "expression",
            mode: "read",
            value:
              outer + ".Outro.progress + " + inner + ".Intro.progress + hero",
          },
        ],
      },
      context: { createId: () => "binding" },
    }) as BuilderRuntimeMutation;
    const props = applyBuilderNamespacePatches(
      state.props,
      mutation.payload[0].patches
    );
    expect(props.get("binding")?.value).toBe(
      encodeDataSourceVariable("$animation$left") +
        ".Outro.progress + " +
        encodeDataSourceVariable("$animation$inner") +
        ".Intro.progress + " +
        encodeDataSourceVariable("existing")
    );
  }
);

test("bindProps permits action reads but rejects writes to animation samples", () => {
  const { state } = animationPlayers();
  state.instances.get("left")!.label = "Hero";
  const bind = (code: string) =>
    executeBuilderRuntimeOperation({
      id: "instances.bindProps",
      state: { ...state, dataSources: new Map() },
      input: {
        bindings: [
          {
            instanceId: "video",
            name: "onClick",
            binding: {
              type: "action",
              value: [{ type: "execute", args: ["event"], code }],
            },
          },
        ],
      },
      context: { createId: () => "binding" },
    });
  expect(() => bind("event.value = hero.Outro.progress")).not.toThrow();
  expect(() => bind("event[hero.Outro.progress] = 1")).not.toThrow();
  expect(() =>
    bind("(hero.Outro.progress ? event : {}).value = 1")
  ).not.toThrow();
  for (const code of [
    "hero = 0",
    "hero.Outro.progress = 0",
    'hero["Outro"].progress += 1',
    "delete hero.Outro.progress",
    "delete hero?.Outro.progress",
    "delete (hero.Outro ?? {}).progress",
    "(hero ?? {}).Outro = 0",
    "(event.value ? event : hero.Outro).progress = 0",
  ]) {
    expect(() => bind(code)).toThrow(
      expect.objectContaining({ code: "BAD_REQUEST" })
    );
  }
  for (const code of ["hero.Outro.progress++", "--hero.Outro.progress"]) {
    expect(() => bind(code)).toThrow(
      expect.objectContaining({ code: "INVALID_INPUT" })
    );
  }
});

test.each(["instances.updateText", "instances.setTextContent"] as const)(
  "%s rejects deleting a sample from a text expression",
  (id) => {
    const { state } = animationPlayers();
    state.instances.get("left")!.label = "Hero";
    state.instances.get("video")!.children = [
      { type: "text", value: "before" },
    ];
    const run = (text: string) =>
      executeBuilderRuntimeOperation({
        id,
        state: { ...state, dataSources: new Map() },
        input: {
          instanceId: "video",
          text,
          mode: "expression",
          ...(id === "instances.updateText"
            ? { childIndex: 0 }
            : { operation: "set" }),
        },
        context: { createId: () => "unused" },
      });
    expect(() => run("hero.Outro.progress")).not.toThrow();
    expect(() => run("delete hero.Outro.progress")).toThrow(
      expect.objectContaining({ code: "INVALID_INPUT" })
    );
  }
);
test("evaluating legacy expressions cannot mutate a shared animation sample", () => {
  const sample = { Outro: { progress: 0.5 } };
  const variables = new Map([["$animation$group", sample]]);
  const group = encodeDataSourceVariable("$animation$group");
  evaluateExpressionSync(
    "delete (" + group + ".Outro ?? {}).progress",
    variables
  );
  evaluateExpressionSync("(" + group + " ?? {}).Outro = 0", variables);
  expect(sample).toEqual({ Outro: { progress: 0.5 } });
});
