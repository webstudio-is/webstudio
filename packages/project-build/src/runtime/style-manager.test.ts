import { describe, expect, test } from "vitest";
import {
  ROOT_INSTANCE_ID,
  THEME_ATTRIBUTE_NAME,
  getStyleDeclKey,
  type StyleDecl,
} from "@webstudio-is/sdk";
import { applyBuilderPatchTransactions } from "../state/patch";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeMutation } from "./mutation";
import { executeBuilderRuntimeOperation } from "./registry";
import { analyzeStyleManagerThemeDeletion } from "./style-manager";
import { context, state as baseFixtureState } from "./runtime.test-fixtures";

const createTestState = (): BuilderState => {
  const token1Decl: StyleDecl = {
    styleSourceId: "tok-shared",
    breakpointId: "base",
    property: "--surface",
    type: "color",
    value: { type: "rgb", r: 15, g: 23, b: 42, alpha: 1 },
  };
  const token2Decl: StyleDecl = {
    styleSourceId: "tok-dark",
    breakpointId: "base",
    property: "--accent",
    type: "color",
    value: { type: "rgb", r: 96, g: 165, b: 250, alpha: 1 },
  };
  const cloned: BuilderState = structuredClone(baseFixtureState);
  cloned.instances?.set("hero", {
    type: "instance",
    id: "hero",
    component: "Box",
    children: [],
  });
  return {
    ...cloned,
    styleSources: new Map([
      ["tok-shared", { id: "tok-shared", type: "token", name: "Shared Card" }],
      ["tok-dark", { id: "tok-dark", type: "token", name: "Dark Palette" }],
      ["tok-hc", { id: "tok-hc", type: "token", name: "HC Palette" }],
    ]),
    styleSourceSelections: new Map([
      ["hero", { instanceId: "hero", values: ["tok-shared"] }],
    ]),
    styles: new Map([
      [getStyleDeclKey(token1Decl), token1Decl],
      [getStyleDeclKey(token2Decl), token2Decl],
    ]),
    styleManager: {
      groups: [],
      themes: [],
    },
  };
};

const applyMutation = async (
  current: BuilderState,
  id: Parameters<typeof executeBuilderRuntimeOperation>[0]["id"],
  input: unknown,
  nextIdPrefix = "gen"
) => {
  let seq = 0;
  const mutation = (await executeBuilderRuntimeOperation({
    id,
    state: current,
    input,
    context: {
      ...context,
      createId: () => `${nextIdPrefix}-${(seq += 1)}`,
    },
  })) as BuilderRuntimeMutation;
  expect(mutation.kind).toBe("mutation");
  const applied = applyBuilderPatchTransactions(current, [
    { id: `tx-${nextIdPrefix}`, payload: mutation.payload },
  ]);
  return { state: applied.state, result: mutation.result };
};

describe("styleManager runtime operations", () => {
  test("supports overlapping organizational groups and pruning on token deletion", async () => {
    let current = createTestState();

    const g1 = await applyMutation(
      current,
      "styleManager.createGroup",
      { name: "Brand", tokenIds: ["tok-shared", "tok-dark"] },
      "g1"
    );
    current = g1.state;
    const g2 = await applyMutation(
      current,
      "styleManager.createGroup",
      { name: "Surfaces", tokenIds: ["tok-shared"] },
      "g2"
    );
    current = g2.state;

    expect(current.styleManager?.groups).toHaveLength(2);
    expect(current.styleManager?.groups[0]?.tokenIds).toEqual([
      "tok-shared",
      "tok-dark",
    ]);
    expect(current.styleManager?.groups[1]?.tokenIds).toEqual(["tok-shared"]);

    // Deleting tok-shared outside Style Manager prunes it from both groups
    const deleted = await applyMutation(
      current,
      "styleSources.delete",
      { styleSourceIds: ["tok-shared"] },
      "del-tok"
    );
    current = deleted.state;
    expect(current.styleManager?.groups[0]?.tokenIds).toEqual(["tok-dark"]);
    expect(current.styleManager?.groups[1]?.tokenIds).toEqual([]);
  });

  test("validates theme names, syncs data-theme props on rename, and supports root + section targets", async () => {
    let current = createTestState();

    // Empty theme (0 tokens) is allowed
    const emptyTheme = await applyMutation(
      current,
      "styleManager.createTheme",
      { name: "light", tokenIds: [] },
      "t-light"
    );
    current = emptyTheme.state;
    const lightId = (emptyTheme.result as { themeId: string }).themeId;

    const darkTheme = await applyMutation(
      current,
      "styleManager.createTheme",
      { name: "dark", tokenIds: ["tok-dark", "tok-shared"] },
      "t-dark"
    );
    current = darkTheme.state;
    const darkId = (darkTheme.result as { themeId: string }).themeId;

    // Invalid data-theme name rejected
    expect(() =>
      executeBuilderRuntimeOperation({
        id: "styleManager.createTheme",
        state: current,
        input: { name: 'bad"theme' },
        context,
      })
    ).toThrow(/data-theme/);

    // Site-wide activation via omitted instanceId AND via ROOT_INSTANCE_ID
    const site1 = await applyMutation(
      current,
      "styleManager.setActiveTheme",
      { themeId: lightId },
      "act-site"
    );
    current = site1.state;
    expect(current.styleManager?.activeThemeId).toBe(lightId);

    const siteRoot = await applyMutation(
      current,
      "styleManager.setActiveTheme",
      { themeId: darkId, instanceId: ROOT_INSTANCE_ID },
      "act-root"
    );
    current = siteRoot.state;
    expect(current.styleManager?.activeThemeId).toBe(darkId);
    expect(siteRoot.result).toMatchObject({
      target: "document",
      themeId: darkId,
      themeName: "dark",
    });

    // Section target sets data-theme prop on selected element
    const section = await applyMutation(
      current,
      "styleManager.setActiveTheme",
      { themeId: darkId, instanceId: "hero" },
      "act-sec"
    );
    current = section.state;
    const sectionProp = Array.from(current.props?.values() ?? []).find(
      (prop) => prop.instanceId === "hero" && prop.name === THEME_ATTRIBUTE_NAME
    );
    expect(sectionProp).toMatchObject({
      type: "string",
      name: THEME_ATTRIBUTE_NAME,
      value: "dark",
    });

    // Renaming theme updates static data-theme props automatically
    const renamed = await applyMutation(
      current,
      "styleManager.updateTheme",
      { themeId: darkId, name: "midnight" },
      "ren-dark"
    );
    current = renamed.state;
    const updatedProp = Array.from(current.props?.values() ?? []).find(
      (prop) => prop.instanceId === "hero" && prop.name === THEME_ATTRIBUTE_NAME
    );
    expect(updatedProp).toMatchObject({ value: "midnight" });
  });

  test("theme deletion supports keep vs delete tokens and prunes shared tokens", async () => {
    let current = createTestState();

    const g1 = await applyMutation(
      current,
      "styleManager.createGroup",
      { name: "Surfaces", tokenIds: ["tok-shared"] },
      "g1"
    );
    current = g1.state;

    const tDark = await applyMutation(
      current,
      "styleManager.createTheme",
      { name: "dark", tokenIds: ["tok-dark", "tok-shared"] },
      "t-dark"
    );
    current = tDark.state;
    const darkId = (tDark.result as { themeId: string }).themeId;

    const tHc = await applyMutation(
      current,
      "styleManager.createTheme",
      { name: "high-contrast", tokenIds: ["tok-hc", "tok-shared"] },
      "t-hc"
    );
    current = tHc.state;
    const hcId = (tHc.result as { themeId: string }).themeId;

    const impact = analyzeStyleManagerThemeDeletion({
      themeId: darkId,
      themes: current.styleManager!.themes,
      styleSourceSelections: current.styleSourceSelections?.values(),
    });
    expect(impact?.exclusiveTokenIds).toEqual(["tok-dark"]);
    expect(impact?.sharedTokens).toEqual([
      {
        tokenId: "tok-shared",
        otherThemeIds: [hcId],
        otherThemeNames: ["high-contrast"],
      },
    ]);
    expect(impact?.instanceUsageCountByTokenId.get("tok-shared")).toBe(1);

    // Delete with deleteTokens: false retains tokens
    const keepResult = await applyMutation(
      structuredClone(current),
      "styleManager.deleteTheme",
      { themeId: darkId, deleteTokens: false },
      "del-keep"
    );
    expect(keepResult.state.styleSources?.has("tok-dark")).toBe(true);
    expect(keepResult.state.styleSources?.has("tok-shared")).toBe(true);

    // Delete with deleteTokens: true deletes exclusive & shared tokens and prunes other theme + group
    const deleteResult = await applyMutation(
      current,
      "styleManager.deleteTheme",
      { themeId: darkId, deleteTokens: true },
      "del-all"
    );
    expect(deleteResult.state.styleSources?.has("tok-dark")).toBe(false);
    expect(deleteResult.state.styleSources?.has("tok-shared")).toBe(false);
    expect(deleteResult.state.styleManager?.themes).toEqual([
      { id: hcId, name: "high-contrast", tokenIds: ["tok-hc"] },
    ]);
    expect(deleteResult.state.styleManager?.groups[0]?.tokenIds).toEqual([]);
  });

  test("designTokens.import persists StyleDecl.type metadata on imported CSS variables", async () => {
    const current = createTestState();
    const imported = await applyMutation(
      current,
      "designTokens.import",
      {
        source: {
          format: "dtcg",
          document: {
            color: {
              primary: {
                $type: "color",
                $value: { colorSpace: "srgb", components: [0.2, 0.4, 0.8] },
              },
            },
          },
        },
        collision: "skip",
      },
      "dtcg-imp"
    );

    const decl = Array.from(imported.state.styles?.values() ?? []).find(
      (item) => item.property === "--color-primary"
    );
    expect(decl?.type).toBe("color");
  });
});
