import { describe, expect, test } from "vitest";
import { ROOT_INSTANCE_ID, getStyleDeclKey } from "@webstudio-is/sdk";
import { toValue } from "@webstudio-is/css-engine";
import { applyBuilderPatchTransactions } from "../state/patch";
import type { BuilderState } from "../state/builder-state";
import { executeBuilderRuntimeOperation } from "./registry";
import {
  WEBSTUDIO_DTCG_EXTENSION_KEY,
  WEBSTUDIO_DTCG_EXTENSION_VERSION,
  inspectDtcgDocument,
} from "./dtcg-transfer";
import { createStyleManagerTestState } from "./style-manager.test-helpers";

const createTestContext = () => {
  let seq = 0;
  return {
    createId: () => `dtcg-${++seq}`,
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
) => ({
  state: applyBuilderPatchTransactions(state, [
    { id: "tx", payload: mutation.payload },
  ]).state,
  result: mutation.result,
});

describe("DTCG 2025.10 import/export with Webstudio extensions", () => {
  test("rejects orphaned draft overrides instead of exporting them as base values", () => {
    const state = createStyleManagerTestState();
    const decl = {
      styleSourceId: "token-btn",
      property: "display" as const,
      breakpointId: "base",
      modes: ["missing"],
      value: { type: "keyword" as const, value: "none" },
    };
    state.styles!.set(getStyleDeclKey(decl), decl);
    expect(() =>
      executeBuilderRuntimeOperation({
        id: "styleManager.exportDtcg",
        state,
        input: {},
      })
    ).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
  });

  test("keeps earlier draft values distinct on edit and imports the selected value once", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();
    const mode = { id: "dark", name: "theme", value: "dark" };
    state.styleManager = {
      collections: [],
      groups: [],
      modes: [mode],
      siteModeIds: [mode.id],
    };
    const setGap = async (value: string) =>
      applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.setDeclaration",
          context,
          state,
          input: {
            styleSourceId: ROOT_INSTANCE_ID,
            property: "--gap",
            value,
            type: "number",
            dtcg: { description: "Gap" },
          },
        })
      ).state;
    state = await setGap("0");
    const override = {
      styleSourceId:
        state.styleSourceSelections!.get(ROOT_INSTANCE_ID)!.values[0],
      property: "--gap" as const,
      breakpointId: "base",
      modes: [mode.id],
      value: { type: "unparsed" as const, value: "2" },
    };
    state = {
      ...state,
      styles: new Map(state.styles).set(getStyleDeclKey(override), override),
    };
    state = await setGap("1");
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createCollection",
        context,
        state,
        input: { name: "Core" },
      })
    ).state;
    expect(state.styleManager).toMatchObject({
      modes: [mode],
      siteModeIds: [mode.id],
    });
    expect(state.styles!.get(getStyleDeclKey(override))).toEqual(override);
    const { document } = await executeBuilderRuntimeOperation<{
      document: unknown;
    }>({
      id: "styleManager.exportDtcg",
      state,
      context,
      input: { format: "format" },
    });
    expect(inspectDtcgDocument(document)).toMatchObject({
      kind: "format",
      modifiers: [
        { name: "theme", contexts: ["dark"], defaultContext: "dark" },
      ],
    });
    state = createStyleManagerTestState();
    for (let i = 0; i < 2; i++) {
      const imported = applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.importDtcg",
          state,
          context,
          input: { document },
        })
      );
      expect(imported.result.counts).toMatchObject({
        importedVariables: 1,
        conflicts: 0,
      });
      state = imported.state;
      expect([...state.styles!.values()]).toMatchObject([
        {
          property: "--gap",
          value: { value: 2 },
          type: "number",
          dtcg: { description: "Gap" },
        },
      ]);
    }
  });

  test("resolves the declared context and preserves its value on repeated imports with skip", async () => {
    let state = createStyleManagerTestState();
    const context = createTestContext();
    const resolver = (value: number) => ({
      version: "2025.10",
      sets: { base: { sources: [{ gap: { $type: "number", $value: 1 } }] } },
      modifiers: {
        theme: {
          default: "dark",
          contexts: { dark: [{ gap: { $type: "number", $value: value } }] },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    });
    for (const value of [2, 3]) {
      state = applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.importDtcg",
          state,
          context,
          input: { document: resolver(value), collision: "skip" },
        })
      ).state;
    }
    expect(
      Array.from(state.styles!.values(), (decl) => toValue(decl.value))
    ).toEqual(["2"]);
  });

  test("resolves portable overrides and equal-specificity draft values in definition order", async () => {
    const state = createStyleManagerTestState();
    const theme = { name: "theme", value: "dark" };
    const density = { name: "density", value: "compact" };
    const document = {
      version: "2025.10",
      sets: { base: { sources: [{}] } },
      modifiers: {
        theme: {
          default: "dark",
          contexts: {
            dark: [
              {
                gap: { $type: "dimension", $value: { value: 10, unit: "px" } },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
      $extensions: {
        [WEBSTUDIO_DTCG_EXTENSION_KEY]: {
          version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
          modes: [theme, density],
          siteModes: [theme, density],
          nonPortableVariables: [
            { property: "--gap", cssValue: "calc(1rem + 1px)" },
          ],
          tokens: [
            {
              name: "test",
              declarations: [
                { property: "display", cssValue: "grid", modes: [density] },
                { property: "display", cssValue: "flex", modes: [theme] },
              ],
            },
          ],
        },
      },
    };
    const result = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        context: createTestContext(),
        input: { document },
      })
    );
    expect(result.result.counts).toMatchObject({ importedVariables: 1 });
    expect(
      Array.from(result.state.styles!.values(), (decl) =>
        toValue(decl.value)
      ).sort()
    ).toEqual(["10px", "grid"]);
  });

  test("imports a fixed context without recreating extension modes and preserves token locks", async () => {
    const context = createTestContext();
    const state = createStyleManagerTestState();
    const mode = { name: "theme", value: "dark" };
    const document = {
      version: "2025.10",
      sets: { base: { sources: [{}] } },
      modifiers: { theme: { contexts: { dark: [{}], light: [{}] } } },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
      $extensions: {
        [WEBSTUDIO_DTCG_EXTENSION_KEY]: {
          version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
          modes: [mode],
          siteModes: [mode],
          tokens: [
            {
              name: "test",
              locked: true,
              declarations: [
                { property: "display", cssValue: "block" },
                { property: "display", cssValue: "grid", modes: [mode] },
                {
                  property: "display",
                  cssValue: "flex",
                  modes: [{ name: "theme", value: "light" }],
                },
              ],
            },
          ],
        },
      },
    };
    const next = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        context,
        input: { document, contexts: { theme: "dark" } },
      })
    ).state;
    expect.soft(next.styleManager?.modes ?? []).toEqual([]);
    const token = Array.from(next.styleSources!.values()).find(
      (source) => source.type === "token" && source.name === "test"
    );
    expect.soft(token).toMatchObject({ locked: true });
    expect(
      Array.from(next.styles!.values()).map((decl) => [
        decl.modes,
        toValue(decl.value),
      ])
    ).toEqual([[undefined, "grid"]]);
  });

  test("renamed conflicts export both portable paths", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();
    for (const value of [1, 2]) {
      state = applyMutation(
        state,
        await executeBuilderRuntimeOperation({
          id: "styleManager.importDtcg",
          state,
          context,
          input: {
            document: { gap: { $type: "number", $value: value } },
            collision: "rename",
          },
        })
      ).state;
    }
    const exported = await executeBuilderRuntimeOperation({
      id: "styleManager.exportDtcg",
      state,
      context,
      input: { scope: "project" },
    });
    expect(exported).toMatchObject({
      document: { gap: { $value: 1 }, "gap-1": { $value: 2 } },
    });
  });

  test("exports and reimports Resolver 2025.10 with breakpoint and state overrides, collections, mixed property groups, calc(), var() fallbacks, ordinary token CSS, and third-party extensions without loss", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    // Clear inferred color variable (no manual type set -> no warning expected)
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--brand",
          value: "#1a56db",
          dtcg: {
            path: "color.brand",
            description: "Primary brand color",
            deprecated: false,
            extensions: { "com.example.tool": { locked: true } },
          },
        },
        context,
      })
    ).state;

    // Alias with CSS fallback
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--accent",
          value: "var(--brand, #000000)",
        },
        context,
      })
    ).state;

    // CSS calculation (must NOT be snapshotted; must warn & preserve verbatim in extension)
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--fluid-space",
          value: "calc(1rem + 4px)",
        },
        context,
      })
    ).state;

    // Ordinary CSS properties on token (must NOT trigger portability warnings!)
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: "token-btn",
          property: "display",
          value: "flex",
        },
        context,
      })
    ).state;
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: "token-btn",
          property: "padding-top",
          value: "4px",
          breakpoint: "mobile",
          state: ":hover",
        },
        context,
      })
    ).state;

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: { styleSourceId: "token-btn", property: "--gap", value: "4px" },
        context,
      })
    ).state;

    // Overlapping collections and source-specific groups
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createCollection",
        state,
        input: { name: "Actions", tokenIds: ["token-btn"] },
        context,
      })
    ).state;
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createCollection",
        state,
        input: { name: "Core", tokenIds: ["token-btn", "token-card"] },
        context,
      })
    ).state;
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createVariableGroup",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          name: "Palette",
          variables: ["--brand", "--accent"],
        },
        context,
      })
    ).state;

    const buttonProperties = ["padding-top", "--gap", "display"];
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.createVariableGroup",
        state,
        input: {
          styleSourceId: "token-btn",
          name: "Layout",
          variables: buttonProperties,
        },
        context,
      })
    ).state;

    // Export
    const exported = (await executeBuilderRuntimeOperation({
      id: "styleManager.exportDtcg",
      state,
      input: { scope: "project", format: "resolver" },
      context,
    })) as {
      format: "format" | "resolver";
      document: Record<string, unknown>;
      warnings: Array<{ code: string; property: string }>;
    };

    expect(exported.format).toBe("resolver");
    // Only --fluid-space triggers a non_portable_expression warning; NO warning for --brand or token display/padding
    expect(exported.warnings).toHaveLength(1);
    expect(exported.warnings[0]).toMatchObject({
      code: "non_portable_expression",
      property: "--fluid-space",
    });

    const doc = exported.document as Record<string, unknown>;
    expect(doc.version).toBe("2025.10");
    const ext = (doc.$extensions as Record<string, unknown>)[
      WEBSTUDIO_DTCG_EXTENSION_KEY
    ] as Record<string, unknown>;
    expect(ext.version).toBe(WEBSTUDIO_DTCG_EXTENSION_VERSION);
    expect(ext.variableGroups).toEqual([
      {
        styleSource: ROOT_INSTANCE_ID,
        name: "Palette",
        variables: ["--brand", "--accent"],
      },
      { styleSource: "button", name: "Layout", variables: buttonProperties },
    ]);

    // Standard base set contains valid portable --brand & --accent (alias without fallback)
    const sets = doc.sets as {
      base: { sources: Array<Record<string, unknown>> };
    };
    const baseTree = sets.base.sources[0] as Record<
      string,
      Record<string, unknown>
    >;
    expect((baseTree.color.brand as Record<string, unknown>).$type).toBe(
      "color"
    );
    expect((baseTree.color.brand as Record<string, unknown>).$description).toBe(
      "Primary brand color"
    );
    expect(
      (
        (baseTree.color.brand as Record<string, unknown>).$extensions as Record<
          string,
          unknown
        >
      )["com.example.tool"]
    ).toEqual({ locked: true });
    expect((baseTree.accent as Record<string, unknown>).$value).toBe(
      "{color.brand}"
    );
    expect(
      (
        (baseTree.accent as Record<string, unknown>).$extensions as Record<
          string,
          unknown
        >
      )[WEBSTUDIO_DTCG_EXTENSION_KEY]
    ).toMatchObject({ cssValue: "var(--brand, #000000)" });
    // --fluid-space is NOT in standard portable tree
    expect(baseTree["fluid-space"]).toBeUndefined();

    // Round-trip import into a clean project restores everything!
    const cleanState = createStyleManagerTestState();
    cleanState.styleSources?.clear();
    const imported = applyMutation(
      cleanState,
      await executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state: cleanState,
        input: { document: exported.document },
        context: createTestContext(),
      })
    );
    const nextState = imported.state;
    const nextRootId =
      nextState.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0]!;
    const brandDecl = nextState.styles?.get(
      getStyleDeclKey({
        styleSourceId: nextRootId,
        breakpointId: "base",
        property: "--brand",
      })
    );
    expect(brandDecl?.dtcg?.description).toBe("Primary brand color");
    expect(brandDecl?.dtcg?.extensions).toEqual({
      "com.example.tool": { locked: true },
    });

    const accentDecl = nextState.styles?.get(
      getStyleDeclKey({
        styleSourceId: nextRootId,
        breakpointId: "base",
        property: "--accent",
      })
    );
    expect(toValue(accentDecl!.value)).toBe("var(--brand, #000000)");

    const fluidDecl = nextState.styles?.get(
      getStyleDeclKey({
        styleSourceId: nextRootId,
        breakpointId: "base",
        property: "--fluid-space",
      })
    );
    expect(toValue(fluidDecl!.value)).toBe("calc(1rem + 4px)");

    expect(nextState.styleManager?.collections.map((c) => c.name)).toEqual([
      "Actions",
      "Core",
    ]);
    const button = Array.from(nextState.styleSources!.values()).find(
      (source) => source.type === "token" && source.name === "button"
    );
    expect(
      Array.from(nextState.styles!.values())
        .filter((decl) => decl.styleSourceId === button!.id)
        .map((decl) => [decl.property, toValue(decl.value)])
    ).toEqual([
      ["display", "flex"],
      ["paddingTop", "4px"],
      ["--gap", "4px"],
    ]);
    expect(
      nextState.styles!.get(
        getStyleDeclKey({
          styleSourceId: button!.id,
          breakpointId: "mobile",
          state: ":hover",
          property: "paddingTop",
        })
      )
    ).toBeDefined();
    expect(nextState.styleManager?.groups).toMatchObject([
      {
        name: "Palette",
        styleSourceId: ROOT_INSTANCE_ID,
        properties: ["--brand", "--accent"],
      },
      {
        name: "Layout",
        styleSourceId: button!.id,
        properties: buttonProperties,
      },
    ]);
  });

  test("preserves values with absent or unsupported $type leaving Webstudio type unset, and enforces explicit contexts for Resolver modifiers without defaults", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    // Format doc with untyped and custom-typed tokens + group inheritance
    const formatDoc = {
      palette: {
        $type: "color",
        primary: { $value: "#ff0000" },
      },
      custom: {
        untyped: { $value: "1px solid red" },
        unknownType: { $type: "x-custom-foo", $value: "special-val" },
      },
    };
    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        input: { document: formatDoc },
        context,
      })
    ).state;

    const rootId =
      state.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0]!;
    expect(
      state.styles?.get(
        getStyleDeclKey({
          styleSourceId: rootId,
          breakpointId: "base",
          property: "--palette-primary",
        })
      )?.type
    ).toBe("color");
    const untypedDecl = state.styles?.get(
      getStyleDeclKey({
        styleSourceId: rootId,
        breakpointId: "base",
        property: "--custom-untyped",
      })
    );
    expect(untypedDecl?.type).toBeUndefined();
    expect(toValue(untypedDecl!.value)).toBe("1px solid red");

    const unknownTypeDecl = state.styles?.get(
      getStyleDeclKey({
        styleSourceId: rootId,
        breakpointId: "base",
        property: "--custom-unknownType",
      })
    );
    expect(unknownTypeDecl?.type).toBeUndefined();
    expect(toValue(unknownTypeDecl!.value)).toBe("special-val");

    // Resolver without default must reject when contexts are omitted
    const resolverNoDefault = {
      version: "2025.10",
      sets: {
        base: {
          sources: [{ color: { bg: { $type: "color", $value: "#ffffff" } } }],
        },
      },
      modifiers: {
        theme: {
          contexts: {
            light: [{ color: { bg: { $type: "color", $value: "#fafafa" } } }],
            dark: [{ color: { bg: { $type: "color", $value: "#111111" } } }],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };

    const inspected = inspectDtcgDocument(resolverNoDefault);
    expect(inspected).toMatchObject({
      kind: "resolver",
      modifiers: [{ name: "theme", requiresContext: true }],
    });

    expect(() =>
      executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        input: { document: resolverNoDefault },
        context,
      })
    ).toThrow(/has no default and requires an explicit context/i);
  });

  test("returns CONFLICT when collision is omitted and resolves skip/overwrite/rename", async () => {
    const context = createTestContext();
    let state = createStyleManagerTestState();

    state = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.setDeclaration",
        state,
        input: {
          styleSourceId: ROOT_INSTANCE_ID,
          property: "--brand",
          value: "#111111",
        },
        context,
      })
    ).state;

    const incoming = {
      accent: { $value: "{brand}" },
      brand: { $type: "color", $value: "#222222" },
      $extensions: {
        [WEBSTUDIO_DTCG_EXTENSION_KEY]: {
          version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
          tokens: [
            {
              name: "badge",
              declarations: [{ property: "--brand", cssValue: "red" }],
            },
          ],
          variableGroups: [
            {
              name: "Palette",
              styleSource: ROOT_INSTANCE_ID,
              variables: ["--brand"],
            },
            { name: "Palette", styleSource: "badge", variables: ["--brand"] },
          ],
        },
      },
    };

    expect(() =>
      executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        input: { document: incoming },
        context,
      })
    ).toThrow(/--brand/);

    const renamed = applyMutation(
      state,
      await executeBuilderRuntimeOperation({
        id: "styleManager.importDtcg",
        state,
        input: { document: incoming, collision: "rename" },
        context,
      })
    );
    const rootId =
      renamed.state.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0]!;
    expect(
      toValue(
        renamed.state.styles!.get(
          getStyleDeclKey({
            styleSourceId: rootId,
            breakpointId: "base",
            property: "--brand",
          })
        )!.value
      )
    ).toBe("#111111");
    expect(
      toValue(
        renamed.state.styles!.get(
          getStyleDeclKey({
            styleSourceId: rootId,
            breakpointId: "base",
            property: "--brand-1",
          })
        )!.value
      )
    ).toBe("#222222");
    const accent = renamed.state.styles!.get(
      getStyleDeclKey({
        styleSourceId: rootId,
        breakpointId: "base",
        property: "--accent",
      })
    );
    expect(toValue(accent!.value)).toBe("var(--brand-1)");
    expect(
      renamed.state.styleManager?.groups.map((group) => group.properties)
    ).toEqual([["--brand-1"], ["--brand"]]);
  });
});
