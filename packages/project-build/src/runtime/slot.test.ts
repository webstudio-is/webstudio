import { describe, expect, test } from "vitest";
import {
  blockTemplateComponent,
  encodeDataVariableId,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Instance,
  type Prop,
  type StyleDecl,
  type WebstudioData,
} from "@webstudio-is/sdk";
import { bindExpressionToInstanceScope, encodeDataVariableName } from "./data";
import { applyBuilderPatchTransactions } from "../state/patch";
import {
  attachSharedSlot,
  detachSharedSlotChildrenMutable,
  extractSharedSlot,
  findClosestSlot,
  getDirectSharedSlotChildBoundary,
  getSharedSlotBoundary,
  getSlotFragmentDropTargetMutable,
  normalizeLegacySlotParentInSelectorMutable,
  prepareSlotReparentMutable,
  type InstancePath,
} from "./slot";

const instance = (
  id: string,
  component: string,
  children: Instance["children"] = []
): Instance => ({
  type: "instance",
  id,
  component,
  children,
});

const item = (selector: string[], component: string, children = []) => ({
  instanceSelector: selector,
  instance: instance(selector[0], component, children),
});

const expectSlotsShareFragment = (
  instances: Map<Instance["id"], Instance>,
  slotIds: [string, string, ...string[]]
) => {
  const fragmentIds = slotIds.map((slotId) => {
    const child = instances.get(slotId)?.children[0];
    expect(child?.type).toBe("id");
    return child?.type === "id" ? child.value : undefined;
  });
  expect(new Set(fragmentIds).size).toBe(1);
  expect(instances.get(fragmentIds[0] ?? "")?.component).toBe("Fragment");
};

describe("runtime slot utilities", () => {
  test("attaches another occurrence of a shared slot", () => {
    const instances = new Map([
      ["body", instance("body", "Body", [{ type: "id", value: "source" }])],
      [
        "source",
        instance("source", "Slot", [{ type: "id", value: "fragment" }]),
      ],
      [
        "fragment",
        instance("fragment", "Fragment", [{ type: "id", value: "heading" }]),
      ],
      ["heading", instance("heading", "Heading")],
      ["target", instance("target", "Box")],
    ]);
    const mutation = attachSharedSlot(
      { instances, props: new Map() },
      { sourceSlotId: "source", parentInstanceId: "target" },
      { createId: () => "attached" }
    );
    const updated = applyBuilderPatchTransactions(
      { instances, props: new Map() },
      [{ id: "attach-slot", payload: mutation.payload }]
    ).state.instances;

    expect(mutation.result).toEqual({
      slotId: "attached",
      fragmentId: "fragment",
    });
    expect(updated?.get("attached")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect(updated?.get("target")?.children).toEqual([
      { type: "id", value: "attached" },
    ]);
  });

  test("rejects a shared Slot inside Content Block Templates", () => {
    const instances = new Map([
      [
        "source",
        instance("source", "Slot", [{ type: "id", value: "fragment" }]),
      ],
      ["fragment", instance("fragment", "Fragment")],
      [
        "templates",
        instance("templates", blockTemplateComponent, [
          { type: "id", value: "template-section" },
        ]),
      ],
      ["template-section", instance("template-section", "Box")],
    ]);

    expect(() =>
      attachSharedSlot(
        { instances, props: new Map() },
        { sourceSlotId: "source", parentInstanceId: "template-section" },
        { createId: () => "attached" }
      )
    ).toThrow(
      "Shared Slots cannot be used inside Content Block Templates. Duplicate the Slot content into a regular template instead."
    );
  });

  test("attaches a shared slot inside another slot content fragment", () => {
    const instances = new Map([
      ["body", instance("body", "Body")],
      [
        "source",
        instance("source", "Slot", [{ type: "id", value: "source-fragment" }]),
      ],
      [
        "source-fragment",
        instance("source-fragment", "Fragment", [
          { type: "id", value: "heading" },
        ]),
      ],
      ["heading", instance("heading", "Heading")],
      [
        "target",
        instance("target", "Slot", [{ type: "id", value: "target-fragment" }]),
      ],
      ["target-fragment", instance("target-fragment", "Fragment")],
    ]);
    const mutation = attachSharedSlot(
      { instances, props: new Map() },
      { sourceSlotId: "source", parentInstanceId: "target" },
      { createId: () => "nested" }
    );
    const updated = applyBuilderPatchTransactions(
      { instances, props: new Map() },
      [{ id: "attach-nested-slot", payload: mutation.payload }]
    ).state.instances;

    expect(updated?.get("target")?.children).toEqual([
      { type: "id", value: "target-fragment" },
    ]);
    expect(updated?.get("target-fragment")?.children).toEqual([
      { type: "id", value: "nested" },
    ]);
    expect(updated?.get("nested")?.children).toEqual([
      { type: "id", value: "source-fragment" },
    ]);
  });

  test("normalizes an empty target slot before nesting a shared slot", () => {
    const instances = new Map([
      [
        "source",
        instance("source", "Slot", [{ type: "id", value: "source-fragment" }]),
      ],
      ["source-fragment", instance("source-fragment", "Fragment")],
      ["target", instance("target", "Slot")],
    ]);
    const ids = ["nested", "target-fragment"];
    const mutation = attachSharedSlot(
      { instances, props: new Map() },
      { sourceSlotId: "source", parentInstanceId: "target" },
      { createId: () => ids.shift() ?? "unexpected" }
    );
    const updated = applyBuilderPatchTransactions(
      { instances, props: new Map() },
      [{ id: "attach-empty-slot", payload: mutation.payload }]
    ).state.instances;

    expect(updated?.get("target")?.children).toEqual([
      { type: "id", value: "target-fragment" },
    ]);
    expect(updated?.get("target-fragment")?.children).toEqual([
      { type: "id", value: "nested" },
    ]);
  });

  test("extracts a subtree into canonical shared slot content", () => {
    const instances = new Map([
      ["body", instance("body", "Body", [{ type: "id", value: "section" }])],
      [
        "section",
        instance("section", "Box", [{ type: "id", value: "heading" }]),
      ],
      ["heading", instance("heading", "Heading")],
    ]);
    const ids = ["slot", "fragment"];
    const mutation = extractSharedSlot(
      { instances, props: new Map() },
      { instanceSelector: ["section", "body"], label: "Shared section" },
      { createId: () => ids.shift() ?? "unexpected" }
    );
    const updated = applyBuilderPatchTransactions(
      { instances, props: new Map() },
      [{ id: "extract-slot", payload: mutation.payload }]
    ).state.instances;

    expect(updated?.get("body")?.children).toEqual([
      { type: "id", value: "slot" },
    ]);
    expect(updated?.get("slot")).toMatchObject({
      component: "Slot",
      label: "Shared section",
      children: [{ type: "id", value: "fragment" }],
    });
    expect(updated?.get("fragment")?.children).toEqual([
      { type: "id", value: "section" },
    ]);
  });

  test("preserves legacy HtmlEmbed code when detaching shared content", () => {
    const data: Omit<WebstudioData, "pages"> = {
      instances: new Map([
        [
          "first-slot",
          instance("first-slot", "Slot", [{ type: "id", value: "fragment" }]),
        ],
        [
          "second-slot",
          instance("second-slot", "Slot", [{ type: "id", value: "fragment" }]),
        ],
        [
          "fragment",
          instance("fragment", "Fragment", [{ type: "id", value: "embed" }]),
        ],
        ["embed", instance("embed", "HtmlEmbed")],
      ]),
      props: new Map([
        [
          "legacy-code",
          {
            id: "legacy-code",
            instanceId: "embed",
            name: "code",
            type: "string",
            value: "<div><span></div>",
          },
        ],
      ]),
      assets: new Map(),
      breakpoints: new Map(),
      dataSources: new Map(),
      resources: new Map(),
      styles: new Map(),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
    };
    const ids = ["fragment-copy", "embed-copy", "code-copy"];

    detachSharedSlotChildrenMutable({
      data,
      slotId: "first-slot",
      projectId: "project-id",
      createId: () => ids.shift() ?? "unexpected",
    });

    expect(Array.from(data.props.values())).toContainEqual(
      expect.objectContaining({
        instanceId: "embed-copy",
        name: "code",
        value: "<div><span></div>",
      })
    );
  });

  test("does not copy or overwrite existing Global Root keyframes when detaching shared slot content", () => {
    const firstRootKeyframe: StyleDecl = {
      styleSourceId: "root-local-1",
      breakpointId: "base",
      property: "@keyframes pulse",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const secondRootKeyframe: StyleDecl = {
      styleSourceId: "root-local-2",
      breakpointId: "mobile",
      property: "@keyframes pulse",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const boxAnim: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "pulse" },
    };
    const data: Omit<WebstudioData, "pages"> = {
      instances: new Map([
        [
          "first-slot",
          instance("first-slot", "Slot", [{ type: "id", value: "fragment" }]),
        ],
        [
          "second-slot",
          instance("second-slot", "Slot", [{ type: "id", value: "fragment" }]),
        ],
        [
          "fragment",
          instance("fragment", "Fragment", [{ type: "id", value: "box" }]),
        ],
        ["box", instance("box", "Box")],
      ]),
      props: new Map(),
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ]),
      dataSources: new Map(),
      resources: new Map(),
      styleSources: new Map([
        ["root-local-1", { type: "local", id: "root-local-1" }],
        ["root-local-2", { type: "local", id: "root-local-2" }],
        ["box-local", { type: "local", id: "box-local" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local-1", "root-local-2"],
          },
        ],
        ["box", { instanceId: "box", values: ["box-local"] }],
      ]),
      styles: new Map([
        [getStyleDeclKey(firstRootKeyframe), firstRootKeyframe],
        [getStyleDeclKey(secondRootKeyframe), secondRootKeyframe],
        [getStyleDeclKey(boxAnim), boxAnim],
      ]),
    };
    const ids = ["fragment-copy", "box-copy", "box-local-copy"];

    detachSharedSlotChildrenMutable({
      data,
      slotId: "first-slot",
      projectId: "project-id",
      createId: () => ids.shift() ?? "unexpected",
    });

    expect(data.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values).toEqual([
      "root-local-1",
      "root-local-2",
    ]);
    expect(data.styles.get(getStyleDeclKey(firstRootKeyframe))).toEqual(
      firstRootKeyframe
    );
    expect(data.styles.get(getStyleDeclKey(secondRootKeyframe))).toEqual(
      secondRootKeyframe
    );
    expect(
      data.styles.get("box-local-copy:base:animationName:")?.value
    ).toEqual({ type: "unparsed", value: "pulse" });
  });

  test("explains the required selector order when the parent is invalid", () => {
    const instances = new Map([
      ["body", instance("body", "Body", [{ type: "id", value: "section" }])],
      ["section", instance("section", "Box")],
    ]);

    expect(() =>
      extractSharedSlot(
        { instances, props: new Map() },
        { instanceSelector: ["body", "section"] },
        { createId: () => "unused" }
      )
    ).toThrow(
      "instanceSelector must use leaf-to-root order: instanceSelector[1] must be the direct parent of instanceSelector[0]"
    );
  });

  test("rejects attaching shared content inside itself", () => {
    const instances = new Map([
      [
        "source",
        instance("source", "Slot", [{ type: "id", value: "fragment" }]),
      ],
      [
        "fragment",
        instance("fragment", "Fragment", [{ type: "id", value: "section" }]),
      ],
      ["section", instance("section", "Box")],
    ]);

    expect(() =>
      attachSharedSlot(
        { instances, props: new Map() },
        { sourceSlotId: "source", parentInstanceId: "section" },
        { createId: () => "attached" }
      )
    ).toThrow("Shared Slot cannot be attached inside its own content");
  });

  test("finds closest slot and shared slot boundary", () => {
    const slot = instance("slot", "Slot");
    expect(
      findClosestSlot(
        new Map([
          ["body", instance("body", "Body")],
          ["slot", slot],
          ["box", instance("box", "Box")],
        ]),
        ["box", "slot", "body"]
      )
    ).toBe(slot);

    const path = [
      item(["box", "fragment", "slot", "body"], "Box"),
      item(["fragment", "slot", "body"], "Fragment"),
      item(["slot", "body"], "Slot"),
      item(["body"], "Body"),
    ] satisfies InstancePath;
    expect(getSharedSlotBoundary(path)).toMatchObject({
      slotIndex: 2,
      fragmentId: "fragment",
      slotId: "slot",
      isDirectChild: true,
    });
    expect(getDirectSharedSlotChildBoundary(path)).toMatchObject({
      fragmentId: "fragment",
      slotId: "slot",
    });
  });

  test("keeps reparent input shared", () => {
    const path = [
      item(["box", "fragment", "slot", "body"], "Box"),
      item(["fragment", "slot", "body"], "Fragment"),
      item(["slot", "body"], "Slot"),
      item(["body"], "Body"),
    ] satisfies InstancePath;
    const dropTarget = {
      parentSelector: ["body"],
      position: "end" as const,
    };

    expect(
      prepareSlotReparentMutable({ instancePath: path, dropTarget })
    ).toEqual({
      instancePath: path,
      dropTarget,
    });
  });

  test("normalizes matching legacy slot occurrences to one shared fragment", () => {
    const instances = new Map([
      [
        "slot1",
        instance("slot1", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
      ],
      [
        "slot2",
        instance("slot2", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
      ],
      ["box", instance("box", "Box")],
      ["heading", instance("heading", "Heading")],
    ]);

    const dropTarget = getSlotFragmentDropTargetMutable(
      instances,
      {
        parentSelector: ["slot1", "body"],
        position: "end",
      },
      () => "fragment"
    );

    expect(dropTarget).toEqual({
      parentSelector: ["fragment", "slot1", "body"],
      position: "end",
    });
    expectSlotsShareFragment(instances, ["slot1", "slot2"]);
    expect(instances.get("fragment")?.children).toEqual([
      { type: "id", value: "box" },
      { type: "id", value: "heading" },
    ]);
  });

  test("normalizes only legacy slots with the same children", () => {
    const instances = new Map([
      [
        "slot1",
        instance("slot1", "Slot", [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ]),
      ],
      ["slot2", instance("slot2", "Slot", [{ type: "id", value: "box" }])],
      ["box", instance("box", "Box")],
      ["heading", instance("heading", "Heading")],
    ]);

    const normalizedSelector = normalizeLegacySlotParentInSelectorMutable(
      instances,
      ["box", "slot1", "body"],
      () => "fragment"
    );

    expect(normalizedSelector).toEqual(["box", "fragment", "slot1", "body"]);
    expect(instances.get("slot1")?.children).toEqual([
      { type: "id", value: "fragment" },
    ]);
    expect(instances.get("slot2")?.children).toEqual([
      { type: "id", value: "box" },
    ]);
  });

  test("normalizes generated mixed slot shapes to canonical shared fragments", () => {
    const childSets = [["box"], ["box", "heading"], []];

    for (const [childSetIndex, childIds] of childSets.entries()) {
      for (let shapeMask = 0; shapeMask < 16; shapeMask += 1) {
        const fragmentId = `fragment${childSetIndex}-${shapeMask}`;
        const instances = new Map<Instance["id"], Instance>();
        for (const childId of childIds) {
          instances.set(childId, instance(childId, "Box"));
        }
        instances.set(
          fragmentId,
          instance(
            fragmentId,
            "Fragment",
            childIds.map((childId) => ({ type: "id" as const, value: childId }))
          )
        );

        const canonicalSlotIds: string[] = [];
        const legacySlotIds: string[] = [];
        for (let slotIndex = 0; slotIndex < 4; slotIndex += 1) {
          const slotId = `slot${childSetIndex}-${shapeMask}-${slotIndex}`;
          const isCanonical = (shapeMask & (1 << slotIndex)) !== 0;
          if (isCanonical) {
            canonicalSlotIds.push(slotId);
            instances.set(
              slotId,
              instance(slotId, "Slot", [{ type: "id", value: fragmentId }])
            );
          } else {
            legacySlotIds.push(slotId);
            instances.set(
              slotId,
              instance(
                slotId,
                "Slot",
                childIds.map((childId) => ({
                  type: "id" as const,
                  value: childId,
                }))
              )
            );
          }
        }
        if (legacySlotIds.length === 0) {
          continue;
        }

        const targetSlotId = legacySlotIds[0];
        const dropTarget = getSlotFragmentDropTargetMutable(
          instances,
          {
            parentSelector: [targetSlotId, "body"],
            position: "end",
          },
          () => `generated-${childSetIndex}-${shapeMask}`
        );
        expect(dropTarget).toBeDefined();
        const normalizedFragmentId =
          canonicalSlotIds.length === 0
            ? dropTarget?.parentSelector[0]
            : fragmentId;

        expect(dropTarget).toEqual({
          parentSelector: [normalizedFragmentId, targetSlotId, "body"],
          position: "end",
        });
        expectSlotsShareFragment(instances, [
          canonicalSlotIds[0] ?? legacySlotIds[0],
          canonicalSlotIds[1] ?? legacySlotIds[1],
          ...[...canonicalSlotIds.slice(2), ...legacySlotIds.slice(2)],
        ] as [string, string, ...string[]]);
      }
    }
  });
});

test("extracting and sharing a Slot keeps only player connections within that Slot", () => {
  const group = "@webstudio-is/sdk-components-animation:AnimateChildren";
  const child = (value: string) => ({ type: "id" as const, value });
  const instances = new Map(
    [
      { ...instance("outer", group, [child("section")]), label: "Hero" },
      instance("other", group),
      instance("section", "Box", [child("row"), child("inner")]),
      instance("row", "Box", [child("standalone")]),
      instance("standalone", "Lottie"),
      instance("inner", group, [child("player")]),
      instance("player", "Rive"),
    ].map((item) => [item.id, item])
  );
  const props = new Map<string, Prop>();
  for (const [id, instanceId, name, group] of [
    ["standalone", "standalone", "progress", "outer"],
    ["player", "player", "modelProperties-a-value", "inner"],
    ["external", "player", "stateMachineInputs-b-value", "outer"],
  ]) {
    props.set(id, {
      id,
      instanceId,
      name,
      type: "expression",
      value: encodeDataVariableId("$animation$" + group) + ".Fade.progress",
    });
  }
  props.set("path", {
    id: "path",
    instanceId: "player",
    name: "modelProperties-a-path",
    type: "string[]",
    value: ["size"],
  });
  const ids = ["slot", "fragment", "copy"];
  const context = { createId: () => ids.shift() ?? "unused" };
  const dataSources = new Map([
    [
      "hero",
      {
        id: "hero",
        name: "hero",
        scopeInstanceId: "row",
        type: "variable" as const,
        value: { type: "number" as const, value: 1 },
      },
    ],
  ]);
  props.set("ordinary", {
    id: "ordinary",
    instanceId: "standalone",
    name: "speed",
    type: "expression",
    value: encodeDataVariableId("hero"),
  });
  const extracted = extractSharedSlot(
    { instances, props, dataSources },
    { instanceSelector: ["section", "outer"] },
    context
  );
  const state = applyBuilderPatchTransactions({ instances, props }, [
    { id: "extract", payload: extracted.payload },
  ]).state;
  expect(state.props?.get("path")?.value).toEqual(["size"]);
  expect(state.props?.get("ordinary")?.value).toBe(
    encodeDataVariableId("hero")
  );
  expect(state.props?.get("standalone")?.value).toBe(
    encodeDataVariableName("hero_1") + ".Fade.progress"
  );
  expect(state.props?.get("external")?.value).toBe("hero.Fade.progress");
  expect(state.props?.get("player")?.value).toBe(
    encodeDataVariableId("$animation$inner") + ".Fade.progress"
  );
  const linked = attachSharedSlot(
    state,
    { sourceSlotId: "slot", parentInstanceId: "other" },
    context
  );
  const shared = applyBuilderPatchTransactions(state, [
    { id: "link", payload: linked.payload },
  ]).state;
  expect(shared.instances?.get("copy")?.children).toEqual([child("fragment")]);
  const connect = (id: string) =>
    bindExpressionToInstanceScope({
      instances: shared.instances!,
      dataSources: new Map(),
      instanceId: "player",
      expression: encodeDataVariableId("$animation$" + id) + ".Fade.progress",
    });
  for (const id of ["outer", "other"]) {
    expect(() => connect(id)).toThrow(
      expect.objectContaining({ code: "BAD_REQUEST" })
    );
  }
  expect(connect("inner")).toBe(
    encodeDataVariableId("$animation$inner") + ".Fade.progress"
  );
});
