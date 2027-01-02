import { describe, expect, test } from "vitest";
import { ROOT_INSTANCE_ID, getStyleDeclKey } from "@webstudio-is/sdk";
import { applyBuilderPatchTransactions } from "../state/patch";
import type { BuilderState } from "../state/builder-state";
import { getStyleManager } from "./style-manager";
import { executeBuilderRuntimeOperation } from "./registry";
import { createStyleManagerTestState } from "./style-manager.test-helpers";

const createTestContext = () => {
  let seq = 0;
  return {
    createId: () => `id-${++seq}`,
  };
};

const applyMutation = <T extends Record<string, unknown>>(
  state: BuilderState,
  mutation: {
    payload: Parameters<
      typeof applyBuilderPatchTransactions
    >[1][number]["payload"];
    result: T;
  }
) => {
  const next = applyBuilderPatchTransactions(state, [
    { id: "tx", payload: mutation.payload },
  ]).state;
  return { state: next, result: mutation.result };
};

describe("styleManager runtime operations and MCP parity", () => {
  const target = {
    styleSourceId: "token-btn",
    property: "--gap",
    modeIds: ["dark"],
  };
  const deletion = { instanceId: "section-1", property: "display" };
  const selected = { ...deletion, styleSourceId: "token-btn" };
  const value = { type: "keyword", value: "grid" };
  test.each([
    ["styleManager.setDeclaration", { ...target, value: "1px" }],
    ["styleManager.setVariableType", { ...target, type: "dimension" }],
    ["styleManager.deleteDeclarations", { declarations: [target] }],
    [
      "styles.updateDeclarations",
      { updates: [{ ...deletion, value }], modeIds: ["dark"] },
    ],
    ["styles.deleteDeclarations", { deletions: [deletion], modeIds: ["dark"] }],
    [
      "styles.updateSelectedDeclarations",
      { updates: [{ ...selected, value }], modeIds: ["dark"] },
    ],
    [
      "styles.deleteSelectedDeclarations",
      { deletions: [selected], modeIds: ["dark"] },
    ],
  ] as const)(
    "%s rejects obsolete conditions instead of editing the base declaration",
    (id, input) => {
      expect(() =>
        executeBuilderRuntimeOperation({
          id,
          state: createStyleManagerTestState(),
          input,
        })
      ).toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    }
  );

  test("editing a local declaration preserves its visibility unless explicitly changed", async () => {
    let state = createStyleManagerTestState();
    const context = createTestContext();
    const styleSourceId = "section-local";
    state.styleSources!.set(styleSourceId, {
      type: "local",
      id: styleSourceId,
    });
    state.styleSourceSelections!.set("section-1", {
      instanceId: "section-1",
      values: [styleSourceId],
    });
    const key = {
      styleSourceId,
      breakpointId: "base",
      property: "display",
    } as const;
    state.styles!.set(getStyleDeclKey(key), {
      ...key,
      value: { type: "keyword", value: "grid", hidden: true },
      listed: true,
    });
    for (const hidden of [undefined, false]) {
      state = applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.setDeclaration",
          state,
          context,
          input: {
            styleSourceId,
            property: key.property,
            value: { type: "keyword", value: "flex", hidden },
          },
        })
      ).state;
      expect(state.styles!.get(getStyleDeclKey(key))).toMatchObject({
        listed: true,
        value: { value: "flex", hidden: hidden ?? true },
      });
    }
  });

  test("typing and resetting a root variable never modifies attached shared tokens", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();
    state.styleSourceSelections
      ?.get(ROOT_INSTANCE_ID)
      ?.values.push("token-card");
    const property = "--space";
    for (const styleSourceId of ["token-card", ROOT_INSTANCE_ID]) {
      state = applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.setDeclaration",
          state,
          input: { styleSourceId, property, value: "12px" },
          context,
        })
      ).state;
    }
    const sharedKey = getStyleDeclKey({
      styleSourceId: "token-card",
      property,
      breakpointId: "base",
    });
    const original = state.styles?.get(sharedKey);
    expect(original).toBeDefined();
    const target = { styleSourceId: ROOT_INSTANCE_ID, property };
    const typed = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setVariableType",
        state,
        input: { ...target, type: "dimension" },
        context,
      })
    ).state;
    expect.soft(typed.styles?.get(sharedKey)).toEqual(original);
    const reset = applyMutation(
      typed,
      await executeBuilderRuntimeOperation({
        id: "styleManager.deleteDeclarations",
        state: typed,
        input: { declarations: [target] },
        context,
      })
    ).state;
    expect(reset.styles?.get(sharedKey)).toEqual(original);
    expect(reset.styles?.size).toBe(1);
  });

  test("manages overlapping collections without affecting underlying tokens", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    const colA = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createCollection",
        state,
        input: { name: "Buttons", tokenIds: ["token-btn", "token-card"] },
        context,
      })
    );
    state = colA.state;

    const colB = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createCollection",
        state,
        input: { name: "Interactive", tokenIds: ["token-btn"] },
        context,
      })
    );
    state = colB.state;

    const read = (await executeBuilderRuntimeOperation({
      id: "styleManager.get",
      state,
      input: {},
      context,
    })) as {
      collections: Array<{ id: string; name: string; tokenIds: string[] }>;
    };
    expect(read).not.toHaveProperty("modes");
    expect(read.collections).toHaveLength(2);
    expect(read.collections[0].tokenIds).toEqual(["token-btn", "token-card"]);
    expect(read.collections[1].tokenIds).toEqual(["token-btn"]);

    // Deleting a collection preserves all underlying tokens
    const deleted = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.deleteCollection",
        state,
        input: { collectionId: colA.result.collectionId },
        context,
      })
    );
    state = deleted.state;
    expect(state.styleSources?.has("token-btn")).toBe(true);
    expect(state.styleSources?.has("token-card")).toBe(true);
    expect(state.styleManager?.collections).toHaveLength(1);
  });

  test("moves CSS properties and variables together between groups", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    const grp1 = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createVariableGroup",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          name: "Surface",
          variables: ["--bg", "--fg", "background-color"],
        },
        context,
      })
    );
    state = grp1.state;
    expect(grp1.result.group).toMatchObject({
      variables: ["--bg", "--fg", "background-color"],
    });
    expect(grp1.result.group).not.toHaveProperty("properties");
    expect(getStyleManager(state).variableGroups).toEqual([grp1.result.group]);

    // Creating a second group listing --fg moves --fg out of Surface automatically
    const grp2 = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createVariableGroup",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          name: "Text",
          variables: ["--fg", "background-color"],
        },
        context,
      })
    );
    state = grp2.state;

    const groups = state.styleManager?.groups ?? [];
    expect(
      groups.find((g) => g.id === grp1.result.groupId)?.properties
    ).toEqual(["--bg"]);
    expect(
      groups.find((g) => g.id === grp2.result.groupId)?.properties
    ).toEqual(["--fg", "background-color"]);

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.updateVariableGroup",
        state,
        input: {
          groupId: grp2.result.groupId,
          addVariables: ["--bg", "--fg"],
          removeVariables: ["--fg"],
          index: 0,
        },
        context,
      })
    ).state;
    expect(state.styleManager?.groups.map((group) => group.properties)).toEqual(
      [["background-color", "--bg"], []]
    );

    // Deleting group leaves variables ungrouped without deleting style declarations
    const removed = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.deleteVariableGroup",
        state,
        input: { groupId: grp2.result.groupId },
        context,
      })
    );
    state = removed.state;
    expect(state.styleManager?.groups).toHaveLength(1);
  });

  test("keeps groups and collections in sync with ordinary Builder operations", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();
    state.styleManager = {
      collections: [
        { id: "c", name: "Cards", tokenIds: ["token-card", "token-btn"] },
      ],
      groups: [
        {
          id: "g",
          name: "Card",
          styleSourceId: "token-card",
          properties: ["--size", "height"],
        },
      ],
    };
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        context,
        input: {
          styleSourceId: "token-card",
          property: "--size",
          value: "10px",
        },
      })
    ).state;
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "cssVariables.rename",
        state,
        context,
        input: { oldName: "--size", newName: "--card-size" },
      })
    ).state;
    expect
      .soft(state.styleManager?.groups[0].properties)
      .toEqual(["--card-size", "height"]);
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "cssVariables.delete",
        state,
        context,
        input: { names: ["--card-size"], force: true },
      })
    ).state;
    expect.soft(state.styleManager?.groups[0].properties).toEqual(["height"]);
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleSources.delete",
        state,
        context,
        input: { styleSourceIds: ["token-card"] },
      })
    ).state;
    expect.soft(state.styleManager?.groups).toEqual([]);
    expect(state.styleManager?.collections[0].tokenIds).toEqual(["token-btn"]);
  });

  test("sets and clears optional CSS variable type metadata", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--brand-accent",
          value: "#1a56db",
        },
        context,
      })
    ).state;

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setVariableType",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--brand-accent",
          type: "color",
        },
        context,
      })
    ).state;

    const rootLocalId =
      state.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0]!;
    const key = getStyleDeclKey({
      styleSourceId: rootLocalId,
      breakpointId: "base",
      property: "--brand-accent",
    });
    expect(state.styles?.get(key)?.type).toBe("color");

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setVariableType",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--brand-accent",
          type: null,
        },
        context,
      })
    ).state;
    expect(state.styles?.get(key)?.type).toBeUndefined();
  });
});
